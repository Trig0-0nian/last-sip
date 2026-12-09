'use strict';

// The model: water is never made or lost, a log replays exactly, and the
// comparison gives the same answer for the same inputs.

const test = require('node:test');
const assert = require('node:assert/strict');
const { World, GEOM, ML_PER_MM, MAX_RAIN } = require('../src/sim/world.cjs');
const { Session, PLACES, makeQueue, runUnattended, customPlace } = require('../src/sim/session.cjs');
const { weigh, worstSource } = require('../src/sim/ledger.cjs');
const { runTrial, summarise, recommend, scenariosFor, interval } = require('../src/sim/study.cjs');

function filled(seed, { rain = 0, frames = 1500 } = {}) {
  const session = new Session({ queue: makeQueue(seed, PLACES.canteen), interval: 24 });
  for (let f = 0; f < frames; f++) {
    if (rain && f === 900) session.rain(rain, 7);
    session.tick();
  }
  return session;
}

function balanceError(world) {
  const b = world.waterBalance();
  return Math.abs(b.added - (b.inSolids + b.loose + b.drained + b.sealed));
}

test('every gram of liquid is accounted for', () => {
  const session = filled(3);
  session.world.soak(300);
  assert.ok(balanceError(session.world) < 1e-6);
});

test('rain is accounted for too, at any amount', () => {
  for (const grams of [0, 160, 480, 900]) {
    const session = filled(5, { rain: grams, frames: 1400 });
    session.world.soak(200);
    const b = session.world.waterBalance();
    assert.ok(balanceError(session.world) < 1e-6, `balance with ${grams} g`);
    const rain = session.world.sources.find((s) => s.kind === 'rain');
    if (grams) assert.ok(Math.abs(rain.grams - grams) < 1e-6, `all ${grams} g of rain fell`);
    else assert.equal(rain, undefined);
    assert.ok(b.added > 0);
  }
});

test('rain is capped at what an open bin can catch', () => {
  const world = new World();
  world.startRain(5000, 1);
  world.startRain(5000, 1);
  for (let f = 0; f < 600; f++) world.step();
  assert.ok(Math.abs(world.sources[world.rainSource].grams - MAX_RAIN) < 1e-6);
  assert.equal(ML_PER_MM, 160);
});

test('a log replays to the same bin, to the last decimal', () => {
  const a = filled(11, { rain: 320 });
  const b = new Session({ events: a.log });
  while (b.world.frame < a.world.frame) b.tick();
  assert.deepEqual(Array.from(b.world.x.subarray(0, a.world.n)), Array.from(a.world.x.subarray(0, a.world.n)));
  assert.deepEqual(Array.from(b.world.water.subarray(0, a.world.n)), Array.from(a.world.water.subarray(0, a.world.n)));
});

test('pouring a cup out first sends its tea to the drain', () => {
  const a = filled(12);
  const cup = a.world.sources.find((s) => s.kind === 'cup' && s.grams > 5);
  const ghost = a.counterfactual(cup.bodyId);
  while (ghost.world.frame < a.world.frame) ghost.tick();
  assert.ok(ghost.world.drained[cup.id] >= cup.grams - 2.5);
});

test('the same bin with a lid on has no rain in it', () => {
  const a = filled(4, { rain: 480 });
  const ghost = a.counterfactual(-1);
  while (ghost.world.frame < a.world.frame) ghost.tick();
  assert.equal(ghost.world.sources.find((s) => s.kind === 'rain'), undefined);
  const wet = weigh(a.world).spoiledKg;
  const dry = weigh(ghost.world).spoiledKg;
  assert.ok(dry <= wet + 1e-9, 'a lid does not make things wetter');
});

test('nothing falls through the walls', () => {
  const session = filled(21);
  const w = session.world;
  for (let p = 0; p < w.n; p++) {
    assert.ok(w.y[p] <= GEOM.ground + 1, 'above the ground');
    assert.ok(w.x[p] > GEOM.xMin - 1 && w.x[p] < GEOM.xMax + 1, 'inside the world');
  }
});

test('the blame adds up to what was lost', () => {
  const session = filled(9, { rain: 160 });
  session.world.soak(400);
  const r = weigh(session.world, { price: 15, limit: 0.1 });
  const blamed = r.sources.reduce((t, s) => t + s.cost, 0);
  assert.ok(Math.abs(blamed - r.lost) < 1e-6);
  if (r.lost > 0) assert.ok(worstSource(r));
});

test('a bin can be built from counted things', () => {
  const place = customPlace({ cup: 6, news: 4, page: '3', can: -2 });
  assert.equal(place.items, 13);
  assert.deepEqual(place.mix, { cup: 6, news: 4, page: 3 });
  assert.equal(customPlace({}), null);
  assert.equal(customPlace({ cup: 90 }).items, 42);
  const session = runUnattended(makeQueue(1, place), { soak: 100 });
  assert.equal(session.world.bodies.length, 13);
});

test('a lid is only offered when it rains', () => {
  assert.ok(!scenariosFor(0).some((s) => s.id === 'lid'));
  assert.ok(scenariosFor(2).some((s) => s.id === 'lid'));
});

test('the comparison is repeatable and finds the bucket', () => {
  const run = () => {
    const trials = [];
    for (let d = 1; d <= 4; d++) {
      for (const scenario of ['asis', 'drain']) {
        trials.push(runTrial({ place: PLACES.stall, scenario, seed: (d * 7919) % 100003, follow: 0.8, limit: 0.1, absorbScale: 1 }));
      }
    }
    return summarise(trials, { price: 15, fillsPerDay: 4 });
  };
  const a = run();
  const b = run();
  assert.deepEqual(a, b);
  const drain = a.find((r) => r.id === 'drain');
  assert.ok(drain.gainKg > 0, 'pouring out helps');
  const best = recommend(a);
  if (best) assert.equal(best.id, 'drain');
});

test('rain in the comparison makes the bin wetter', () => {
  const base = { place: PLACES.office, scenario: 'asis', seed: 77, follow: 0.6, limit: 0.1, absorbScale: 1 };
  const dry = runTrial({ ...base, rainMm: 0 });
  const wet = runTrial({ ...base, rainMm: 4 });
  assert.ok(wet.sellableKg <= dry.sellableKg);
});

test('the bootstrap interval holds the mean', () => {
  const xs = [1, 2, 3, 4, 5, 6];
  const [lo, hi] = interval(xs);
  assert.ok(lo < 3.5 && hi > 3.5);
});
