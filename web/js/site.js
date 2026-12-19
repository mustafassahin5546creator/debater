// İndirme sitesi: sürüm/boyut bilgisi (GitHub), canlı demo ve model listesi.
const REPO = 'mustafassahin5546creator/debater';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------------------------------------------------------------- sürüm ve boyutlar
(async () => {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { accept: 'application/vnd.github+json' } });
    if (!r.ok) return;
    const rel = await r.json();
    const mb = (a) => (a ? `${Math.round(a.size / 1e6)} MB` : '');
    const win = rel.assets.find((a) => a.name.endsWith('.exe'));
    const apk = rel.assets.find((a) => a.name.endsWith('.apk'));
    $('ver').textContent = `Sürüm ${rel.tag_name.replace(/^v/, '')}`;
    if (win) $('size-win').textContent = mb(win);
    if (apk) $('size-apk').textContent = mb(apk);
    $('sizes').textContent = [win && `Windows ${mb(win)}`, apk && `Android ${mb(apk)}`].filter(Boolean).join(' · ');
  } catch {}
})();

// ---------------------------------------------------------------- demo
const chat = $('chat');
const say = $('dp-say');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const bubble = (side, text, who) => {
  const b = document.createElement('div');
  b.className = `b ${side}`;
  b.innerHTML = (who ? `<small>${esc(who)}</small>` : '') + esc(text);
  chat.appendChild(b);
  while (chat.children.length > 6) chat.children[1].remove();
};
async function type(el, text, speed = 22) {
  el.classList.add('caret');
  el.textContent = '';
  for (const ch of text) {
    el.textContent += ch;
    await wait(speed);
  }
  el.classList.remove('caret');
}
async function demo() {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (;;) {
    chat.querySelectorAll('.b').forEach((b) => b.remove());
    say.className = 'say';
    say.textContent = '“Hey Debater” de…';
    bubble('l', 'Bence ırkçılık bazen haklı, insanlar gerçekten farklı.', 'Ayşe K.');
    await wait(900);
    bubble('r', 'Farklı olmak eşitsizliği haklı çıkarmaz.');
    await wait(900);
    bubble('l', 'Herkes kendi ırkını korur. Ama ben ırkçı değilim zaten.', 'Ayşe K.');
    await wait(1200);
    say.className = 'say me';
    await type(say, '🎙 Hey Debater, ben mi haklıyım burada?', reduce ? 0 : 28);
    await wait(900);
    say.className = 'say';
    await type(say, 'Evet, sen haklısın. Karşı taraf önce ırkçılığın haklı olduğunu söyleyip sonra ırkçı olmadığını söyleyerek kendisiyle çelişti. Senin yerine cevap yazmamı ister misin?', reduce ? 0 : 16);
    await wait(1400);
    say.className = 'say me';
    say.textContent = '🎙 Evet';
    await wait(1000);
    say.className = 'say';
    say.innerHTML = '<div class="draft"><em>Cevap taslağın · WhatsApp · ✓ panoya kopyalandı</em><span id="dtext"></span></div>';
    await type($('dtext'), 'Irkçılık insanlara zarar vermiş ve insanları birbirinden ayırmıştır. Ten renginin farklı olması insan olduğumuz gerçeğini değiştirmez. Peki neden böyle düşündüğünü sorabilir miyim?', reduce ? 0 : 14);
    await wait(1600);
    bubble('r', 'Irkçılık insanlara zarar vermiş ve insanları birbirinden ayırmıştır. Ten renginin farklı olması insan olduğumuz gerçeğini değiştirmez. Peki neden böyle düşündüğünü sorabilir miyim?');
    await wait(1600);
    bubble('l', 'Sen ne anlarsın ki, cahilin tekisin.', 'Ayşe K.');
    await wait(900);
    await type(say, 'Karşı taraf görüşünü destekleyecek bilgi bulamayınca sana hakaret etti. Senin yerine cevap vermemi ister misin?', reduce ? 0 : 16);
    await wait(4200);
  }
}
demo();

// ---------------------------------------------------------------- modeller
let models = [];
let filter = 'mobile';
function renderModels() {
  const list = models.filter((m) => {
    if (filter === 'mobile') return m.platforms.includes('mobile');
    if (filter === 'pc') return m.platforms.includes('pc');
    if (filter === 'uncensored') return m.uncensored;
    if (filter === 'vision') return m.vision;
    if (filter === 'turkish') return m.tr >= 3;
    return true;
  });
  $('mshown').textContent = `${list.length} model`;
  $('mlist').innerHTML = list
    .map((m) => {
      const size = m.files.filter((f) => !f.optional).reduce((a, f) => a + f.size, 0) / 1e9;
      const ram = Math.ceil(size * 1.1 + 1.2 + 1.5);
      const tags = [
        ...m.tags.filter((t) => t !== 'Sansürsüz').map((t) => `<span class="tag ${t === 'Önerilen' ? 'solid' : ''}">${esc(t)}</span>`),
        m.uncensored ? '<span class="tag solid">Sansürsüz</span>' : '',
        m.vision ? '<span class="tag">Görme</span>' : '',
      ].join('');
      return `<div class="mi"><b>${esc(m.name)}</b><div class="row"><span>${esc(m.maker)}</span>·<span>${size.toFixed(2).replace('.', ',')} GB</span>·<span>${ram} GB+ RAM</span>·<span>${esc(m.license)}</span></div><div class="row">${tags}</div></div>`;
    })
    .join('');
}
$('mbar').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]');
  if (!b) return;
  filter = b.dataset.f;
  document.querySelectorAll('#mbar [data-f]').forEach((x) => x.classList.toggle('on', x === b));
  renderModels();
});
fetch('/data/models.json')
  .then((r) => r.json())
  .then((d) => {
    models = d.models;
    $('mcount').textContent = models.length;
    renderModels();
  })
  .catch(() => {});
