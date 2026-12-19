// Kaynak kodu git kurulu olmadan GitHub'a tek bir commit olarak yükler (GitHub Git Data API: blob → tree → commit → ref).
// Kullanım: node scripts/gh-push.mjs <sahip/depo> "commit mesajı"
// Erişim anahtarı GitHub CLI'dan alınır (gh auth token). .gitignore'daki yollar yüklenmez.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const [repo, message = 'Debater'] = process.argv.slice(2);
if (!repo) throw new Error('Kullanım: node scripts/gh-push.mjs sahip/depo "mesaj"');
const root = path.resolve(import.meta.dirname, '..');
const gh = fs.existsSync('C:\\Program Files\\GitHub CLI\\gh.exe') ? 'C:\\Program Files\\GitHub CLI\\gh.exe' : 'gh';
const token = execFileSync(gh, ['auth', 'token']).toString().trim();
const api = async (method, url, body) => {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`https://api.github.com/repos/${repo}${url}`, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'content-type': 'application/json', 'x-github-api-version': '2022-11-28' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.ok) return r.json();
    if (attempt < 3 && r.status >= 500) continue;
    throw new Error(`${method} ${url}: ${r.status} ${await r.text()}`);
  }
};

// --- .gitignore (yalnızca bu projede kullanılan basit kalıplar: klasör/, *.uzantı, yol)
const rules = fs.readFileSync(path.join(root, '.gitignore'), 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
function ignored(rel) {
  return rules.some((r) => {
    if (r.endsWith('/')) {
      const dir = r.slice(0, -1);
      return dir.includes('/') ? rel === dir || rel.startsWith(dir + '/') : rel.split('/').includes(dir);
    }
    if (r.startsWith('*.')) return rel.endsWith(r.slice(1));
    if (r.endsWith('*')) return rel.startsWith(r.slice(0, -1));
    return rel === r;
  });
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    const rel = path.relative(root, abs).split(path.sep).join('/');
    if (ignored(rel + (e.isDirectory() ? '/' : '')) || ignored(rel)) continue;
    if (e.isDirectory()) walk(abs, out);
    else out.push(rel);
  }
  return out;
}

const files = walk(root);
const total = files.reduce((a, f) => a + fs.statSync(path.join(root, f)).size, 0);
console.log(`${files.length} dosya, ${(total / 1e6).toFixed(1)} MB`);

const head = await api('GET', '/git/ref/heads/main').catch(() => null);
const existing = new Map();
if (head) {
  const commit = await api('GET', `/git/commits/${head.object.sha}`);
  const tree = await api('GET', `/git/trees/${commit.tree.sha}?recursive=1`);
  for (const t of tree.tree) if (t.type === 'blob') existing.set(t.path, t.sha);
}

const gitSha = (buf) => crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
const entries = [];
let uploaded = 0;
const queue = [...files];
await Promise.all(Array.from({ length: 6 }, async () => {
  while (queue.length) {
    const rel = queue.shift();
    const buf = fs.readFileSync(path.join(root, rel));
    let sha = gitSha(buf);
    if (existing.get(rel) !== sha) {
      sha = (await api('POST', '/git/blobs', { content: buf.toString('base64'), encoding: 'base64' })).sha;
      uploaded++;
    }
    const exec = rel.endsWith('gradlew') ? '100755' : '100644';
    entries.push({ path: rel, mode: exec, type: 'blob', sha });
  }
}));
const tree = await api('POST', '/git/trees', { tree: entries });
const commit = await api('POST', '/git/commits', { message, tree: tree.sha, parents: head ? [head.object.sha] : [] });
if (head) await api('PATCH', '/git/refs/heads/main', { sha: commit.sha, force: false });
else await api('POST', '/git/refs', { ref: 'refs/heads/main', sha: commit.sha });
console.log(`yüklendi: ${uploaded} yeni dosya · commit ${commit.sha.slice(0, 7)} → https://github.com/${repo}`);
