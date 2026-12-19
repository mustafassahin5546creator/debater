// Ses: "Hey Debater" uyandırma, komutu yazıya çevirme, evet/hayır dinleme ve cevabı sesli okuma.
//   Windows: Vosk (vosk-browser, tamamen çevrimdışı). Uyandırma İngilizce küçük modelle ("hey debater" sözlükte var),
//            komut ve evet/hayır Türkçe küçük modelle. Okuma: Edge doğal sesleri (ana süreç), olmazsa Windows sesi.
//   Android: aynı işler yerel tarafta (Vosk + sistem ses tanıyıcı + TextToSpeech); burada yalnızca köprü çağrıları.
import { bridge } from './bridge.js';

const RATE = 16000;
const CHUNK = 2048; // 128 ms

// Uyandırma grameri: ifade + ona benzeyen sıradan kelimeler (yanlış tetiklemeyi emerler).
const WAKE = ['hey debater', 'hi debater', 'okay debater'];
const DISTRACT = 'hey hi hello okay the a day date data later better beta debate debates baby today theater hater waiter paper deeper maybe they there their weight eight potato detail dictator vader evader date her'.split(' ');
const WAKE_GRAMMAR = JSON.stringify([...WAKE, ...DISTRACT, '[unk]']);
const YESNO = ['evet', 'hayır', 'olur', 'tamam', 'yaz', 'yok', 'istemiyorum', 'gerek yok', 'aynen', 'tabii', 'lütfen', 'boş ver', 'kanıt', 'kaynak', 'dur', 'kapat'];
const YESNO_GRAMMAR = JSON.stringify([...YESNO, '[unk]']);

function rms(buf) {
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / buf.length) * 32768;
}

class NoiseFloor {
  value = 200;
  update(level) {
    this.value = level < this.value ? this.value * 0.7 + level * 0.3 : this.value * 0.995 + level * 0.005;
    this.value = Math.min(Math.max(this.value, 5), 8000);
  }
  threshold(f, min) {
    return Math.max(this.value * f, min);
  }
}

export function chime(up = true) {
  try {
    const ctx = new AudioContext();
    const t = ctx.currentTime;
    [[up ? 660 : 880, 0], [up ? 990 : 660, 0.11]].forEach(([f, d]) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.16, t + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.12);
      o.connect(g).connect(ctx.destination);
      o.start(t + d);
      o.stop(t + d + 0.14);
    });
    setTimeout(() => ctx.close(), 500);
  } catch {}
}

// ------------------------------------------------------------------ Windows (Vosk)

