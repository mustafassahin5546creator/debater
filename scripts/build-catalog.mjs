// catalog-src.mjs'deki her modeli Hugging Face API'sinden doğrular: dosya gerçekten var mı, kaç bayt, depo kapalı
// (gated) mı. Sonucu shared/www/data/models.json'a yazar. Bir dosya bulunamazsa hata verir: bozuk bağlantı yayınlanmaz.
import fs from 'node:fs';
import path from 'node:path';
import { MODELS } from './catalog-src.mjs';

const root = path.resolve(import.meta.dirname, '..');
const repos = new Map();

async function repoInfo(repo) {
  if (!repos.has(repo)) {
    repos.set(repo, (async () => {
      const r = await fetch(`https://huggingface.co/api/models/${repo}?blobs=true`);
      if (!r.ok) throw new Error(`${repo}: HTTP ${r.status}`);
      return r.json();
    })());
  }
  return repos.get(repo);
}

const out = [];
const problems = [];
await Promise.all(MODELS.map(async (m, i) => {
  try {
    const info = await repoInfo(m.repo);
    if (info.gated) problems.push(`${m.id}: depo kapalı (gated)`);
    const find = (name) => (info.siblings || []).find((s) => s.rfilename === name);
    const main = find(m.file);
    if (!main?.size) throw new Error(`${m.id}: ${m.file} bulunamadı`);
    const files = [{ name: m.file, size: main.size, url: `https://huggingface.co/${m.repo}/resolve/main/${encodeURI(m.file)}`, kind: 'model' }];
    if (m.mm) {
      const mm = find(m.mm);
      if (!mm?.size) throw new Error(`${m.id}: ${m.mm} bulunamadı`);
      files.push({ name: m.mm, size: mm.size, url: `https://huggingface.co/${m.repo}/resolve/main/${encodeURI(m.mm)}`, kind: 'mmproj', optional: !m.mmRequired });
    }
    const quant = (m.file.match(/(UD-)?(I?Q\d_[A-Z0-9_]+|BF16|F16|q4_0)/i) || [''])[0].toUpperCase();
    out[i] = {
      id: m.id, name: m.name, maker: m.maker, repo: m.repo, page: `https://huggingface.co/${m.repo}`,
      quant, files, platforms: m.platforms, tags: m.tags || [], uncensored: !!m.uncensored,
      vision: !!m.mm, visionRequired: !!m.mmRequired, tr: m.tr, license: m.license, about: m.about,
    };
  } catch (e) {
    problems.push(String(e.message || e));
  }
}));

if (problems.some((p) => !p.includes('gated'))) {
  console.error('Sorunlar:\n' + problems.join('\n'));
  process.exit(1);
}
if (problems.length) console.warn(problems.join('\n'));
const data = { generated: new Date().toISOString().slice(0, 10), models: out.filter(Boolean) };
const file = path.join(root, 'shared', 'www', 'data', 'models.json');
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(data, null, 1));
const gb = (n) => (n / 1e9).toFixed(2);
for (const m of data.models) console.log(`${m.id.padEnd(22)} ${gb(m.files[0].size).padStart(6)} GB${m.files[1] ? ` + ${gb(m.files[1].size)}` : ''}  ${m.platforms.join(',')}`);
console.log(`${data.models.length} model yazıldı → ${path.relative(root, file)}`);
