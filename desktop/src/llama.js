// Cihazda çalışan modeller: Hugging Face'ten indirme (duraklat / devam / iptal / sil, aynı anda birden fazla) ve
// llama.cpp sunucusu (llama-server.exe, kurulumla gelir). Sunucu OpenAI uyumlu adres verir; arayüz aynı istemciyle konuşur.
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { app } = require('electron');

const MAX_PARALLEL = 3;
let emit = () => {};
let catalog = null;
const jobs = new Map(); // id -> { state, received, total, speed, controller, optional, error }
const server = { proc: null, port: 0, modelId: '', starting: null, lastUse: 0, accel: '', log: [] };

function setEmitter(fn) {
  emit = fn;
}

function loadCatalog(wwwDir) {
  catalog = JSON.parse(fs.readFileSync(path.join(wwwDir, 'data', 'models.json'), 'utf8')).models.filter((m) => m.platforms.includes('pc'));
}

const find = (id) => catalog.find((m) => m.id === id);
const modelsDir = () => path.join(app.getPath('userData'), 'models');
const fileOf = (f) => path.join(modelsDir(), f.name);
const size = (p) => {
  try {
    return fs.statSync(p).size;
  } catch {
    return 0;
  }
};

function runtimeDir() {
  const packaged = path.join(process.resourcesPath || '', 'llama');
  return app.isPackaged ? packaged : path.join(__dirname, '..', 'vendor', 'llama');
}

// ---------------------------------------------------------------- durum

function diskState(m) {
  const required = m.files.filter((f) => !f.optional);
  const optional = m.files.filter((f) => f.optional);
  const done = required.every((f) => size(fileOf(f)) === f.size);
  const optionalDone = optional.length > 0 && optional.every((f) => size(fileOf(f)) === f.size);
  const received = required.reduce((a, f) => a + Math.max(size(fileOf(f)), size(fileOf(f) + '.part')), 0);
  const total = required.reduce((a, f) => a + f.size, 0);
  if (done) return { state: 'done', received: total, total, optionalDone };
  if (received > 0) return { state: 'paused', received, total, optionalDone };
  return null;
}

function publicJob(id) {
  const j = jobs.get(id);
  if (j) return { state: j.state, received: j.received, total: j.total, speed: j.speed, error: j.error, optionalDone: j.optionalDone };
  return diskState(find(id)) || { state: 'none' };
}

function state() {
  const out = {};
  for (const m of catalog) {
    const s = publicJob(m.id);
    if (s.state !== 'none') out[m.id] = s;
  }
  return out;
}

function broadcast(id, extra = {}) {
  emit('models:progress', { id, ...publicJob(id), ...extra });
}

// ---------------------------------------------------------------- indirme

async function downloadFile(f, job) {
  const dest = fileOf(f);
  if (size(dest) === f.size) return;
  const part = dest + '.part';
  let start = size(part);
  if (start > f.size) {
    fs.rmSync(part, { force: true });
    start = 0;
  }
  const res = await fetch(f.url, { headers: start ? { Range: `bytes=${start}-` } : {}, redirect: 'follow', signal: job.controller.signal });
  if (res.status === 416 && start === f.size) {
    fs.renameSync(part, dest);
    return;
  }
  if (!res.ok) throw new Error(`İndirme başarısız (HTTP ${res.status})`);
  if (start && res.status !== 206) start = 0; // sunucu kaldığı yerden vermedi: baştan
  const out = fs.createWriteStream(part, { flags: start ? 'a' : 'w' });
  let written = start;
  try {
    const reader = res.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
      written += value.length;
      job.onBytes(value.length);
    }
  } finally {
    await new Promise((r) => out.end(r));
  }
  if (written !== f.size) throw new Error('İndirme yarıda kaldı; “Devam et” ile kaldığı yerden sürer.');
  fs.renameSync(part, dest);
}

function pump() {
  const running = [...jobs.values()].filter((j) => j.state === 'downloading').length;
  const next = [...jobs.entries()].find(([, j]) => j.state === 'queued');
  if (next && running < MAX_PARALLEL) run(next[0]);
}

