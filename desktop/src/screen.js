// Ekran okuma (Windows): öndeki pencereyi izler, istenince o pencerenin görüntüsünü alır ve Windows'un yerleşik karakter
// tanımasıyla (Windows.Media.Ocr) satırları konumlarıyla çıkarır. Takip modunda aynı pencereyi aralıklarla yeniden okur.
// Debater'ın kendi paneli ekran yakalamaya hiç girmez (setContentProtection).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { desktopCapturer, screen: displays } = require('electron');

let helper = null;
let ready = null;
let buf = '';
let seq = 0;
const pending = new Map();
let target = null;
let watch = null;

function helperPath() {
  return path.join(__dirname, 'winhelper.ps1').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
}

function start() {
  if (helper) return ready;
  helper = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helperPath()], { windowsHide: true });
  helper.stdout.setEncoding('utf8');
  let resolveReady;
  ready = new Promise((r) => (resolveReady = r));
  helper.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.ready) {
        resolveReady();
        continue;
      }
      const p = pending.get(msg.id);
      if (!p) continue;
      pending.delete(msg.id);
      clearTimeout(p.timer);
      msg.ok ? p.resolve(msg.data) : p.reject(new Error(msg.error));
    }
  });
  helper.stderr.on('data', () => {});
  helper.on('exit', () => {
    helper = null;
    for (const p of pending.values()) p.reject(new Error('Windows yardımcısı kapandı'));
    pending.clear();
  });
  return ready;
}

async function call(cmd, args = {}, timeoutMs = 15000) {
  await start();
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Windows yardımcısı cevap vermedi'));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    helper.stdin.write(JSON.stringify({ id, cmd, ...args }) + '\n');
  });
}

/** Her saniye öndeki pencereye bakar; Debater'ın kendi pencereleri dışındaki son pencere "hedef" olur. */
function track() {
  setInterval(async () => {
    try {
      const fg = await call('fg', {}, 5000);
      const own = fg.pid === process.pid || /^debater\.exe$/i.test(fg.process || '');
      if (!own && fg.title && fg.w > 240 && fg.h > 160 && !fg.minimized && !/^(explorer\.exe)$/i.test(fg.process) ) target = fg;
    } catch {}
  }, 1000).unref();
}

async function grab(t) {
  const scale = Math.min(1, 2400 / Math.max(t.w, t.h));
  const size = { width: Math.round(t.w * scale), height: Math.round(t.h * scale) };
  const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: size, fetchWindowIcons: false });
  const src = sources.find((s) => s.id.startsWith(`window:${t.hwnd}:`));
  if (src && !src.thumbnail.isEmpty()) return src.thumbnail;
  // Pencere yakalanamadıysa (bazı uygulamalar izin vermez) bulunduğu ekran yakalanıp pencere kırpılır.
  const d = displays.getDisplayMatching(displays.screenToDipRect(null, { x: t.x, y: t.y, width: t.w, height: t.h }));
  const sf = d.scaleFactor;
  const screens = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.size.width * sf), height: Math.round(d.size.height * sf) } });
  const s = screens.find((x) => x.display_id === String(d.id)) || screens[0];
  if (!s || s.thumbnail.isEmpty()) throw new Error('Ekran görüntüsü alınamadı.');
  const ox = Math.round(d.bounds.x * sf);
  const oy = Math.round(d.bounds.y * sf);
  const img = s.thumbnail;
  const full = img.getSize();
  const x = Math.max(0, t.x - ox);
  const y = Math.max(0, t.y - oy);
  return img.crop({ x, y, width: Math.max(1, Math.min(t.w, full.width - x)), height: Math.max(1, Math.min(t.h, full.height - y)) });
}

/** { app, width, height, lines:[{text,x,y,w,h}], image?, ocrError? } */
async function capture({ image = false, win } = {}) {
  const t = win || target;
  if (!t) throw new Error('Okunacak pencere bulunamadı. Tartıştığın pencereye bir kez tıklayıp tekrar dene.');
  const img = await grab(t);
  const size = img.getSize();
  const file = path.join(os.tmpdir(), `debater-ocr-${process.pid}-${Date.now()}.png`);
  fs.writeFileSync(file, img.toPNG());
  let ocr = { lines: [], width: size.width, height: size.height };
  let ocrError = '';
  try {
    ocr = await call('ocr', { path: file }, 25000);
  } catch (e) {
    ocrError = e.message;
  } finally {
    fs.rmSync(file, { force: true });
  }
  let dataUrl = null;
  if (image) {
    const small = size.width > 1600 ? img.resize({ width: 1600, quality: 'good' }) : img;
    dataUrl = 'data:image/jpeg;base64,' + small.toJPEG(72).toString('base64');
  }
  const lines = Array.isArray(ocr.lines) ? ocr.lines : ocr.lines ? [ocr.lines] : [];
  return { app: { process: t.process, title: t.title }, width: ocr.width || size.width, height: ocr.height || size.height, lines, image: dataUrl, ocrError, hwnd: t.hwnd };
}

/** Takip: hedef pencere aralıklarla okunur, yazılar değişince onChange çağrılır. */
function startWatch(intervalSec, onChange, onStop) {
  stopWatch();
  const win = target;
  if (!win) throw new Error('Takip edilecek pencere yok.');
  const w = { win, last: '', busy: false, fails: 0 };
  w.timer = setInterval(async () => {
    if (w.busy) return;
    w.busy = true;
    try {
      const cap = await capture({ win });
      const sig = cap.lines.map((l) => l.text).join('\n');
      w.fails = 0;
      if (sig && sig !== w.last) {
        w.last = sig;
        onChange(cap);
      }
    } catch {
      if (++w.fails >= 5) {
        stopWatch();
        onStop();
      }
    } finally {
      w.busy = false;
    }
  }, Math.max(2, Number(intervalSec) || 3) * 1000);
  watch = w;
}

function stopWatch() {
  if (watch) clearInterval(watch.timer);
  watch = null;
}

const gpus = () => call('gpu', {}, 15000).then((g) => (Array.isArray(g) ? g : g ? [g] : []));

module.exports = { start, track, capture, startWatch, stopWatch, gpus, target: () => target };
