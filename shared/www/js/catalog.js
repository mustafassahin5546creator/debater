// Model kataloğu ve "bu cihazda çalışır mı?" hesabı. Boyutlar models.json'da gerçek bayt olarak durur.
const GB = 1e9;

export async function loadCatalog() {
  const r = await fetch('data/models.json');
  return (await r.json()).models;
}

export const gb = (bytes, digits = 1) => (bytes / GB).toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** İndirilecek toplam bayt (görme paketi isteğe bağlıysa withVision ile eklenir). */
export function totalBytes(model, withVision = false) {
  return model.files.filter((f) => !f.optional || withVision).reduce((a, f) => a + f.size, 0);
}

function dedicatedVram(sys) {
  // Tümleşik grafik (Intel UHD/Iris, AMD "Radeon Graphics", Adreno vb.) ayrı bellek sayılmaz.
  const gpus = (sys.gpus || []).filter((g) => g.vram && !/uhd|iris|hd graphics|intel\(r\) graphics|radeon\(tm\) graphics|radeon graphics|vega \d+ graphics|adreno|mali|microsoft basic/i.test(g.name || ''));
  return Math.max(0, ...gpus.map((g) => g.vram));
}

/**
 * Dönüş: { level: 'ok' | 'slow' | 'no', label, detail, needRam }
 * mobile: telefon kuralları (işletim sistemi ve diğer uygulamalar için daha fazla pay).
 */
export function verdict(model, sys, mobile) {
  const size = totalBytes(model, false) / GB;
  const ram = (sys.totalRam || 0) / GB;
  const disk = (sys.freeDisk || 0) / GB;
  const need = mobile ? size * 1.15 + 0.9 : size * 1.1 + 1.2;
  const minRam = Math.ceil(need + (mobile ? 2.2 : 1.5));
  if (disk && disk < size + 0.3) return { level: 'no', label: 'Disk yetersiz', detail: `${gb(size * GB)} GB boş alan gerekir, ${gb(disk * GB)} GB var.`, minRam };
  if (mobile && sys.abi && !/arm64/.test(sys.abi)) return { level: 'no', label: 'Desteklenmiyor', detail: 'Cihazda çalışan modeller 64-bit ARM işlemci ister.', minRam };
  const vram = dedicatedVram(sys) / GB;
  const gpuFit = !mobile && vram >= size + 1;
  if (mobile) {
    if (ram >= need + 3.5) return { level: 'ok', label: 'Uygun', detail: `Telefonun ${gb(ram * GB, 0)} GB RAM'i yeterli.`, minRam };
    if (ram >= need + 2.2) return { level: 'slow', label: 'Sınırda', detail: 'Çalışır ama yavaş olabilir; diğer uygulamaları kapat.', minRam };
    return { level: 'no', label: 'RAM yetersiz', detail: `En az ${minRam} GB RAM gerekir (telefonda ${gb(ram * GB, 0)} GB var).`, minRam };
  }
  if (ram >= need + 3 || gpuFit) return { level: 'ok', label: gpuFit ? 'Uygun · ekran kartında hızlı' : 'Uygun', detail: gpuFit ? `${gb(vram * GB, 0)} GB ekran kartı belleğine sığar.` : `${gb(ram * GB, 0)} GB RAM yeterli.`, minRam };
  if (ram >= need + 1.5) return { level: 'slow', label: 'Sınırda', detail: 'Çalışır; diğer programları kapatman önerilir.', minRam };
  return { level: 'no', label: 'RAM yetersiz', detail: `En az ${minRam} GB RAM gerekir (bu bilgisayarda ${gb(ram * GB, 0)} GB var).`, minRam };
}

export function filterModels(models, { platform, filter, query, states }) {
  const q = (query || '').toLocaleLowerCase('tr').trim();
  return models.filter((m) => {
    if (!m.platforms.includes(platform)) return false;
    if (q && !`${m.name} ${m.maker} ${m.tags.join(' ')}`.toLocaleLowerCase('tr').includes(q)) return false;
    switch (filter) {
      case 'recommended':
        return m.tags.includes('Önerilen');
      case 'uncensored':
        return m.uncensored;
      case 'vision':
        return m.vision;
      case 'turkish':
        return m.tr >= 3;
      case 'installed':
        return ['done', 'downloading', 'paused', 'queued'].includes(states[m.id]?.state);
      default:
        return true;
    }
  });
}