async function run(id) {
  const m = find(id);
  const job = jobs.get(id);
  job.state = 'downloading';
  job.error = '';
  job.controller = new AbortController();
  const files = m.files.filter((f) => (job.optional ? f.optional : !f.optional));
  job.total = files.reduce((a, f) => a + f.size, 0);
  job.received = files.reduce((a, f) => a + Math.max(size(fileOf(f)), Math.min(size(fileOf(f) + '.part'), f.size)), 0);
  let windowBytes = 0;
  let windowStart = Date.now();
  let lastEmit = 0;
  job.onBytes = (n) => {
    job.received += n;
    windowBytes += n;
    const now = Date.now();
    if (now - windowStart >= 1000) {
      job.speed = (windowBytes * 1000) / (now - windowStart);
      windowBytes = 0;
      windowStart = now;
    }
    if (now - lastEmit > 400) {
      lastEmit = now;
      broadcast(id);
    }
  };
  broadcast(id);
  try {
    fs.mkdirSync(modelsDir(), { recursive: true });
    for (const f of files) await downloadFile(f, job);
    jobs.delete(id);
    broadcast(id, { justFinished: true });
  } catch (e) {
    if (job.controller.signal.aborted) {
      if (job.state === 'canceling') {
        for (const f of files) fs.rmSync(fileOf(f) + '.part', { force: true });
        jobs.delete(id);
      } else job.state = 'paused';
    } else {
      job.state = 'paused';
      job.error = /fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|network/i.test(e.message) ? 'İnternet bağlantısı koptu; “Devam et” ile kaldığı yerden sürer.' : e.message;
    }
    broadcast(id);
  } finally {
    job.speed = 0;
    pump();
  }
}

function enqueue(id, optional = false) {
  const m = find(id);
  if (!m) throw new Error('Bilinmeyen model');
  const j = jobs.get(id);
  if (j && ['downloading', 'queued'].includes(j.state)) return;
  const disk = diskState(m) || {};
  if (!optional && disk.state === 'done') return;
  const need = m.files.filter((f) => (optional ? f.optional : !f.optional)).reduce((a, f) => a + f.size - Math.max(size(fileOf(f)), size(fileOf(f) + '.part')), 0);
  try {
    const free = fs.statfsSync(path.parse(modelsDir()).root);
    if (free.bavail * free.bsize < need + 200e6) throw new Error(`Diskte yeterli boş alan yok (${(need / 1e9).toFixed(1)} GB gerekiyor).`);
  } catch (e) {
    if (/boş alan/.test(e.message)) throw e;
  }
  jobs.set(id, { state: 'queued', received: disk.received || 0, total: disk.total || 0, speed: 0, optional, optionalDone: disk.optionalDone });
  broadcast(id);
  pump();
}

function resume(id) {
  enqueue(id, !!jobs.get(id)?.optional);
}

function pause(id) {
  const j = jobs.get(id);
  if (!j) return;
  if (j.state === 'queued') j.state = 'paused';
  else if (j.state === 'downloading') {
    j.state = 'pausing';
    j.controller.abort();
  }
  broadcast(id);
}

function cancel(id) {
  const j = jobs.get(id);
  const m = find(id);
  if (j?.state === 'downloading') {
    j.state = 'canceling';
    j.controller.abort();
    return;
  }
  jobs.delete(id);
  for (const f of m.files) fs.rmSync(fileOf(f) + '.part', { force: true });
  broadcast(id);
}

async function remove(id) {
  const m = find(id);
  if (server.modelId === id) await stop();
  cancel(id);
  for (const f of m.files) {
    fs.rmSync(fileOf(f), { force: true });
    fs.rmSync(fileOf(f) + '.part', { force: true });
  }
  jobs.delete(id);
  broadcast(id);
}

