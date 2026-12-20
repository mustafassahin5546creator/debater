// Debater ana penceresi: karşılama + yasal onaylar, yapay zekâ ayarları, model kütüphanesi, ses ve tercihler.
import { bridge } from './bridge.js';
import { withDefaults, PROMPTS, TONES, promptOf } from './defaults.js';
import { DOCUMENTS, VERSION, UPDATED, CLOUD_CONSENT, AGE_CONSENT, docHtml, WEB } from './legal.js';
import { PROVIDERS, provider, listModels, connection, chat } from './llm.js';
import { loadCatalog, verdict, gb, totalBytes, filterModels } from './catalog.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const main = $('#main');
const isAndroid = bridge.isAndroid;
const device = isAndroid ? 'mobile' : 'pc';
const REPO = 'mustafassahin5546creator/debater';

const st = {
  settings: withDefaults({}),
  secrets: {},
  sys: {},
  models: [],
  dl: {},
  page: 'home',
  filter: 'recommended',
  query: '',
  llama: {},
  perms: {},
  version: '1.0.2',
  providerModels: [],
};

const ICONS = {
  home: '<path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  ai: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="3.5"/>',
  models: '<path d="M12 3 4 7v10l8 4 8-4V7z"/><path d="M4 7l8 4 8-4M12 11v10"/>',
  voice: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4"/>',
  prefs: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  legal: '<path d="M12 3 5 6v5c0 4.5 3 8.5 7 10 4-1.5 7-5.5 7-10V6z"/><path d="m9 12 2 2 4-4"/>',
  prompt: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v4"/>',
  cloud: '<path d="M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19 9.5 4.3 4.3 0 0 1 18 18z"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;

const PAGES = [
  ['home', 'Ana sayfa'],
  ['ai', 'Yapay zekâ'],
  ['prompt', 'Prompt'],
  ['models', 'Modeller'],
  ['voice', 'Ses'],
  ['prefs', 'Tercihler'],
  ['legal', 'Yasal'],
];

// ------------------------------------------------------------------ yardımcılar

function toast(text, ms = 2600) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), ms);
}

function pathPatch(path, value) {
  const keys = path.split('.');
  const out = {};
  let cur = out;
  keys.forEach((k, i) => {
    if (i === keys.length - 1) cur[k] = value;
    else cur = cur[k] = {};
  });
  return out;
}

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);
}

async function save(patch) {
  st.settings = withDefaults(await bridge.invoke('settings.set', { patch }));
  applyTheme();
  return st.settings;
}

// "Sistem" görünümü: Android WebView'un prefers-color-scheme'i uygulama temasına bağlı olduğundan telefonun gerçek
// karanlık mod durumu yerel taraftan da sorulur (app.systemTheme / app:systemTheme).
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
let systemDark = darkQuery.matches;
let shownDark = null;

function applyTheme() {
  const t = st.settings.theme;
  const dark = t === 'dark' || (t === 'system' && systemDark);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  // Pencere arka planı ve telefonun durum/gezinme çubukları da sayfayla aynı renge geçsin.
  if (dark !== shownDark) bridge.invoke('app.theme', { dark }).catch(() => {});
  shownDark = dark;
}

darkQuery.addEventListener('change', (e) => {
  systemDark = e.matches;
  applyTheme();
});

const sw = (path, extra = '') => `<label class="switch"><input type="checkbox" data-set="${path}" ${getPath(st.settings, path) ? 'checked' : ''} ${extra}><i></i></label>`;
const setting = (title, desc, control) => `<div class="setting"><div class="txt"><b>${title}</b>${desc ? `<span>${desc}</span>` : ''}</div>${control}</div>`;
const opt = (value, label, current) => `<option value="${esc(value)}" ${String(current) === String(value) ? 'selected' : ''}>${esc(label)}</option>`;

function hotkeyLabel() {
  return (st.settings.behavior.hotkey || '').replace('CommandOrControl', 'Ctrl').replace(/\+/g, ' + ');
}

// ------------------------------------------------------------------ sayfalar

