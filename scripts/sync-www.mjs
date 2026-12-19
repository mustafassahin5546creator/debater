// Ortak arayüzü (shared/www) Windows ve Android projelerine kopyalar. Tek kaynak shared/www'dir; kopyalar düzenlenmez.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const src = path.join(root, 'shared', 'www');
const targets = [path.join(root, 'desktop', 'www'), path.join(root, 'android', 'app', 'src', 'main', 'assets', 'www')];

for (const dst of targets) {
  if (!fs.existsSync(path.dirname(dst))) continue;
  fs.rmSync(dst, { recursive: true, force: true });
  fs.cpSync(src, dst, { recursive: true });
  console.log('www →', path.relative(root, dst));
}
