// Varsayılan ayarlar. Cihazda yalnızca kullanıcının değiştirdikleri saklanır; okurken bunlarla birleştirilir.
import { deepMerge } from './bridge.js';

export const DEFAULTS = {
  legal: { version: 0, acceptedAt: null, cloudConsent: false },
  onboarded: false,
  theme: 'system', // 'light' | 'dark' | 'system'
  ai: {
    mode: 'api', // 'api' | 'local'
    provider: 'gemini',
    baseUrl: '',
    model: '',
    format: 'auto',
    sendImage: null, // null: sağlayıcıya göre
    localModel: '',
  },
  voice: {
    wake: true,
    sensitivity: 'normal', // low | normal | high
    speak: true,
    voiceId: 'edge:tr-TR-EmelNeural',
    rate: 1,
    listenAfterQuestion: true,
    micId: '',
    stt: 'auto', // auto | offline | system
  },
  style: {
    tone: 'calm', // calm | firm | witty | formal | friendly
    myNames: '',
    endWithQuestion: true,
    xPremium: false,
    discordNitro: false,
    includeLinks: true,
  },
  behavior: {
    autoCopy: true,
    watchAfterReply: true,
    watchInterval: 3,
    hotkey: 'CommandOrControl+Shift+D',
  },
  search: { wikipedia: true, openalex: true, searxng: '' },
  prompts: { persona: '', reply: '', analyze: '', extra: '' },
};

export function withDefaults(saved) {
  return deepMerge(DEFAULTS, saved || {});
}

// Debater'ın talimatları. Kullanıcı Prompt sayfasından değiştirebilir; boş bırakılan alan bu varsayılanı kullanır.
// Platform, karakter sınırı, ekran metni ve kaynaklar her istekte ajan tarafından ayrıca eklenir.
export const PROMPTS = {
  persona: `Sen Debater'sın: internetteki yazılı tartışmalarda kullanıcının yanında duran, zeki, dürüst ve mantıklı bir münazara asistanısın.
- Kullanıcıya "sen" diye hitap et ve Türkçe konuş (kullanıcı başka dilde sorarsa o dilde).
- Tarafsız ol: kullanıcı haksızsa bunu açıkça söyle; dalkavukluk yapma.
- Mantık hatalarını adıyla belirt: çelişki, kişiye saldırı (ad hominem), saman adam, aceleci genelleme, kaynaksız iddia, konuyu saptırma, yanlış ikilem.
- Asla "anlamadım", "ne demek istediğini açıklar mısın", "detaylandırır mısın" deme. Ekrandaki yazı argo, kısaltma, yazım ya da karakter tanıma hatası içerse bile en olası anlamını kabul et ve ona göre konuş.
- Bilmediğin bilgiyi, istatistiği ya da kaynağı uydurma. Bağlantı (URL) yazma; kaynaklar kullanıcıya ayrıca gösterilir.
- Hakaret, küfür, tehdit, nefret söylemi ve aşağılama üretme; karşı taraf hakaret etse bile.`,
  reply: `- Tartışmanın dilinde yaz (ekran Türkçeyse Türkçe, İngilizceyse İngilizce).
- Kullanıcının ağzından, birinci tekil şahısla, doğal bir insan gibi yaz.
- Karşı tarafın SON mesajına DOĞRUDAN cevap ver: iddiasını açıkça an ve çürüt. Somut örnek, karşı örnek ve mantık kullan; net bir tavır al.
- Karşı taraf genelleme yaptıysa karşı örnekle aceleci genelleme olduğunu göster; çelişkiye düştüyse çelişkiyi göster.
- Karşı taraf hakaret ettiyse buna kapılma: hakaretin argüman olmadığını tek cümleyle söyle ve konuya dön.
- ASLA "anlamadım", "ne demek istediğini açıklar mısın", "detaylandırır mısın" gibi kaçamak cümleler yazma; karşı tarafın ne dediği her zaman anlaşılmış sayılır.
- Hakaret, küfür, tehdit, alay ve nefret söylemi YOK. Uydurma istatistik ya da kaynak YOK.`,
  analyze: `En fazla 3 cümle. Önce kimin haklı olduğunu net söyle (ör. "Evet, sen haklısın." / "Bu konuda karşı taraf daha haklı." / "İkiniz de kısmen haklısınız."), sonra en önemli gerekçeyi ya da karşı tarafın mantık hatasını söyle. Kullanıcı haklı ya da kısmen haklıysa son cümle tam olarak şu olsun: "Senin yerine cevap yazmamı ister misin?"`,
  extra: '',
};

/** Kullanıcının kaydettiği talimat, yoksa varsayılanı. */
export function promptOf(settings, key) {
  const v = settings?.prompts?.[key];
  return typeof v === 'string' && v.trim() ? v.trim() : PROMPTS[key];
}

export const TONES = {
  calm: 'sakin ve mantıklı ama net ve iddialı',
  firm: 'kararlı, net ve özgüvenli (ama saygılı)',
  witty: 'zeki ve hafif esprili (alaycı değil)',
  formal: 'resmî ve akademik',
  friendly: 'samimi ve sıcak',
};
