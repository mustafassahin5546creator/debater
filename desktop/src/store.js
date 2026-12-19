// Ayarlar (settings.json) ve gizli bilgiler (secrets.bin). Gizli bilgiler (API anahtarları) Windows DPAPI ile
// (Electron safeStorage) yalnızca bu Windows kullanıcısının çözebileceği şekilde şifrelenir ve arayüze hiç gönderilmez.
// Yalnızca kullanıcının değiştirdiği ayarlar saklanır; varsayılanlar arayüzdeki defaults.js'de.
const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');

let settings = null;
let secrets = null;
const listeners = new Set();

const dir = () => app.getPath('userData');
const settingsFile = () => path.join(dir(), 'settings.json');
const secretsFile = () => path.join(dir(), 'secrets.bin');

function merge(base, extra) {
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return extra === undefined ? base : extra;
  const out = { ...(base || {}) };
  for (const [k, v] of Object.entries(extra)) {
    out[k] = base && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k]) && v && typeof v === 'object' && !Array.isArray(v) ? merge(base[k], v) : v;
  }
  return out;
}

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

function get() {
  if (!settings) {
    try {
      settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    } catch {
      settings = {};
    }
  }
  return settings;
}

/** Ayar okuma (varsayılanla): get('voice.wake', true) */
function read(pathStr, fallback) {
  const v = pathStr.split('.').reduce((o, k) => (o == null ? o : o[k]), get());
  return v === undefined ? fallback : v;
}

function update(patch) {
  settings = merge(get(), patch);
  writeAtomic(settingsFile(), JSON.stringify(settings, null, 2));
  for (const fn of listeners) {
    try {
      fn(settings);
    } catch {}
  }
  return settings;
}

function onChange(fn) {
  listeners.add(fn);
}

function loadSecrets() {
  if (secrets) return secrets;
  secrets = {};
  try {
    const raw = fs.readFileSync(secretsFile());
    const text = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
    secrets = JSON.parse(text) || {};
  } catch {}
  return secrets;
}

function getSecret(name) {
  return loadSecrets()[name] || '';
}

function setSecret(name, value) {
  loadSecrets();
  if (!/^(ai|search|stt)\.[a-z0-9_-]+$/i.test(name)) throw new Error('Geçersiz anahtar adı');
  if (value) secrets[name] = String(value).trim();
  else delete secrets[name];
  const text = JSON.stringify(secrets);
  writeAtomic(secretsFile(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(text) : Buffer.from(text, 'utf8'));
  return publicSecrets();
}

/** Arayüze giden özet: anahtarın kendisi değil, yalnızca son 4 karakteri. */
function publicSecrets() {
  const out = {};
  for (const [k, v] of Object.entries(loadSecrets())) if (v) out[k] = '••••' + v.slice(-4);
  return out;
}

module.exports = { get, read, update, onChange, getSecret, setSecret, publicSecrets };
