'use strict';

// One bin from empty to collection. Everything that happens to it is written
// to a log, which is enough to play the same bin again with one thing changed.

const { World } = require('./world.cjs');
const { createRng, mixSeed } = require('./rng.cjs');

const SPAWN_Y = 64;

const PLACES = {
  canteen: {
    name: 'School canteen',
    mix: { news: 0.1, page: 0.2, carton: 0.1, cup: 0.26, bottle: 0.16, can: 0.04, peel: 0.08, wrapper: 0.06 },
    items: 40, leftoverShare: 0.6, leftoverMl: 30, fillsPerDay: 3,
  },
  office: {
    name: 'Office floor',
    mix: { news: 0.2, page: 0.3, carton: 0.12, cup: 0.2, bottle: 0.1, can: 0.02, peel: 0.02, wrapper: 0.04 },
    items: 40, leftoverShare: 0.5, leftoverMl: 25, fillsPerDay: 1,
  },
  stall: {
    name: 'Tea stall corner',
    mix: { news: 0.14, page: 0.06, carton: 0.12, cup: 0.42, bottle: 0.06, peel: 0.08, wrapper: 0.12 },
    items: 42, leftoverShare: 0.7, leftoverMl: 18, fillsPerDay: 4,
  },
  hall: {
    name: 'Student hostel',
    mix: { news: 0.12, page: 0.14, carton: 0.14, cup: 0.16, bottle: 0.16, can: 0.06, peel: 0.16, wrapper: 0.06 },
    items: 40, leftoverShare: 0.5, leftoverMl: 35, fillsPerDay: 2,
  },
};

