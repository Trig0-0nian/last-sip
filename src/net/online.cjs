'use strict';

// Everything that needs a connection. Free services with no key and no
// account. Nothing here runs unless the page asks for it, and a location is
// rounded to about a kilometre before it is sent anywhere.

const RATES_URL = 'https://open.er-api.com/v6/latest/USD';
const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';
const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const roundCoord = (v) => Math.round(Number(v) * 100) / 100;

async function getJson(url, { timeout = 12000, ...options } = {}) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeout);
  try {
    const response = await fetch(url, { ...options, signal: stop.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

// Exchange rates -------------------------------------------------------------

function parseRates(json) {
  if (!json || json.result !== 'success' || !json.rates || !(json.rates.BDT > 0)) throw new Error('Bad rates');
  const table = {};
  for (const [code, v] of Object.entries(json.rates)) if (v > 0) table[code] = v;
  return { at: (json.time_last_update_unix || 0) * 1000 || Date.now(), fetched: Date.now(), table };
}

const fetchRates = async () => parseRates(await getJson(RATES_URL));

// Places by name -------------------------------------------------------------

function parsePlaces(json) {
  return ((json && json.results) || [])
    .filter((r) => Number.isFinite(r.latitude) && Number.isFinite(r.longitude))
    .map((r) => ({
      name: String(r.name || ''),
      region: [r.admin1, r.country].filter(Boolean).join(', '),
      lat: roundCoord(r.latitude),
      lon: roundCoord(r.longitude),
    }));
}

async function findPlace(name, lang = 'en') {
  const q = new URLSearchParams({ name, count: '6', language: lang, format: 'json' });
  return parsePlaces(await getJson(`${GEO_URL}?${q}`));
}

// Weather --------------------------------------------------------------------

function parseWeather(json) {
  const c = json && json.current;
  const d = json && json.daily;
  if (!c || !d || !Array.isArray(d.time)) throw new Error('Bad forecast');
  return {
    fetched: Date.now(),
    temp: Number(c.temperature_2m),
    humidity: Number(c.relative_humidity_2m),
    days: d.time.map((date, i) => ({
      date: String(date),
      mm: Math.max(0, Number(d.precipitation_sum[i]) || 0),
      chance: Number(d.precipitation_probability_max?.[i] ?? 0) || 0,
      high: Number(d.temperature_2m_max[i]),
    })),
  };
}

async function fetchWeather(lat, lon) {
  const q = new URLSearchParams({
    latitude: String(roundCoord(lat)),
    longitude: String(roundCoord(lon)),
    current: 'temperature_2m,relative_humidity_2m',
    daily: 'precipitation_sum,precipitation_probability_max,temperature_2m_max',
    timezone: 'auto',
    forecast_days: '5',
  });
  return parseWeather(await getJson(`${WEATHER_URL}?${q}`));
}

// Buyers and recycling points -------------------------------------------------

function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Radians clockwise from north.
function bearing(a, b) {
  const rad = Math.PI / 180;
  const y = Math.sin((b.lon - a.lon) * rad) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lon - a.lon) * rad);
  return (Math.atan2(y, x) + Math.PI * 2) % (Math.PI * 2);
}

const nearbyQuery = (lat, lon, metres) => {
  const around = `(around:${Math.round(metres)},${lat},${lon})`;
  return `[out:json][timeout:20];(nwr["amenity"="recycling"]${around};nwr["shop"="scrap_yard"]${around};nwr["industrial"="scrap_yard"]${around};nwr["shop"="scrap_dealer"]${around};);out center 120;`;
};

const phoneOf = (v) => {
  const first = String(v || '').split(';')[0].trim();
  return /^\+?[0-9 ()./-]{5,24}$/.test(first) ? first : '';
};

// What OpenStreetMap knows, sorted by distance. Places that list what they
// take and leave out paper are dropped.
function parseNearby(json, from) {
  const seen = new Set();
  const out = [];
  for (const e of (json && json.elements) || []) {
    const lat = e.lat ?? e.center?.lat;
    const lon = e.lon ?? e.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const tags = e.tags || {};
    const takes = Object.keys(tags).filter((k) => k.startsWith('recycling:') && tags[k] === 'yes');
    const paper = tags['recycling:paper'] === 'yes' || tags['recycling:cardboard'] === 'yes' || tags['recycling:newspaper'] === 'yes';
    if (tags['recycling:paper'] === 'no') continue;
    if (!paper && takes.length) continue;
    const buyer = tags.amenity !== 'recycling' || tags.recycling_type === 'centre';
    const id = `${e.type}/${e.id}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const at = { lat, lon };
    out.push({
      id,
      name: String(tags.name || tags['name:en'] || tags.operator || ''),
      kind: buyer ? 'dealer' : 'point',
      paper,
      lat,
      lon,
      km: distanceKm(from, at),
      bearing: bearing(from, at),
      phone: phoneOf(tags.phone || tags['contact:phone']),
      hours: String(tags.opening_hours || ''),
    });
  }
  return out.sort((a, b) => a.km - b.km).slice(0, 25);
}

async function fetchNearby(lat, lon, km) {
  const from = { lat: roundCoord(lat), lon: roundCoord(lon) };
  const body = new URLSearchParams({ data: nearbyQuery(from.lat, from.lon, km * 1000) });
  let failure = null;
  for (const url of OVERPASS_URLS) {
    try {
      return parseNearby(await getJson(url, { method: 'POST', body, timeout: 25000 }), from);
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

module.exports = {
  getJson, roundCoord, parseRates, fetchRates, parsePlaces, findPlace, parseWeather, fetchWeather,
  distanceKm, bearing, nearbyQuery, parseNearby, fetchNearby,
};
