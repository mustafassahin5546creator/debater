// Asistan paneli: "Hey Debater" deyince ya da kısayolla ekranın altında açılır. Yazı alanı, mikrofon, cevaplar,
// taslak kartı ve kaynak linkleri burada. Beyin agent.js'de; bu dosya yalnızca arayüzü ve sesi bağlar.
import { bridge } from './bridge.js';
import { createAgent } from './agent.js';
import { createVoice, chime } from './voice.js';
import { withDefaults } from './defaults.js';

const $ = (id) => document.getElementById(id);
const log = $('log');
const statusEl = $('status');
const avatar = $('avatar');
const input = $('text');
const panel = $('panel');
const mini = $('mini');

let settings = withDefaults({});
let listening = false;
let lastSources = [];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function scrollDown() {
  requestAnimationFrame(() => (log.scrollTop = log.scrollHeight));
}

function add(el) {
  $('hint')?.remove();
  log.appendChild(el);
  // Panel uzamasın: en fazla son 14 öğe tutulur.
  while (log.children.length > 14) log.firstElementChild.remove();
  scrollDown();
  fit();
  return el;
}

function citeHtml(text, sources) {
  let h = esc(text);
  if (sources?.length) {
    h = h.replace(/\[(\d{1,2})\]/g, (m, n) => {
      const src = sources.find((x) => x.n === Number(n));
      return src ? `<a class="cite" data-url="${esc(src.url)}" title="${esc(src.title)}">${n}</a>` : m;
    });
  }
  return h;
}

function sourcesEl(sources) {
  const box = document.createElement('div');
  box.className = 'sources';
  box.innerHTML = sources
    .map((x) => `<a href="#" data-url="${esc(x.url)}" title="${esc(x.url)}"><b>${x.n}</b><span>${esc(x.title)}</span><i>${esc(x.host)} ↗</i></a>`)
    .join('');
  return box;
}

log.addEventListener('click', (e) => {
  const a = e.target.closest('[data-url]');
  if (!a) return;
  e.preventDefault();
  bridge.invoke('shell.open', { url: a.dataset.url });
});

// ------------------------------------------------------------------ ajanın arayüzü

