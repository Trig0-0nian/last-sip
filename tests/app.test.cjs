'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createStore, migrate, measured } = require('../src/ui/store.cjs');
const { weekSummary } = require('../src/ui/kit-view.cjs');
const online = require('../src/net/online.cjs');
const vision = require('../src/net/vision.cjs');
const { esc } = require('../src/ui/app.cjs');
const { WORDS, LANGS } = require('../src/ui/poster.cjs');

test('settings from the first version come across', () => {
  assert.deepEqual(migrate({ muted: true, price: 20, place: 'office' }), { muted: true, place: 'office', prices: { BDT: 20 } });
  assert.deepEqual(migrate({ price: 15 }), {});
  assert.deepEqual(migrate(null), {});
});

test('the price follows the currency', () => {
  const store = createStore(false);
  store.set({ currency: 'BDT' });
  assert.equal(store.price(), 15);
  store.setPrice(18);
  assert.equal(store.price(), 18);
  store.set({ currency: 'EUR' });
  assert.ok(store.price() > 0.05 && store.price() < 0.2);
  store.setPrice(0);
  store.set({ currency: 'BDT' });
  assert.equal(store.price(), 18);
  store.setCost('drain', 200);
  assert.equal(store.cost('drain'), 200);
  store.setCost('drain', '');
  assert.equal(store.cost('drain'), 150);
});

test('field kit numbers are used only when asked', () => {
  assert.deepEqual(measured({ audit: { cups: 10, jug: 250 } }), { leftoverMl: null, absorbScale: 1 });
  const m = measured({ audit: { use: true, cups: 10, jug: 250, dry: 2, wet: 5.6 } });
  assert.equal(m.leftoverMl, 25);
  assert.ok(Math.abs(m.absorbScale - 1) < 1e-9);
});

test('the before and after weeks add up', () => {
  const audit = {};
  for (let d = 0; d < 3; d++) {
    audit[`before-all-${d}`] = '10';
    audit[`before-took-${d}`] = '6';
    audit[`after-all-${d}`] = '10';
    audit[`after-took-${d}`] = '9';
  }
  audit['after-took-3'] = '5';
  const w = weekSummary(audit);
  assert.equal(w.before.days, 3);
  assert.equal(w.after.days, 3);
  assert.ok(Math.abs(w.before.share - 0.6) < 1e-9);
  assert.ok(Math.abs(w.after.share - 0.9) < 1e-9);
});

test('exchange rates are read safely', () => {
  const r = online.parseRates({ result: 'success', time_last_update_unix: 1765152000, rates: { USD: 1, BDT: 124.9, EUR: 0.92, BAD: -1 } });
  assert.equal(r.table.BDT, 124.9);
  assert.equal(r.table.BAD, undefined);
  assert.throws(() => online.parseRates({ result: 'error' }));
});

test('weather becomes rain a day', () => {
  const w = online.parseWeather({
    current: { temperature_2m: 29, relative_humidity_2m: 80 },
    daily: { time: ['2026-12-09', '2026-12-10'], precipitation_sum: [3.4, null], precipitation_probability_max: [70, 5], temperature_2m_max: [30, 31] },
  });
  assert.equal(w.days[0].mm, 3.4);
  assert.equal(w.days[1].mm, 0);
  assert.throws(() => online.parseWeather({}));
});

test('nearby places are sorted, cleaned and kept small', () => {
  const from = { lat: 23.78, lon: 90.4 };
  const list = online.parseNearby({
    elements: [
      { type: 'node', id: 1, lat: 23.79, lon: 90.4, tags: { amenity: 'recycling', 'recycling:paper': 'yes', name: '<b>Far</b>' } },
      { type: 'node', id: 2, lat: 23.781, lon: 90.401, tags: { shop: 'scrap_yard', phone: '+880 1711-000000; 017', name: 'Near' } },
      { type: 'node', id: 3, lat: 23.782, lon: 90.4, tags: { amenity: 'recycling', 'recycling:glass': 'yes' } },
      { type: 'way', id: 4, center: { lat: 23.783, lon: 90.4 }, tags: { amenity: 'recycling', 'recycling:paper': 'no' } },
      { type: 'node', id: 5, lat: 23.784, lon: 90.4, tags: { shop: 'scrap_yard', phone: 'javascript:alert(1)' } },
    ],
  }, from);
  assert.deepEqual(list.map((p) => p.id), ['node/2', 'node/5', 'node/1']);
  assert.equal(list[0].phone, '+880 1711-000000');
  assert.equal(list[0].kind, 'dealer');
  assert.equal(list[1].phone, '');
  assert.ok(list[0].km < list[2].km);
  assert.ok(Math.abs(online.bearing(from, { lat: 24, lon: 90.4 })) < 1e-9, 'north is zero');
  assert.equal(online.roundCoord(23.78567), 23.79);
});

test('town search keeps only usable results', () => {
  const places = online.parsePlaces({ results: [{ name: 'Dhaka', admin1: 'Dhaka Division', country: 'Bangladesh', latitude: 23.7104, longitude: 90.40744 }, { name: 'Nowhere' }] });
  assert.deepEqual(places, [{ name: 'Dhaka', region: 'Dhaka Division, Bangladesh', lat: 23.71, lon: 90.41 }]);
});

test('the photo counts map onto bin items', () => {
  const { counts, boxes } = vision.countsFrom([
    { class: 'cup', score: 0.9, bbox: [0, 0, 1, 1] },
    { class: 'wine glass', score: 0.5, bbox: [0, 0, 1, 1] },
    { class: 'banana', score: 0.8, bbox: [0, 0, 1, 1] },
    { class: 'bottle', score: 0.2, bbox: [0, 0, 1, 1] },
    { class: 'person', score: 0.99, bbox: [0, 0, 1, 1] },
  ]);
  assert.deepEqual(counts, { cup: 2, peel: 1 });
  assert.equal(boxes.length, 3);
});

test('text from outside is escaped', () => {
  assert.equal(esc('<img src=x onerror="a">&\''), '&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;');
});

test('every poster language has every line', () => {
  const keys = Object.keys(WORDS.en);
  for (const lang of Object.keys(LANGS)) {
    assert.deepEqual(Object.keys(WORDS[lang]).sort(), keys.slice().sort(), lang);
    assert.ok(WORDS[lang].stat.includes('{kg}'), `${lang} stat has a blank`);
  }
});
