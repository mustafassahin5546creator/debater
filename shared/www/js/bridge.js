// Platform köprüsü: aynı arayüz ve aynı yapay zekâ beyni Windows'ta (Electron) ve Android'de (WebView) çalışır.
// bridge.invoke(yöntem, argümanlar) → Promise;  bridge.on(olay, fn) → aboneliği kaldıran fonksiyon.
//   Electron: preload.js → window.debaterNative
//   Android : DebaterAndroid.call(id, yöntem, json) → window.__dbResolve(id, ok, json) / window.__dbEvent(ad, json)
//   Tarayıcı: geliştirme için sahte (mock) uygulama.

const listeners = new Map();
function emit(name, data) {
  for (const fn of listeners.get(name) || []) {
    try {
      fn(data);
    } catch (e) {
      console.error(e);
    }
  }
}

function makeAndroid() {
  const pending = new Map();
  let seq = 0;
  window.__dbResolve = (id, ok, json) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    let data = null;
    try {
      data = json ? JSON.parse(json) : null;
    } catch {
      data = json;
    }
    ok ? p.resolve(data) : p.reject(new Error((data && data.message) || String(data || 'Hata')));
  };
  window.__dbEvent = (name, json) => {
    let data = null;
    try {
      data = json ? JSON.parse(json) : null;
    } catch {
      data = json;
    }
    emit(name, data);
  };
  return {
    platform: 'android',
    invoke(method, args = {}) {
      const id = 'c' + ++seq;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        window.DebaterAndroid.call(id, method, JSON.stringify(args));
      });
    },
  };
}

function makeElectron() {
  const n = window.debaterNative;
  n.onEvent((name, data) => emit(name, data));
  return {
    platform: 'desktop',
    invoke: (method, args = {}) => n.invoke(method, args),
  };
}

