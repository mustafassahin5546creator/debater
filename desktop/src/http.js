// Arayüzün ağ istekleri ana süreçten gider: CORS sorunu olmaz ve API anahtarı yalnızca burada, izinli adreslere eklenir.
const store = require('./store');

// Bir anahtar yalnızca kendi hizmetinin adresine gönderilebilir (arayüz ele geçirilse bile anahtar başka yere sızmaz).
const DEFAULT_BASES = {
  openai: 'https://api.openai.com',
  anthropic: 'https://api.anthropic.com',
  gemini: 'https://generativelanguage.googleapis.com',
  groq: 'https://api.groq.com',
  openrouter: 'https://openrouter.ai',
  xai: 'https://api.x.ai',
  deepseek: 'https://api.deepseek.com',
  mistral: 'https://api.mistral.ai',
  cerebras: 'https://api.cerebras.ai',
  ollama: 'http://localhost:11434',
  lmstudio: 'http://localhost:1234',
};
const SEARCH_HOSTS = { 'search.brave': 'api.search.brave.com', 'search.tavily': 'api.tavily.com', 'search.serper': 'google.serper.dev' };
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Debater/1.0';

const active = new Map();

function keyAllowed(secret, url) {
  const u = new URL(url);
  if (secret.startsWith('search.')) return u.hostname === SEARCH_HOSTS[secret];
  if (secret.startsWith('ai.')) {
    const id = secret.slice(3);
    const configured = store.read('ai.provider') === id ? store.read('ai.baseUrl', '') : '';
    const base = configured || DEFAULT_BASES[id];
    if (!base) return false;
    return u.origin === new URL(base).origin;
  }
  return false;
}

function prepare(req) {
  const u = new URL(req.url);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Yalnızca http(s) adresleri');
  const headers = { 'user-agent': UA, ...(req.headers || {}) };
  const a = req.auth;
  if (a?.secret) {
    const key = store.getSecret(a.secret);
    if (key) {
      if (!keyAllowed(a.secret, req.url)) throw new Error('Bu anahtar yalnızca kendi hizmetinin adresine gönderilebilir.');
      if (a.type === 'anthropic') headers['x-api-key'] = key;
      else if (a.type === 'header') headers[a.name] = key;
      else headers.authorization = 'Bearer ' + key;
    } else if (!a.optional) {
      throw new Error('NO_KEY: ' + a.secret);
    }
  }
  return { url: req.url, init: { method: req.method || (req.body ? 'POST' : 'GET'), headers, body: req.body } };
}

async function start(req, onChunk) {
  const ctl = new AbortController();
  active.set(req.id, ctl);
  const timer = setTimeout(() => ctl.abort(), req.timeoutMs || 120000);
  try {
    const { url, init } = prepare(req);
    const res = await fetch(url, { ...init, signal: ctl.signal });
    const dec = new TextDecoder();
    const reader = res.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      onChunk(dec.decode(value, { stream: true }));
    }
    return { status: res.status };
  } catch (e) {
    if (ctl.signal.aborted) return { status: 0, aborted: true };
    throw e;
  } finally {
    clearTimeout(timer);
    active.delete(req.id);
  }
}

function abort({ id }) {
  active.get(id)?.abort();
}

async function request(req) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), req.timeoutMs || 20000);
  try {
    const { url, init } = prepare(req);
    const res = await fetch(url, { ...init, signal: ctl.signal });
    return { status: res.status, text: await res.text(), url: res.url };
  } finally {
    clearTimeout(timer);
  }
}

/** Kaynak bağlantıları gerçekten açılıyor mu? 404/410/5xx ve ulaşılamayan adresler elenir. */
async function check({ urls, timeoutMs = 6000 }) {
  const one = async (url) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      let res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: ctl.signal, headers: { 'user-agent': UA } });
      if ([400, 405, 501].includes(res.status)) {
        res = await fetch(url, { method: 'GET', redirect: 'follow', signal: ctl.signal, headers: { 'user-agent': UA, range: 'bytes=0-0' } });
      }
      // 401/403/429: site var ama otomatik istekleri engelliyor; tarayıcıda açılır.
      const ok = res.status < 400 || [401, 403, 429, 999].includes(res.status);
      return { url, ok, status: res.status };
    } catch {
      return { url, ok: false, status: 0 };
    } finally {
      clearTimeout(timer);
    }
  };
  return { results: await Promise.all((urls || []).slice(0, 15).map(one)) };
}

module.exports = { start, abort, request, check };
