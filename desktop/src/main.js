// Debater (Windows) ana süreci: ana pencere, ekranın altındaki asistan paneli, sistem tepsisi, kısayol, debater://
// protokolü ve arayüzün çağırdığı yerel işlemler (ekran okuma, pano, ağ, model indirme, llama.cpp, ses).
const { app, BrowserWindow, ipcMain, protocol, shell, clipboard, globalShortcut, Tray, Menu, screen: displays, nativeImage, session, Notification, nativeTheme } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('./store');
const http = require('./http');
const llama = require('./llama');
const scr = require('./screen');
const tts = require('./tts');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}
app.setAppUserModelId('ai.qai.debater');

protocol.registerSchemesAsPrivileged([{ scheme: 'debater', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

const ROOT = path.join(__dirname, '..');
const WWW = path.join(ROOT, 'www');
const RES = app.isPackaged ? process.resourcesPath : path.join(ROOT, 'resources');
const VOSK_JS = path.join(ROOT, 'node_modules', 'vosk-browser', 'dist', 'vosk.js');
const ICON = path.join(ROOT, 'www', 'img', 'avatar.png');

let mainWindow = null;
let overlay = null;
let tray = null;
let quitting = false;
let overlayMode = { width: 700, height: 420, mini: false };
let hotkey = '';

// ---------------------------------------------------------------- debater:// protokolü

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.gz': 'application/gzip', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8',
};

function serve(file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return new Response('Bulunamadı', { status: 404 });
  return new Response(fs.readFileSync(file), {
    headers: { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' },
  });
}

function registerProtocol() {
  protocol.handle('debater', (req) => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    if (u.host === 'app') {
      const file = path.normalize(path.join(WWW, rel || 'index.html'));
      if (!file.startsWith(WWW)) return new Response('Yasak', { status: 403 });
      return serve(file);
    }
    if (u.host === 'vendor' && rel === 'vosk.js') return serve(VOSK_JS);
    if (u.host === 'res' && /^vosk-(en|tr)\.tar\.gz$/.test(rel)) return serve(path.join(RES, rel));
    return new Response('Bulunamadı', { status: 404 });
  });
}

// ---------------------------------------------------------------- pencereler

function broadcast(name, data) {
  for (const w of [mainWindow, overlay]) if (w && !w.isDestroyed()) w.webContents.send('debater:event', name, data);
}

function webPrefs() {
  return { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false };
}

function createMain() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 920,
    minHeight: 620,
    title: 'Debater',
    icon: ICON,
    backgroundColor: ({ dark: true, system: nativeTheme.shouldUseDarkColors })[store.read('theme', 'system')] ? '#000000' : '#ffffff',
    autoHideMenuBar: true,
    show: false,
    webPreferences: webPrefs(),
  });
  mainWindow.setMenu(null);
  mainWindow.loadURL('debater://app/index.html');
  mainWindow.once('ready-to-show', () => {
    if (!process.argv.includes('--hidden')) mainWindow.show();
  });
  mainWindow.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    mainWindow.hide();
    if (!store.read('ui.trayHintShown')) {
      store.update({ ui: { trayHintShown: true } });
      if (Notification.isSupported()) new Notification({ title: 'Debater arka planda', body: '“Hey Debater” demeye devam edebilirsin. Kapatmak için sistem tepsisindeki simgeye sağ tıkla.', icon: ICON }).show();
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function showMain(page) {
  if (!mainWindow || mainWindow.isDestroyed()) createMain();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (page) mainWindow.webContents.send('debater:event', 'main:navigate', page);
}

function createOverlay() {
  overlay = new BrowserWindow({
    width: 700,
    height: 420,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    title: 'Debater',
    webPreferences: { ...webPrefs(), backgroundThrottling: false },
  });
  overlay.setAlwaysOnTop(true, 'pop-up-menu');
  // Panel, Debater'ın kendi ekran yakalamasına (ve diğer ekran kayıtlarına) girmez.
  overlay.setContentProtection(true);
  overlay.loadURL('debater://app/overlay.html');
  // Sürükleme sürerken içerik büyüse de pencere yerine çekilmez; bırakınca yeni yer hatırlanır.
  overlay.on('will-move', () => (movingUntil = Date.now() + 500));
  overlay.on('moved', () => {
    movingUntil = 0;
    const b = overlay.getBounds();
    if (placed && Math.abs(b.x - placed.x) <= 2 && Math.abs(b.y - placed.y) <= 2) return;
    rememberAnchor(b);
    placeOverlay();
  });
  overlay.on('close', (e) => {
    if (!quitting) {
      e.preventDefault();
      overlay.hide();
    }
  });
  overlay.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// Kullanıcı paneli sürüklediyse yeri hatırlanır (panel: alt kenarın ortası, kabarcık: sağ alt köşe); panel
// büyüyüp küçülürken alt kenarı orada sabit kalır, ekranın altına geri ışınlanmaz.
let anchors = null;
let placed = null;
let movingUntil = 0;
let dragStart = null;

function placeOverlay() {
  if (!overlay) return;
  if (Date.now() < movingUntil) return;
  anchors = anchors || store.read('ui.overlayAnchors', {}) || {};
  const { mini } = overlayMode;
  const a = anchors[mini ? 'mini' : 'panel'];
  const t = scr.target();
  const point = a ? { x: Math.round(a.x), y: Math.round(a.y) } : t ? displays.screenToDipPoint({ x: t.x + t.w / 2, y: t.y + t.h / 2 }) : displays.getCursorScreenPoint();
  const area = displays.getDisplayNearestPoint(point).workArea;
  const width = Math.round(Math.min(mini ? 220 : 720, Math.max(mini ? 120 : 380, overlayMode.width), area.width - 16));
  const height = Math.round(Math.min(area.height - 16, Math.max(54, overlayMode.height)));
  let x = mini ? area.x + area.width - width - 16 : area.x + Math.round((area.width - width) / 2);
  let y = area.y + area.height - height - (mini ? 16 : 10);
  if (a) {
    x = Math.round(mini ? a.x - width : a.x - width / 2);
    y = Math.round(a.y - height);
  }
  x = Math.min(Math.max(x, area.x), area.x + area.width - width);
  y = Math.min(Math.max(y, area.y), area.y + area.height - height);
  placed = { x, y, width, height };
  overlay.setBounds(placed);
}

function rememberAnchor(b) {
  anchors = anchors || store.read('ui.overlayAnchors', {}) || {};
  anchors[overlayMode.mini ? 'mini' : 'panel'] = overlayMode.mini ? { x: b.x + b.width, y: b.y + b.height } : { x: b.x + b.width / 2, y: b.y + b.height };
  placed = b;
  store.update({ ui: { overlayAnchors: anchors } });
}

function showOverlay(focus) {
  if (!overlay || overlay.isDestroyed()) createOverlay();
  placeOverlay();
  if (focus) {
    overlay.show();
    overlay.focus();
  } else overlay.showInactive();
}

function toggleOverlay() {
  if (overlay?.isVisible() && overlay.isFocused()) overlay.hide();
  else {
    showOverlay(true);
    overlay.webContents.send('debater:event', 'overlay:open', { focus: true });
  }
}

function registerHotkey() {
  const want = store.read('behavior.hotkey', 'CommandOrControl+Shift+D');
  if (want === hotkey) return;
  if (hotkey) globalShortcut.unregister(hotkey);
  hotkey = '';
  try {
    if (want && globalShortcut.register(want, toggleOverlay)) hotkey = want;
  } catch {}
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('Debater');
  const menu = () =>
    Menu.buildFromTemplate([
      { label: 'Paneli aç', click: () => toggleOverlay() },
      { label: 'Debater\'ı aç', click: () => showMain() },
      { type: 'separator' },
      { label: '“Hey Debater” dinlemesi', type: 'checkbox', checked: store.read('voice.wake', true) !== false, click: (i) => { store.update({ voice: { wake: i.checked } }); broadcast('settings:changed', store.get()); } },
      { type: 'separator' },
      { label: 'Çıkış', click: () => { quitting = true; app.quit(); } },
    ]);
  tray.setContextMenu(menu());
  tray.on('click', () => showMain());
  store.onChange(() => tray && tray.setContextMenu(menu()));
}

// ---------------------------------------------------------------- arayüzün çağırdığı işlemler

let gpuCache = null;
async function sysInfo() {
  if (!gpuCache) gpuCache = await scr.gpus().catch(() => []);
  let freeDisk = 0;
  try {
    const s = fs.statfsSync(path.parse(app.getPath('userData')).root);
    freeDisk = s.bavail * s.bsize;
  } catch {}
  return {
    platform: 'desktop',
    os: `Windows ${os.release()}`,
    arch: process.arch,
    cpu: os.cpus()[0]?.model?.trim(),
    cores: os.cpus().length,
    totalRam: os.totalmem(),
    freeRam: os.freemem(),
    gpus: gpuCache,
    freeDisk,
  };
}

const METHODS = {
  'settings.get': () => store.get(),
  'settings.set': ({ patch }) => {
    const s = store.update(patch || {});
    broadcast('settings:changed', s);
    registerHotkey();
    return s;
  },
  'secrets.status': () => store.publicSecrets(),
  'secrets.set': ({ name, value }) => store.setSecret(name, value),
  'sys.info': () => sysInfo(),
  'app.version': () => ({ version: app.getVersion(), platform: 'desktop' }),
  'app.openMain': ({ page } = {}) => showMain(page),
  'app.systemTheme': () => ({ dark: nativeTheme.shouldUseDarkColors }),
  'app.theme': ({ dark }) => mainWindow?.setBackgroundColor(dark ? '#000000' : '#ffffff'),
  'app.quit': () => {
    quitting = true;
    app.quit();
  },
  'shell.open': ({ url }) => {
    if (!/^https?:\/\//i.test(url)) throw new Error('Yalnızca web bağlantıları açılır.');
    return shell.openExternal(url);
  },
  'clipboard.write': ({ text }) => clipboard.writeText(String(text || '')),
  'overlay.show': ({ focus, open } = {}) => {
    showOverlay(!!focus);
    if (open) overlay.webContents.send('debater:event', 'overlay:open', { focus: !!focus });
  },
  'overlay.hide': () => overlay?.hide(),
  'overlay.resize': ({ width, height, mini }) => {
    overlayMode = { width, height, mini: !!mini };
    if (overlay?.isVisible()) placeOverlay();
  },
  'overlay.focus': () => {},
  // Takip kabarcığının sürüklenmesi (dx, dy: sürükleme başından beri ekran pikseli).
  'overlay.drag': ({ dx, dy, end }) => {
    if (!overlay) return;
    dragStart = dragStart || overlay.getBounds();
    const b = { ...dragStart, x: Math.round(dragStart.x + dx), y: Math.round(dragStart.y + dy) };
    movingUntil = end ? 0 : Date.now() + 500;
    overlay.setBounds(b);
    placed = b;
    if (end) {
      dragStart = null;
      rememberAnchor(b);
    }
  },
  'screen.capture': ({ image }) => scr.capture({ image }),
  'watch.start': ({ interval }) =>
    scr.startWatch(
      interval,
      (cap) => overlay?.webContents.send('debater:event', 'screen:changed', cap),
      () => overlay?.webContents.send('debater:event', 'watch:stopped', {}),
    ),
  'watch.stop': () => scr.stopWatch(),
  'http.request': (req) => http.request(req),
  'http.check': (req) => http.check(req),
  'http.abort': (req) => http.abort(req),
  'models.state': () => llama.state(),
  'models.download': ({ id }) => llama.enqueue(id, false),
  'models.downloadOptional': ({ id }) => llama.enqueue(id, true),
  'models.pause': ({ id }) => llama.pause(id),
  'models.resume': ({ id }) => llama.resume(id),
  'models.cancel': ({ id }) => llama.cancel(id),
  'models.delete': ({ id }) => llama.remove(id),
  'llama.ensure': async ({ modelId }) => llama.ensure(modelId, (await sysInfo()).gpus),
  'llama.status': () => llama.status(),
  'llama.stop': () => llama.stop(),
  'llama.log': () => llama.log().slice(-80),
  'tts.synthesize': async ({ text, voice, rate }) => ({ audio: (await tts.synthesize(String(text).slice(0, 3000), voice, rate)).toString('base64') }),
  'tts.test': ({ text }) => {
    showOverlay(false);
    overlay.webContents.send('debater:event', 'voice:test', { text });
  },
};

ipcMain.handle('debater:invoke', async (e, method, args) => {
  if (method === 'http.start') {
    return http.start(args || {}, (data) => {
      if (!e.sender.isDestroyed()) e.sender.send('debater:event', 'http:chunk', { id: args.id, data });
    });
  }
  const fn = METHODS[method];
  if (!fn) throw new Error('Bilinmeyen işlem: ' + method);
  return fn(args || {});
});

// ---------------------------------------------------------------- başlangıç

app.on('second-instance', () => showMain());
app.on('before-quit', () => {
  quitting = true;
  llama.stop();
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', (e) => e.preventDefault());

app.whenReady().then(() => {
  registerProtocol();
  // Mikrofon yalnızca kendi sayfalarımıza (debater://) verilir.
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb) => cb(['media', 'clipboard-sanitized-write'].includes(permission) && wc.getURL().startsWith('debater://')));
  session.defaultSession.setPermissionCheckHandler((wc, permission) => ['media', 'clipboard-sanitized-write'].includes(permission) && (!wc || wc.getURL().startsWith('debater://')));
  llama.setEmitter(broadcast);
  nativeTheme.on('updated', () => broadcast('app:systemTheme', { dark: nativeTheme.shouldUseDarkColors }));
  llama.loadCatalog(WWW);
  scr.start().catch(() => {});
  scr.track();
  createMain();
  createOverlay();
  createTray();
  registerHotkey();
  app.setLoginItemSettings({ openAtLogin: store.read('behavior.autostart', false), args: ['--hidden'] });
});
