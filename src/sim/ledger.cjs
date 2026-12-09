'use strict';

// The books: what in this bin can still be sold, and which spill is to blame
// for what cannot.

const { MAX_SOURCES } = require('./world.cjs');

const DEFAULTS = {
  price: 15, // taka per kg of dry sorted paper
  limit: 0.1, // grams of added water per gram of paper before a buyer says no
};

function weigh(world, options = {}) {
  const { price, limit } = { ...DEFAULTS, ...options };
  const sources = world.sources.map((s) => ({
    id: s.id,
    kind: s.kind,
    label: s.label,
    n: s.n,
    bodyId: s.bodyId,
    grams: s.grams,
    drained: world.drained[s.id],
    sealed: world.sealed[s.id],
    soaked: 0,
    reached: [],
    cost: 0,
    spoiledKg: 0,
  }));

  const items = [];
  let paperKg = 0;
  let sellableKg = 0;

  for (const body of world.bodies) {
    const from = new Float64Array(sources.length);
    let water = 0;
    if (body.capTotal > 0) {
      for (let p = body.start; p < body.start + body.count; p++) {
        water += world.water[p];
        for (let s = 0; s < sources.length; s++) from[s] += world.mix[p * MAX_SOURCES + s];
      }
    }
    const paper = body.def.family === 'paper';
    const ratio = body.def.dry > 0 ? water / body.def.dry : 0;
    const dryKg = body.def.dry / 1000;
    const sellable = paper && ratio <= limit;
    if (paper) {
      paperKg += dryKg;
      if (sellable) sellableKg += dryKg;
    }
    for (let s = 0; s < sources.length; s++) {
      if (from[s] <= 0) continue;
      sources[s].soaked += from[s];
      // A peel holding its own moisture has not "reached" anything yet.
      if (sources[s].bodyId !== body.id && from[s] >= 0.35) sources[s].reached.push(body.id);
      if (paper && !sellable) {
        const share = from[s] / water;
        sources[s].cost += share * dryKg * price;
        sources[s].spoiledKg += share * dryKg;
      }
    }
    items.push({ id: body.id, type: body.type, name: body.def.name, paper, water, ratio, dryKg, sellable, from });
  }

  return {
    items,
    sources,
    price,
    limit,
    paperKg,
    sellableKg,
    spoiledKg: paperKg - sellableKg,
    value: sellableKg * price,
    lost: (paperKg - sellableKg) * price,
  };
}

// The spill that did the most damage, or null if nothing has been spoiled.
function worstSource(report) {
  let worst = null;
  for (const s of report.sources) if (s.cost > 0 && (!worst || s.cost > worst.cost)) worst = s;
  return worst;
}

module.exports = { weigh, worstSource, DEFAULTS };
