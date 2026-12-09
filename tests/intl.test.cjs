'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const money = require('../src/intl/money.cjs');
const { createUnits, detectSystem } = require('../src/intl/units.cjs');
const { createT } = require('../src/intl/i18n.cjs');
const STRINGS = require('../src/intl/strings.cjs');

test('money is written the local way', () => {
  assert.equal(money.format(15, 'BDT'), '৳15.00');
  assert.equal(money.format(1234.5, 'BDT'), '৳1,235');
  assert.equal(money.format(150000, 'INR'), '₹1,50,000');
  assert.equal(money.format(12.5, 'USD'), '$12.50');
  assert.equal(money.format(1234, 'JPY'), '¥1,234');
  assert.match(money.format(15, 'BDT', 'bn'), /১৫/);
});

test('prices convert and round like prices', () => {
  assert.equal(money.defaultPrice('BDT'), 15);
  const usd = money.defaultPrice('USD');
  assert.ok(usd > 0.1 && usd < 0.13, `${usd}`);
  assert.equal(money.nice(0.12006), 0.12);
  assert.equal(money.nice(1873.4), 1900);
  assert.ok(Math.abs(money.convert(money.convert(100, 'EUR', 'JPY'), 'JPY', 'EUR') - 100) < 1e-9);
  assert.equal(money.defaultCost('drain', 'BDT'), 150);
  for (const code of money.CODES) assert.ok(money.defaultPrice(code) > 0, code);
});

test('a first guess of currency comes from the clock and language', () => {
  assert.equal(money.detect('Asia/Dhaka', 'bn-BD'), 'BDT');
  assert.equal(money.detect('Europe/Berlin', 'de-DE'), 'EUR');
  assert.equal(money.detect('America/New_York', 'en-US'), 'USD');
  assert.equal(money.detect('Australia/Sydney', 'en-AU'), 'AUD');
  assert.equal(money.detect('UTC', 'en-IN'), 'INR');
  assert.equal(money.detect('', ''), 'USD');
});

test('units are shown metric or US', () => {
  const m = createUnits('metric', 'en');
  const us = createUnits('us', 'en');
  assert.equal(m.weight(2), '2.00 kg');
  assert.equal(us.weight(1, 1), '2.2 lb');
  assert.ok(Math.abs(us.fromPerUnit(us.perUnit(15)) - 15) < 1e-9);
  assert.equal(m.volume(30), '30 ml');
  assert.equal(us.volume(30), '1.0 fl oz');
  assert.equal(m.temp(30), '30°C');
  assert.equal(us.temp(30), '86°F');
  assert.equal(createUnits('metric', 'bn').weight(2, 0), '২ কেজি');
  assert.equal(detectSystem('en-US'), 'us');
  assert.equal(detectSystem('en-GB'), 'metric');
});

test('every string has English and Bangla', () => {
  for (const [key, pair] of Object.entries(STRINGS)) {
    assert.ok(Array.isArray(pair) && pair.length === 2, key);
    if (key !== 'method.note') assert.ok(pair[0].length > 0, `${key} English`);
    assert.ok(pair[1].length > 0, `${key} Bangla`);
    const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
    assert.equal(holes(pair[1]), holes(pair[0]), `${key} has the same blanks in both`);
    assert.ok(!/—|--/.test(pair[0]), `${key} uses no long dashes`);
  }
});

test('words fill in, with Bangla digits and a single form', () => {
  const en = createT('en');
  const bn = createT('bn');
  assert.equal(en('n.thing', { n: 1 }), '1 thing');
  assert.equal(en('n.thing', { n: 3 }), '3 things');
  assert.equal(bn('n.thing', { n: 40 }), '৪০টি জিনিস');
  assert.equal(en('missing.key'), 'missing.key');
});

test('every word the page asks for exists', () => {
  const src = path.join(__dirname, '..', 'src');
  const files = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (/\.(cjs|html)$/.test(f) && !p.includes('vendor')) files.push(p);
    }
  };
  walk(src);
  const used = new Set();
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/\bt\('([a-z][\w.]+)'/g)) used.add(m[1]);
    for (const m of text.matchAll(/data-i18n(?:-label|-ph)?="([a-z]\w*\.[\w.]+)"/g)) used.add(m[1]);
  }
  // Keys built from names in the code.
  for (const id of ['cup', 'news', 'page', 'carton', 'bottle', 'can', 'peel', 'wrapper']) used.add(`item.${id}`);
  for (const id of ['cup', 'bottle', 'peel', 'rain']) used.add(`src.${id}`).add(`liq.${id}`);
  for (const id of ['bottle', 'can', 'cup', 'peel', 'wrapper']) used.add(`card.why.${id}`);
  for (const id of ['asis', 'drain', 'paper', 'wet', 'lid', 'twice']) used.add(`sc.${id}`);
  for (const id of ['drain', 'paper', 'wet', 'lid', 'twice']) used.add(`advice.${id}`);
  for (const id of ['canteen', 'office', 'stall', 'hall', 'mine']) used.add(`place.${id}`);
  for (const id of ['drizzle', 'shower', 'downpour']) used.add(`rain.${id}`);
  const missing = [...used].filter((k) => !STRINGS[k]);
  assert.deepEqual(missing, []);
  assert.ok(used.size > 250, `${used.size} keys in use`);
});
