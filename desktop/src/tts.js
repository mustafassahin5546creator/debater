// Microsoft Edge "Sesli Oku" doğal sesleri (ör. tr-TR-EmelNeural). Android'deki EdgeTts.kt / EdgeToken.kt'nin aynısı (Gary'den);
// resmî bir API değildir. Çalışmazsa arayüz Windows'un kendi sesine (speechSynthesis) geçer.
const crypto = require('crypto');
const WebSocket = require('ws');

const TRUSTED_CLIENT_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const CHROMIUM_FULL = '143.0.3650.75';
const CHROMIUM_MAJOR = '143';
const WSS = 'wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1';
const MAX_BYTES = 3500;
let clockSkew = 0;

// ---------------------------------------------------------------- Sec-MS-GEC jetonu (edge-tts 7.3.1 drm.py)

const i32 = (v) => v | 0;
const SHA256_INITIAL = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19].map(i32);
const SHA256_STATE = [0xfd9fbea2, 0x91243ce7, 0xbe499094, 0xcd2e1e0a, 0x6c006f49, 0x04bd35ab, 0xfeb0a7e4, 0x03effbd2].map(i32);
const SHA256_SCHEDULE = [
  0xeb24bf9e, 0x1558691f, 0xa0c09ee2, 0x0cfa32ba, 0xa622ee8c, 0xd1dd9491, 0xc0dd25a0, 0xf9e70ab6, 0xf0c31573, 0x7058ce4e, 0x7188e606, 0x00e5ab33, 0xd258b060, 0x72766564,
].map(i32);
const ROUND_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
].map(i32);
const SHA256_ADJUSTMENT = i32(0xc9dc06a7);
const BLOCK_K = ROUND_K.slice();
BLOCK_K[14] = SHA256_ADJUSTMENT;
const SIGMA0_ADJUSTMENT = 0x059c0b80;
const SIGMA1_ADJUSTMENT = 0x000b92c0;
const CS64_COEFFICIENTS = [0xe82e91b1, 0x44de24c6, 0x3beb65bc, 0xc89c5933, 0x8d1ec211, 0x314ef5d5, 0xe92491b1, 0xf0a5b9d5, 0x06064cf3, 0xda79fa60, 0xbed20560, 0x89f9c9f8, 0x35fa38c6, 0xcb49e3c6].map(i32);
const CS64_OFFSETS = [0xb32700d0, 0x88dff51d, 0x29514038, 0xb328cbdf, 0xd405b4d5, 0x26e55f3c, 0x607801c6, 0x82b2c1fb, 0xfa51a3da, 0x207cc464, 0x3c3c74f3, 0xd2d14b61, 0xbb04a2c1, 0xc5626167].map(i32);
const CS64_FACTOR = i32(0x82893933);
const CS64_ADJUSTMENT0 = i32(0xf2f90b1a);
const CS64_ADJUSTMENT1 = 0x0b1a0000;

const rotr = (x, n) => (x >>> n) | (x << (32 - n));
const rol16 = (x) => (x << 16) | (x >>> 16);
const sigma0 = (x) => rotr(x, 7) ^ rotr(x, 18) ^ (x >>> 3);
const sigma1 = (x) => rotr(x, 17) ^ rotr(x, 19) ^ (x >>> 10);

function expand(w, first) {
  for (let i = first; i < 64; i++) w[i] = (sigma1(w[i - 2]) + w[i - 7] + sigma0(w[i - 15]) + w[i - 16]) | 0;
}

function rounds(state, w, first) {
  const k = first === 14 ? BLOCK_K : ROUND_K;
  let [a, b, c, d, e, f, g, h] = state;
  for (let i = first; i < 64; i++) {
    const t1 = (h + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + (g ^ (e & (f ^ g))) + k[i] + w[i]) | 0;
    const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) | (c & (a | b)))) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }
  return [a, b, c, d, e, f, g, h];
}

function sha256Init(d) {
  const w = new Array(64).fill(0);
  w[14] = (d[0] << 16) | (d[1] << 8) | d[2];
  w[15] = (d[3] << 24) | (d[4] << 16) | (d[5] << 8) | d[6];
  for (let i = 16; i < 30; i++) {
    let v = SHA256_SCHEDULE[i - 16];
    v = (v + (i === 16 ? sigma1(w[i - 2]) ^ SIGMA1_ADJUSTMENT : sigma1(w[i - 2]))) | 0;
    if (i - 7 >= 14) v = (v + w[i - 7]) | 0;
    if (i - 15 >= 14) v = (v + (i === 29 ? sigma0(w[i - 15]) ^ SIGMA0_ADJUSTMENT : sigma0(w[i - 15]))) | 0;
    w[i] = v;
  }
  w[30] = (sigma1(w[28]) + w[23] + sigma0(w[15]) + w[14] + SHA256_ADJUSTMENT - ROUND_K[14]) | 0;
  expand(w, 31);
  const working = rounds(SHA256_STATE, w, 14);
  return SHA256_INITIAL.map((v, i) => (v + working[i]) | 0);
}

