'use strict';

// Currencies, so the page can speak the money of wherever the bin is.
// The table is the offline copy. When there is a connection, today's rates
// replace it (see net/online.cjs).

const RATES_DATE = '2026-12-08';

// Units of each currency for one US dollar, from open.er-api.com on RATES_DATE.
const RATES = {
  AED: 3.6725, AFN: 65.957589, ARS: 1619.0835, AUD: 1.518667, BDT: 124.936455, BRL: 5.692859,
  CAD: 1.423664, CHF: 0.852421, CLP: 1032.413788, CNY: 6.679703, COP: 3498.011862, DKK: 6.879241,
  EGP: 54.000586, ETB: 161.805189, EUR: 0.920296, GBP: 0.76957, GHS: 11.959716, HKD: 7.835217,
  IDR: 18409.786217, INR: 92.816764, IQD: 1517.041674, IRR: 1855090.788288, JOD: 0.709, JPY: 160.357132,
  KES: 130.11072, KRW: 1312.794286, KWD: 0.309205, LKR: 332.592365, MAD: 10.146202, MMK: 2099.612302,
  MXN: 19.820817, MYR: 4.163628, NGN: 1367.460956, NOK: 9.891318, NPR: 148.500459, NZD: 1.852351,
  PEN: 3.472291, PHP: 64.194099, PKR: 276.168287, PLN: 4.076846, QAR: 3.64, RUB: 83.169242,
  SAR: 3.75, SEK: 10.319808, SGD: 1.292936, THB: 33.863876, TRY: 51.034303, TZS: 2655.325328,
  UAH: 45.061807, USD: 1, VND: 26002.526033, ZAR: 17.395945,
};

const CODES = Object.keys(RATES);

// What the bin's money is based on until someone types their own: Dhaka.
const BASE = { price: 15, costs: { drain: 150, paper: 120, wet: 600, lid: 100, twice: 30 } };

const NO_CENTS = new Set(['CLP', 'COP', 'IDR', 'IQD', 'IRR', 'JPY', 'KRW', 'MMK', 'TZS', 'VND']);
const THREE = new Set(['KWD', 'JOD']);
const WIDE_SYMBOL = new Set(['ARS', 'AUD', 'CAD', 'CLP', 'COP', 'HKD', 'MXN', 'NZD', 'SGD']);
const LAKH = new Set(['BDT', 'INR', 'LKR', 'NPR', 'PKR']);

const cache = new Map();
function formatter(code, lang, digits) {
  const locale = lang === 'bn' ? 'bn-BD' : LAKH.has(code) ? 'en-IN' : 'en-US';
  const key = `${locale}/${code}/${digits}`;
  let f = cache.get(key);
  if (!f) {
    const options = { style: 'currency', currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits };
    try {
      f = new Intl.NumberFormat(locale, { ...options, currencyDisplay: WIDE_SYMBOL.has(code) ? 'symbol' : 'narrowSymbol' });
    } catch (error) {
      f = new Intl.NumberFormat(locale, options);
    }
    cache.set(key, f);
  }
  return f;
}

function digitsFor(amount, code) {
  const a = Math.abs(amount);
  if (NO_CENTS.has(code)) return 0;
  if (a >= 100) return 0;
  if (THREE.has(code) && a < 10) return 3;
  return 2;
}

function format(amount, code, lang = 'en', { whole = false } = {}) {
  const value = Math.abs(amount) < 0.0005 ? 0 : amount;
  let digits = digitsFor(value, code);
  if (whole && Math.abs(value - Math.round(value)) < 1e-9) digits = 0;
  return formatter(code, lang, digits).format(value);
}

// Two significant figures, so a converted price reads like a price.
function nice(value) {
  if (!(value > 0)) return 0;
  const step = 10 ** (Math.floor(Math.log10(value)) - 1);
  return Number((Math.round(value / step) * step).toPrecision(12));
}

function convert(amount, from, to, rates = RATES) {
  const a = rates[from] || RATES[from];
  const b = rates[to] || RATES[to];
  if (!a || !b) return amount;
  return (amount / a) * b;
}

function defaultPrice(code, rates) {
  return code === 'BDT' ? BASE.price : nice(convert(BASE.price, 'BDT', code, rates));
}

function defaultCost(id, code, rates) {
  const base = BASE.costs[id] || 0;
  return code === 'BDT' ? base : nice(convert(base, 'BDT', code, rates));
}

