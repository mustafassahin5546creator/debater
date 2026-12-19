// Varsayılan ayarlar. Cihazda yalnızca kullanıcının değiştirdikleri saklanır; okurken bunlarla birleştirilir.
import { deepMerge } from './bridge.js';

export const DEFAULTS = {
  legal: { version: 0, acceptedAt: null, cloudConsent: false },
  onboarded: false,
  theme: 'light', // 'light' | 'dark' | 'system'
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
};

export function withDefaults(saved) {
  return deepMerge(DEFAULTS, saved || {});
}

export const TONES = {
  calm: 'sakin, nazik ve mantıklı',
  firm: 'kararlı, net ve özgüvenli (ama saygılı)',
  witty: 'zeki ve hafif esprili (alaycı değil)',
  formal: 'resmî ve akademik',
  friendly: 'samimi ve sıcak',
};
