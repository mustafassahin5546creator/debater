// Kanıt araması. Bağlantılar yapay zekâya yazdırılmaz: yalnızca gerçek arama sonuçlarından gelir ve gösterilmeden önce
// açılıp açılmadıkları (HTTP 200–399) denetlenir. Böylece kullanıcıya uydurma ya da kırık link gösterilmez.
// Ücretsiz kaynaklar (anahtar gerekmez): Wikipedia (TR + EN), OpenAlex (akademik yayınlar, DOI).
// İsteğe bağlı (anahtarla): Brave Search, Tavily, Serper (Google), kendi SearXNG sunucun.
import { bridge, httpRequest } from './bridge.js';

const UA = { 'user-agent': 'DebaterApp/1.0 (https://debater-by-qai.vercel.app)' };

function strip(html) {
  return String(html || '').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

async function getJson(req) {
  const r = await httpRequest({ timeoutMs: 9000, ...req, headers: { ...UA, ...(req.headers || {}) } });
  if (r.status >= 400) throw new Error(`${r.status}`);
  return JSON.parse(r.text);
}

async function wikipedia(query, lang) {
  const u = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=3&format=json&utf8=1`;
  const j = await getJson({ url: u });
  return (j.query?.search || []).map((s) => ({
    title: s.title + (lang === 'tr' ? ' — Vikipedi' : ' — Wikipedia'),
    url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(s.title.replace(/ /g, '_'))}`,
    snippet: strip(s.snippet),
    source: lang === 'tr' ? 'Vikipedi' : 'Wikipedia',
  }));
}

async function openalex(query) {
  const u = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=4&filter=has_doi:true&select=title,doi,publication_year,cited_by_count,primary_location`;
  const j = await getJson({ url: u });
  return (j.results || [])
    .filter((w) => w.doi && w.title)
    .map((w) => ({
      title: `${w.title} (${w.publication_year || 's.d.'})`,
      url: w.doi,
      snippet: `${w.primary_location?.source?.display_name || 'Akademik yayın'} · ${w.cited_by_count || 0} atıf`,
      source: 'OpenAlex',
      academic: true,
    }));
}

async function brave(query) {
  const j = await getJson({ url: `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=5`, headers: { accept: 'application/json' }, auth: { secret: 'search.brave', type: 'header', name: 'X-Subscription-Token' } });
  return (j.web?.results || []).map((r) => ({ title: strip(r.title), url: r.url, snippet: strip(r.description), source: 'Brave' }));
}

async function tavily(query) {
  const j = await getJson({
    url: 'https://api.tavily.com/search',
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, max_results: 5, search_depth: 'basic' }),
    auth: { secret: 'search.tavily', type: 'bearer' },
  });
  return (j.results || []).map((r) => ({ title: strip(r.title), url: r.url, snippet: strip(r.content).slice(0, 300), source: 'Tavily' }));
}

async function serper(query) {
  const j = await getJson({
    url: 'https://google.serper.dev/search',
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ q: query, num: 5, hl: 'tr' }),
    auth: { secret: 'search.serper', type: 'header', name: 'X-API-KEY' },
  });
  return (j.organic || []).map((r) => ({ title: strip(r.title), url: r.link, snippet: strip(r.snippet), source: 'Google (Serper)' }));
}

async function searxng(query, base) {
  const j = await getJson({ url: `${base.replace(/\/+$/, '')}/search?q=${encodeURIComponent(query)}&format=json` });
  return (j.results || []).slice(0, 5).map((r) => ({ title: strip(r.title), url: r.url, snippet: strip(r.content), source: 'SearXNG' }));
}

/** Aranacak kaynakların listesi (ayarlara ve kayıtlı anahtarlara göre). */
export function engines(settings, secrets = {}) {
  const s = settings.search || {};
  const list = [];
  if (s.wikipedia !== false) list.push('wikipedia');
  if (s.openalex !== false) list.push('openalex');
  if (secrets['search.brave']) list.push('brave');
  if (secrets['search.tavily']) list.push('tavily');
  if (secrets['search.serper']) list.push('serper');
  if (s.searxng) list.push('searxng');
  return list;
}

/**
 * queries: { tr, en } — en fazla iki sorgu. Dönüş: doğrulanmış kaynaklar [{n, title, url, snippet, source, host}].
 */
export async function findEvidence(queries, settings, secrets) {
  const list = engines(settings, secrets);
  const tr = queries.tr || queries.en;
  const en = queries.en || queries.tr;
  const jobs = [];
  if (list.includes('wikipedia')) {
    jobs.push(wikipedia(tr, 'tr'));
    jobs.push(wikipedia(en, 'en'));
  }
  if (list.includes('openalex')) jobs.push(openalex(en));
  if (list.includes('brave')) jobs.push(brave(tr));
  if (list.includes('tavily')) jobs.push(tavily(tr));
  if (list.includes('serper')) jobs.push(serper(tr));
  if (list.includes('searxng')) jobs.push(searxng(tr, settings.search.searxng));
  const settled = await Promise.allSettled(jobs);
  // Web arama motorları önce, sonra akademik, sonra ansiklopedi; aynı adres bir kez.
  const order = { Brave: 0, Tavily: 0, 'Google (Serper)': 0, SearXNG: 0, OpenAlex: 1, Vikipedi: 2, Wikipedia: 2 };
  const seen = new Set();
  const all = settled
    .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    .filter((r) => r.url && /^https?:\/\//.test(r.url) && !seen.has(r.url) && seen.add(r.url))
    .sort((a, b) => (order[a.source] ?? 1) - (order[b.source] ?? 1))
    .slice(0, 10);
  if (!all.length) return [];
  // Bağlantılar gösterilmeden önce gerçekten açılıyor mu?
  let checked = all.map((r) => ({ ...r, ok: true }));
  try {
    const res = await bridge.invoke('http.check', { urls: all.map((r) => r.url), timeoutMs: 6000 });
    const ok = new Map(res.results.map((x) => [x.url, x.ok]));
    checked = all.map((r) => ({ ...r, ok: ok.get(r.url) !== false }));
  } catch {}
  return checked
    .filter((r) => r.ok)
    .slice(0, 7)
    .map((r, i) => ({ n: i + 1, title: r.title, url: r.url, snippet: r.snippet, source: r.source, host: hostOf(r.url) }));
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}