const ui = {
  status(kind, text) {
    statusEl.textContent = text;
    statusEl.classList.toggle('err', kind === 'error');
    avatar.classList.toggle('thinking', ['thinking', 'reading', 'searching', 'loading'].includes(kind));
  },
  user(text, source) {
    const el = document.createElement('div');
    el.className = 'msg me';
    el.innerHTML = esc(text) + (source === 'voice' ? '<span class="src">🎙 sesli</span>' : '');
    add(el);
  },
  answer() {
    const el = document.createElement('div');
    el.className = 'msg ai caret';
    add(el);
    let text = '';
    return {
      append(t) {
        text += t;
        el.textContent = text;
        scrollDown();
        fit();
      },
      done(final, sources) {
        el.classList.remove('caret');
        el.innerHTML = citeHtml(final || text, sources);
        if (sources?.length) {
          lastSources = sources;
          add(sourcesEl(sources));
        }
        fit();
      },
    };
  },
  draftStream(platform) {
    const card = document.createElement('div');
    card.className = 'draft';
    card.innerHTML = `<div class="top"><b>Cevap taslağın</b><span>· ${esc(platform.name)}</span><span class="count">0 / ${platform.limit}</span></div><div class="body caret"></div><div class="actions"></div>`;
    add(card);
    const body = card.querySelector('.body');
    const count = card.querySelector('.count');
    let text = '';
    return {
      append(t) {
        text += t;
        body.textContent = text.replace(/^["“]/, '');
        count.textContent = `${[...text].length} / ${platform.limit}`;
        scrollDown();
        fit();
      },
      reset() {
        text = '';
        body.textContent = '';
        count.textContent = `0 / ${platform.limit}`;
      },
      done({ text: finalText, count: n, limit, copied }) {
        body.classList.remove('caret');
        body.textContent = finalText;
        body.contentEditable = 'true';
        body.spellcheck = false;
        const setCount = (c) => {
          count.textContent = `${c} / ${limit}`;
          count.classList.toggle('over', c > limit);
        };
        setCount(n);
        body.addEventListener('input', () => setCount([...body.textContent].length));
        const actions = card.querySelector('.actions');
        actions.innerHTML = `
          <span class="ok small" ${copied ? '' : 'hidden'}>✓ Panoya kopyalandı</span>
          <button class="btn sm light" data-act="copy">Kopyala</button>
          <button class="btn sm ghostd" data-act="short">Kısalt</button>
          <button class="btn sm ghostd" data-act="firm">Daha kararlı</button>
          <button class="btn sm ghostd" data-act="soft">Daha kibar</button>
          <button class="btn sm ghostd" data-act="again">Yeniden yaz</button>`;
        actions.addEventListener('click', async (e) => {
          const act = e.target.closest('[data-act]')?.dataset.act;
          if (!act) return;
          if (act === 'copy') {
            await bridge.invoke('clipboard.write', { text: body.textContent });
            agent.state.draft = body.textContent;
            actions.querySelector('.ok').hidden = false;
            ui.status('idle', 'Panoya kopyalandı');
            return;
          }
          agent.state.draft = body.textContent;
          const say = { short: 'Daha kısa ve net yaz', firm: 'Daha kararlı ve net yaz', soft: 'Daha kibar ve yumuşak yaz', again: 'Baştan farklı bir şekilde yeniden yaz' }[act];
          agent.input(say, 'button');
        });
        fit();
      },
    };
  },
  ask(question) {
    $('askq').textContent = question;
    $('askbar').hidden = false;
    fit();
  },
  clearAsk() {
    $('askbar').hidden = true;
    fit();
  },
  setApp(p) {
    const el = $('app');
    el.textContent = p.label;
    el.title = p.known ? `${p.name}: en fazla ${p.limit} karakter` : 'Uygulama tanınamadı; genel sınır kullanılıyor';
    el.hidden = false;
  },
  setWatching(on) {
    $('watch').setAttribute('aria-pressed', on ? 'true' : 'false');
    ui.status('idle', on ? 'Takipteyim' : 'Hazır');
  },
  error(msg) {
    // Yarıda kalan akışların imleci kalmasın.
    log.querySelectorAll('.caret').forEach((c) => c.classList.remove('caret'));
    const el = document.createElement('div');
    el.className = 'msg ai err';
    el.textContent = msg;
    add(el);
    ui.status('error', 'Bir sorun oluştu');
  },
  show() {
    expand();
    bridge.invoke('overlay.show', { focus: false }).catch(() => {});
  },
};

const voice = createVoice();
const agent = createAgent({ ui, voice });

// ------------------------------------------------------------------ boyut ve görünüm

let fitQueued = false;
function fit() {
  if (fitQueued) return;
  fitQueued = true;
  requestAnimationFrame(() => {
    fitQueued = false;
    const target = mini.hidden ? panel : mini;
    const r = target.getBoundingClientRect();
    // drag: pencerenin üstünden itibaren sürükleme bölgesinin (panel başlığı) bittiği yer; Android'de sürüklemeyi yerel taraf yapar.
    const drag = mini.hidden ? $('drag').getBoundingClientRect().bottom : r.bottom;
    bridge.invoke('overlay.resize', { width: Math.ceil(r.width) + 16, height: Math.ceil(r.height) + 16, mini: !mini.hidden, drag: Math.ceil(drag) }).catch(() => {});
  });
}
new ResizeObserver(fit).observe(panel);

function expand() {
  mini.hidden = true;
  panel.hidden = false;
  document.body.classList.remove('is-mini');
  fit();
}

function collapse() {
  if (agent.state.watching) {
    panel.hidden = true;
    mini.hidden = false;
    document.body.classList.add('is-mini');
    fit();
  } else {
    bridge.invoke('overlay.hide').catch(() => {});
  }
  voice.cancel();
  voice.stopSpeaking();
}

// Windows: takip kabarcığı sürüklenebilir, dokunup bırakınca açılır (panel başlığını Windows kendisi sürükler).
let miniDrag = null;
let miniDragged = false;
if (bridge.isDesktop) {
  mini.addEventListener('pointerdown', (e) => {
    miniDrag = { x: e.screenX, y: e.screenY, moved: false };
    mini.setPointerCapture(e.pointerId);
  });
  mini.addEventListener('pointermove', (e) => {
    if (!miniDrag) return;
    const dx = e.screenX - miniDrag.x;
    const dy = e.screenY - miniDrag.y;
    if (!miniDrag.moved && Math.hypot(dx, dy) < 5) return;
    miniDrag.moved = true;
    bridge.invoke('overlay.drag', { dx, dy }).catch(() => {});
  });
  mini.addEventListener('pointerup', (e) => {
    if (miniDrag?.moved) {
      miniDragged = true;
      bridge.invoke('overlay.drag', { dx: e.screenX - miniDrag.x, dy: e.screenY - miniDrag.y, end: true }).catch(() => {});
    }
    miniDrag = null;
  });
}

mini.addEventListener('click', () => {
  if (miniDragged) {
    miniDragged = false;
    return;
  }
  expand();
  bridge.invoke('overlay.show', { focus: true }).catch(() => {});
});

// ------------------------------------------------------------------ ses

async function listenCommand() {
  if (!voice.available) {
    input.focus();
    return;
  }
  if (listening) {
    voice.cancel();
    return;
  }
  voice.stopSpeaking();
  listening = true;
  $('mic').classList.add('on');
  avatar.classList.add('listening');
  ui.status('listening', 'Dinliyorum…');
  try {
    const text = await voice.listen({ mode: 'command', timeoutMs: 7000 });
    if (text) agent.input(text, 'voice');
    else ui.status('idle', 'Seni duyamadım — yazabilirsin de.');
  } catch (e) {
    ui.error('Mikrofon kullanılamadı: ' + (e.message || e));
  } finally {
    listening = false;
    $('mic').classList.remove('on');
    avatar.classList.remove('listening');
  }
}

voice.onWake(async () => {
  expand();
  await bridge.invoke('overlay.show', { focus: false }).catch(() => {});
  // Android'de bip sesini yerel servis çalar.
  if (voice.kind !== 'android') chime(true);
  listenCommand();
});

voice.onState((st) => {
  if (st.state === 'listening' && st.partial) {
    input.placeholder = st.partial;
  } else if (st.state !== 'listening') {
    input.placeholder = 'Sorunu yaz ya da “Hey Debater” de…';
  }
  if (st.state === 'error') ui.status('error', 'Ses: ' + st.error);
});

// ------------------------------------------------------------------ olaylar

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = input.value.trim();
  if (!t) return;
  input.value = '';
  agent.input(t, 'text');
});
$('mic').addEventListener('click', listenCommand);
$('yes').addEventListener('click', () => agent.input('Evet', 'button'));
$('no').addEventListener('click', () => agent.input('Hayır', 'button'));
$('chips').addEventListener('click', (e) => {
  const say = e.target.closest('[data-say]')?.dataset.say;
  if (say) agent.input(say, 'button');
});
$('watch').addEventListener('click', () => (agent.state.watching ? agent.stopWatch(false) : agent.startWatch(false)));
$('close').addEventListener('click', collapse);
$('settings').addEventListener('click', () => bridge.invoke('app.openMain').catch(() => {}));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') collapse();
});
// Android'de yazı alanına dokununca klavye açılabilsin diye pencere odaklanabilir yapılır.
input.addEventListener('focus', () => bridge.invoke('overlay.focus', { focusable: true }).catch(() => {}));
input.addEventListener('pointerdown', () => bridge.invoke('overlay.focus', { focusable: true }).catch(() => {}));
input.addEventListener('blur', () => bridge.invoke('overlay.focus', { focusable: false }).catch(() => {}));

bridge.on('overlay:open', (m) => {
  expand();
  if (m?.listen) {
    chime(true);
    listenCommand();
  } else if (m?.focus) input.focus();
});
bridge.on('screen:changed', (cap) => agent.screenChanged(cap));
bridge.on('watch:stopped', () => agent.state.watching && agent.stopWatch(true));
bridge.on('settings:changed', (s) => applySettings(s));
bridge.on('voice:test', (m) => voice.speak(m?.text || 'Merhaba, ben Debater.'));

async function applySettings(saved) {
  settings = withDefaults(saved);
  await voice.configure({ ...settings.voice, wake: settings.voice.wake && settings.legal.version > 0 }).catch(() => {});
}

(async () => {
  applySettings(await bridge.invoke('settings.get').catch(() => ({})));
  fit();
  if (bridge.platform === 'web') document.body.style.background = '#e9e9e9';
  window.__debater = { agent, ui, voice };
})();