// Exact proportions in a seeded order, so every run of a place has the same
// things in it and only the way they land differs.
function bagOf(mix, count, rng) {
  const total = Object.values(mix).reduce((a, b) => a + b, 0);
  const quota = Object.entries(mix).map(([type, w]) => {
    const exact = (w / total) * count;
    return { type, n: Math.floor(exact), rem: exact - Math.floor(exact) };
  });
  let placed = quota.reduce((a, q) => a + q.n, 0);
  quota.slice().sort((a, b) => b.rem - a.rem).forEach((q) => {
    if (placed < count) {
      q.n++;
      placed++;
    }
  });
  const bag = [];
  for (const q of quota) for (let i = 0; i < q.n; i++) bag.push(q.type);
  for (let i = bag.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag;
}

// Describes one thing about to be thrown away, and how it is thrown.
function makeItem(type, seed, index, place) {
  const rng = createRng(mixSeed(seed, index, 77));
  const item = { type, shapeSeed: mixSeed(seed, index, 5), ml: 0, capped: false, poured: false };
  const has = rng();
  const amount = rng.range(0.6, 1.4);
  const lid = rng();
  if (type === 'cup' && has < place.leftoverShare) item.ml = place.leftoverMl * amount;
  if (type === 'bottle' && has < place.leftoverShare * 0.7) {
    item.ml = place.leftoverMl * amount;
    item.capped = lid < 0.5;
  }
  if (type === 'peel') item.ml = 16 * amount;
  const turn = type === 'cup' ? 2.5 : type === 'bottle' ? 1.9 : type === 'can' ? 1.6 : 0.8;
  const at = {
    x: rng.range(78, 362),
    y: SPAWN_Y,
    angle: rng.range(-turn, turn),
    vx: rng.range(-90, 90),
    vy: 140,
  };
  return { item, at };
}

function makeQueue(seed, place, opening = []) {
  const rng = createRng(mixSeed(seed, 9001));
  const bag = bagOf(place.mix, place.items, rng);
  // The opening items are pulled to the front without changing the totals.
  const front = [];
  for (const type of opening) {
    const i = bag.indexOf(type);
    if (i >= 0) front.push(bag.splice(i, 1)[0]);
  }
  return front.concat(bag).map((type, index) => makeItem(type, seed, index, place));
}

class Session {
  constructor({ queue = [], interval = 36, events = null, absorbScale = 1 } = {}) {
    this.absorbScale = absorbScale;
    this.world = new World({ absorbScale });
    this.queue = queue.slice();
    this.total = queue.length;
    this.fed = 0;
    this.interval = interval;
    this.nextFeed = 8;
    this.feeding = !events && queue.length > 0;
    this.pourFirst = false;
    this.log = [];
    this.replay = events;
    this.cursor = 0;
  }

  record(event) {
    if (!this.replay) this.log.push({ f: this.world.frame, ...event });
  }

  apply(event) {
    const w = this.world;
    switch (event.k) {
      case 'spawn':
        w.addBody(event.item, event.at);
        break;
      case 'grab':
        w.grab = { p: event.p, tx: event.x, ty: event.y, spin: 0 };
        break;
      case 'drag':
        if (w.grab) {
          w.grab.tx = event.x;
          w.grab.ty = event.y;
          w.grab.spin = event.spin;
        }
        break;
      case 'release':
        w.grab = null;
        break;
      case 'rain':
        w.startRain(event.g, event.seed);
        break;
      default:
        throw new Error(`Unknown event ${event.k}`);
    }
  }

  act(event) {
    this.record(event);
    this.apply(event);
  }

  spawn(item, at) {
    const dressed = { ...item, poured: item.poured || (this.pourFirst && !item.capped && item.type !== 'peel') };
    this.act({ k: 'spawn', item: dressed, at: { ...at } });
  }

  rain(grams, seed = 5) {
    this.act({ k: 'rain', g: grams, seed });
  }

  grab(p, x, y) {
    this.act({ k: 'grab', p, x, y });
  }

  drag(x, y, spin = 0) {
    const g = this.world.grab;
    if (!g || (g.tx === x && g.ty === y && g.spin === spin)) return;
    this.act({ k: 'drag', x, y, spin });
  }

  release() {
    if (this.world.grab) this.act({ k: 'release' });
  }

  get finished() {
    return this.fed >= this.total;
  }

  tick() {
    if (this.replay) {
      while (this.cursor < this.replay.length && this.replay[this.cursor].f <= this.world.frame) {
        this.apply(this.replay[this.cursor++]);
      }
    } else if (this.feeding && this.world.frame >= this.nextFeed && this.fed < this.total) {
      const next = this.queue[this.fed++];
      this.spawn(next.item, next.at);
      this.nextFeed = this.world.frame + this.interval;
    }
    this.world.step();
  }

  // The same bin, the same throws, with one container emptied before it went in.
  // A body id of -1 is the rain: the same bin, with a lid on.
  counterfactual(bodyId) {
    if (bodyId < 0) {
      return new Session({ events: this.log.filter((e) => e.k !== 'rain'), absorbScale: this.absorbScale });
    }
    let seen = 0;
    const events = this.log.map((e) => {
      if (e.k !== 'spawn') return e;
      const mine = seen++ === bodyId;
      if (!mine) return e;
      const item = e.item.type === 'peel'
        ? { ...e.item, ml: 0 }
        : { ...e.item, poured: true, capped: false };
      return { ...e, item };
    });
    return new Session({ events, absorbScale: this.absorbScale });
  }
}

// Runs a whole list of throws with nobody watching, then lets the bin sit
// until collection.
function runUnattended(queue, { interval = 24, settle = 100, soak = 500, absorbScale = 1, rain = 0, rainSeed = 5 } = {}) {
  const session = new Session({ queue, interval, absorbScale });
  const filled = 8 + queue.length * interval;
  const frames = filled + settle + (rain > 0 ? Math.ceil(Math.min(rain, 900) / 4.5) : 0);
  for (let f = 0; f < frames; f++) {
    if (rain > 0 && f === filled) session.rain(rain, rainSeed);
    session.tick();
  }
  session.world.soak(soak);
  return session;
}

// A place built from what is really in someone's bin (typed or from a photo).
function customPlace(counts) {
  const mix = {};
  let items = 0;
  for (const [type, n] of Object.entries(counts || {})) {
    const k = Math.max(0, Math.min(42, Math.round(Number(n) || 0)));
    if (k) mix[type] = k;
    items += k;
  }
  if (!items) return null;
  const total = Math.min(42, items);
  return { name: 'My own bin', mix, items: total, leftoverShare: 0.6, leftoverMl: 30, fillsPerDay: 2 };
}

module.exports = { Session, PLACES, makeQueue, makeItem, bagOf, runUnattended, customPlace, SPAWN_Y };