const ZONES = {
  'Asia/Dhaka': 'BDT', 'Asia/Kolkata': 'INR', 'Asia/Calcutta': 'INR', 'Asia/Karachi': 'PKR', 'Asia/Kathmandu': 'NPR',
  'Asia/Katmandu': 'NPR', 'Asia/Colombo': 'LKR', 'Asia/Kabul': 'AFN', 'Asia/Shanghai': 'CNY', 'Asia/Hong_Kong': 'HKD',
  'Asia/Tokyo': 'JPY', 'Asia/Seoul': 'KRW', 'Asia/Jakarta': 'IDR', 'Asia/Makassar': 'IDR', 'Asia/Kuala_Lumpur': 'MYR',
  'Asia/Singapore': 'SGD', 'Asia/Bangkok': 'THB', 'Asia/Ho_Chi_Minh': 'VND', 'Asia/Saigon': 'VND', 'Asia/Manila': 'PHP',
  'Asia/Yangon': 'MMK', 'Asia/Rangoon': 'MMK', 'Asia/Dubai': 'AED', 'Asia/Riyadh': 'SAR', 'Asia/Qatar': 'QAR',
  'Asia/Kuwait': 'KWD', 'Asia/Amman': 'JOD', 'Asia/Baghdad': 'IQD', 'Asia/Tehran': 'IRR', 'Europe/Istanbul': 'TRY',
  'Africa/Cairo': 'EGP', 'Africa/Casablanca': 'MAD', 'Africa/Lagos': 'NGN', 'Africa/Nairobi': 'KES', 'Africa/Accra': 'GHS',
  'Africa/Johannesburg': 'ZAR', 'Africa/Addis_Ababa': 'ETB', 'Africa/Dar_es_Salaam': 'TZS',
  'Europe/London': 'GBP', 'Europe/Zurich': 'CHF', 'Europe/Stockholm': 'SEK', 'Europe/Oslo': 'NOK', 'Europe/Copenhagen': 'DKK',
  'Europe/Warsaw': 'PLN', 'Europe/Moscow': 'RUB', 'Europe/Kyiv': 'UAH', 'Europe/Kiev': 'UAH',
  'America/Toronto': 'CAD', 'America/Vancouver': 'CAD', 'America/Edmonton': 'CAD', 'America/Winnipeg': 'CAD', 'America/Halifax': 'CAD',
  'America/Sao_Paulo': 'BRL', 'America/Mexico_City': 'MXN', 'America/Argentina/Buenos_Aires': 'ARS', 'America/Buenos_Aires': 'ARS',
  'America/Bogota': 'COP', 'America/Santiago': 'CLP', 'America/Lima': 'PEN',
  'Pacific/Auckland': 'NZD',
};

const REGIONS = {
  BD: 'BDT', IN: 'INR', PK: 'PKR', NP: 'NPR', LK: 'LKR', US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD', NZ: 'NZD',
  CN: 'CNY', JP: 'JPY', KR: 'KRW', ID: 'IDR', MY: 'MYR', SG: 'SGD', TH: 'THB', VN: 'VND', PH: 'PHP', AE: 'AED',
  SA: 'SAR', TR: 'TRY', EG: 'EGP', NG: 'NGN', KE: 'KES', ZA: 'ZAR', BR: 'BRL', MX: 'MXN', CH: 'CHF',
  DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', IE: 'EUR', PT: 'EUR', BE: 'EUR', AT: 'EUR', FI: 'EUR', GR: 'EUR',
};

// A first guess from the device's clock and language. No network, no location.
function detect(timeZone = '', locale = '') {
  if (ZONES[timeZone]) return ZONES[timeZone];
  if (timeZone.startsWith('Australia/')) return 'AUD';
  const region = (locale.split(/[-_]/)[1] || '').toUpperCase();
  if (timeZone.startsWith('Europe/')) return 'EUR';
  if (timeZone.startsWith('America/')) return REGIONS[region] || 'USD';
  return REGIONS[region] || 'USD';
}

function nameOf(code, lang = 'en') {
  try {
    return new Intl.DisplayNames([lang], { type: 'currency' }).of(code);
  } catch (error) {
    return code;
  }
}

module.exports = { RATES, RATES_DATE, CODES, BASE, format, nice, convert, defaultPrice, defaultCost, detect, nameOf };