function pageHome() {
  const s = st.settings;
  const ai = s.ai;
  const p = provider(ai.provider);
  const local = ai.mode === 'local';
  const lm = st.models.find((m) => m.id === ai.localModel);
  const aiLine = local ? (lm ? `Cihazda: <b>${esc(lm.name)}</b>` : '<b>Cihazda</b> — henüz model seçilmedi') : `<b>${esc(p.name)}</b> · ${esc(ai.model || p.model || 'model seçilmedi')}`;
  const keyOk = local || p.noKey || st.secrets['ai.' + p.id];
  const permWarn = isAndroid && (!st.perms.accessibility || !st.perms.microphone || (!st.perms.notifications && st.perms.notifications !== undefined));
  return `
  <div class="page">
    <header><h1>Tartışmalarında yanındayım</h1><p>“Hey Debater” de ya da paneli aç; ekranındaki tartışmayı okuyup sana yardım edeyim.</p></header>
    <div class="hero">
      <img class="only-light" src="img/emblem-white.png" alt=""><img class="only-dark" src="img/emblem-black.png" alt="">
      <div class="stack" style="gap:10px">
        <div><h2>“Hey Debater, ben mi haklıyım?”</h2><p>Ekranı okurum, kimin haklı olduğunu söylerim; “evet” dersen senin yerine cevap yazıp panoya kopyalarım. Kanıt istersen doğrulanmış linkler bulurum.</p></div>
        <div class="row" style="flex-wrap:wrap">
          <button class="btn" data-act="open-overlay">Paneli aç</button>
          ${isAndroid ? '' : `<span class="small" style="opacity:.7">Kısayol: ${esc(hotkeyLabel())}</span>`}
        </div>
      </div>
    </div>
    ${permWarn ? `<div class="card" style="border-color:var(--ink)"><b>Birkaç izin eksik</b><p class="muted small" style="margin:4px 0 10px">Debater'ın ekranı okuyup paneli diğer uygulamaların üzerinde gösterebilmesi için gerekli.</p>${permRows()}</div>` : ''}
    <div class="grid2">
      <div class="card">
        ${setting('“Hey Debater” dinlemesi', s.voice.wake ? 'Açık — tartışırken “Hey Debater” de.' : 'Kapalı — paneli düğmeyle ya da kısayolla açabilirsin.', sw('voice.wake'))}
        ${setting('Cevapları sesli oku', 'Debater cevabını söyler.', sw('voice.speak'))}
      </div>
      <div class="card stack" style="gap:8px">
        <div class="row"><b class="grow">Yapay zekâ</b><button class="btn sm ghost" data-go="ai">Değiştir</button></div>
        <div>${aiLine}</div>
        ${keyOk ? '<span class="badge solid" style="align-self:flex-start">Hazır</span>' : '<span class="badge warn" style="align-self:flex-start">API anahtarı gerekli</span>'}
      </div>
    </div>
    <div class="section-title">Nasıl çalışır?</div>
    <div class="steps">
      <div class="step"><b>1</b><strong>Sor</strong><p>Tartışırken “Hey Debater” de: “Ben mi haklıyım burada?”</p></div>
      <div class="step"><b>2</b><strong>Dinle</strong><p>Debater ekranı okur ve birkaç saniyede kimin haklı olduğunu söyler.</p></div>
      <div class="step"><b>3</b><strong>Yapıştır</strong><p>“Evet” dersen platformun karakter sınırına uygun cevabı panoya kopyalar. Yapıştır, gönder.</p></div>
    </div>
    <div class="notice">Debater hiçbir mesajı kendisi göndermez. Taslağı okuyup göndermek senin kararın ve sorumluluğundur.</div>
  </div>`;
}

function permRows() {
  const row = (key, title, desc) =>
    setting(title, desc, st.perms[key] ? '<span class="badge solid">Açık</span>' : `<button class="btn sm" data-perm="${key}">İzin ver</button>`);
  return [
    row('accessibility', 'Erişilebilirlik servisi', 'Ekrandaki yazıları okumak ve paneli göstermek için.'),
    row('microphone', 'Mikrofon', '“Hey Debater” ve sesli komutlar için.'),
    st.perms.notifications === undefined ? '' : row('notifications', 'Bildirimler', 'Dinleme servisinin çalıştığını göstermek için.'),
    st.perms.battery === undefined ? '' : row('battery', 'Pil kısıtlaması yok', 'Telefon dinlemeyi arka planda kapatmasın.'),
  ].join('');
}

function pageAi() {
  const ai = st.settings.ai;
  const p = provider(ai.provider);
  const local = ai.mode === 'local';
  const installed = st.models.filter((m) => st.dl[m.id]?.state === 'done');
  const keySaved = st.secrets['ai.' + p.id];
  return `
  <div class="page">
    <header><h1>Yapay zekâ</h1><p>Debater'ın düşünmek için kullanacağı yapay zekâyı seç.</p></header>
    <div class="seg" id="mode">
      <button data-mode="api" class="${local ? '' : 'on'}">İnternetteki yapay zekâ (API)</button>
      <button data-mode="local" class="${local ? 'on' : ''}">Cihazda çalışan model</button>
    </div>
    ${local ? `
    <div class="card stack">
      ${installed.length ? `
        <label class="field"><span>Kullanılacak model</span>
          <select class="input" data-set="ai.localModel">${opt('', 'Seç…', ai.localModel)}${installed.map((m) => opt(m.id, `${m.name} · ${gb(totalBytes(m))} GB`, ai.localModel)).join('')}</select>
        </label>
        <div class="row" style="flex-wrap:wrap">
          <span class="grow small muted" id="llama-status">${llamaText()}</span>
          <button class="btn sm ghost" data-act="llama-stop">Bellekten çıkar</button>
          <button class="btn sm" data-act="test">Dene</button>
        </div>` : `<div class="notice">Henüz indirilmiş model yok. Model kütüphanesinden ${isAndroid ? 'telefonuna' : 'bilgisayarına'} uygun bir model indir.</div>`}
      <button class="btn ghost" data-go="models" style="align-self:flex-start">Model kütüphanesi</button>
      <p class="muted small" style="margin:0">Cihazda çalışan modellerde ekranın, sorun ve cevaplar cihazından hiç çıkmaz. Kanıt araması yine internete bağlanır.</p>
    </div>` : `
    <div class="card stack">
      <label class="field"><span>Sağlayıcı</span>
        <select class="input" data-set="ai.provider" id="prov">${PROVIDERS.map((x) => opt(x.id, x.name, ai.provider)).join('')}</select>
      </label>
      ${p.note ? `<p class="muted small" style="margin:-4px 0 0">${esc(p.note)}</p>` : ''}
      ${p.noKey && p.id !== 'custom' ? '' : `
      <label class="field"><span>API anahtarı ${keySaved ? `<span class="badge solid" style="margin-left:6px">Kayıtlı ${esc(keySaved)}</span>` : ''}</span>
        <div class="row"><input class="input grow" type="password" id="key" placeholder="${esc(p.keyHint || 'Anahtar')}" autocomplete="off">
        <button class="btn" data-act="save-key">Kaydet</button>${keySaved ? '<button class="btn ghost" data-act="del-key">Sil</button>' : ''}</div>
      </label>
      ${p.keyUrl ? `<a href="#" class="small" data-url="${esc(p.keyUrl)}">Anahtarı nereden alırım? ↗</a>` : ''}`}
      <div class="grid2">
        <label class="field"><span>Adres (URL)</span><input class="input" data-set="ai.baseUrl" value="${esc(ai.baseUrl)}" placeholder="${esc(p.baseUrl || 'https://…/v1')}"></label>
        <label class="field"><span>Model</span>
          <div class="row"><input class="input grow" data-set="ai.model" value="${esc(ai.model)}" placeholder="${esc(p.model || 'model adı')}" list="model-list">
          <button class="btn ghost sm" data-act="fetch-models" title="Sağlayıcının model listesini getir">Listele</button></div>
          <datalist id="model-list">${st.providerModels.map((m) => `<option value="${esc(m)}">`).join('')}</datalist>
        </label>
      </div>
      ${setting('Ekran görüntüsünü de gönder', 'Görsel destekleyen modeller sohbet balonlarını daha iyi ayırır.', `<label class="switch"><input type="checkbox" data-set="ai.sendImage" ${(ai.sendImage ?? p.vision) ? 'checked' : ''}><i></i></label>`)}
      <label class="check"><input type="checkbox" data-set="legal.cloudConsent" ${st.settings.legal.cloudConsent ? 'checked' : ''}><span class="small">${esc(CLOUD_CONSENT)}</span></label>
      <div class="row"><button class="btn" data-act="test">Bağlantıyı dene</button><span class="small muted" id="test-out"></span></div>
    </div>`}
  </div>`;
}

function llamaText() {
  const l = st.llama;
  if (l.starting) return 'Model belleğe yükleniyor…';
  if (l.running) return `Çalışıyor: ${esc(l.name || l.modelId)}${l.accel ? ' · ' + esc(l.accel) : ''}`;
  return 'Model ilk soruda belleğe yüklenir (birkaç saniye sürer).';
}

function sysBar() {
  const s = st.sys;
  const parts = [];
  if (s.totalRam) parts.push(`${gb(s.totalRam, 0)} GB RAM`);
  if (isAndroid && s.model) parts.push(esc(s.model));
  if (s.abi) parts.push(esc(s.abi));
  for (const g of (s.gpus || []).slice(0, 2)) parts.push(`${esc(g.name)}${g.vram ? ` · ${gb(g.vram, 0)} GB` : ''}`);
  if (s.freeDisk) parts.push(`${gb(s.freeDisk, 0)} GB boş alan`);
  return parts.map((x) => `<span class="badge">${x}</span>`).join('');
}

function pageModels() {
  const filters = [['recommended', 'Önerilen'], ['all', 'Tümü'], ['fits', 'Uygun olanlar'], ['uncensored', 'Sansürsüz'], ['vision', 'Görme'], ['turkish', 'Türkçe'], ['installed', 'İndirilenler']];
  let list = filterModels(st.models, { platform: device, filter: st.filter === 'fits' ? 'all' : st.filter, query: st.query, states: st.dl });
  if (st.filter === 'fits') list = list.filter((m) => verdict(m, st.sys, isAndroid).level !== 'no');
  const total = st.models.filter((m) => m.platforms.includes(device)).length;
  return `
  <div class="page">
    <header><h1>Model kütüphanesi</h1><p>${total} model, hepsi ${isAndroid ? 'telefonunda' : 'bilgisayarında'} internetsiz çalışır. Boyutlar gerçek dosya boyutlarıdır; uyumluluk ${isAndroid ? 'telefonunun' : 'bilgisayarının'} donanımına göre hesaplanır.</p></header>
    <div class="sysbar"><b class="small">${isAndroid ? 'Bu telefon:' : 'Bu bilgisayar:'}</b>${sysBar()}</div>
    <div class="filters">
      ${filters.map(([k, l]) => `<button class="chipf ${st.filter === k ? 'on' : ''}" data-filter="${k}">${l}</button>`).join('')}
      <input class="input" id="mq" placeholder="Ara: gemma, qwen…" value="${esc(st.query)}">
    </div>
    ${st.filter === 'uncensored' ? '<div class="notice"><b>Sansürsüz modeller</b> üreticinin güvenlik filtreleri kaldırılmış açık modellerdir; saldırgan ya da zararlı içerik üretebilirler. Kullanım sorumluluğu tamamen sana aittir; yasa dışı amaçlarla kullanma.</div>' : ''}
    <div class="models" id="models">${list.map(modelCard).join('') || '<p class="muted">Bu filtrede model yok.</p>'}</div>
    <p class="muted small">Modeller Hugging Face'ten indirilir. ${isAndroid ? 'Büyük dosyalar için Wi-Fi önerilir.' : ''} İndirme sürerken uygulamayı kapatırsan kaldığı yerden devam eder.</p>
  </div>`;
}

function modelCard(m) {
  const d = st.dl[m.id] || { state: 'none' };
  const v = verdict(m, st.sys, isAndroid);
  const active = st.settings.ai.mode === 'local' && st.settings.ai.localModel === m.id;
  const size = totalBytes(m);
  const mm = m.files.find((f) => f.kind === 'mmproj');
  const tags = [
    ...m.tags.filter((t) => t !== 'Sansürsüz').map((t) => `<span class="badge ${t === 'Önerilen' ? 'solid' : ''}">${esc(t)}</span>`),
    m.uncensored ? '<span class="badge solid">Sansürsüz</span>' : '',
    m.tr >= 3 ? '<span class="badge">Türkçe ★★★</span>' : m.tr === 2 ? '<span class="badge">Türkçe ★★</span>' : '',
  ].join('');
  let act = '';
  const pct = d.total ? Math.min(100, (d.received / d.total) * 100) : 0;
  const eta = d.speed > 0 && d.total ? Math.max(0, (d.total - d.received) / d.speed) : 0;
  const etaText = eta ? (eta > 3600 ? `${Math.floor(eta / 3600)} sa ${Math.round((eta % 3600) / 60)} dk` : eta > 60 ? `${Math.round(eta / 60)} dk` : `${Math.round(eta)} sn`) : '';
  if (d.state === 'downloading' || d.state === 'queued') {
    act = `<div class="prog grow"><div class="progress"><i style="width:${pct.toFixed(1)}%"></i></div>
      <div class="small"><span>${d.state === 'queued' ? 'Sırada…' : `${gb(d.received || 0, 2)} / ${gb(d.total || size, 2)} GB`}</span><span>${d.speed ? `${(d.speed / 1e6).toFixed(1)} MB/sn` : ''}${etaText ? ' · ' + etaText : ''}</span></div></div>
      <button class="btn sm ghost" data-dl="pause" data-id="${m.id}">Duraklat</button><button class="btn sm ghost" data-dl="cancel" data-id="${m.id}">İptal</button>`;
  } else if (d.state === 'paused') {
    act = `<div class="prog grow"><div class="progress"><i style="width:${pct.toFixed(1)}%"></i></div><div class="small"><span>Duraklatıldı · ${gb(d.received || 0, 2)} / ${gb(d.total || size, 2)} GB</span></div></div>
      <button class="btn sm" data-dl="resume" data-id="${m.id}">Devam et</button><button class="btn sm ghost" data-dl="cancel" data-id="${m.id}">İptal</button>`;
  } else if (d.state === 'done') {
    act = `${active ? '<span class="badge solid">Kullanılıyor</span>' : `<button class="btn sm" data-dl="use" data-id="${m.id}">Kullan</button>`}
      ${mm && mm.optional && !d.optionalDone ? `<button class="btn sm ghost" data-dl="vision" data-id="${m.id}" title="Ekran görüntüsünü anlaması için">Görme paketi (+${gb(mm.size, 2)} GB)</button>` : ''}
      <button class="btn sm ghost" data-dl="delete" data-id="${m.id}">Sil</button>`;
  } else {
    act = `<button class="btn sm" data-dl="download" data-id="${m.id}" ${v.level === 'no' ? 'title="Bu cihaz için önerilmez"' : ''}>İndir · ${gb(size, 2)} GB</button>`;
  }
  return `
  <div class="model ${active ? 'active' : ''} ${v.level === 'no' && d.state === 'none' ? 'dim' : ''}" data-card="${m.id}">
    <div class="t"><div class="grow"><h3>${esc(m.name)}</h3><small>${esc(m.maker)} · ${esc(m.quant)} · ${esc(m.license)}</small></div>
      <a href="#" class="small muted" data-url="${esc(m.page)}" title="Hugging Face sayfası">HF ↗</a></div>
    <div class="tags">${tags}${m.vision ? '<span class="badge">Görme</span>' : ''}</div>
    <p class="about">${esc(m.about)}</p>
    <div class="facts"><span>Boyut <b>${gb(size, 2)} GB</b>${mm?.optional ? ` (+${gb(mm.size, 2)} görme)` : ''}</span><span>Gereken RAM <b>${v.minRam} GB+</b></span></div>
    <div class="verdict"><span class="badge ${v.level === 'ok' ? 'solid' : v.level === 'slow' ? 'warn' : 'bad'}">${esc(v.label)}</span><span class="muted">${esc(v.detail)}</span></div>
    ${d.error && d.state !== 'downloading' ? `<div class="err">${esc(d.error)}</div>` : ''}
    <div class="act">${act}</div>
  </div>`;
}

function pageVoice() {
  const v = st.settings.voice;
  const edge = [
    ['edge:tr-TR-EmelNeural', 'Emel · Türkçe kadın (doğal)'],
    ['edge:tr-TR-AhmetNeural', 'Ahmet · Türkçe erkek (doğal)'],
    ['edge:en-US-EmmaMultilingualNeural', 'Emma · çok dilli kadın (doğal)'],
    ['edge:en-US-BrianMultilingualNeural', 'Brian · çok dilli erkek (doğal)'],
    ['system:', isAndroid ? 'Telefonun kendi sesi (çevrimdışı)' : 'Windows\'un kendi sesi (çevrimdışı)'],
  ];
  return `
  <div class="page">
    <header><h1>Ses</h1><p>“Hey Debater” uyandırma ifadesi cihazında, internetsiz algılanır. Ses kaydedilmez.</p></header>
    <div class="card pad0">
      ${setting('“Hey Debater” dinlemesi', 'Tartışırken “Hey Debater” (dıbeytır) de, bip sesinden sonra sorunu söyle.', sw('voice.wake'))}
      ${setting('Hassasiyet', 'Yanlışlıkla açılıyorsa düşür, duymuyorsa yükselt.', `<select class="input" style="width:150px" data-set="voice.sensitivity">${opt('low', 'Düşük', v.sensitivity)}${opt('normal', 'Normal', v.sensitivity)}${opt('high', 'Yüksek', v.sensitivity)}</select>`)}
      ${isAndroid ? '' : setting('Mikrofon', '', `<select class="input" style="width:240px" data-set="voice.micId" id="mics">${opt('', 'Varsayılan mikrofon', v.micId)}</select>`)}
      ${setting('Soru sorunca cevabı dinle', 'Debater “İster misin?” diye sorunca “evet/hayır” demen yeter; tekrar “Hey Debater” demene gerek kalmaz.', sw('voice.listenAfterQuestion'))}
      ${isAndroid ? setting('Konuşma tanıma', 'Sistem: telefonun tanıyıcısı (genelde Google, en doğru). Çevrimdışı: internetsiz Vosk.', `<select class="input" style="width:170px" data-set="voice.stt">${opt('auto', 'Otomatik', v.stt)}${opt('system', 'Sistem', v.stt)}${opt('offline', 'Çevrimdışı', v.stt)}</select>`) : ''}
    </div>
    <div class="card pad0">
      ${setting('Cevapları sesli oku', '', sw('voice.speak'))}
      ${setting('Okuma sesi', 'Doğal sesler internet ister; olmazsa cihazın sesi kullanılır.', `<select class="input" style="width:260px" data-set="voice.voiceId">${edge.map(([id, l]) => opt(id, l, v.voiceId)).join('')}</select>`)}
      ${setting('Okuma hızı', `${Number(v.rate).toFixed(2)}×`, `<input type="range" min="0.7" max="1.6" step="0.05" value="${v.rate}" data-set="voice.rate" style="width:180px;accent-color:var(--ink)">`)}
      <div class="setting"><div class="txt"><b>Sesi dene</b></div><button class="btn sm" data-act="test-voice">Dinle</button></div>
    </div>
  </div>`;
}

function pagePrefs() {
  const s = st.settings;
  const sec = (name, label, hint) => {
    const saved = st.secrets['search.' + name];
    return `<div class="setting"><div class="txt"><b>${label}</b><span>${hint}</span></div>
      ${saved ? `<span class="badge solid">${esc(saved)}</span><button class="btn sm ghost" data-del-secret="search.${name}">Sil</button>` : `<input class="input" style="width:200px" type="password" placeholder="API anahtarı" data-secret="search.${name}"><button class="btn sm" data-save-secret="search.${name}">Kaydet</button>`}</div>`;
  };
  return `
  <div class="page">
    <header><h1>Tercihler</h1><p>Debater'ın senin adına nasıl yazacağını ve nasıl davranacağını ayarla.</p></header>
    <div class="section-title">Yazım tarzı</div>
    <div class="card pad0">
      ${setting('Kişilik ve üslup', 'Debater\'ın seninle konuşma tarzı ve senin adına yazdığı cevapların tonu. Sokrates: iddia yerine karşı tarafı kendi çelişkisine götüren sorular sorar.', `<select class="input" style="width:220px" data-set="style.tone">${Object.entries(TONES).map(([k, t]) => opt(k, t.label, s.style.tone)).join('')}</select>`)}
      ${setting('Senin adın / kullanıcı adların', 'Ekranda hangi mesajların sana ait olduğunu anlamasına yardım eder (ör. @ahmet, Ahmet Y.).', `<input class="input" style="width:220px" data-set="style.myNames" value="${esc(s.style.myNames)}" placeholder="@kullaniciadi">`)}
      ${setting('Cevabı bir soruyla bitir', 'Karşı tarafı düşünmeye davet eder.', sw('style.endWithQuestion'))}
      ${setting('Uygunsa kaynak linki ekle', 'Kanıt bulunduysa ve karakter sınırı yetiyorsa bir doğrulanmış link eklenir.', sw('style.includeLinks'))}
      ${setting('X Premium hesabım var', 'X\'te 280 yerine 25.000 karakter sınırı kullanılır.', sw('style.xPremium'))}
      ${setting('Discord Nitro hesabım var', 'Discord\'da 2.000 yerine 4.000 karakter.', sw('style.discordNitro'))}
    </div>
    <div class="section-title">Davranış</div>
    <div class="card pad0">
      ${setting('Taslağı otomatik panoya kopyala', '', sw('behavior.autoCopy'))}
      ${setting('Cevaptan sonra tartışmayı takip et', 'Karşı taraf yeni bir şey yazınca haber verir.', sw('behavior.watchAfterReply'))}
      ${setting('Takip sıklığı', `${s.behavior.watchInterval} saniyede bir`, `<input type="range" min="2" max="10" step="1" value="${s.behavior.watchInterval}" data-set="behavior.watchInterval" style="width:160px;accent-color:var(--ink)">`)}
      ${isAndroid ? '' : setting('Paneli açma kısayolu', 'Ör. CommandOrControl+Shift+D', `<input class="input" style="width:240px" data-set="behavior.hotkey" value="${esc(s.behavior.hotkey)}">`)}
      ${setting('Görünüm', '', `<select class="input" style="width:150px" data-set="theme">${opt('light', 'Beyaz', s.theme)}${opt('dark', 'Siyah', s.theme)}${opt('system', 'Sistem', s.theme)}</select>`)}
    </div>
    <div class="section-title">Kanıt kaynakları</div>
    <div class="card pad0">
      ${setting('Wikipedia / Vikipedi', 'Ücretsiz, anahtar gerekmez.', sw('search.wikipedia'))}
      ${setting('OpenAlex (akademik yayınlar)', 'Ücretsiz; DOI bağlantılı bilimsel makaleler.', sw('search.openalex'))}
      ${sec('brave', 'Brave Search', 'İsteğe bağlı; ücretsiz katmanı var.')}
      ${sec('tavily', 'Tavily', 'İsteğe bağlı; ücretsiz katmanı var.')}
      ${sec('serper', 'Serper (Google sonuçları)', 'İsteğe bağlı.')}
      ${setting('SearXNG adresi', 'Kendi SearXNG sunucun varsa (JSON çıktısı açık olmalı).', `<input class="input" style="width:240px" data-set="search.searxng" value="${esc(s.search.searxng)}" placeholder="https://searx.ornek.com">`)}
    </div>
    <p class="muted small">Linkler yapay zekâya yazdırılmaz: yalnızca gerçek arama sonuçlarından gelir ve gösterilmeden önce açılıp açılmadıkları denetlenir.</p>
    <div class="card pad0">
      ${setting('Debater\'ın prompt\'u', 'Kişiliğini, cevap yazma ve değerlendirme kurallarını değiştir.', '<button class="btn sm ghost" data-go="prompt">Düzenle</button>')}
      ${setting('Yasal ve hakkında', 'KVKK, kullanım şartları, sürüm ve güncellemeler.', '<button class="btn sm ghost" data-go="legal">Aç</button>')}
    </div>
  </div>`;
}

const PROMPT_BOXES = [
  ['persona', 'Kişilik', 'Debater kim, nasıl düşünür, neyi asla yapmaz. Her görevde (kim haklı, cevap yazma, kanıt, takip) kullanılır.', 9],
  ['reply', 'Cevap yazma kuralları', 'Senin yerine yazılan mesajın kuralları. Platformun karakter sınırı, üslup ve kaynaklar ayrıca otomatik eklenir.', 9],
  ['analyze', '“Kim haklı?” değerlendirmesi', 'Sorduğunda kimin haklı olduğunu nasıl söyleyeceği. Cevap sesli okunduğu için kısa tutman önerilir.', 5],
  ['extra', 'Ek talimat', 'Her şeye eklenir. Ör. “Daha sert ve iddialı ol”, “Cevaplarda futbol benzetmeleri kullan”.', 4],
];

function pagePrompt() {
  const saved = st.settings.prompts || {};
  const box = ([key, title, desc, rows]) => `
    <div class="card stack" style="gap:8px" data-pbox="${key}">
      <div class="row"><b class="grow">${title}</b><span class="badge ${String(saved[key] || '').trim() ? 'solid' : ''}" data-pbadge>${String(saved[key] || '').trim() ? 'Değiştirildi' : 'Varsayılan'}</span></div>
      <p class="muted small" style="margin:0">${desc}</p>
      <textarea class="input prompt-box scroll-thin" rows="${rows}" data-prompt="${key}" spellcheck="false" ${key === 'extra' ? 'placeholder="Boş: ek talimat yok"' : ''}>${esc(promptOf(st.settings, key))}</textarea>
      <div class="row"><button class="btn sm" data-act="prompt-save" data-key="${key}">Kaydet</button><button class="btn sm ghost" data-act="prompt-reset" data-key="${key}">${key === 'extra' ? 'Temizle' : 'Varsayılana döndür'}</button></div>
    </div>`;
  return `
  <div class="page">
    <header><h1>Prompt</h1><p>Debater'ın nasıl düşünüp nasıl yazacağını buradan değiştirebilirsin. Değişiklik bir sonraki soruda geçerli olur; alanı boşaltırsan varsayılan kullanılır.</p></header>
    ${PROMPT_BOXES.map(box).join('')}
    <div class="notice">Ekrandaki yazılar, hangi uygulamada olduğun, karakter sınırı ve bulunan kaynaklar her istekte Debater tarafından otomatik eklenir; bunları buraya yazmana gerek yok.</div>
  </div>`;
}

/** Varsayılanla aynı metin boş kaydedilir: böylece varsayılan ileride iyileşirse kullanıcı da yararlanır. */
async function savePrompt(key, value) {
  const v = String(value || '').trim() === PROMPTS[key].trim() ? '' : String(value || '');
  await save({ prompts: { [key]: v } });
  const b = main.querySelector(`[data-pbox="${key}"] [data-pbadge]`);
  if (b) {
    b.textContent = v.trim() ? 'Değiştirildi' : 'Varsayılan';
    b.classList.toggle('solid', !!v.trim());
  }
}

function pageLegal() {
  const l = st.settings.legal;
  return `
  <div class="page">
    <header><h1>Yasal ve hakkında</h1><p>Onay tarihin: ${l.acceptedAt ? new Date(l.acceptedAt).toLocaleString('tr-TR') : '—'} · Metin sürümü ${VERSION} (${UPDATED})</p></header>
    <div class="card pad0">${DOCUMENTS.map((d) => `<div class="setting"><div class="txt"><b>${esc(d.title)}</b><span>${esc(d.summary)}</span></div><button class="btn sm ghost" data-doc="${d.id}">Oku</button></div>`).join('')}</div>
    <div class="card stack" style="gap:8px">
      <div class="row"><img src="img/avatar.png" style="width:44px;height:44px;border-radius:12px" alt=""><div class="grow"><b class="wordmark">Debater</b><div class="muted small">Sürüm ${esc(st.version)} · ${isAndroid ? 'Android' : 'Windows'}</div></div>
      <button class="btn sm ghost" data-act="update">Güncellemeleri denetle</button></div>
      <div class="row" style="flex-wrap:wrap;gap:6px"><a href="#" class="badge" data-url="${WEB}">debater-by-qai.vercel.app ↗</a><a href="#" class="badge" data-url="https://github.com/${REPO}">GitHub ↗</a></div>
      <p class="muted small" style="margin:0">Kullanılan açık kaynak bileşenler: llama.cpp (MIT), Vosk (Apache 2.0), ${isAndroid ? 'OkHttp (Apache 2.0)' : 'Electron (MIT)'}, Inter ve Montserrat yazı tipleri (OFL). Modeller kendi lisanslarıyla gelir.</p>
    </div>
    <div class="card stack" style="gap:10px">
      <b>Onayları geri çek</b>
      <p class="muted small" style="margin:0">Onayları geri çekersen Debater kapanır ve bir sonraki açılışta yasal metinler yeniden gösterilir. Ayarların ve modellerin silinmez.</p>
      <button class="btn ghost" data-act="revoke" style="align-self:flex-start">Onayları geri çek</button>
    </div>
  </div>`;
}

const RENDER = { home: pageHome, ai: pageAi, prompt: pagePrompt, models: pageModels, voice: pageVoice, prefs: pagePrefs, legal: pageLegal };

function renderNav() {
  const item = ([k, l]) => `<button class="nav ${st.page === k ? 'on' : ''}" data-go="${k}">${icon(k)}<span>${l}</span></button>`;
  $('#nav').innerHTML = PAGES.map(item).join('');
  // Telefonun alt çubuğuna 6 sekme sığar: Yasal, Tercihler sayfasının sonundan açılır.
  $('#tabbar').innerHTML = PAGES.filter(([k]) => k !== 'legal').map(([k, l]) => `<button class="${st.page === k || (k === 'prefs' && st.page === 'legal') ? 'on' : ''}" data-go="${k}">${icon(k)}<span>${l}</span></button>`).join('');
}

function render() {
  renderNav();
  const y = main.scrollTop;
  main.innerHTML = RENDER[st.page]();
  main.scrollTop = y;
  if (st.page === 'voice' && !isAndroid) fillMics();
}

function go(page) {
  st.page = page;
  main.scrollTop = 0;
  render();
}

async function fillMics() {
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default');
    const sel = $('#mics');
    if (!sel) return;
    for (const d of devs) sel.insertAdjacentHTML('beforeend', opt(d.deviceId, d.label || 'Mikrofon', st.settings.voice.micId));
  } catch {}
}

function updateCard(id) {
  const el = main.querySelector(`[data-card="${CSS.escape(id)}"]`);
  const m = st.models.find((x) => x.id === id);
  if (el && m) el.outerHTML = modelCard(m);
}

// ------------------------------------------------------------------ olaylar

document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-go],[data-act],[data-url],[data-dl],[data-filter],[data-doc],[data-mode],[data-perm],[data-save-secret],[data-del-secret]');
  if (!t) return;
  if (t.dataset.url) {
    e.preventDefault();
    return bridge.invoke('shell.open', { url: t.dataset.url });
  }
  if (t.dataset.go) return go(t.dataset.go);
  if (t.dataset.filter) {
    st.filter = t.dataset.filter;
    return render();
  }
  if (t.dataset.doc) return openDoc(t.dataset.doc);
  if (t.dataset.perm) return bridge.invoke('perm.request', { name: t.dataset.perm }).catch((err) => toast(err.message));
  if (t.dataset.mode) {
    await save({ ai: { mode: t.dataset.mode } });
    return render();
  }
  if (t.dataset.saveSecret) {
    const name = t.dataset.saveSecret;
    const input = main.querySelector(`[data-secret="${name}"]`);
    if (!input?.value.trim()) return toast('Önce anahtarı yapıştır.');
    st.secrets = await bridge.invoke('secrets.set', { name, value: input.value.trim() });
    toast('Anahtar şifrelenerek kaydedildi.');
    return render();
  }
  if (t.dataset.delSecret) {
    st.secrets = await bridge.invoke('secrets.set', { name: t.dataset.delSecret, value: '' });
    return render();
  }
  if (t.dataset.dl) return downloadAction(t.dataset.dl, t.dataset.id);
  switch (t.dataset.act) {
    case 'open-overlay':
      return bridge.invoke('overlay.show', { focus: true, open: true });
    case 'save-key': {
      const v = $('#key').value.trim();
      if (!v) return toast('Önce anahtarı yapıştır.');
      st.secrets = await bridge.invoke('secrets.set', { name: 'ai.' + st.settings.ai.provider, value: v });
      toast('API anahtarı şifrelenerek kaydedildi.');
      return render();
    }
    case 'del-key':
      st.secrets = await bridge.invoke('secrets.set', { name: 'ai.' + st.settings.ai.provider, value: '' });
      return render();
    case 'fetch-models':
      try {
        t.disabled = true;
        st.providerModels = await listModels(st.settings.ai.provider, st.settings.ai.baseUrl);
        toast(`${st.providerModels.length} model bulundu; Model kutusuna yazmaya başla.`);
        render();
      } catch (err) {
        toast(err.message, 5000);
      } finally {
        t.disabled = false;
      }
      return;
    case 'test':
      return testConnection(t);
    case 'llama-stop':
      await bridge.invoke('llama.stop').catch(() => {});
      st.llama = {};
      return render();
    case 'test-voice':
      return bridge.invoke('tts.test', { text: 'Merhaba, ben Debater. Tartışmalarında yanındayım.' }).catch((err) => toast(err.message));
    case 'prompt-save': {
      const k = t.dataset.key;
      await savePrompt(k, main.querySelector(`[data-prompt="${k}"]`)?.value);
      return toast('Prompt kaydedildi. Bir sonraki soruda kullanılacak.');
    }
    case 'prompt-reset': {
      const k = t.dataset.key;
      await savePrompt(k, '');
      const ta = main.querySelector(`[data-prompt="${k}"]`);
      if (ta) ta.value = PROMPTS[k];
      return toast(k === 'extra' ? 'Ek talimat temizlendi.' : 'Varsayılana döndürüldü.');
    }
    case 'update':
      return checkUpdate(true);
    case 'revoke':
      if (!confirm('Onayları geri çekmek istediğine emin misin? Debater kapanacak.')) return;
      await save({ legal: { version: 0, acceptedAt: null, cloudConsent: false }, onboarded: false });
      return bridge.invoke('app.quit').catch(() => location.reload());
  }
});

document.addEventListener('change', async (e) => {
  // Prompt alanları başka yere dokununca da kaydedilir (sayfa yeniden çizilmez, yazarken imleç kaybolmasın).
  const pr = e.target.closest('[data-prompt]');
  if (pr) return savePrompt(pr.dataset.prompt, pr.value);
  const el = e.target.closest('[data-set]');
  if (!el) return;
  const path = el.dataset.set;
  let v = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
  const patch = pathPatch(path, v);
  if (path === 'ai.provider') Object.assign(patch.ai, { model: '', baseUrl: '', sendImage: null }), (st.providerModels = []);
  if (path === 'ai.localModel' && v) patch.ai.mode = 'local';
  await save(patch);
  if (['ai.provider', 'voice.rate', 'behavior.watchInterval', 'ai.localModel', 'voice.wake', 'theme'].includes(path) || path.startsWith('style.x')) render();
});

main.addEventListener('input', (e) => {
  if (e.target.id === 'mq') {
    st.query = e.target.value;
    const pos = e.target.selectionStart;
    render();
    const q = $('#mq');
    q.focus();
    q.setSelectionRange(pos, pos);
  }
});

async function downloadAction(act, id) {
  try {
    if (act === 'use') {
      await save({ ai: { mode: 'local', localModel: id } });
      toast('Debater artık bu modeli kullanacak.');
      return render();
    }
    if (act === 'delete') {
      if (!confirm('Model dosyası silinsin mi?')) return;
      await bridge.invoke('models.delete', { id });
      if (st.settings.ai.localModel === id) await save({ ai: { localModel: '' } });
    } else if (act === 'download') {
      const m = st.models.find((x) => x.id === id);
      const v = verdict(m, st.sys, isAndroid);
      if (v.level === 'no' && !confirm(`${v.label}: ${v.detail}\nYine de indirmek istiyor musun?`)) return;
      if (m.uncensored && !confirm('Bu model sansürsüzdür: güvenlik filtreleri kaldırılmıştır ve zararlı içerik üretebilir. Sorumluluğun tamamen sende olduğunu kabul ediyor musun?')) return;
      await bridge.invoke('models.download', { id });
    } else if (act === 'vision') {
      await bridge.invoke('models.downloadOptional', { id });
    } else {
      await bridge.invoke('models.' + act, { id });
    }
    st.dl = (await bridge.invoke('models.state')) || {};
    updateCard(id);
  } catch (err) {
    toast(err.message || String(err), 5000);
  }
}

async function testConnection(btn) {
  const out = $('#test-out') || $('#llama-status');
  btn.disabled = true;
  const t0 = performance.now();
  try {
    if (st.settings.ai.mode === 'api' && !st.settings.legal.cloudConsent) throw new Error('Önce bulut kullanımı için açık rıza kutusunu işaretle.');
    if (out) out.textContent = 'Bağlanıyor…';
    const conn = await connection(st.settings, (s) => out && (out.textContent = s));
    const text = await chat(conn, { system: 'Kısa cevap ver.', messages: [{ role: 'user', content: 'Yalnızca "Hazırım" yaz.' }], maxTokens: 20, temperature: 0 });
    const sec = ((performance.now() - t0) / 1000).toFixed(1);
    if (out) out.textContent = `Çalışıyor: “${text.slice(0, 40)}” (${sec} sn)`;
    toast('Bağlantı çalışıyor.');
  } catch (err) {
    if (out) out.textContent = '';
    toast(err.message, 6000);
  } finally {
    btn.disabled = false;
  }
}

async function checkUpdate(manual) {
  try {
    const r = await bridge.invoke('http.request', { url: `https://api.github.com/repos/${REPO}/releases/latest`, headers: { accept: 'application/vnd.github+json' }, timeoutMs: 10000 });
    const tag = JSON.parse(r.text).tag_name?.replace(/^v/, '');
    if (!tag) throw new Error('Sürüm bilgisi alınamadı.');
    const newer = tag.localeCompare(st.version, undefined, { numeric: true }) > 0;
    if (newer) {
      if (confirm(`Yeni sürüm var: ${tag}. İndirme sayfası açılsın mı?`)) bridge.invoke('shell.open', { url: WEB });
    } else if (manual) toast('Debater güncel.');
  } catch (err) {
    if (manual) toast('Güncelleme denetlenemedi: ' + err.message, 5000);
  }
}