// ---------------------------------------------------------------- sunucu

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitHealthy(port, proc, timeoutMs = 240000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (proc.exitCode !== null) throw new Error('Model başlatılamadı:\n' + server.log.slice(-8).join('\n'));
    try {
      const r = await fetch(`http://127.0.0.1:${port}/health`);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Model zamanında belleğe yüklenemedi.');
}

function status() {
  const m = server.modelId && find(server.modelId);
  return { running: !!server.proc && server.proc.exitCode === null, starting: !!server.starting, modelId: server.modelId, name: m?.name, accel: server.accel, port: server.port };
}

/** gpus: sysinfo'dan. Ayrı ekran kartı yoksa yalnızca işlemci kullanılır (tümleşik grafik çoğu zaman daha yavaş). */
async function ensure(modelId, gpus = []) {
  const m = find(modelId);
  if (!m) throw new Error('Seçili model kütüphanede yok.');
  server.lastUse = Date.now();
  if (server.proc && server.proc.exitCode === null && server.modelId === modelId) return config(m);
  if (server.starting) {
    await server.starting.catch(() => {});
    return ensure(modelId, gpus);
  }
  server.starting = (async () => {
    await stop();
    const main = m.files.find((f) => !f.optional && f.kind === 'model');
    if (size(fileOf(main)) !== main.size) throw new Error(`${m.name} henüz indirilmedi. Modeller bölümünden indir.`);
    const mm = m.files.find((f) => f.kind === 'mmproj');
    const exe = path.join(runtimeDir(), 'llama-server.exe');
    if (!fs.existsSync(exe)) throw new Error('llama.cpp çalıştırıcısı bulunamadı; Debater\'ı yeniden kur.');
    const dedicated = gpus.some((g) => g.vram >= 2e9 && !/uhd|iris|intel\(r\) graphics|hd graphics|radeon\(tm\) graphics|radeon graphics|microsoft basic/i.test(g.name || ''));
    const port = await freePort();
    const logical = os.cpus().length || 4;
    const threads = Math.max(2, Math.min(8, Math.floor(logical / 2)));
    const args = ['-m', fileOf(main), '--host', '127.0.0.1', '--port', String(port), '-c', '8192', '-np', '1', '-t', String(threads), '-tb', String(Math.min(16, logical)), '--no-webui', '--reasoning', 'off'];
    if (mm && size(fileOf(mm)) === mm.size) args.push('--mmproj', fileOf(mm));
    // Ayrı ekran kartı varsa model ona sığdırılır. Yoksa yalnızca işlemci: "-ngl 0" yetmez, llama.cpp istemi yine
    // tümleşik grafiğe gönderir ve bu, işlemciden 3-4 kat yavaştır.
    if (dedicated) args.push('--fit', 'on');
    else args.push('--device', 'none');
    server.log = [];
    emit('llama:status', { starting: true, modelId, name: m.name });
    const proc = spawn(exe, args, { cwd: runtimeDir(), windowsHide: true });
    const keep = (d) => {
      for (const line of d.toString().split(/\r?\n/)) if (line.trim()) server.log.push(line);
      if (server.log.length > 300) server.log.splice(0, server.log.length - 300);
    };
    proc.stdout.on('data', keep);
    proc.stderr.on('data', keep);
    proc.on('exit', () => {
      if (server.proc === proc) {
        server.proc = null;
        server.modelId = '';
        emit('llama:status', status());
      }
    });
    server.proc = proc;
    server.port = port;
    server.modelId = modelId;
    server.accel = dedicated ? 'ekran kartı' : 'işlemci';
    await waitHealthy(port, proc);
  })();
  try {
    await server.starting;
  } catch (e) {
    await stop();
    throw e;
  } finally {
    server.starting = null;
    emit('llama:status', status());
  }
  return config(m);
}

function config(m) {
  server.lastUse = Date.now();
  const mm = m.files.find((f) => f.kind === 'mmproj');
  return { baseUrl: `http://127.0.0.1:${server.port}/v1`, model: m.id, name: m.name, vision: !!mm && size(fileOf(mm)) === mm.size };
}

async function stop() {
  const p = server.proc;
  server.proc = null;
  server.modelId = '';
  if (p && p.exitCode === null) {
    p.kill();
    await new Promise((r) => setTimeout(r, 400));
  }
  emit('llama:status', status());
}

// 15 dakika kullanılmazsa model bellekten çıkar (RAM'i geri verir).
setInterval(() => {
  if (server.proc && Date.now() - server.lastUse > 15 * 60 * 1000) stop();
}, 60 * 1000).unref();

module.exports = { setEmitter, loadCatalog, state, enqueue, resume, pause, cancel, remove, ensure, stop, status, modelsDir, log: () => server.log };
