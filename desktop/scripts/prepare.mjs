// Kurulumla gelen dosyaları hazırlar (bir kez indirilir, sonra yeniden kullanılır):
//   vendor/llama/            llama.cpp Windows (Vulkan + işlemci) derlemesi, resmî GitHub sürümünden
//   resources/vosk-en.tar.gz "Hey Debater" için İngilizce küçük Vosk modeli
//   resources/vosk-tr.tar.gz Türkçe komutlar için Türkçe küçük Vosk modeli
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const LLAMA_TAG = 'b13523';
const here = path.resolve(import.meta.dirname, '..');
const cache = path.join(here, '.cache');
fs.mkdirSync(cache, { recursive: true });

async function download(url, file) {
  if (fs.existsSync(file)) return file;
  console.log('indiriliyor:', url);
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  fs.writeFileSync(file + '.part', Buffer.from(await r.arrayBuffer()));
  fs.renameSync(file + '.part', file);
  return file;
}

function unzip(zip, dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  execFileSync('tar.exe', ['-xf', zip, '-C', dir]);
}

// --- llama.cpp
const llamaDir = path.join(here, 'vendor', 'llama');
if (!fs.existsSync(path.join(llamaDir, 'llama-server.exe'))) {
  const zip = await download(`https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_TAG}/llama-${LLAMA_TAG}-bin-win-vulkan-x64.zip`, path.join(cache, `llama-${LLAMA_TAG}-vulkan.zip`));
  unzip(zip, llamaDir);
  // Debater yalnızca sunucuyu kullanır; diğer araçlar kurulumu büyütmesin.
  const keep = /^(llama-server(-impl)?\.(exe|dll)|llama\.dll|llama-common\.dll|mtmd\.dll|ggml.*\.dll|libomp\.dll|LICENSE.*)$/i;
  for (const f of fs.readdirSync(llamaDir)) if (!keep.test(f)) fs.rmSync(path.join(llamaDir, f), { recursive: true, force: true });
}

// --- Vosk modelleri (vosk-browser .tar.gz ister)
const res = path.join(here, 'resources');
fs.mkdirSync(res, { recursive: true });
for (const [lang, name] of [['en', 'vosk-model-small-en-us-0.15'], ['tr', 'vosk-model-small-tr-0.3']]) {
  const out = path.join(res, `vosk-${lang}.tar.gz`);
  if (fs.existsSync(out)) continue;
  const zip = await download(`https://alphacephei.com/vosk/models/${name}.zip`, path.join(cache, `${name}.zip`));
  const dir = path.join(cache, `x-${lang}`);
  unzip(zip, dir);
  execFileSync('tar.exe', ['-czf', out, '-C', dir, name]);
  fs.rmSync(dir, { recursive: true, force: true });
}

for (const f of ['vendor/llama/llama-server.exe', 'resources/vosk-en.tar.gz', 'resources/vosk-tr.tar.gz']) {
  console.log(f.padEnd(28), (fs.statSync(path.join(here, f)).size / 1e6).toFixed(1), 'MB');
}