function openDoc(id) {
  const d = DOCUMENTS.find((x) => x.id === id);
  const m = $('#modal');
  m.innerHTML = `<div class="box"><header><b class="grow">${esc(d.title)}</b><button class="btn sm ghost" data-close>Kapat</button></header><div class="doc">${docHtml(d)}</div></div>`;
  m.hidden = false;
  m.onclick = (e) => {
    if (e.target === m || e.target.closest('[data-close]')) m.hidden = true;
  };
}

// ------------------------------------------------------------------ karşılama ve yasal onay

function onboarding() {
  const box = $('#onb');
  box.hidden = false;
  const steps = ['welcome', ...DOCUMENTS.map((d) => d.id), 'age', ...(isAndroid ? ['perms'] : []), 'ai'];
  let i = 0;
  const accepted = {};
  let aiChoice = 'api';

  function dots() {
    return `<div class="dots">${steps.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>`;
  }

  function draw() {
    const step = steps[i];
    if (step === 'welcome') {
      box.innerHTML = `<div class="box"><div class="welcome">
        <img class="logo only-light" src="img/logo-black.png" alt="Debater"><img class="logo only-dark" src="img/logo-white.png" alt="Debater">
        <h1>Tartışmalarında yanında.</h1>
        <p>Debater internetteki yazışmalarını senin isteğinle okur, kimin haklı olduğunu söyler, istersen senin yerine saygılı ve kanıta dayalı bir cevap yazıp panoya kopyalar.</p>
        <button class="btn" data-n>Başlayalım</button></div>${dots()}</div>`;
    } else if (DOCUMENTS.some((d) => d.id === step)) {
      const d = DOCUMENTS.find((x) => x.id === step);
      box.innerHTML = `<div class="box">
        <div><h2 style="font-size:22px">${esc(d.title)}</h2><p class="muted" style="margin:4px 0 0">${esc(d.summary)}. Onay kutusu metnin sonuna gelince açılır.</p></div>
        <div class="docbox doc scroll-thin" id="doc">${docHtml(d)}</div>
        <label class="check"><input type="checkbox" id="ok" ${accepted[d.id] ? 'checked' : 'disabled'}><span>${esc(d.consent)}</span></label>
        <div class="nav-row"><button class="btn ghost" data-b>Geri</button>${dots()}<button class="btn" data-n ${accepted[d.id] ? '' : 'disabled'}>Devam</button></div></div>`;
      const doc = $('#doc');
      const ok = $('#ok');
      const check = () => {
        if (doc.scrollTop + doc.clientHeight >= doc.scrollHeight - 24) ok.disabled = false;
      };
      doc.addEventListener('scroll', check);
      setTimeout(check, 50);
      ok.addEventListener('change', () => {
        accepted[d.id] = ok.checked;
        $('[data-n]', box).disabled = !ok.checked;
      });
    } else if (step === 'age') {
      box.innerHTML = `<div class="box">
        <div><h2 style="font-size:22px">Son bir onay</h2><p class="muted" style="margin:4px 0 0">Debater bir öneri aracıdır; hiçbir mesajı kendisi göndermez.</p></div>
        <div class="card stack">
          <label class="check"><input type="checkbox" id="age"><span>${esc(AGE_CONSENT)}</span></label>
          <label class="check"><input type="checkbox" id="resp"><span>Gönderdiğim mesajların sorumluluğunun tamamen bana ait olduğunu, Debater'ı hakaret, taciz, nefret söylemi, dezenformasyon ya da başka yasa dışı amaçlarla kullanmayacağımı kabul ediyorum.</span></label>
        </div>
        <div class="nav-row"><button class="btn ghost" data-b>Geri</button>${dots()}<button class="btn" data-n disabled>Kabul ediyorum</button></div></div>`;
      const upd = () => ($('[data-n]', box).disabled = !($('#age').checked && $('#resp').checked));
      $('#age').addEventListener('change', upd);
      $('#resp').addEventListener('change', upd);
    } else if (step === 'perms') {
      box.innerHTML = `<div class="box">
        <div><h2 style="font-size:22px">İzinler</h2><p class="muted" style="margin:4px 0 0">Debater'ın başka uygulamalardaki tartışmayı okuyabilmesi ve “Hey Debater”i duyabilmesi için. İstediğin zaman kapatabilirsin.</p></div>
        <div class="card pad0" id="perm-rows">${permRows()}</div>
        <p class="muted small">Erişilebilirlik ayarında “Yüklü uygulamalar” altında <b>Debater</b>'ı bulup aç. Android “kısıtlanmış ayar” derse: Ayarlar › Uygulamalar › Debater › sağ üstteki ⋮ › “Kısıtlanmış ayarlara izin ver”.</p>
        <div class="nav-row"><button class="btn ghost" data-b>Geri</button>${dots()}<button class="btn" data-n>Devam</button></div></div>`;
    } else if (step === 'ai') {
      box.innerHTML = `<div class="box">
        <div><h2 style="font-size:22px">Yapay zekâyı seç</h2><p class="muted" style="margin:4px 0 0">Sonra Ayarlar'dan değiştirebilirsin.</p></div>
        <button class="choice ${aiChoice === 'api' ? 'on' : ''}" data-choice="api"><span class="ic">${icon('cloud')}</span><span><b>İnternetteki yapay zekâ (API)</b><span>En hızlı ve en akıllı seçenek. OpenAI, Claude, Gemini, Groq, OpenRouter… Kendi API anahtarını girersin; Gemini ve Groq'un ücretsiz katmanı var.</span></span></button>
        <button class="choice ${aiChoice === 'local' ? 'on' : ''}" data-choice="local"><span class="ic">${icon('chip')}</span><span><b>Cihazda çalışan model</b><span>Ücretsiz ve internetsiz; hiçbir şey cihazından çıkmaz. ${isAndroid ? 'Gemma 4 E2B gibi telefon modellerini' : '12B\'ye kadar onlarca modeli'} indirirsin. Daha yavaştır.</span></span></button>
        <div class="nav-row"><button class="btn ghost" data-b>Geri</button>${dots()}<button class="btn" data-n>Bitir</button></div></div>`;
    }
  }

  box.onclick = async (e) => {
    const c = e.target.closest('[data-choice]');
    if (c) {
      aiChoice = c.dataset.choice;
      return draw();
    }
    if (e.target.closest('[data-perm]')) {
      await bridge.invoke('perm.request', { name: e.target.closest('[data-perm]').dataset.perm }).catch((err) => toast(err.message));
      return;
    }
    if (e.target.closest('[data-b]')) {
      i = Math.max(0, i - 1);
      return draw();
    }
    if (e.target.closest('[data-n]')) {
      if (i < steps.length - 1) {
        i++;
        return draw();
      }
      await save({ legal: { version: VERSION, acceptedAt: new Date().toISOString() }, onboarded: true, ai: { mode: aiChoice } });
      box.hidden = true;
      go(aiChoice === 'local' ? 'models' : 'ai');
      toast('Hoş geldin! “Hey Debater” demeyi dene.');
    }
  };
  draw();
}

