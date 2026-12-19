// Kullanıcının verdiği logodan (assets/logo-source.jpg, siyah zemin üzerinde beyaz) tüm ikonları üretir:
// Windows .ico, Android mipmap/adaptive ikonlar, arayüz ve site görselleri.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import pngToIco from 'png-to-ico';

const root = path.resolve(import.meta.dirname, '..');
const src = path.join(root, 'assets', 'logo-source.jpg');
const out = (...p) => {
  const f = path.join(root, ...p);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  return f;
};

// Amblem (D + filozof + konuşma balonu) kaynağın bu bölgesinde; yazı (DEBATER AI) altında.
const EMBLEM = { left: 340, top: 245, width: 920, height: 920 };
const FULL = { left: 300, top: 245, width: 1000, height: 1160 };

/** Siyah zeminli görüntüyü beyaz + saydam yapar (parlaklık = opaklık). Renk: 255 beyaz, 0 siyah. */
async function toAlpha(input, color = 255) {
  const { data, info } = await sharp(input).greyscale().raw().toBuffer({ resolveWithObject: true });
  const rgba = Buffer.alloc(info.width * info.height * 4);
  for (let i = 0; i < info.width * info.height; i++) {
    // Hafif kontrast: JPEG gürültüsü saydam kalsın, çizgiler tam opak olsun.
    const a = Math.max(0, Math.min(255, (data[i] - 24) * 1.25));
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = color;
    rgba[i * 4 + 3] = a;
  }
  return sharp(rgba, { raw: { width: info.width, height: info.height, channels: 4 } }).png();
}

async function emblemOn(bg, size, scale, color = 255, radius = 0) {
  const inner = Math.round(size * scale);
  const mark = await (await toAlpha(await sharp(src).extract(EMBLEM).toBuffer(), color)).resize(inner, inner).toBuffer();
  let canvas = sharp({ create: { width: size, height: size, channels: 4, background: bg } }).composite([{ input: mark, gravity: 'centre' }]);
  if (radius) {
    const mask = Buffer.from(`<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}" ry="${radius}"/></svg>`);
    canvas = sharp(await canvas.png().toBuffer()).composite([{ input: mask, blend: 'dest-in' }]);
  }
  return canvas.png().toBuffer();
}

const BLACK = { r: 0, g: 0, b: 0, alpha: 1 };
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

// --- ana ikon (siyah kare, amblem ortada)
const icon1024 = await emblemOn(BLACK, 1024, 0.78);
fs.writeFileSync(out('assets', 'icon-1024.png'), icon1024);

// --- Windows .ico
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const icoPngs = await Promise.all(icoSizes.map((s) => sharp(icon1024).resize(s, s).png().toBuffer()));
fs.writeFileSync(out('desktop', 'build', 'icon.ico'), await pngToIco(icoPngs));
fs.writeFileSync(out('desktop', 'build', 'icon.png'), await sharp(icon1024).resize(512, 512).png().toBuffer());

// --- saydam beyaz/siyah logolar (arayüz ve site)
const emblemWhite = await (await toAlpha(await sharp(src).extract(EMBLEM).toBuffer(), 255)).resize(512, 512).toBuffer();
const emblemBlack = await (await toAlpha(await sharp(src).extract(EMBLEM).toBuffer(), 0)).resize(512, 512).toBuffer();
const fullWhite = await (await toAlpha(await sharp(src).extract(FULL).toBuffer(), 255)).resize(600).toBuffer();
const fullBlack = await (await toAlpha(await sharp(src).extract(FULL).toBuffer(), 0)).resize(600).toBuffer();
for (const dir of [['shared', 'www', 'img'], ['web', 'img']]) {
  fs.writeFileSync(out(...dir, 'emblem-white.png'), emblemWhite);
  fs.writeFileSync(out(...dir, 'emblem-black.png'), emblemBlack);
  fs.writeFileSync(out(...dir, 'logo-white.png'), fullWhite);
  fs.writeFileSync(out(...dir, 'logo-black.png'), fullBlack);
  // Sohbet avatarı: siyah daire içinde beyaz amblem
  fs.writeFileSync(out(...dir, 'avatar.png'), await emblemOn(BLACK, 256, 0.8, 255, 128));
}

// --- site: favicon, apple-touch, paylaşım görseli
fs.writeFileSync(out('web', 'favicon.png'), await emblemOn(BLACK, 64, 0.82, 255, 14));
fs.writeFileSync(out('web', 'apple-touch-icon.png'), await sharp(icon1024).resize(180, 180).png().toBuffer());
fs.writeFileSync(out('web', 'favicon.ico'), await pngToIco([await sharp(icon1024).resize(32, 32).png().toBuffer(), await sharp(icon1024).resize(16, 16).png().toBuffer()]));
const og = await sharp({ create: { width: 1200, height: 630, channels: 4, background: BLACK } })
  .composite([{ input: await sharp(fullWhite).resize(null, 470).toBuffer(), gravity: 'centre' }])
  .png()
  .toBuffer();
fs.writeFileSync(out('web', 'img', 'og.png'), og);

// --- Android: klasik ve uyarlanabilir (adaptive) ikonlar
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const res = (...p) => out('android', 'app', 'src', 'main', 'res', ...p);
for (const [name, k] of Object.entries(densities)) {
  const legacy = Math.round(48 * k);
  const fg = Math.round(108 * k);
  fs.writeFileSync(res(`mipmap-${name}`, 'ic_launcher.png'), await emblemOn(BLACK, legacy, 0.78, 255, Math.round(legacy * 0.22)));
  fs.writeFileSync(res(`mipmap-${name}`, 'ic_launcher_round.png'), await emblemOn(BLACK, legacy, 0.74, 255, legacy / 2));
  // Adaptive ön plan: 108dp tuvalin ortadaki 66dp'si güvenli alan.
  fs.writeFileSync(res(`mipmap-${name}`, 'ic_launcher_foreground.png'), await emblemOn(CLEAR, fg, 0.56));
  // Bildirim ikonu: tek renk beyaz siluet
  const nSize = Math.round(24 * k);
  fs.writeFileSync(res(`drawable-${name}`, 'ic_stat_debater.png'), await emblemOn(CLEAR, nSize, 0.96));
}
console.log('İkonlar üretildi.');