function sha256Digest(data) {
  const length = 57 + data.length;
  const padding = (((55 - length) % 64) + 64) % 64;
  const tail = Buffer.alloc(data.length - 7 + 1 + padding + 8);
  data.copy(tail, 0, 7);
  tail[data.length - 7] = 0x80;
  tail.writeBigInt64BE(BigInt(length * 8), tail.length - 8);
  let state = sha256Init(data);
  for (let off = 0; off < tail.length; off += 64) {
    const w = new Array(64).fill(0);
    for (let i = 0; i < 16; i++) w[i] = tail.readInt32BE(off + i * 4);
    expand(w, 16);
    const working = rounds(state, w, 0);
    state = state.map((v, i) => (v + working[i]) | 0);
  }
  const out = Buffer.alloc(32);
  state.forEach((v, i) => out.writeInt32BE(v, i * 4));
  return out;
}

function wordsLe4Even(data) {
  const padded = Buffer.alloc(Math.ceil(data.length / 4) * 4);
  data.copy(padded);
  const words = [];
  for (let i = 0; i < padded.length; i += 4) words.push(padded.readInt32LE(i));
  if (words.length % 2 === 1) words.push(0);
  return words;
}

function cs64Digest(data, digest) {
  const keyA = digest.readInt32LE(0) | 1;
  const keyB = digest.readInt32LE(4) | 1;
  const factors = [Math.imul(keyA, CS64_FACTOR), Math.imul(keyB, CS64_FACTOR)];
  const terms = [];
  const offsets = [];
  for (let i = 0; i < CS64_COEFFICIENTS.length; i++) {
    terms.push(Math.imul(CS64_COEFFICIENTS[i], factors[i % 2]));
    offsets.push(CS64_OFFSETS[i]);
  }
  wordsLe4Even(Buffer.concat([Buffer.from([0]), data])).forEach((word, i) => {
    let term = Math.imul(word, i % 2 === 0 ? keyA : keyB);
    let offset = Math.imul(rol16(word), i % 2 === 0 ? i32(0xef0569fb) : i32(0xc31713db));
    if (i === 0) {
      term = (term + Math.imul(CS64_ADJUSTMENT0, factors[0])) | 0;
      offset = (offset + CS64_ADJUSTMENT1) | 0;
    }
    terms.push(term);
    offsets.push(offset);
  });
  let swapAcc = 0;
  let swapLast = 0;
  let state = 0;
  let acc = 0;
  for (let i = 0; i < terms.length; i += 2) {
    const x = terms[i];
    const y = terms[i + 1];
    let t = rol16((offsets[i] + x) | 0);
    let q = Math.imul(t, 0x76f50f34);
    swapAcc = (swapAcc + Math.imul(rol16(q), i32(0xc3efea97)) + q) | 0;
    t = rol16((offsets[i + 1] + y) | 0);
    q = Math.imul(t, 0x1881ce3c);
    swapLast = (Math.imul(rol16(q), 0x35bd1ec9) + q) | 0;
    swapAcc = (swapAcc + swapLast) | 0;

    state = (Math.imul(state, keyA) + x) | 0;
    state = Math.imul(rol16(state), i32(0xcf98b111));
    state = Math.imul(rol16(state), i32(0x87085b9f));
    state = Math.imul(rol16(state), 0x12ceb96d);
    state = Math.imul(rol16(state), 0x257e1d83);
    acc = (acc + state) | 0;
    t = (Math.imul(state, keyB) + y) | 0;
    t = Math.imul(rol16(t), i32(0xa27416f5));
    t = Math.imul(rol16(t), i32(0xd38396ff));
    state = Math.imul(rol16(Math.imul(rol16(t), 0x7c932b89)), i32(0xbfa49f69));
    acc = (acc + state) | 0;
  }
  return [swapLast ^ state, swapAcc ^ acc];
}

function generateToken(unixSeconds) {
  let seconds = BigInt(Math.floor(unixSeconds)) + 11644473600n;
  seconds -= seconds % 300n;
  const data = Buffer.from(`${seconds * 10000000n}${TRUSTED_CLIENT_TOKEN}`, 'ascii');
  const digest = sha256Digest(data);
  const [a, b] = cs64Digest(data, digest);
  const cs = Buffer.alloc(8);
  cs.writeInt32LE(a, 0);
  cs.writeInt32LE(b, 4);
  return cs.toString('hex').toUpperCase() + '-' + digest.toString('hex').toUpperCase();
}

// ---------------------------------------------------------------- sentez

const uuid = () => crypto.randomUUID().replace(/-/g, '');
const signed = (v) => {
  const r = Math.round(v);
  return r >= 0 ? `+${r}` : `${r}`;
};
const jsDate = () => new Date().toUTCString().replace(/^(\w+), (\d+) (\w+) (\d+) ([\d:]+) GMT$/, '$1 $3 $2 $4 $5 GMT+0000 (Coordinated Universal Time)');

