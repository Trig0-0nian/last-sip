'use strict';

// Settings and field notes, kept in this browser only. Storage can be missing
// or blocked (some browsers refuse it for local files), so every access is
// allowed to fail quietly.

const money = require('../intl/money.cjs');
const { detectSystem } = require('../intl/units.cjs');

const KEY = 'last-sip/2';
const OLD_KEY = 'last-sip/1';

const DEFAULTS = {
  muted: false,
  lang: '',
  currency: '',
  units: '',
  theme: 'auto',
  place: 'canteen',
  follow: 0.6,
  limit: 0.1,
  rainMm: 0,
  prices: {}, // only what the person typed, per currency, per kg
  costs: {}, // only what the person typed, per currency
  rates: null, // { at, table } from the last time online
  audit: {},
  spot: null, // { name, lat, lon } for weather and nearby places
  weather: null, // last forecast seen
  buyer: { name: '', phone: '' },
  myBin: null, // { cup: 6, news: 4, ... }
  bins: [], // weighed bins, newest last
  result: null, // the last comparison, for the Act page
  posterLang: '',
  link: '',
};

function read(key) {
  try {
    return JSON.parse(window.localStorage.getItem(key) || 'null');
  } catch (error) {
    return null;
  }
}

// What this device suggests before anyone chooses.
function guess() {
  let zone = '';
  let locale = 'en-US';
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    locale = (typeof navigator !== 'undefined' && navigator.language) || locale;
  } catch (error) {
    // keep the defaults
  }
  const currency = money.detect(zone, locale);
  return {
    lang: /^bn\b/i.test(locale) ? 'bn' : 'en',
    currency,
    // Many browsers outside the US are set to en-US, so the place has to agree.
    units: currency === 'USD' ? detectSystem(locale) : 'metric',
  };
}

// Brings settings from the first version of the app across.
function migrate(old) {
  if (!old) return {};
  const out = {};
  for (const k of ['muted', 'place', 'follow', 'limit', 'audit']) if (old[k] !== undefined) out[k] = old[k];
  if (old.price !== undefined && old.price !== 15) out.prices = { BDT: Number(old.price) };
  return out;
}

function createStore(storage = true) {
  const saved = storage ? read(KEY) || migrate(read(OLD_KEY)) : {};
  let data = { ...DEFAULTS, ...saved };
  const first = guess();
  for (const k of ['lang', 'currency', 'units']) if (!data[k]) data[k] = first[k];
  if (!money.RATES[data.currency]) data.currency = 'USD';
  data.audit = { ...(data.audit || {}) };
  data.buyer = { ...DEFAULTS.buyer, ...(data.buyer || {}) };

  const listeners = [];
  const store = {
    get: () => data,
    set(patch) {
      data = { ...data, ...patch };
      try {
        window.localStorage.setItem(KEY, JSON.stringify(data));
      } catch (error) {
        // not saved, still used for this visit
      }
      listeners.forEach((fn) => fn(data, patch));
    },
    watch: (fn) => listeners.push(fn),
    rates: () => (data.rates && data.rates.table) || money.RATES,
    // The paper price per kg in the chosen currency.
    price() {
      const own = data.prices[data.currency];
      return own > 0 ? own : money.defaultPrice(data.currency, store.rates());
    },
    setPrice(value) {
      const prices = { ...data.prices };
      if (value > 0) prices[data.currency] = value;
      else delete prices[data.currency];
      store.set({ prices });
    },
    cost(id) {
      const own = data.costs[data.currency] && data.costs[data.currency][id];
      return own >= 0 && own !== undefined ? own : money.defaultCost(id, data.currency, store.rates());
    },
    setCost(id, value) {
      const mine = { ...(data.costs[data.currency] || {}) };
      if (value >= 0 && value !== '') mine[id] = Number(value);
      else delete mine[id];
      store.set({ costs: { ...data.costs, [data.currency]: mine } });
    },
  };
  return store;
}

// What the field kit has measured, if the person asked for it to be used.
function measured(settings) {
  const a = settings.audit || {};
  const out = { leftoverMl: null, absorbScale: 1 };
  if (!a.use) return out;
  const cups = Number(a.cups);
  const jug = Number(a.jug);
  if (cups > 0 && jug >= 0) out.leftoverMl = Math.min(80, jug / cups);
  const dry = Number(a.dry);
  const wet = Number(a.wet);
  if (dry > 0 && wet > dry) out.absorbScale = Math.max(0.4, Math.min(2.5, (wet - dry) / dry / 1.8));
  return out;
}

module.exports = { createStore, measured, migrate, DEFAULTS };