function desktopVoice() {
  let cfg = { wake: false, sensitivity: 'normal', micId: '', voiceId: 'edge:tr-TR-EmelNeural', rate: 1 };
  let models = {};
  let wakeRec = null;
  let cmdRec = null;
  let ynRec = null;
  let audio = null;
  let mode = 'wake'; // wake | command | yesno | off
  let current = null; // { resolve, segments, partial, start, last, timer }
  let wakeHandlers = new Set();
  let stateHandlers = new Set();
  let player = null;
  let speakDone = null;

  const setState = (st, extra = {}) => stateHandlers.forEach((fn) => fn({ state: st, ...extra }));

  async function loadVosk() {
    if (window.Vosk) return;
    await new Promise((res, rej) => {
      const sc = document.createElement('script');
      sc.src = 'debater://vendor/vosk.js';
      sc.onload = res;
      sc.onerror = () => rej(new Error('Ses tanıma bileşeni yüklenemedi.'));
      document.head.appendChild(sc);
    });
  }

  async function model(lang) {
    if (!models[lang]) models[lang] = window.Vosk.createModel(`debater://res/vosk-${lang}.tar.gz?v=1`);
    return models[lang];
  }

  const wake = {
    floor: new NoiseFloor(),
    preRoll: [],
    gate: false,
    quiet: 0,
    lastPartial: '',
    same: 0,
    lastFire: 0,
    get minConf() {
      return { low: 0.8, normal: 0.65, high: 0.5 }[cfg.sensitivity] ?? 0.65;
    },
    reset() {
      this.preRoll = [];
      this.gate = false;
      this.quiet = 0;
      this.lastPartial = '';
      this.same = 0;
    },
    feed(chunk) {
      const level = rms(chunk);
      const loud = level > this.floor.threshold(2.2, 60);
      this.floor.update(level);
      if (!this.gate) {
        this.preRoll = [...this.preRoll, chunk].slice(-5);
        if (!loud) return;
        this.gate = true;
        this.quiet = 0;
        for (const c of this.preRoll) wakeRec.acceptWaveformFloat(c, RATE);
        this.preRoll = [];
        return;
      }
      this.quiet = loud ? 0 : this.quiet + 1;
      wakeRec.acceptWaveformFloat(chunk, RATE);
      if (this.quiet >= 10) {
        this.gate = false;
        wakeRec.retrieveFinalResult();
      }
    },
    // "Hey Debater" konuşmanın başında (önünde en fazla bir kelime) olmalı; sonrasında komut gelebilir.
    hit(text) {
      const w = text.trim().split(/\s+/);
      for (let i = 0; i <= Math.min(1, w.length - 2); i++) if (WAKE.includes(`${w[i]} ${w[i + 1]}`)) return i;
      return -1;
    },
    onPartial(p) {
      p = (p || '').trim();
      if (p === this.lastPartial) this.same++;
      else {
        this.lastPartial = p;
        this.same = 0;
      }
      const stable = { low: 4, normal: 2, high: 1 }[cfg.sensitivity] ?? 2;
      if (p && this.same >= stable && this.hit(p) >= 0) fire();
    },
    onResult(r) {
      this.lastPartial = '';
      this.same = 0;
      const words = r.result || [];
      const i = this.hit(r.text || '');
      if (i < 0 || words.length < i + 2) return;
      if (Math.min(words[i].conf ?? 0, words[i + 1].conf ?? 0) >= this.minConf) fire();
    },
  };

  function fire() {
    const now = Date.now();
    if (mode !== 'wake' || now - wake.lastFire < 2000) return;
    wake.lastFire = now;
    wake.reset();
    try {
      wakeRec.retrieveFinalResult();
    } catch {}
    wakeHandlers.forEach((fn) => fn());
  }

  async function startMic() {
    if (audio) return;
    await loadVosk();
    setState('loading');
    const [en, tr] = await Promise.all([model('en'), model('tr')]);
    if (!wakeRec) {
      wakeRec = new en.KaldiRecognizer(RATE, WAKE_GRAMMAR);
      wakeRec.setWords(true);
      wakeRec.on('result', (m) => wake.onResult(m.result));
      wakeRec.on('partialresult', (m) => wake.onPartial(m.result.partial));
      cmdRec = new tr.KaldiRecognizer(RATE);
      cmdRec.on('result', (m) => onCmd(m.result.text, true));
      cmdRec.on('partialresult', (m) => onCmd(m.result.partial, false));
      ynRec = new tr.KaldiRecognizer(RATE, YESNO_GRAMMAR);
      ynRec.on('result', (m) => onCmd(m.result.text, true));
      ynRec.on('partialresult', (m) => onCmd(m.result.partial, false));
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: cfg.micId ? { exact: cfg.micId } : undefined, channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const ctx = new AudioContext({ sampleRate: RATE });
    const source = ctx.createMediaStreamSource(stream);
    const node = ctx.createScriptProcessor(CHUNK, 1, 1);
    node.onaudioprocess = (e) => {
      const data = new Float32Array(e.inputBuffer.getChannelData(0));
      if (current) {
        current.level = rms(data);
        (mode === 'yesno' ? ynRec : cmdRec).acceptWaveformFloat(data, RATE);
      } else if (mode === 'wake' && cfg.wake) wake.feed(data);
    };
    source.connect(node);
    node.connect(ctx.destination);
    audio = { ctx, stream, node, source };
    setState(cfg.wake ? 'waiting' : 'ready');
  }

  function stopMic() {
    if (!audio) return;
    audio.node.disconnect();
    audio.source.disconnect();
    audio.stream.getTracks().forEach((t) => t.stop());
    audio.ctx.close();
    audio = null;
    setState('off');
  }

  function onCmd(text, final) {
    const c = current;
    if (!c) return;
    text = (text || '').replace(/\[unk\]/g, '').trim();
    if (final) {
      if (text) c.segments.push(text);
      c.partial = '';
      if (c.waitingFinal || (c.mode === 'yesno' && text)) finish();
    } else if (text && text !== c.partial) {
      c.partial = text;
      c.last = Date.now();
      setState('listening', { partial: [...c.segments, text].join(' ') });
    }
  }

  function finish() {
    const c = current;
    if (!c) return;
    clearInterval(c.timer);
    current = null;
    mode = 'wake';
    const text = [...c.segments, c.partial].join(' ').replace(/\s+/g, ' ').trim();
    setState(cfg.wake ? 'waiting' : 'ready');
    c.resolve(text);
  }

  async function listen({ mode: m = 'command', timeoutMs = 6000 } = {}) {
    await startMic();
    if (current) finish();
    const rec = m === 'yesno' ? ynRec : cmdRec;
    try {
      rec.retrieveFinalResult();
    } catch {}
    mode = m;
    setState('listening', { partial: '' });
    return new Promise((resolve) => {
      const c = { resolve, segments: [], partial: '', start: Date.now(), last: Date.now(), mode: m, waitingFinal: false };
      current = c;
      c.timer = setInterval(() => {
        const now = Date.now();
        const heard = c.segments.length || c.partial;
        if (!heard && now - c.start > timeoutMs) return finish();
        if (heard && (now - c.last > (m === 'yesno' ? 900 : 1500) || now - c.start > 30000) && !c.waitingFinal) {
          c.waitingFinal = true;
          rec.retrieveFinalResult();
          setTimeout(() => current === c && finish(), 1200);
        }
      }, 150);
    });
  }

  function cancel() {
    if (current) {
      current.segments = [];
      current.partial = '';
      finish();
    }
  }

  async function speak(text) {
    stopSpeaking();
    const id = cfg.voiceId || '';
    if (id.startsWith('edge:')) {
      try {
        const r = await bridge.invoke('tts.synthesize', { text, voice: id.slice(5), rate: cfg.rate });
        await new Promise((resolve) => {
          player = new Audio('data:audio/mpeg;base64,' + r.audio);
          speakDone = resolve;
          player.onended = player.onerror = () => {
            player = null;
            speakDone = null;
            resolve();
          };
          player.play().catch(() => resolve());
        });
        return;
      } catch {}
    }
    await systemSpeak(text, id.startsWith('system:') ? id.slice(7) : '');
  }

  function systemSpeak(text, name) {
    return new Promise((resolve) => {
      if (!window.speechSynthesis) return resolve();
      const u = new SpeechSynthesisUtterance(text);
      const voices = speechSynthesis.getVoices();
      u.voice = voices.find((v) => v.name === name) || voices.find((v) => v.lang?.toLowerCase().startsWith('tr')) || null;
      u.lang = u.voice?.lang || 'tr-TR';
      u.rate = cfg.rate || 1;
      speakDone = resolve;
      u.onend = u.onerror = () => {
        speakDone = null;
        resolve();
      };
      speechSynthesis.speak(u);
    });
  }

  function stopSpeaking() {
    if (player) {
      player.pause();
      player = null;
    }
    try {
      speechSynthesis.cancel();
    } catch {}
    const d = speakDone;
    speakDone = null;
    d?.();
  }

  return {
    available: true,
    kind: 'desktop',
    async configure(c) {
      const micChanged = c.micId !== cfg.micId;
      cfg = { ...cfg, ...c };
      if (micChanged && audio) stopMic();
      if (cfg.wake) await startMic().catch((e) => setState('error', { error: e.message }));
      else if (!current) stopMic();
    },
    listen,
    cancel,
    speak,
    stopSpeaking,
    onWake: (fn) => wakeHandlers.add(fn),
    onState: (fn) => stateHandlers.add(fn),
    level: () => current?.level || 0,
  };
}

// ------------------------------------------------------------------ Android (yerel)

function androidVoice() {
  const wakeHandlers = new Set();
  const stateHandlers = new Set();
  bridge.on('voice:wake', () => wakeHandlers.forEach((fn) => fn()));
  bridge.on('voice:state', (s) => stateHandlers.forEach((fn) => fn(s)));
  return {
    available: true,
    kind: 'android',
    configure: () => Promise.resolve(),
    listen: ({ mode = 'command', timeoutMs = 6000 } = {}) => bridge.invoke('voice.listen', { mode, timeoutMs }).then((r) => r?.text || ''),
    cancel: () => bridge.invoke('voice.cancel').catch(() => {}),
    speak: (text) => bridge.invoke('tts.speak', { text }).catch(() => {}),
    stopSpeaking: () => bridge.invoke('tts.stop').catch(() => {}),
    onWake: (fn) => wakeHandlers.add(fn),
    onState: (fn) => stateHandlers.add(fn),
    level: () => 0,
  };
}

// ------------------------------------------------------------------ tarayıcı (deneme)

function webVoice() {
  const stateHandlers = new Set();
  return {
    available: false,
    kind: 'web',
    configure: () => Promise.resolve(),
    listen: () => Promise.resolve(''),
    cancel() {},
    speak: (text) =>
      new Promise((resolve) => {
        if (!window.speechSynthesis) return resolve();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'tr-TR';
        u.onend = u.onerror = resolve;
        speechSynthesis.speak(u);
      }),
    stopSpeaking: () => window.speechSynthesis?.cancel(),
    onWake() {},
    onState: (fn) => stateHandlers.add(fn),
    level: () => 0,
  };
}

export function createVoice() {
  if (bridge.isDesktop) return desktopVoice();
  if (bridge.isAndroid) return androidVoice();
  return webVoice();
}