function fullVoiceName(short) {
  const m = short.match(/^([a-z]{2,})-([A-Z]{2,})-(.+Neural)$/);
  if (!m) return short;
  let region = m[2];
  let name = m[3];
  const dash = name.indexOf('-');
  if (dash !== -1) {
    region = `${region}-${name.slice(0, dash)}`;
    name = name.slice(dash + 1);
  }
  return `Microsoft Server Speech Text to Speech Voice (${m[1]}-${region}, ${name})`;
}

function escapeXml(t) {
  return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function clean(t) {
  // Markdown işaretleri ve kod blokları okunmaz.
  return t
    .replace(/```[\s\S]*?```/g, ' (kod) ')
    .replace(/[`*_#>|]/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'bağlantı')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function split(text) {
  const parts = [];
  let rest = text.trim();
  while (Buffer.byteLength(rest) > MAX_BYTES) {
    const window = rest.slice(0, MAX_BYTES / 2);
    const space = Math.max(window.lastIndexOf('. '), window.lastIndexOf(' '));
    let piece = rest.slice(0, space > 0 ? space + 1 : MAX_BYTES / 2);
    const amp = piece.lastIndexOf('&');
    if (amp > 0 && piece.indexOf(';', amp) === -1) piece = piece.slice(0, amp);
    parts.push(piece.trim());
    rest = rest.slice(piece.length).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

function request(text, voice, rate) {
  return new Promise((resolve, reject) => {
    const now = Date.now() / 1000 + clockSkew;
    const url = `${WSS}?TrustedClientToken=${TRUSTED_CLIENT_TOKEN}&ConnectionId=${uuid()}&Sec-MS-GEC=${generateToken(now)}&Sec-MS-GEC-Version=2-${CHROMIUM_FULL}`;
    const ws = new WebSocket(url, {
      headers: {
        Pragma: 'no-cache',
        'Cache-Control': 'no-cache',
        Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
        'User-Agent': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_MAJOR}.0.0.0 Safari/537.36 Edg/${CHROMIUM_MAJOR}.0.0.0`,
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: `muid=${uuid().toUpperCase()};`,
      },
    });
    const chunks = [];
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error('Edge sesi zaman aşımı'));
    }, 20000);
    ws.on('unexpected-response', (_req, res) => {
      clearTimeout(timer);
      const date = res.headers.date ? Date.parse(res.headers.date) / 1000 : null;
      const err = new Error(`Edge bağlantı hatası: ${res.statusCode}`);
      if (res.statusCode === 403 && date) err.skew = date - Date.now() / 1000 - clockSkew;
      reject(err);
    });
    ws.on('open', () => {
      ws.send(
        `X-Timestamp:${jsDate()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
          '{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n',
      );
      ws.send(
        `X-RequestId:${uuid()}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${jsDate()}Z\r\nPath:ssml\r\n\r\n` +
          `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'><voice name='${fullVoiceName(voice)}'>` +
          `<prosody pitch='+0Hz' rate='${signed((rate - 1) * 100)}%' volume='+0%'>${text}</prosody></voice></speak>`,
      );
    });
    ws.on('message', (data, isBinary) => {
      if (!isBinary) {
        if (data.toString().includes('Path:turn.end')) {
          clearTimeout(timer);
          ws.close();
          chunks.length ? resolve(Buffer.concat(chunks)) : reject(new Error('Edge ses vermedi'));
        }
        return;
      }
      const buf = Buffer.from(data);
      if (buf.length < 2) return;
      const headerLength = buf.readUInt16BE(0);
      if (2 + headerLength > buf.length) return;
      const headers = buf.slice(2, 2 + headerLength).toString('utf8');
      if (headers.includes('Path:audio') && headers.includes('Content-Type:audio/mpeg')) chunks.push(buf.slice(2 + headerLength));
    });
    ws.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}

/** Metni MP3 olarak seslendirir. voice: "tr-TR-EmelNeural" gibi. */
async function synthesize(text, voice = 'tr-TR-EmelNeural', rate = 1) {
  const out = [];
  for (const part of split(escapeXml(clean(text)))) {
    try {
      out.push(await request(part, voice, rate));
    } catch (e) {
      if (e.skew === undefined) throw e;
      clockSkew += e.skew;
      out.push(await request(part, voice, rate));
    }
  }
  if (!out.length) throw new Error('Okunacak metin yok');
  return Buffer.concat(out);
}

const VOICES = [
  ['tr-TR-EmelNeural', 'Emel · Türkçe kadın'],
  ['tr-TR-AhmetNeural', 'Ahmet · Türkçe erkek'],
  ['en-US-EmmaMultilingualNeural', 'Emma · çok dilli kadın'],
  ['en-US-AvaMultilingualNeural', 'Ava · çok dilli kadın'],
  ['en-US-BrianMultilingualNeural', 'Brian · çok dilli erkek'],
  ['en-AU-WilliamMultilingualNeural', 'William · çok dilli erkek'],
  ['en-US-AriaNeural', 'Aria · İngilizce kadın'],
  ['en-US-GuyNeural', 'Guy · İngilizce erkek'],
];

module.exports = { synthesize, generateToken, VOICES, clean };
