// Yapay zekâ bağlantısı. Claude kendi Messages API biçimiyle, diğerleri OpenAI uyumlu /chat/completions ile konuşur.
// İstekler köprü üzerinden cihazın kendi ağ katmanından gider; API anahtarı arayüze hiç gelmez, oraya eklenir.
import { bridge, httpStream, httpRequest } from './bridge.js';

export const PROVIDERS = [
  { id: 'openai', name: 'OpenAI (ChatGPT)', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5-mini', vision: true, keyHint: 'sk-...', keyUrl: 'https://platform.openai.com/api-keys' },
  { id: 'anthropic', name: 'Anthropic (Claude)', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-haiku-5-5', format: 'anthropic', vision: true, keyHint: 'sk-ant-...', keyUrl: 'https://console.anthropic.com/settings/keys', note: 'Hızlı: claude-haiku-5-5 · Daha güçlü: claude-sonnet-5-5' },
  { id: 'gemini', name: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-flash-latest', vision: true, keyHint: 'AIza...', keyUrl: 'https://aistudio.google.com/apikey', note: 'Ücretsiz katmanı var.' },
  { id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', vision: false, keyHint: 'gsk_...', keyUrl: 'https://console.groq.com/keys', note: 'Ücretsiz katmanı var, çok hızlı.' },
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-5-mini', vision: true, keyHint: 'sk-or-...', keyUrl: 'https://openrouter.ai/keys', note: 'Tek anahtarla yüzlerce model; adı ":free" ile bitenler ücretsiz.' },
  { id: 'xai', name: 'xAI (Grok)', baseUrl: 'https://api.x.ai/v1', model: 'grok-4-fast-non-reasoning', vision: true, keyHint: 'xai-...', keyUrl: 'https://console.x.ai' },
  { id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', vision: false, keyHint: 'sk-...', keyUrl: 'https://platform.deepseek.com/api_keys' },
  { id: 'mistral', name: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', model: 'mistral-medium-latest', vision: true, keyHint: '...', keyUrl: 'https://console.mistral.ai/api-keys' },
  { id: 'cerebras', name: 'Cerebras', baseUrl: 'https://api.cerebras.ai/v1', model: 'gpt-oss-120b', vision: false, keyHint: 'csk-...', keyUrl: 'https://cloud.cerebras.ai' },
  { id: 'ollama', name: 'Ollama (yerel sunucu)', baseUrl: 'http://localhost:11434/v1', model: '', vision: false, noKey: true },
  { id: 'lmstudio', name: 'LM Studio (yerel sunucu)', baseUrl: 'http://localhost:1234/v1', model: '', vision: false, noKey: true },
  { id: 'custom', name: 'Özel adres (OpenAI uyumlu)', baseUrl: '', model: '', vision: false, noKey: true },
];

export function provider(id) {
  return PROVIDERS.find((p) => p.id === id) || PROVIDERS[0];
}

/** Ayarlardan bağlantı bilgisi. Cihazda çalışan model seçiliyse önce llama.cpp sunucusu başlatılır. */
export async function connection(settings, onStatus) {
  const ai = settings.ai || {};
  if (ai.mode === 'local') {
    if (!ai.localModel) throw new Error('Cihazda çalışacak bir model seçilmedi. Debater uygulamasında Modeller bölümünden bir model indirip seç.');
    onStatus?.('Model belleğe yükleniyor…');
    const s = await bridge.invoke('llama.ensure', { modelId: ai.localModel });
    return { format: 'openai', baseUrl: s.baseUrl, model: s.model || 'local', vision: !!s.vision, local: true, name: s.name };
  }
  const p = provider(ai.provider);
  const baseUrl = (ai.baseUrl || p.baseUrl || '').replace(/\/+$/, '');
  if (!baseUrl) throw new Error('Yapay zekâ adresi boş. Ayarlar > Yapay zekâ bölümünden bir sağlayıcı seç.');
  const format = ai.format && ai.format !== 'auto' ? ai.format : p.format || (/anthropic\.com/.test(baseUrl) ? 'anthropic' : 'openai');
  return {
    format,
    baseUrl,
    model: ai.model || p.model,
    vision: ai.sendImage ?? p.vision,
    name: p.name,
    auth: { secret: 'ai.' + p.id, type: format === 'anthropic' ? 'anthropic' : 'bearer', optional: !!p.noKey },
  };
}

function dataUrlParts(dataUrl) {
  const m = /^data:([^;]+);base64,(.*)$/.exec(dataUrl || '');
  return m ? { mime: m[1], data: m[2] } : null;
}

/** "<think>…</think>" bloklarını akış sırasında ayıklar. */
function thinkFilter(onText) {
  let inThink = false;
  let buf = '';
  return (piece) => {
    buf += piece;
    let out = '';
    while (buf) {
      if (inThink) {
        const end = buf.indexOf('</think>');
        if (end === -1) {
          buf = buf.slice(Math.max(0, buf.length - 8));
          break;
        }
        buf = buf.slice(end + 8);
        inThink = false;
      } else {
        const start = buf.indexOf('<think>');
        if (start === -1) {
          // Yarım kalmış bir etiket olabilir: son birkaç karakter beklemede kalır.
          const keep = buf.lastIndexOf('<') > buf.length - 8 ? buf.length - buf.lastIndexOf('<') : 0;
          out += buf.slice(0, buf.length - keep);
          buf = buf.slice(buf.length - keep);
          break;
        }
        out += buf.slice(0, start);
        buf = buf.slice(start + 7);
        inThink = true;
      }
    }
    if (out) onText(out);
  };
}

function sseLines(onEvent) {
  let buf = '';
  return (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      if (line.startsWith('data:')) onEvent(line.slice(5).trim());
    }
  };
}

function errorText(status, text) {
  let msg = text;
  try {
    const j = JSON.parse(text);
    msg = j.error?.message || j.error || j.message || text;
    if (typeof msg !== 'string') msg = JSON.stringify(msg);
  } catch {}
  msg = String(msg || '').slice(0, 300);
  if (status === 401 || status === 403) return `API anahtarı geçersiz ya da yetkisiz (${status}). ${msg}`;
  if (status === 404) return `Model ya da adres bulunamadı (404). Model adını kontrol et. ${msg}`;
  if (status === 429) return `Sağlayıcının hız ya da kota sınırına takıldı (429). Biraz bekle. ${msg}`;
  return `Yapay zekâ hatası (${status}): ${msg}`;
}

/**
 * Sohbet isteği. messages: [{role:'user'|'assistant', content:string}] — sondaki kullanıcı mesajına image eklenebilir.
 * onText: akış parçaları (düşünme blokları ayıklanmış). Dönüş: tam metin.
 */
export async function chat(conn, { system, messages, image, maxTokens = 600, temperature = 0.5, onText, signal, json = false }) {
  let full = '';
  const push = thinkFilter((t) => {
    full += t;
    onText?.(t);
  });
  const useImage = image && conn.vision;
  let url;
  let body;
  const headers = { 'content-type': 'application/json' };
  if (conn.format === 'anthropic') {
    url = conn.baseUrl.replace(/\/v1$/, '') + '/v1/messages';
    headers['anthropic-version'] = '2023-06-01';
    const msgs = messages.map((m, i) => {
      if (i === messages.length - 1 && m.role === 'user' && useImage) {
        const p = dataUrlParts(image);
        return { role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: p.mime, data: p.data } }, { type: 'text', text: m.content }] };
      }
      return { role: m.role, content: m.content };
    });
    body = { model: conn.model, max_tokens: maxTokens, temperature, system, messages: msgs, stream: true };
  } else {
    url = conn.baseUrl + '/chat/completions';
    const msgs = [{ role: 'system', content: system }];
    messages.forEach((m, i) => {
      if (i === messages.length - 1 && m.role === 'user' && useImage) {
        msgs.push({ role: 'user', content: [{ type: 'text', text: m.content }, { type: 'image_url', image_url: { url: image } }] });
      } else msgs.push({ role: m.role, content: m.content });
    });
    body = { model: conn.model, messages: msgs, stream: true, temperature };
    // OpenAI'ın yeni modelleri max_tokens yerine max_completion_tokens bekliyor.
    if (/api\.openai\.com/.test(conn.baseUrl)) body.max_completion_tokens = Math.max(maxTokens, 1200);
    else body.max_tokens = maxTokens;
    if (conn.local) {
      body.chat_template_kwargs = { enable_thinking: false };
      // Küçük modellerin aynı cümleyi döngüye sokmasını engeller (llama.cpp örnekleyicileri).
      Object.assign(body, { repeat_penalty: 1.1, repeat_last_n: 256, dry_multiplier: 0.8, dry_allowed_length: 3 });
    }
    if (json && conn.local) body.response_format = { type: 'json_object' };
  }

  let status = 0;
  let errBody = '';
  const parse = sseLines((data) => {
    if (data === '[DONE]') return;
    try {
      const j = JSON.parse(data);
      if (conn.format === 'anthropic') {
        if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta') push(j.delta.text);
        else if (j.type === 'error') errBody = JSON.stringify(j);
      } else {
        const d = j.choices?.[0]?.delta;
        if (d?.content) push(d.content);
        if (j.error) errBody = JSON.stringify(j);
      }
    } catch {}
  });
  const res = await httpStream(
    { url, method: 'POST', headers, body: JSON.stringify(body), auth: conn.auth, timeoutMs: 120000 },
    (chunk) => {
      if (status === 0 || status < 400) parse(chunk);
      else errBody += chunk;
    },
    signal,
  );
  status = res.status;
  if (status >= 400 || (!full && errBody)) {
    const text = errBody || res.text || '';
    const e = new Error(errorText(status, text));
    e.status = status;
    e.imageProblem = useImage && /image|vision|multimodal|image_url|görsel/i.test(text);
    throw e;
  }
  return full.trim();
}

/** Görsel desteklemeyen modele görsel gittiyse bir kez görselsiz yeniden dener. */
export async function chatSmart(conn, opts) {
  try {
    return await chat(conn, opts);
  } catch (e) {
    if (e.imageProblem || (opts.image && e.status === 400)) {
      conn.vision = false;
      return chat(conn, { ...opts, image: null });
    }
    throw e;
  }
}

/** Modelden gelen JSON'u (kod bloğu ya da açıklama içinde olsa da) ayıklar. */
export function parseJson(text) {
  const t = String(text || '').replace(/```(?:json)?/gi, '');
  const s = t.indexOf('{');
  const e = t.lastIndexOf('}');
  if (s === -1 || e <= s) return null;
  try {
    return JSON.parse(t.slice(s, e + 1));
  } catch {
    return null;
  }
}

/** Sağlayıcının model listesini getirir (Ayarlar > "Modelleri getir"). */
export async function listModels(providerId, baseUrlOverride) {
  const p = provider(providerId);
  const baseUrl = (baseUrlOverride || p.baseUrl).replace(/\/+$/, '');
  const anthropic = p.format === 'anthropic';
  const r = await httpRequest({
    url: anthropic ? baseUrl.replace(/\/v1$/, '') + '/v1/models?limit=100' : baseUrl + '/models',
    headers: anthropic ? { 'anthropic-version': '2023-06-01' } : {},
    auth: { secret: 'ai.' + p.id, type: anthropic ? 'anthropic' : 'bearer', optional: !!p.noKey },
    timeoutMs: 15000,
  });
  if (r.status >= 400) throw new Error(errorText(r.status, r.text));
  const j = JSON.parse(r.text);
  const list = (j.data || j.models || []).map((m) => m.id || m.name).filter(Boolean);
  return [...new Set(list)].sort();
}