// ------------------------------------------------------------------ başlangıç

bridge.on('models:progress', (p) => {
  if (!p?.id) return;
  if (p.state === 'none') delete st.dl[p.id];
  else st.dl[p.id] = { ...(st.dl[p.id] || {}), ...p };
  if (st.page === 'models' || st.page === 'ai') updateCard(p.id);
  if (p.state === 'done' && p.justFinished) toast(`${st.models.find((m) => m.id === p.id)?.name || 'Model'} indirildi.`);
});
bridge.on('llama:status', (l) => {
  st.llama = l || {};
  const el = $('#llama-status');
  if (el) el.textContent = llamaText().replace(/<[^>]+>/g, '');
});
bridge.on('settings:changed', (s) => {
  st.settings = withDefaults(s);
  applyTheme();
});
bridge.on('main:navigate', (page) => RENDER[page] && go(page));
bridge.on('app:systemTheme', (m) => {
  systemDark = !!m?.dark;
  applyTheme();
});

async function refreshPerms() {
  if (!isAndroid) return;
  st.perms = (await bridge.invoke('perm.status').catch(() => ({}))) || {};
  const rows = $('#perm-rows');
  if (rows) rows.innerHTML = permRows();
  else if (st.page === 'home') render();
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refreshPerms());
bridge.on('app:resume', () => refreshPerms());

(async () => {
  const [settings, secrets, sys, models, dl, ver] = await Promise.all([
    bridge.invoke('settings.get').catch(() => ({})),
    bridge.invoke('secrets.status').catch(() => ({})),
    bridge.invoke('sys.info').catch(() => ({})),
    loadCatalog().catch(() => []),
    bridge.invoke('models.state').catch(() => ({})),
    bridge.invoke('app.version').catch(() => ({})),
  ]);
  st.settings = withDefaults(settings);
  st.secrets = secrets || {};
  st.sys = sys || {};
  st.models = models;
  st.dl = dl || {};
  st.version = ver?.version || st.version;
  $('#ver').textContent = `Sürüm ${st.version}`;
  st.llama = (await bridge.invoke('llama.status').catch(() => ({}))) || {};
  const sysTheme = await bridge.invoke('app.systemTheme').catch(() => null);
  if (typeof sysTheme?.dark === 'boolean') systemDark = sysTheme.dark;
  applyTheme();
  await refreshPerms();
  const hash = location.hash.slice(1);
  if (RENDER[hash]) st.page = hash;
  render();
  if (st.settings.legal.version < VERSION) onboarding();
  else setTimeout(() => checkUpdate(false), 4000);
  window.__app = { st, go, render };
})();
