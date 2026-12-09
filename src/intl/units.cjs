'use strict';

// Metric inside, either metric or US on screen.

const LB = 2.2046226218;
const FLOZ = 29.5735295625;

const cache = new Map();
function num(value, lang, places) {
  const key = `${lang}/${places}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(lang === 'bn' ? 'bn-BD' : 'en-US', { minimumFractionDigits: places, maximumFractionDigits: places });
    cache.set(key, f);
  }
  const v = Math.abs(value) < 0.5 / 10 ** places ? 0 : value;
  return f.format(v);
}

const WORDS = {
  en: { kg: 'kg', g: 'g', ml: 'ml', L: 'L', lb: 'lb', oz: 'oz', floz: 'fl oz', gal: 'gal', mm: 'mm', in: 'in', km: 'km', mi: 'mi', m3: 'm³', yd3: 'yd³', m: 'm', ft: 'ft' },
  bn: { kg: 'কেজি', g: 'গ্রাম', ml: 'মিলি', L: 'লিটার', lb: 'পাউন্ড', oz: 'আউন্স', floz: 'fl oz', gal: 'গ্যালন', mm: 'মিমি', in: 'ইঞ্চি', km: 'কিমি', mi: 'মাইল', m3: 'ঘনমিটার', yd3: 'ঘনগজ', m: 'মি', ft: 'ফুট' },
};

function createUnits(system = 'metric', lang = 'en') {
  const us = system === 'us';
  const w = WORDS[lang] || WORDS.en;
  const say = (value, places, unit) => `${num(value, lang, places)} ${w[unit]}`;
  return {
    system,
    num: (v, places = 0) => num(v, lang, places),
    weight: (kg, places) => (us ? say(kg * LB, places ?? 2, 'lb') : say(kg, places ?? 2, 'kg')),
    weightUnit: us ? w.lb : w.kg,
    // price is stored per kg
    perUnit: (pricePerKg) => (us ? pricePerKg / LB : pricePerKg),
    fromPerUnit: (shown) => (us ? shown * LB : shown),
    grams: (g) => (us ? say(g / 28.349523125, g < 60 ? 1 : 0, 'oz') : say(g, 0, 'g')),
    volume: (ml) => (us ? say(ml / FLOZ, ml < 150 ? 1 : 0, 'floz') : say(ml, 0, 'ml')),
    volumeUnit: us ? w.floz : w.ml,
    water: (litres) => (us ? say(litres / 3.785411784, 0, 'gal') : say(litres, 0, 'L')),
    space: (m3) => (us ? say(m3 * 1.30795, m3 < 1 ? 2 : 1, 'yd3') : say(m3, m3 < 1 ? 2 : 1, 'm3')),
    rain: (mm) => (us ? say(mm / 25.4, 2, 'in') : say(mm, mm < 10 ? 1 : 0, 'mm')),
    distance: (km) => {
      if (us) return km < 0.16 ? say(km * 3280.84, 0, 'ft') : say(km * 0.621371, 1, 'mi');
      return km < 1 ? say(km * 1000, 0, 'm') : say(km, 1, 'km');
    },
    temp: (c) => `${num(us ? c * 1.8 + 32 : c, lang, 0)}°${us ? 'F' : 'C'}`,
  };
}

function detectSystem(locale = '') {
  return /-(US|LR|MM)\b/i.test(locale) ? 'us' : 'metric';
}

module.exports = { createUnits, detectSystem, num };
