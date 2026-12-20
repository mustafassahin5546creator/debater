// Debater'ın beyni: ekranı okur, tartışmayı değerlendirir, kullanıcının yerine cevap taslağı yazar, kanıt arar ve
// takip modunda yeni mesajları fark eder. Windows ve Android'de aynı kod çalışır; platform farkları bridge.js'de.
import { bridge } from './bridge.js';
import { withDefaults, toneOf, promptOf } from './defaults.js';
import { detectPlatform, countChars } from './platforms.js';
import { connection, chatSmart, parseJson } from './llm.js';
import { findEvidence } from './search.js';

/** Kişilik (Prompt sayfasından değiştirilebilir) + Tercihler'de seçilen kişilik + kullanıcının her şeye eklenen ek talimatı. */
function persona(settings) {
  const extra = promptOf(settings, 'extra');
  const tone = toneOf(settings);
  return `${promptOf(settings, 'persona')}\n\nSEÇİLEN KİŞİLİK — ${tone.label} (hem kullanıcıyla konuşurken hem onun adına yazarken her zaman buna uy):\n${tone.desc}` + (extra ? `\n\nKULLANICININ EK TALİMATI (her zaman uy):\n${extra}` : '');
}

// Karşı tarafa "anlamadım, açıklar mısın" diyen kaçamak taslaklar: görülürse taslak bir kez yeniden yazılır.
const DEFLECT_RE = /anlamakta (güçlük|zorlan)|anla(yama|ma)dım|tam olarak anla|ne demek iste(diğini|din)|açıklar mısın|açıklayabilir misin|açıklayabilirsen|detaylandır|netleştir|biraz daha (açık|detay)|i (don'?t|do not) understand|could you (clarify|elaborate)|can you (clarify|elaborate)/i;

const SPOKEN = 'Cevabın sesli okunacak: kısa cümleler kur; madde işareti, başlık, emoji ve markdown kullanma.';

function screenHelp(settings) {
  const me = settings.style.myNames.trim();
  return `EKRAN METNİ: Satır başındaki [SOL] / [SAĞ] / [ORTA] etiketleri satırın ekrandaki yatay konumudur. Sohbet uygulamalarında (WhatsApp, Telegram, Instagram DM, Messenger, Discord DM) [SAĞ] balonlar genellikle kullanıcının KENDİ mesajları, [SOL] balonlar karşı tarafındır. Yorum ve gönderi dizilerinde (X, YouTube, Reddit, Ekşi Sözlük) kimin yazdığını kullanıcı adlarından çıkar.${me ? ` Kullanıcının kendi adı / kullanıcı adları: ${me}.` : ''} Menü, buton ve reklam yazılarını yok say.`;
}

const OFFER_RE = /(yazmamı|vermemi|konuşmamı) ister misin|yazayım mı|konuşayım mı|cevap vereyim mi|shall i (reply|write)|want me to (reply|write)/i;

// ------------------------------------------------------------------ niyet

// Kelime sonu için \b yerine (?!\p{L}): \b yalnızca ASCII harfleri tanır, "konuş", "vazgeç", "hı" gibi kelimelerde ters çalışır.
const INTENTS = [
  ['stop', /^(kapat|sus|dur|durdur|iptal|vazgeç|stop|cancel|tamam bu kadar)(?!\p{L})/u],
  ['watchOff', /takib[ie]? (bırak|kapat|durdur|kes)|izlemeyi (bırak|kapat|durdur)|stop watching/],
  ['watchOn', /takip et|takibe al|izlemeye (başla|al)|izle(?!\p{L})|gözünü (dört|ayırma)|watch (it|this|the)/u],
  ['yes', /^(evet|olur|tamam|yaz|yap|gönder|aynen|tabii|tabi|elbette|lütfen|he|hı hı|kesinlikle|yes|yeah|yep|ok|okay|sure|do it)(?!\p{L})/u],
  ['no', /^(hayır|yok|gerek yok|istemiyorum|boş ?ver|bırak|kalsın|no|nope|nah)(?!\p{L})/u],
  ['evidence', /kanıt|kaynak|delil|ispat|referans|link|bağlantı|araştır|source|evidence|proof|citation/],
  ['revise', /daha (kısa|uzun|kibar|sert|net|resmi|resmî|samimi|esprili|komik|nazik|ikna)|kısalt|uzat|yumuşat|sertleştir|tekrar yaz|yeniden yaz|baştan yaz|başka (bir|türlü)|rewrite|shorter|longer/],
  ['reply', /yerime|cevap (ver|yaz|hazırla)|yanıt (ver|yaz|hazırla)|karşılık (ver|yaz)|mesaj (yaz|hazırla)|ne (yazayım|cevap vereyim|diyeyim)|nasıl cevap|konuş(?!\p{L})|reply|respond|write (a|the|my)/u],
  ['analyze', /haklı|doğru mu|doğruyum|haklıyım|kim haklı|mantıklı mı|yanılıyor|yanılıyor muyum|yanlış mı|tutarlı mı|çelişki|who.?s right|am i right|is (he|she|they) right/],
];

export function classify(text) {
  const t = text.toLocaleLowerCase('tr').replace(/[.!?,;:]+/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [name, re] of INTENTS) if (re.test(t)) return name;
  return 'ask';
}

// ------------------------------------------------------------------ ekran metni

const norm = (s) => s.toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim();

/** Bir satırın (ya da balonun) yatay konumu: sohbet uygulamalarında sağdakiler kullanıcının kendi mesajlarıdır. */
function sideOf(l, W) {
  const left = (l.x || 0) / W;
  const width = (l.w || 0) / W;
  const center = left + width / 2;
  if (Math.abs(center - 0.5) < 0.07 && width < 0.45 && left > 0.25) return 'ORTA';
  if (left < 0.22) return 'SOL';
  if (left > 0.33) return 'SAĞ';
  return center < 0.5 ? 'SOL' : 'SAĞ';
}

/**
 * Ekrandaki satırları konum etiketleriyle metne çevirir. Alt alta, aynı hizadan başlayan satırlar tek balon sayılır
 * ve balonun en geniş satırına göre etiketlenir (sağdaki balonun kısa son satırı "ORTA" görünmesin).
 */
export function screenLines(cap) {
  const lines = (cap.lines || []).filter((l) => l.text && l.text.trim()).sort((a, b) => (a.y || 0) - (b.y || 0));
  if (!lines.length) return [];
  const W = cap.width || Math.max(...lines.map((l) => (l.x || 0) + (l.w || 0)), 1);
  const blocks = [];
  for (const l of lines) {
    const b = blocks[blocks.length - 1];
    const prev = b?.lines[b.lines.length - 1];
    if (prev && Math.abs((l.x || 0) - (prev.x || 0)) <= W * 0.012 && (l.y || 0) - (prev.y || 0) <= (prev.h || 20) * 2.2) b.lines.push(l);
    else blocks.push({ lines: [l] });
  }
  const out = [];
  for (const b of blocks) {
    const widest = b.lines.reduce((a, l) => ((l.w || 0) > (a.w || 0) ? l : a), b.lines[0]);
    const tag = sideOf(widest, W);
    for (const l of b.lines) out.push({ tag, text: l.text.trim(), y: (l.y || 0) / (cap.height || 1) });
  }
  return out;
}

export function formatScreen(cap) {
  const lines = screenLines(cap);
  if (!lines.length) return (cap.text || '').trim();
  return lines.map((l) => `[${l.tag}] ${l.text}`).join('\n');
}

/** Uzun ekranlarda baştaki adres/başlık satırları ile en yeni (alttaki) kısım tutulur. */
function clip(text, max = 6500) {
  if (text.length <= max) return text;
  const head = text.slice(0, 500);
  return head + '\n[…]\n' + text.slice(text.length - (max - 520));
}

function screenBlock(scr) {
  const p = scr.platform;
  const where = [p.known ? p.name : null, scr.app?.title || p.appName].filter(Boolean).join(' — ');
  return `EKRAN (${where || 'bilinmeyen uygulama'}):\n${clip(scr.text) || '(ekranda yazı okunamadı; varsa ekran görüntüsüne bak)'}`;
}

// ------------------------------------------------------------------ taslak temizleme

function cleanDraft(t) {
  let s = String(t || '').trim();
  s = s.replace(/^(cevap|yanıt|mesaj|taslak|reply|response)\s*:\s*/i, '');
  s = s.replace(/^["“”'«»]+|["“”'«»]+$/g, '').trim();
  s = s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#+\s*/gm, '');
  return s;
}

/** Küçük modellerin tekrar eden cümle ve paragraflarını ayıklar. */
function dedupe(text) {
  const seen = new Set();
  const paras = text.split(/\n{2,}/).filter((p) => {
    const k = norm(p);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const sentSeen = new Set();
  return paras
    .map((p) =>
      (p.match(/[^.!?…]+[.!?…]*\s*/g) || [p])
        .filter((x) => {
          const k = norm(x);
          if (k.length > 12 && sentSeen.has(k)) return false;
          sentSeen.add(k);
          return true;
        })
        .join('')
        .trim(),
    )
    .filter(Boolean)
    .join('\n\n');
}

/** Markdown işaretleri ekranda ve seste görünmesin. */
function cleanSpoken(t) {
  return String(t || '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/(^|\s)[*_#>`]+|[*_`]+(\s|$)/g, '$1$2')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Sesli okunacak cevap en fazla n cümle. */
function firstSentences(text, n) {
  const parts = text.replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…]+["”]?|\S[^.!?…]*$/g) || [text];
  return parts.slice(0, n).map((p) => p.trim()).join(' ');
}

function hardLimit(text, limit, platformId) {
  if (countChars(text, platformId) <= limit) return text;
  const chars = [...text];
  let cut = chars.slice(0, limit).join('');
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  if (end > limit * 0.5) cut = cut.slice(0, end + 1);
  else cut = cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:]$/, '') + '…';
  return cut.trim();
}

function friendly(e) {
  const m = String(e?.message || e || '').replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  if (/NO_KEY/.test(m)) return 'API anahtarı girilmemiş. Debater uygulamasında Yapay zekâ bölümünden anahtarını ekle ya da cihazda çalışan bir model seç.';
  if (/Failed to fetch|ENOTFOUND|ECONNREFUSED|getaddrinfo|UnknownHost|network|timed? ?out|zaman aşımı|Failed to connect/i.test(m)) return 'Yapay zekâya ulaşılamadı. İnternet bağlantını ya da adres ayarını kontrol et.';
  if (/connection abort|connection reset|SocketException|stream was reset|unexpected end of stream/i.test(m)) return 'Bağlantı yarıda koptu. Tekrar dener misin?';
  return m;
}

// ------------------------------------------------------------------ ajan

export function createAgent({ ui, voice }) {
  const s = {
    settings: withDefaults({}),
    secrets: {},
    screen: null,
    history: [],
    pending: null, // { type: 'reply' | 'evidenceReply' }
    draft: null,
    take: '', // son değerlendirme ("kim haklı", kanıt özeti, takip bildirimi): taslak buna dayanır
    sources: [],
    watching: false,
    watchBase: null,
    lastNotified: '',
    busy: false,
    abort: null,
    run: 0,
  };

  async function refresh() {
    s.settings = withDefaults(await bridge.invoke('settings.get'));
    s.secrets = (await bridge.invoke('secrets.status').catch(() => ({}))) || {};
    return s.settings;
  }

  async function capture(conn) {
    ui.status('reading', 'Ekranı okuyorum…');
    const cap = await bridge.invoke('screen.capture', { image: !!conn.vision });
    const text = formatScreen(cap);
    const platform = detectPlatform({ ...cap.app, text }, s.settings.style);
    s.screen = { ...cap, text, platform };
    ui.setApp(platform);
    return s.screen;
  }

  function remember(user, assistant) {
    s.history.push({ role: 'user', content: user }, { role: 'assistant', content: assistant });
    s.history = s.history.slice(-6);
  }

  async function speak(text) {
    if (!voice || !s.settings.voice.speak) return;
    const spoken = text.replace(/\[\d+\]/g, '').replace(/https?:\/\/\S+/g, '').trim();
    if (spoken) await voice.speak(spoken).catch(() => {});
  }

  async function listenYesNo() {
    if (!voice?.available || !s.settings.voice.listenAfterQuestion || !s.pending) return;
    const heard = await voice.listen({ mode: 'yesno', timeoutMs: 7000 }).catch(() => '');
    if (heard && s.pending) input(heard, 'voice');
  }

  function setPending(type, question) {
    s.pending = { type };
    ui.ask(question || 'Senin yerine cevap yazmamı ister misin?');
  }

  function clearPending() {
    s.pending = null;
    ui.clearAsk();
  }

  /** Her işin ortak kabuğu: önceki işi iptal eder, ayarları tazeler, hataları kullanıcıya gösterir. */
  async function job(fn) {
    s.abort?.abort();
    voice?.stopSpeaking?.();
    const ctl = new AbortController();
    s.abort = ctl;
    const run = ++s.run;
    s.busy = true;
    try {
      await refresh();
      const conn = await connection(s.settings, (t) => ui.status('loading', t));
      await fn(conn, ctl.signal);
    } catch (e) {
      if (ctl.signal.aborted || run !== s.run) return;
      ui.error(friendly(e));
    } finally {
      if (run === s.run) {
        s.busy = false;
        ui.status('idle', s.watching ? 'Takipteyim' : 'Hazır');
      }
    }
  }

  // ---------------------------------------------------------------- görevler

  async function analyze(question) {
    await job(async (conn, signal) => {
      const scr = await capture(conn);
      ui.status('thinking', 'Düşünüyorum…');
      const out = ui.answer();
      const system = `${persona(s.settings)}\n\n${screenHelp(s.settings)}\n\nGÖREV: Kullanıcının sorusunu ekrandaki tartışmaya göre cevapla. ${SPOKEN}\n${promptOf(s.settings, 'analyze')}`;
      const text = await chatSmart(conn, {
        system,
        messages: [...s.history, { role: 'user', content: `${screenBlock(scr)}\n\nKULLANICININ SORUSU: ${question}` }],
        image: scr.image,
        maxTokens: 180,
        temperature: 0.3,
        onText: out.append,
        signal,
      });
      const offer = OFFER_RE.test(text);
      // Küçük modeller "en fazla 2 cümle" kuralını aşabiliyor: ilk cümleler + teklif sorusu okunur.
      const short = cleanSpoken(dedupe(text));
      const spoken = offer && !OFFER_RE.test(firstSentences(short, 2)) ? `${firstSentences(short, 2)} Senin yerine cevap yazmamı ister misin?` : firstSentences(short, 3);
      out.done(spoken);
      remember(question, spoken);
      s.take = spoken;
      if (offer) setPending('reply', 'Senin yerine cevap yazmamı ister misin?');
      await speak(spoken);
      if (offer) listenYesNo();
    });
  }

  async function ask(question) {
    await job(async (conn, signal) => {
      const scr = await capture(conn);
      ui.status('thinking', 'Düşünüyorum…');
      const out = ui.answer();
      const text = await chatSmart(conn, {
        system: `${persona(s.settings)}\n\n${screenHelp(s.settings)}\n\nGÖREV: Kullanıcının sorusunu ekrandaki içerik bağlamında cevapla. ${SPOKEN} En fazla 2 kısa cümle.`,
        messages: [...s.history, { role: 'user', content: `${screenBlock(scr)}\n\nKULLANICININ SORUSU: ${question}` }],
        image: scr.image,
        maxTokens: 200,
        temperature: 0.4,
        onText: out.append,
        signal,
      }).then((t) => firstSentences(cleanSpoken(dedupe(t)), 3));
      out.done(text);
      remember(question, text);
      const offer = OFFER_RE.test(text);
      if (offer) s.take = text;
      if (offer) setPending('reply');
      await speak(text);
      if (offer) listenYesNo();
    });
  }

  async function draftReply({ instruction = '', revise = false, withEvidence = false } = {}) {
    await job(async (conn, signal) => {
      const scr = s.screen && revise ? s.screen : await capture(conn);
      const p = scr.platform;
      ui.status('thinking', 'Cevabını yazıyorum…');
      const st = s.settings.style;
      const tone = toneOf(s.settings);
      const useSources = (withEvidence || st.includeLinks) && s.sources.length;
      const evidence = useSources
        ? `- Aşağıdaki doğrulanmış kaynaklardan en uygun olanına dayan; karakter sınırı yeterliyse en fazla BİR bağlantıyı aynen yaz (başka bağlantı uydurma):\n${s.sources.slice(0, 4).map((x) => `  ${x.url} — ${x.title}`).join('\n')}`
        : '- Bağlantı yazma.';
      const system = `${persona(s.settings)}\n\n${screenHelp(s.settings)}\n\nGÖREV: Kullanıcı ADINA, tartışmadaki son mesaja gönderilecek cevabı yaz.
Platform: ${p.name}. Karakter sınırı: ${p.limit} (boşluklar dahil) — bunu ASLA aşma. Hedef uzunluk: yaklaşık ${p.target} karakter.
Kurallar:
${promptOf(s.settings, 'reply')}
${evidence}
- Kişilik (${tone.label}): ${tone.desc}
${st.tone === 'socratic'
  ? '- SOKRATES MODU: Karşı tarafın iddiasını tek cümleyle an, sonra onu kendi çelişkisine götüren 1-2 keskin soru sor. Cevabı sen verme; mesaj neredeyse tamamen sorulardan oluşsun.'
  : st.endWithQuestion ? '- Karşı tarafın iddiasının zayıf noktasını hedef alan, cevaplaması zor tek bir soruyla bitir (açıklama ya da detay isteyen soru sorma).' : ''}
- Yalnızca gönderilecek mesajın metnini yaz: tırnak, açıklama, başlık, imza ya da hashtag ekleme.`;
      const parts = [screenBlock(scr)];
      // "Kim haklı?" değerlendirmesi varsa taslak onunla tutarlı olsun (karşı tarafın iddiası, mantık hatası).
      if (s.take) parts.push(`DEBATER'IN DEĞERLENDİRMESİ (buna dayan):\n${s.take}`);
      if (revise && s.draft) parts.push(`ÖNCEKİ TASLAK:\n${s.draft}`);
      if (instruction) parts.push(`KULLANICININ İSTEĞİ: ${instruction}`);
      const card = ui.draftStream(p);
      const write = (content, temperature) =>
        chatSmart(conn, {
          system,
          messages: [{ role: 'user', content }],
          image: revise ? null : scr.image,
          maxTokens: Math.min(900, Math.ceil(p.target / 2.6) + 60),
          temperature,
          onText: card.append,
          signal,
        }).then((t) => dedupe(cleanDraft(t)));
      let text = await write(parts.join('\n\n'), 0.6);
      if (DEFLECT_RE.test(text)) {
        card.reset();
        const again = await write(`${parts.join('\n\n')}\n\nUYARI: Önceki denemen karşı tarafa anlamadığını söyleyen ya da açıklama isteyen bir mesajdı; bu YASAK. Karşı tarafın son mesajının en olası anlamını kabul et ve doğrudan karşı argümanla cevap ver.\nÖNCEKİ (KULLANMA): ${text}`, 0.8);
        if (again) text = again;
      }
      // Sınırı çok geniş platformlarda (WhatsApp, Telegram) bile cevap kısa kalsın.
      const soft = Math.min(p.limit, Math.round(p.target * 1.25));
      if (countChars(text, p.id) > soft && soft < p.limit) text = hardLimit(text, soft, p.id);
      if (countChars(text, p.id) > p.limit) {
        ui.status('thinking', 'Karakter sınırına sığdırıyorum…');
        const shorter = cleanDraft(
          await chatSmart(conn, {
            system: `Metni anlamını koruyarak en fazla ${p.limit} karaktere (boşluklar dahil) kısalt. Yalnızca kısaltılmış metni yaz.`,
            messages: [{ role: 'user', content: text }],
            maxTokens: Math.ceil(p.limit / 2.2) + 60,
            temperature: 0.3,
            signal,
          }),
        );
        if (shorter) text = shorter;
        text = hardLimit(text, p.limit, p.id);
      }
      s.draft = text;
      let copied = false;
      if (s.settings.behavior.autoCopy) {
        copied = await bridge.invoke('clipboard.write', { text }).then(() => true, () => false);
      }
      card.done({ text, count: countChars(text, p.id), limit: p.limit, copied });
      remember(instruction || 'Benim yerime cevap yaz.', text);
      clearPending();
      await speak(copied ? 'Mesajın hazır ve panoya kopyalandı. Yapıştırıp gönderebilirsin.' : 'Mesajın hazır.');
      if (s.settings.behavior.watchAfterReply && !s.watching) startWatch(true);
    });
  }

  async function evidence(question) {
    await job(async (conn, signal) => {
      const scr = await capture(conn);
      ui.status('searching', 'Konuyu çıkarıyorum…');
      const qText = await chatSmart(conn, {
        system: `${persona(s.settings)}\n\n${screenHelp(s.settings)}\n\nGÖREV: Tartışmadaki ana iddiayı kanıtlarla değerlendirmek için web araması yapılacak. SADECE JSON döndür: {"claim": "kullanıcının savunduğu görüş, tek cümle", "tr": "Türkçe arama sorgusu (2-6 kelime)", "en": "English search query (2-6 words)"}`,
        messages: [{ role: 'user', content: `${screenBlock(scr)}\n\nKULLANICININ İSTEĞİ: ${question}` }],
        maxTokens: 160,
        temperature: 0.2,
        json: true,
        signal,
      });
      const q = parseJson(qText) || {};
      const fallback = question.replace(/kanıt|kaynak|link|bağlantı|göster|ver|bul|lütfen/gi, '').trim() || question;
      ui.status('searching', 'Kaynak arıyorum ve linkleri doğruluyorum…');
      const sources = await findEvidence({ tr: q.tr || fallback, en: q.en || q.tr || fallback }, s.settings, s.secrets);
      if (signal.aborted) return;
      s.sources = sources;
      if (!sources.length) {
        const msg = 'Bu konuda açılabilen, doğrulanmış bir kaynak bulamadım. Daha net bir konu söyleyebilir misin?';
        ui.answer().done(msg);
        await speak(msg);
        return;
      }
      ui.status('thinking', 'Kaynakları okuyorum…');
      const out = ui.answer();
      const block = sources.map((x) => `[${x.n}] ${x.title} — ${x.host}\n${x.snippet || ''}`).join('\n\n');
      const text = await chatSmart(conn, {
        system: `${persona(s.settings)}\n\nGÖREV: Aşağıdaki kaynaklara dayanarak iddiayı destekleyen ya da çürüten kanıtları özetle. En fazla 3 kısa cümle. Her bilgiden sonra kaynağını [1], [2] biçiminde göster. Kaynaklarda olmayan bilgiyi ekleme; kaynaklar yetersizse bunu açıkça söyle. Bağlantı (URL) yazma.`,
        messages: [{ role: 'user', content: `İDDİA: ${q.claim || question}\n\nKAYNAKLAR:\n${block}` }],
        maxTokens: 300,
        temperature: 0.2,
        onText: out.append,
        signal,
      });
      // Yalnızca cevapta atıf yapılan kaynaklar gösterilir (arama motorunun ilgisiz sonuçları elenir).
      const cited = new Set([...text.matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])));
      const shown = cited.size ? sources.filter((x) => cited.has(x.n)) : sources.slice(0, 4);
      s.sources = shown;
      out.done(text, shown);
      remember(question, text);
      s.take = text;
      setPending('evidenceReply', 'Bu kaynaklarla senin yerine cevap yazmamı ister misin?');
      await speak(text);
      listenYesNo();
    });
  }

  // ---------------------------------------------------------------- takip modu

  function lineSet(scr) {
    return new Set(scr.text.split('\n').map((l) => norm(l.replace(/^\[[^\]]+\]\s*/, ''))).filter((l) => l.length > 2));
  }

  async function startWatch(silent) {
    await refresh();
    s.watching = true;
    s.watchBase = s.screen ? lineSet(s.screen) : null;
    ui.setWatching(true);
    await bridge.invoke('watch.start', { interval: s.settings.behavior.watchInterval }).catch(() => {});
    if (!silent) {
      const msg = 'Takipteyim. Karşı taraf yeni bir şey yazınca haber vereceğim.';
      ui.answer().done(msg);
      await speak(msg);
    }
  }

  async function stopWatch(silent) {
    s.watching = false;
    s.watchBase = null;
    ui.setWatching(false);
    await bridge.invoke('watch.stop').catch(() => {});
    if (!silent) ui.answer().done('Takibi bıraktım.');
  }

  /** Yerel tarafın gönderdiği yeni ekran. Yeni satırlar karşı taraftansa yapay zekâ değerlendirir. */
  async function screenChanged(cap) {
    if (!s.watching || s.busy || !cap) return;
    const text = formatScreen(cap);
    const scr = { ...cap, text, platform: detectPlatform({ ...cap.app, text }, s.settings.style) };
    const current = lineSet(scr);
    const base = s.watchBase;
    s.watchBase = current;
    if (!base) return;
    const draft = norm(s.draft || '');
    const added = screenLines(cap).filter((l) => {
      const n = norm(l.text);
      if (n.length < 3 || base.has(n) || /^\d{1,2}[:.]\d{2}/.test(n)) return false;
      // Kullanıcının yazmakta olduğu ya da yapıştırdığı taslak satırları sayılmaz.
      if (draft && (draft.includes(n) || n.includes(draft.slice(0, 40)))) return false;
      for (const b of base) if (b.length > 8 && (n.startsWith(b) || b.startsWith(n))) return false;
      return true;
    });
    // Çok satır birden değiştiyse kullanıcı kaydırmış ya da sayfa değiştirmiştir: haber verilmez.
    if (added.length > 12) return;
    // Yeni mesajlar sohbetin altına düşer; üst kısımdaki değişiklikler (menü, bildirim) sayılmaz.
    const fromOthers = added.filter((l) => l.tag !== 'SAĞ' && (!l.y || l.y > 0.35)).map((l) => `[${l.tag}] ${l.text}`);
    if (!fromOthers.length || fromOthers.join('').length < 12) return;
    const key = norm(fromOthers.join('|'));
    if (key === s.lastNotified) return;
    s.lastNotified = key;
    s.screen = scr;
    await job(async (conn, signal) => {
      ui.status('thinking', 'Yeni mesajı okuyorum…');
      const raw = await chatSmart(conn, {
        system: `${persona(s.settings)}\n\n${screenHelp(s.settings)}\n\nGÖREV: Takip ettiğin tartışmada ekranda yeni satırlar belirdi. Kullanıcıya haber vermeye değer mi karar ver ve SADECE JSON döndür: {"notify": true|false, "say": "..."}
- notify=false: yeni satırlar kullanıcının kendi mesajıysa, tartışmayla ilgisizse (reklam, bildirim, menü) ya da önemli değilse.
- notify=true: karşı taraf yeni bir şey yazdıysa. "say": sesli okunacak en fazla 2 kısa cümle; karşı tarafın ne yazdığını özetle (ör. "Karşı taraf yeni bir iddia ortaya attı: …" ya da "Karşı taraf senin örneğine itiraz etti: …"; hakaret ya da mantık hatası ancak açıkça varsa söyle) ve "Senin yerine cevap vermemi ister misin?" diye bitir.`,
        messages: [{ role: 'user', content: `EKRANA YENİ DÜŞEN SATIRLAR (değerlendireceğin bunlar):\n${fromOthers.join('\n')}\n\nBAĞLAM — ${screenBlock(scr)}` }],
        maxTokens: 200,
        temperature: 0.2,
        json: true,
        signal,
      });
      const j = parseJson(raw);
      if (j ? !j.notify : /"?notify"?\s*:\s*false/i.test(raw)) return;
      // Model geçersiz JSON yazdıysa (ör. metin içinde tırnak) "say" alanı elle ayıklanır.
      const loose = /"?say"?\s*:\s*"?([\s\S]*?)"?\s*}?\s*$/i.exec(raw)?.[1];
      const say = cleanSpoken(j?.say || loose || raw.replace(/[{}]/g, ''));
      if (!say) return;
      ui.show();
      ui.answer().done(say);
      remember('(takip) yeni mesaj', say);
      s.take = say;
      setPending('reply', 'Senin yerine cevap vermemi ister misin?');
      await speak(say);
      listenYesNo();
    });
  }

  // ---------------------------------------------------------------- giriş

  async function input(raw, source = 'text') {
    const text = String(raw || '').trim();
    if (!text) return;
    ui.user(text, source);
    const intent = classify(text);
    const pending = s.pending;
    if (pending && intent === 'yes') {
      clearPending();
      return draftReply({ withEvidence: pending.type === 'evidenceReply' });
    }
    if (pending && intent === 'no') {
      clearPending();
      ui.answer().done('Peki, yazmıyorum.');
      return;
    }
    clearPending();
    switch (intent) {
      case 'stop':
        cancel();
        ui.answer().done('Tamam.');
        return;
      case 'watchOn':
        return startWatch(false);
      case 'watchOff':
        return stopWatch(false);
      case 'evidence':
        return evidence(text);
      case 'revise':
        return draftReply({ instruction: text, revise: !!s.draft });
      case 'reply':
        return draftReply({ instruction: /yerime|cevap ver|reply/i.test(text) && text.length < 40 ? '' : text });
      case 'analyze':
        return analyze(text);
      default:
        return ask(text);
    }
  }

  function cancel() {
    s.abort?.abort();
    s.run++;
    s.busy = false;
    voice?.stopSpeaking?.();
    clearPending();
    ui.status('idle', s.watching ? 'Takipteyim' : 'Hazır');
  }

  return {
    input,
    analyze,
    draftReply,
    evidence,
    startWatch,
    stopWatch,
    screenChanged,
    cancel,
    refresh,
    get state() {
      return s;
    },
  };
}
