'use strict';

// Compares ways of changing a place. Each trial draws a day's rubbish and runs
// it through every option, so the options are compared on the same cups and
// the same paper (common random numbers).

const { createRng, mixSeed } = require('./rng.cjs');
const { makeQueue, runUnattended } = require('./session.cjs');
const { weigh } = require('./ledger.cjs');
const { ML_PER_MM } = require('./world.cjs');

const SCENARIOS = [
  { id: 'asis', cost: 0, daily: 0 },
  { id: 'drain', cost: 150, daily: 0 },
  { id: 'paper', cost: 120, daily: 0 },
  { id: 'wet', cost: 600, daily: 0 },
  { id: 'lid', cost: 100, daily: 0, needsRain: true },
  { id: 'twice', cost: 0, daily: 30 },
];

// A lid is only worth comparing where rain gets in.
const scenariosFor = (rainMm) => SCENARIOS.filter((s) => !s.needsRain || rainMm > 0);

const WET_TYPES = new Set(['cup', 'bottle', 'peel']);

// Splits one day's throws into the bins that each option would have.
// `follow` is the share of people who actually do the new thing.
function route(queue, scenario, seed, follow) {
  const chance = queue.map((_, i) => {
    const rng = createRng(mixSeed(seed, i, 4242));
    return [rng(), rng()];
  });
  let lostElsewhere = 0;

  if (scenario === 'drain') {
    const bin = queue.map((q, i) => {
      const pourable = (q.item.type === 'cup' || q.item.type === 'bottle') && !q.item.capped;
      return pourable && chance[i][0] < follow ? { ...q, item: { ...q.item, poured: true } } : q;
    });
    return { bins: [bin], lostElsewhere };
  }

  if (scenario === 'paper') {
    const mixed = [];
    const box = [];
    queue.forEach((q, i) => {
      const paper = q.item.type === 'news' || q.item.type === 'page' || q.item.type === 'carton';
      if (paper && chance[i][0] < follow) box.push(q);
      else if (!paper && WET_TYPES.has(q.item.type) && chance[i][1] < (1 - follow) * 0.15) box.push(q);
      else mixed.push(q);
    });
    return { bins: [mixed, box], lostElsewhere };
  }

  if (scenario === 'wet') {
    const dry = [];
    queue.forEach((q, i) => {
      if (WET_TYPES.has(q.item.type)) {
        if (chance[i][0] >= follow) dry.push(q);
      } else if (chance[i][1] < (1 - follow) * 0.1 && q.item.type !== 'can' && q.item.type !== 'wrapper') {
        lostElsewhere += 1; // paper thrown into the wet bin by mistake
        dry.push({ ...q, strayed: true });
      } else {
        dry.push(q);
      }
    });
    return { bins: [dry.filter((q) => !q.strayed)], strays: dry.filter((q) => q.strayed), lostElsewhere };
  }

  if (scenario === 'twice') {
    const half = Math.ceil(queue.length / 2);
    return { bins: [queue.slice(0, half), queue.slice(half)], lostElsewhere, soakScale: 0.5, rainScale: 0.5 };
  }

  // A lid is left open as often as people forget: on that fill all the rain
  // gets in, otherwise none of it.
  if (scenario === 'lid') {
    const forgot = createRng(mixSeed(seed, 555))() >= follow;
    return { bins: [queue], lostElsewhere, rainScale: forgot ? 1 : 0 };
  }

  return { bins: [queue], lostElsewhere };
}

const DRY_KG = { news: 0.09, page: 0.045, carton: 0.15 };

function snapshotOf(world, report) {
  const bodies = world.bodies.map((b) => {
    const pts = new Array(b.count * 2);
    for (let i = 0; i < b.count; i++) {
      pts[i * 2] = Math.round(world.x[b.start + i]);
      pts[i * 2 + 1] = Math.round(world.y[b.start + i]);
    }
    return {
      type: b.type,
      closed: b.closed,
      pts,
      spoiled: report.items[b.id].paper && !report.items[b.id].sellable,
    };
  });
  return { bodies };
}

