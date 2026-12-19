// Hangi uygulamada/sitede tartışıldığını bulur ve cevabın karakter sınırını belirler.
// limit: platformun izin verdiği en fazla karakter; target: doğal görünen hedef uzunluk.
// Eşleşme sırası: Android paket adı > adres çubuğundaki alan adı > pencere başlığı > işlem adı > ekran metni.

export const PLATFORMS = [
  { id: 'x', name: 'X (Twitter)', limit: 280, target: 260, premiumLimit: 25000, domains: ['x.com', 'twitter.com'], packages: ['com.twitter.android'], titles: [/ \/ X$/, /X'te\b/, /\bon X:/, /\bTwitter\b/], processes: [] },
  { id: 'threads', name: 'Threads', limit: 500, target: 400, domains: ['threads.net', 'threads.com'], packages: ['com.instagram.barcelona'], titles: [/\bThreads\b/] },
  { id: 'bluesky', name: 'Bluesky', limit: 300, target: 280, domains: ['bsky.app'], packages: ['xyz.blueskyweb.app'], titles: [/\bBluesky\b/] },
  { id: 'mastodon', name: 'Mastodon', limit: 500, target: 450, domains: ['mastodon.social', 'mastodon.online'], packages: ['org.joinmastodon.android'], titles: [/\bMastodon\b/] },
  { id: 'instagram', name: 'Instagram', limit: 2200, target: 400, dmLimit: 1000, domains: ['instagram.com'], packages: ['com.instagram.android'], titles: [/\bInstagram\b/] },
  { id: 'facebook', name: 'Facebook', limit: 8000, target: 600, domains: ['facebook.com', 'fb.com'], packages: ['com.facebook.katana', 'com.facebook.lite'], titles: [/\bFacebook\b/] },
  { id: 'messenger', name: 'Messenger', limit: 2000, target: 400, domains: ['messenger.com'], packages: ['com.facebook.orca', 'com.facebook.mlite'], titles: [/\bMessenger\b/] },
  { id: 'whatsapp', name: 'WhatsApp', limit: 65536, target: 500, domains: ['web.whatsapp.com'], packages: ['com.whatsapp', 'com.whatsapp.w4b'], titles: [/\bWhatsApp\b/], processes: ['whatsapp.exe', 'whatsapp.root.exe'] },
  { id: 'telegram', name: 'Telegram', limit: 4096, target: 500, domains: ['web.telegram.org', 't.me'], packages: ['org.telegram.messenger', 'org.telegram.messenger.web', 'org.thunderdog.challegram', 'org.telegram.plus'], titles: [/\bTelegram\b/], processes: ['telegram.exe'] },
  { id: 'discord', name: 'Discord', limit: 2000, target: 500, nitroLimit: 4000, domains: ['discord.com'], packages: ['com.discord'], titles: [/\bDiscord\b/], processes: ['discord.exe', 'discordptb.exe', 'discordcanary.exe'] },
  { id: 'reddit', name: 'Reddit', limit: 10000, target: 800, domains: ['reddit.com'], packages: ['com.reddit.frontpage'], titles: [/\bReddit\b/, /\br\/\w+/] },
  { id: 'youtube', name: 'YouTube', limit: 10000, target: 500, domains: ['youtube.com', 'youtu.be'], packages: ['com.google.android.youtube'], titles: [/ - YouTube$/, /\bYouTube\b/] },
  { id: 'tiktok', name: 'TikTok', limit: 150, target: 140, domains: ['tiktok.com'], packages: ['com.zhiliaoapp.musically', 'com.ss.android.ugc.trill'], titles: [/\bTikTok\b/] },
  { id: 'linkedin', name: 'LinkedIn', limit: 1250, target: 600, domains: ['linkedin.com'], packages: ['com.linkedin.android'], titles: [/\bLinkedIn\b/] },
  { id: 'twitch', name: 'Twitch sohbeti', limit: 500, target: 200, domains: ['twitch.tv'], packages: ['tv.twitch.android.app'], titles: [/\bTwitch\b/] },
  { id: 'eksi', name: 'Ekşi Sözlük', limit: 5000, target: 900, domains: ['eksisozluk.com', 'eksisozluk1923.com'], packages: ['com.eksisozluk.android', 'com.ekssozluk.mobile'], titles: [/ekşi sözlük/i, /eksi sozluk/i] },
  { id: 'signal', name: 'Signal', limit: 2000, target: 400, domains: [], packages: ['org.thoughtcrime.securesms'], titles: [/\bSignal\b/], processes: ['signal.exe'] },
  { id: 'sms', name: 'SMS', limit: 640, target: 300, domains: [], packages: ['com.google.android.apps.messaging', 'com.samsung.android.messaging'], titles: [] },
];

export const GENERIC = { id: 'generic', name: 'Bu uygulama', limit: 1000, target: 450, domains: [], packages: [], titles: [] };

const BROWSERS = /^(chrome|msedge|firefox|opera|brave|vivaldi|yandex|arc|librewolf|waterfox)\.exe$/i;
const BROWSER_PACKAGES = /chrome|firefox|brave|opera|sbrowser|emmx|browser|vivaldi|duckduckgo/i;

function hostOf(url) {
  try {
    return new URL(/^https?:\/\//.test(url) ? url : 'https://' + url).hostname.replace(/^www\.|^m\.|^mobile\./, '');
  } catch {
    return '';
  }
}

function byDomain(host) {
  if (!host) return null;
  return PLATFORMS.find((p) => p.domains.some((d) => host === d || host.endsWith('.' + d))) || null;
}

/** Ekran metninde geçen alan adları (adres çubuğu OCR ile okunduğunda). */
function domainsIn(text) {
  const out = [];
  const re = /\b((?:[a-z0-9-]+\.)+(?:com|net|org|app|tv|be|me|social|online))(?:\/[^\s]*)?/gi;
  let m;
  while ((m = re.exec(text || '')) && out.length < 20) out.push(m[1].toLowerCase());
  return out;
}

/**
 * app: { process, title, package, url, text }. Ayarlar: { xPremium, discordNitro }.
 * Dönüş: { ...platform, limit, browser, label }
 */
export function detectPlatform(app = {}, prefs = {}) {
  let p = null;
  const pkg = (app.package || '').toLowerCase();
  const proc = (app.process || '').toLowerCase();
  if (pkg) p = PLATFORMS.find((x) => x.packages?.includes(pkg)) || null;
  if (!p && app.url) p = byDomain(hostOf(app.url));
  if (!p && app.title) p = PLATFORMS.find((x) => x.titles?.some((re) => re.test(app.title))) || null;
  if (!p && proc) p = PLATFORMS.find((x) => x.processes?.includes(proc)) || null;
  if (!p && (BROWSERS.test(proc) || BROWSER_PACKAGES.test(pkg) || !proc)) {
    for (const d of domainsIn(app.text?.slice(0, 600))) {
      p = byDomain(d);
      if (p) break;
    }
  }
  const base = p || GENERIC;
  let limit = base.limit;
  if (base.id === 'x' && prefs.xPremium) limit = base.premiumLimit;
  if (base.id === 'discord' && prefs.discordNitro) limit = base.nitroLimit;
  const target = Math.min(limit, base.id === 'x' && prefs.xPremium ? 600 : base.target);
  const appName = app.title ? app.title.replace(/\s+[-–—|]\s+(Google Chrome|Microsoft​? Edge|Mozilla Firefox|Opera|Brave)$/i, '').trim() : '';
  return { id: base.id, name: base.name, limit, target, known: !!p, appName, label: p ? `${base.name} · ${limit.toLocaleString('tr-TR')}` : 'Genel · ' + limit };
}

/** Karakter sayımı: X bağlantıları 23 karakter sayar. */
export function countChars(text, platformId) {
  if (platformId === 'x') return [...text.replace(/https?:\/\/\S+/g, 'x'.repeat(23))].length;
  return [...text].length;
}
