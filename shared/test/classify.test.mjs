// Niyet sınıflandırması: kullanıcının söylediği ya da yazdığı cümle hangi göreve gider?
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = {}; // bridge.js tarayıcı nesnesi bekliyor
const { classify } = await import('../www/js/agent.js');

const cases = [
  ['evet', 'yes'],
  ['hı hı', 'yes'],
  ['hayır', 'no'],
  ['vazgeç', 'stop'],
  ['izle', 'watchOn'],
  ['izlemeyi bırak', 'watchOff'],
  ['kanıt göster', 'evidence'],
  ['daha kısa yaz', 'revise'],
  ['benim yerime cevap ver', 'reply'],
  ['onunla konuş', 'reply'],
  ['ben mi haklıyım', 'analyze'],
  // "konuş", "dur" gibi kelimelerin çekimleri başka bir göreve kaymamalı.
  ['burada ne konuşuluyor', 'ask'],
  ['konuşmanın konusu ne', 'ask'],
  ['durum ne', 'ask'],
];

for (const [text, intent] of cases) {
  test(`"${text}" → ${intent}`, () => assert.equal(classify(text), intent));
}