// One trial of one option. rainMm is the rain on an open bin in a day.
function runTrial({ place, scenario, seed, follow, limit, absorbScale, rainMm = 0 }) {
  const queue = makeQueue(seed, place);
  const plan = route(queue, scenario, seed, follow);
  const rain = ((rainMm * ML_PER_MM) / Math.max(1, place.fillsPerDay)) * (plan.rainScale ?? 1);
  let paperKg = 0;
  let sellableKg = 0;
  let snapshot = null;
  for (const bin of plan.bins) {
    if (!bin.length) continue;
    const session = runUnattended(bin, {
      soak: Math.round(500 * (plan.soakScale || 1)),
      absorbScale,
      rain,
      rainSeed: mixSeed(seed, 31),
    });
    const report = weigh(session.world, { limit });
    paperKg += report.paperKg;
    sellableKg += report.sellableKg;
    if (!snapshot) snapshot = snapshotOf(session.world, report);
  }
  for (const stray of plan.strays || []) paperKg += DRY_KG[stray.item.type] || 0;
  return { scenario, seed, paperKg, sellableKg, snapshot };
}

function mean(xs) {
  return xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
}

// Percentile bootstrap of the mean of paired differences.
function interval(diffs, seed = 11, resamples = 2000) {
  if (diffs.length < 2) return [-Infinity, Infinity];
  const rng = createRng(seed);
  const means = new Float64Array(resamples);
  for (let r = 0; r < resamples; r++) {
    let t = 0;
    for (let i = 0; i < diffs.length; i++) t += diffs[rng.int(diffs.length)];
    means[r] = t / diffs.length;
  }
  means.sort();
  return [means[Math.floor(resamples * 0.025)], means[Math.ceil(resamples * 0.975) - 1]];
}

// trials: results from runTrial. Returns one row per scenario present.
function summarise(trials, { price, fillsPerDay, daysPerMonth = 26, costs = {} }) {
  const bySeed = new Map();
  for (const t of trials) {
    if (!bySeed.has(t.seed)) bySeed.set(t.seed, {});
    bySeed.get(t.seed)[t.scenario] = t;
  }
  const rows = [];
  for (const sc of SCENARIOS) {
    const diffs = [];
    const kept = [];
    for (const group of bySeed.values()) {
      if (group[sc.id]) kept.push(group[sc.id].sellableKg);
      if (group[sc.id] && group.asis) diffs.push(group[sc.id].sellableKg - group.asis.sellableKg);
    }
    if (!kept.length) continue;
    const perMonth = fillsPerDay * daysPerMonth;
    const gainKg = mean(diffs) * perMonth;
    const [lo, hi] = interval(diffs);
    const setup = costs[sc.id]?.cost ?? sc.cost;
    const daily = costs[sc.id]?.daily ?? sc.daily;
    const netDay = (gainKg * price) / daysPerMonth - daily;
    const clear = sc.id !== 'asis' && lo > 0;
    rows.push({
      id: sc.id,
      trials: diffs.length,
      keptKg: mean(kept) * perMonth,
      gainKg,
      gainLoKg: lo * perMonth,
      gainHiKg: hi * perMonth,
      gainValue: gainKg * price,
      netValue: gainKg * price - daily * daysPerMonth,
      setup,
      daily,
      clear,
      paybackDays: clear && netDay > 0 ? (setup ? Math.ceil(setup / netDay) : 0) : null,
    });
  }
  return rows;
}

// The option to recommend: a clear gain that earns the most over a year after
// its cost. Null when nothing is clearly better than doing nothing.
function recommend(rows) {
  let best = null;
  let bestYear = 0;
  for (const r of rows) {
    if (!r.clear) continue;
    const year = r.netValue * 12 - r.setup;
    if (year > bestYear) {
      best = r;
      bestYear = year;
    }
  }
  return best;
}

module.exports = { SCENARIOS, scenariosFor, route, runTrial, summarise, recommend, interval, mean };
