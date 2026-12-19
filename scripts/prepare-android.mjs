// Android için yerel dosyaları hazırlar:
//   app/src/main/jniLibs/arm64-v8a/  llama.cpp'nin resmî Android derlemesi (llama-server ve kütüphaneleri), NDK'nın
//                                     llvm-strip'iyle hata ayıklama bilgisi atılmış (~290 MB → ~30 MB)
// Çalıştırılabilir llama-server, APK'dan diske çıkarılabilsin diye libllama_server.so adını alır.
// Vosk modelleri Gradle görevleriyle (voskEn, voskTr) ilk derlemede indirilir.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const LLAMA_TAG = 'b13523';
const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'android', 'app', 'src', 'main', 'jniLibs', 'arm64-v8a');
const cache = path.join(root, 'android', '.cache');
fs.mkdirSync(cache, { recursive: true });

const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk');
const ndks = fs.existsSync(path.join(sdk, 'ndk')) ? fs.readdirSync(path.join(sdk, 'ndk')).sort() : [];
if (!ndks.length) throw new Error('Android NDK bulunamadı (sdkmanager "ndk;30.0.16248370").');
const host = process.platform === 'win32' ? 'windows-x86_64' : process.platform === 'darwin' ? 'darwin-x86_64' : 'linux-x86_64';
const strip = path.join(sdk, 'ndk', ndks.at(-1), 'toolchains', 'llvm', 'prebuilt', host, 'bin', process.platform === 'win32' ? 'llvm-strip.exe' : 'llvm-strip');

if (process.argv.includes('--force')) fs.rmSync(out, { recursive: true, force: true });
if (fs.existsSync(path.join(out, 'libllama_server.so'))) {
  console.log('jniLibs hazır:', path.relative(root, out));
  process.exit(0);
}

const tgz = path.join(cache, `llama-${LLAMA_TAG}-android-arm64.tar.gz`);
if (!fs.existsSync(tgz)) {
  const url = `https://github.com/ggml-org/llama.cpp/releases/download/${LLAMA_TAG}/llama-${LLAMA_TAG}-bin-android-arm64.tar.gz`;
  console.log('indiriliyor:', url);
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  fs.writeFileSync(tgz, Buffer.from(await r.arrayBuffer()));
}
const tmp = path.join(cache, 'x');
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });
execFileSync('tar', ['-xzf', tgz, '-C', tmp]);
const src = path.join(tmp, `llama-${LLAMA_TAG}`);

fs.mkdirSync(out, { recursive: true });
const want = (f) => /^lib(llama-server-impl|llama-common|llama|mtmd|ggml|ggml-base|ggml-cpu-android_.+)\.so$/.test(f);
for (const f of fs.readdirSync(src).filter(want)) execFileSync(strip, ['--strip-unneeded', '-o', path.join(out, f), path.join(src, f)]);
fs.rmSync(tmp, { recursive: true, force: true });

// Resmî llama-server yalnızca llama_server(argc, argv)'yi çağıran küçük bir başlatıcıdır ve kütüphanelerini
// LD_LIBRARY_PATH'te arar. Bazı ortamlarda (ör. ARM çevirili emülatörler) bu değişken dikkate alınmadığı için aynı
// başlatıcı RUNPATH=$ORIGIN ile yeniden derlenir: kütüphaneler her zaman yanındaki klasörden yüklenir.
const bin = path.dirname(strip);
const clang = path.join(bin, process.platform === 'win32' ? 'clang++.exe' : 'clang++');
const launcher = path.join(cache, 'launcher.cpp');
fs.writeFileSync(launcher, 'int llama_server(int argc, char ** argv);\nint main(int argc, char ** argv) { return llama_server(argc, argv); }\n');
execFileSync(clang, [
  '--target=aarch64-linux-android26', '-O2', '-fPIE', '-pie', launcher, '-o', path.join(out, 'libllama_server.so'),
  `-L${out}`, '-Wl,--no-as-needed', '-l:libllama-server-impl.so', '-l:libllama-common.so', '-l:libmtmd.so', '-l:libllama.so', '-l:libggml.so', '-l:libggml-base.so',
  '-Wl,-rpath,$ORIGIN', '-Wl,-z,max-page-size=16384', '-static-libstdc++', '-s',
]);
let total = 0;
for (const f of fs.readdirSync(out)) {
  const s = fs.statSync(path.join(out, f)).size;
  total += s;
  console.log(f.padEnd(40), (s / 1e6).toFixed(2), 'MB');
}
console.log('toplam', (total / 1e6).toFixed(1), 'MB');