function makeMock() {
  // Arayüzü tarayıcıda denemek için: ayarlar localStorage'da, ağ istekleri doğrudan fetch ile.
  const get = (k, d) => {
    try {
      return JSON.parse(localStorage.getItem('db_mock_' + k)) ?? d;
    } catch {
      return d;
    }
  };
  const set = (k, v) => {
    try {
      localStorage.setItem('db_mock_' + k, JSON.stringify(v));
    } catch {}
  };
  const controllers = new Map();
  const methods = {
    'settings.get': () => get('settings', {}),
    'settings.set': ({ patch }) => {
      const merged = deepMerge(get('settings', {}), patch);
      set('settings', merged);
      emit('settings:changed', merged);
      return merged;
    },
    'secrets.status': () => get('secrets', {}),
    'secrets.set': ({ name, value }) => {
      const s = get('secrets', {});
      if (value) s[name] = '••••' + value.slice(-4);
      else delete s[name];
      set('secrets', s);
      return s;
    },
    'sys.info': () => ({ platform: 'web', os: navigator.platform, totalRam: 16e9, freeRam: 8e9, cores: navigator.hardwareConcurrency || 8, gpus: [{ name: 'Tarayıcı (deneme)', vram: 6e9 }], freeDisk: 120e9, arch: 'x64', version: '1.0.0' }),
    'models.state': () => get('models', {}),
    'models.download': ({ id }) => mockDownload(id, false),
    'models.downloadOptional': ({ id }) => mockDownload(id, true),
    'models.pause': ({ id }) => {
      const s = get('models', {});
      if (s[id]) s[id].state = 'paused';
      set('models', s);
      emit('models:progress', { id, ...s[id] });
    },
    'models.resume': ({ id }) => mockDownload(id, false),
    'models.cancel': ({ id }) => {
      const s = get('models', {});
      delete s[id];
      set('models', s);
      emit('models:progress', { id, state: 'none' });
    },
    'models.delete': ({ id }) => methods['models.cancel']({ id }),
    'llama.ensure': () => {
      throw new Error('Tarayıcı denemesinde cihazda model çalışmaz.');
    },
    'llama.status': () => ({ running: false }),
    'llama.stop': () => ({}),
    'screen.capture': () => ({
      app: { process: 'chrome.exe', title: 'Ana Sayfa / X — Google Chrome', url: 'x.com' },
      width: 1280,
      height: 800,
      lines: [
        { text: 'x.com/home', x: 300, y: 10, w: 200, h: 14 },
        { text: 'ayse_k: Irkçılık bazen haklı, insanlar farklıdır.', x: 120, y: 200, w: 500, h: 18 },
        { text: 'ben: Farklı olmak eşitsizliği haklı çıkarmaz.', x: 120, y: 260, w: 460, h: 18 },
        { text: 'ayse_k: sen ne anlarsın ki cahil', x: 120, y: 320, w: 300, h: 18 },
      ],
      image: null,
    }),
    'clipboard.write': ({ text }) => navigator.clipboard?.writeText(text),
    'shell.open': ({ url }) => window.open(url, '_blank', 'noopener'),
    'overlay.show': () => ({}),
    'overlay.hide': () => ({}),
    'overlay.resize': () => ({}),
    'overlay.focus': () => ({}),
    'watch.start': () => ({}),
    'watch.stop': () => ({}),
    'app.version': () => ({ version: '1.0.0', platform: 'web' }),
    'app.openMain': () => ({}),
    'perm.status': () => ({ accessibility: true, microphone: true, notifications: true }),
    'http.request': async ({ url, method = 'GET', headers = {}, body, timeoutMs = 15000 }) => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const r = await fetch(url, { method, headers, body, signal: ctl.signal });
        return { status: r.status, text: await r.text(), url: r.url };
      } finally {
        clearTimeout(t);
      }
    },
    'http.check': async ({ urls }) => ({ results: urls.map((url) => ({ url, ok: true, status: 200 })) }),
    'http.start': async ({ id, url, method = 'POST', headers = {}, body }) => {
      const ctl = new AbortController();
      controllers.set(id, ctl);
      try {
        const r = await fetch(url, { method, headers, body, signal: ctl.signal });
        const reader = r.body.getReader();
        const dec = new TextDecoder();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          emit('http:chunk', { id, data: dec.decode(value, { stream: true }) });
        }
        return { status: r.status };
      } finally {
        controllers.delete(id);
      }
    },
    'http.abort': ({ id }) => controllers.get(id)?.abort(),
  };
  async function mockDownload(id, optional) {
    const s = get('models', {});
    s[id] = { state: 'downloading', received: s[id]?.received || 0, total: 1e9, speed: 25e6, optionalDone: !!s[id]?.optionalDone };
    set('models', s);
    const tick = () => {
      const cur = get('models', {})[id];
      if (!cur || cur.state !== 'downloading') return;
      cur.received = Math.min(cur.total, cur.received + 9e7);
      if (cur.received >= cur.total) {
        cur.state = 'done';
        if (optional) cur.optionalDone = true;
      }
      const all = get('models', {});
      all[id] = cur;
      set('models', all);
      emit('models:progress', { id, ...cur });
      if (cur.state === 'downloading') setTimeout(tick, 300);
    };
    setTimeout(tick, 300);
  }
  return {
    platform: 'web',
    async invoke(method, args = {}) {
      const fn = methods[method];
      if (!fn) throw new Error('Desteklenmeyen işlem: ' + method);
      return fn(args);
    },
  };
}

export function deepMerge(base, extra) {
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return extra === undefined ? base : extra;
  const out = { ...(base || {}) };
  for (const [k, v] of Object.entries(extra)) {
    out[k] = base && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]) && v && typeof v === 'object' && !Array.isArray(v) ? deepMerge(base[k], v) : v;
  }
  return out;
}

const impl = window.debaterNative ? makeElectron() : window.DebaterAndroid ? makeAndroid() : makeMock();

export const bridge = {
  platform: impl.platform,
  isDesktop: impl.platform === 'desktop',
  isAndroid: impl.platform === 'android',
  invoke: impl.invoke,
  on(name, fn) {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(fn);
    return () => listeners.get(name)?.delete(fn);
  },
  emit,
};

let httpSeq = 0;
/** Akışlı HTTP isteği (yapay zekâ cevapları). onData her metin parçası için çağrılır. */
export async function httpStream(req, onData, signal) {
  const id = 'h' + Date.now().toString(36) + ++httpSeq;
  const off = bridge.on('http:chunk', (m) => m && m.id === id && onData(m.data));
  const abort = () => bridge.invoke('http.abort', { id }).catch(() => {});
  signal?.addEventListener('abort', abort, { once: true });
  try {
    return await bridge.invoke('http.start', { id, ...req });
  } finally {
    off();
    signal?.removeEventListener('abort', abort);
  }
}

/** Tek seferlik HTTP isteği: { status, text }. */
export function httpRequest(req) {
  return bridge.invoke('http.request', req);
}
