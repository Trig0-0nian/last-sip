'use strict';

// A two dimensional particle world, built for one job: things falling into a
// bin while liquid moves through them.
//
//   solids   position based dynamics with small substeps. Sheets are chains
//            with distance and bending constraints, rigid things use shape
//            matching, so every object shares one contact solver.
//   liquid   double density relaxation (Clavet et al. 2005).
//   soaking  capillary flow between touching particles, with gravity, and a
//            record of which source each gram of water came from.
//
// Nothing here touches the DOM, so the same code runs in the page, in a web
// worker and under `node --test`.

const { CATALOGUE, ML_PER_DROP, shapeOf } = require('./items.cjs');
const { createRng } = require('./rng.cjs');

const R = 6; // solid particle radius
const RF = 3.6; // liquid particle radius
const HF = 14; // liquid interaction radius
const DT = 1 / 60;
const SUB = 8;
const GRAVITY = 2200;
const VMAX = 1700; // keeps motion per substep under one radius
const MU_S = 0.62;
const MU_K = 0.42;

const MAX_SOLID = 3000;
const MAX_DROPS = 1400;
const MAX_SOURCES = 40;

// Rain lands on the 40 cm square mouth of the bin: 1 mm of rain is 160 g.
const ML_PER_MM = 160;
const MAX_RAIN = 900; // grams, enough to drown any pile
const RAIN_DROPS_PER_FRAME = 3;

const LIQ_STIFF = 0.045;
const LIQ_NEAR = 0.11;
const LIQ_REST = 3.0;

const ABSORB_PER_FRAME = 0.09; // grams a dry particle can take from a drop
const WICK_INSIDE = 0.05;
const WICK_ACROSS = 0.022;
const WICK_GRAVITY = 0.05;

const GEOM = {
  xMin: -40,
  xMax: 640,
  yMin: -460,
  ground: 700,
  bin: { l: 0, r: 440, rim: 250 },
  drain: { l: 492, r: 596, rim: 586 },
  wall: 4,
};

const SEGMENTS = [
  [GEOM.bin.l, GEOM.bin.rim],
  [GEOM.bin.r, GEOM.bin.rim],
  [GEOM.drain.l, GEOM.drain.rim],
  [GEOM.drain.r, GEOM.drain.rim],
];

const CELL = 14;
const GX0 = GEOM.xMin - 2 * CELL;
const GY0 = GEOM.yMin - 2 * CELL;
const COLS = Math.ceil((GEOM.xMax - GEOM.xMin) / CELL) + 5;
const ROWS = Math.ceil((GEOM.ground - GEOM.yMin) / CELL) + 5;

function cellX(x) {
  const c = ((x - GX0) / CELL) | 0;
  return c < 1 ? 1 : c > COLS - 2 ? COLS - 2 : c;
}

function cellY(y) {
  const c = ((y - GY0) / CELL) | 0;
  return c < 1 ? 1 : c > ROWS - 2 ? ROWS - 2 : c;
}

const f64 = (n) => new Float64Array(n);
const i32 = (n) => new Int32Array(n);

class World {
  constructor({ absorbScale = 1 } = {}) {
    this.absorbScale = absorbScale; // from the strip test in the field kit
    this.n = 0;
    this.x = f64(MAX_SOLID);
    this.y = f64(MAX_SOLID);
    this.px = f64(MAX_SOLID);
    this.py = f64(MAX_SOLID);
    this.vx = f64(MAX_SOLID);
    this.vy = f64(MAX_SOLID);
    this.inv = f64(MAX_SOLID);
    this.owner = i32(MAX_SOLID);
    this.local = i32(MAX_SOLID);
    this.cap = f64(MAX_SOLID);
    this.water = f64(MAX_SOLID);
    this.residual = f64(MAX_SOLID);
    this.mix = f64(MAX_SOLID * MAX_SOURCES); // water by source, per particle

    this.nd = 0;
    this.dx = f64(MAX_DROPS);
    this.dy = f64(MAX_DROPS);
    this.dpx = f64(MAX_DROPS);
    this.dpy = f64(MAX_DROPS);
    this.dvx = f64(MAX_DROPS);
    this.dvy = f64(MAX_DROPS);
    this.dm = f64(MAX_DROPS); // grams
    this.dsrc = i32(MAX_DROPS);

    this.bodies = [];
    this.sources = [];
    this.drained = f64(MAX_SOURCES);
    this.sealed = f64(MAX_SOURCES);
    this.frame = 0;
    this.grab = null;
    this.rain = null;
    this.rainSource = -1;
    this.events = []; // impacts and soaks for the sound layer, drained by the UI
    this.collectEvents = false;

    this.headS = i32(COLS * ROWS);
    this.nextS = i32(MAX_SOLID);
    this.headD = i32(COLS * ROWS);
    this.nextD = i32(MAX_DROPS);

    this.pairA = i32(40000);
    this.pairB = i32(40000);
    this.pairQ = f64(40000);
    this.pairR = f64(40000);
    this.outSum = f64(MAX_SOLID);
    this.inSum = f64(MAX_SOLID);

    this._nb = i32(128);
    this._nq = f64(128);
  }

  addSource(kind, label, bodyId, grams) {
    if (this.sources.length >= MAX_SOURCES) return MAX_SOURCES - 1;
    const id = this.sources.length;
    const n = 1 + this.sources.filter((q) => q.kind === kind).length;
    this.sources.push({ id, kind, label, bodyId, grams, n });
    return id;
  }

  // Rain falls into the open bin over the next few seconds. It is one more
  // named source, so its damage is traced like any cup's.
  startRain(grams, seed) {
    if (this.rainSource < 0) this.rainSource = this.addSource('rain', 'Rain', -1, 0);
    if (!this.rain) this.rain = { left: 0, total: 0, rng: createRng(seed) };
    const more = Math.max(0, Math.min(grams, MAX_RAIN - this.rain.total));
    this.rain.left += more;
    this.rain.total += more;
  }

  get raining() {
    return !!this.rain && this.rain.left > 1e-9;
  }

  fall() {
    if (!this.raining) return;
    const { rng } = this.rain;
    for (let i = 0; i < RAIN_DROPS_PER_FRAME && this.rain.left > 1e-9; i++) {
      const grams = Math.min(ML_PER_DROP, this.rain.left);
      this.rain.left -= grams;
      this.sources[this.rainSource].grams += grams;
      this.addDrop(rng.range(GEOM.bin.l + 12, GEOM.bin.r - 12), rng.range(-30, 40), rng.range(-20, 20), rng.range(480, 620), grams, this.rainSource);
    }
  }

  /**
   * item  { type, shapeSeed, ml, capped, poured }
   * at    { x, y, angle, vx, vy }
   * Returns the new body, or null if the world is full.
   */
  addBody(item, at) {
    const def = CATALOGUE[item.type];
    const shape = shapeOf(item.type, item.shapeSeed, item.capped);
    const count = shape.pts.length;
    if (this.n + count > MAX_SOLID) return null;

    let mx = 0;
    let my = 0;
    for (const [qx, qy] of shape.pts) {
      mx += qx;
      my += qy;
    }
    mx /= count;
    my /= count;

    const start = this.n;
    const id = this.bodies.length;
    const rest = f64(count * 2);
    const c = Math.cos(at.angle || 0);
    const s = Math.sin(at.angle || 0);
    const scale = def.family === 'paper' ? this.absorbScale : 1;
    const capEach = (def.absorb * def.dry * scale) / count;

    for (let i = 0; i < count; i++) {
      const qx = shape.pts[i][0] - mx;
      const qy = shape.pts[i][1] - my;
      rest[i * 2] = qx;
      rest[i * 2 + 1] = qy;
      const p = start + i;
      this.x[p] = this.px[p] = at.x + c * qx - s * qy;
      this.y[p] = this.py[p] = at.y + s * qx + c * qy;
      this.vx[p] = at.vx || 0;
      this.vy[p] = at.vy || 0;
      this.owner[p] = id;
      this.local[p] = i;
      this.cap[p] = capEach;
      this.water[p] = 0;
      this.residual[p] = def.residual;
    }
    this.n += count;

    const stretch = [];
    const bend = [];
    const span = (a, b) => Math.hypot(rest[a * 2] - rest[b * 2], rest[a * 2 + 1] - rest[b * 2 + 1]);
    for (let i = 0; i + 1 < count; i++) stretch.push(start + i, start + i + 1, span(i, i + 1));
    if (shape.closed) stretch.push(start + count - 1, start, span(count - 1, 0));
    if (def.bend > 0) {
      for (let i = 0; i + 2 < count; i++) bend.push(start + i, start + i + 2, span(i, i + 2));
      for (let i = 0; i + 4 < count; i += 2) bend.push(start + i, start + i + 4, span(i, i + 4) * 0.995);
    }

    const body = {
      id,
      type: item.type,
      def,
      start,
      count,
      closed: shape.closed,
      rest,
      offset: [mx, my],
      stretch,
      bend,
      well: shape.well || null,
      selfCollide: def.rigid === 0,
      capTotal: capEach * count,
      water: 0,
      angle: at.angle || 0,
      source: -1,
      capped: !!item.capped,
      poured: !!item.poured,
      born: this.frame,
      speed: 0,
    };
    this.bodies.push(body);
    this.updateMass(body);
    this.fillWithLiquid(body, item);
    return body;
  }

  fillWithLiquid(body, item) {
    const ml = item.ml || 0;
    if (ml <= 0) return;
    if (body.type === 'peel') {
      body.source = this.addSource('peel', 'Banana peel', body.id, ml);
      const each = ml / body.count;
      for (let i = 0; i < body.count; i++) {
        const p = body.start + i;
        this.water[p] += each;
        this.mix[p * MAX_SOURCES + body.source] += each;
      }
      body.water = ml;
      this.updateMass(body);
      return;
    }
    if (!body.well) return;
    const number = 1 + this.sources.filter((q) => q.kind === body.type).length;
    // (the same number is kept on the source, for translation)
    const label = `${body.type === 'cup' ? 'Cup' : 'Bottle'} ${number}`;
    body.source = this.addSource(body.type, label, body.id, ml);
    if (body.capped) {
      this.sealed[body.source] += ml;
      return;
    }
    // Poured first: everything goes down the drain except a clinging film.
    let held = ml;
    if (body.poured) {
      const film = Math.min(ml, ML_PER_DROP);
      this.drained[body.source] += ml - film;
      held = film;
    }
    const { top, bottom, halfTop, halfBottom } = body.well;
    const c = Math.cos(body.angle);
    const s = Math.sin(body.angle);
    const [mx, my] = body.offset;
    const centre = this.centreOf(body);

    let left = held;
    let row = 0;
    while (left > 1e-9 && row < 40) {
      const ly = bottom - row * 6.4;
      const t = Math.min(1, Math.max(0, (bottom - ly) / (bottom - top)));
      const half = halfBottom + (halfTop - halfBottom) * t;
      for (let lx = -half + (row % 2) * 3; lx <= half && left > 1e-9; lx += 6.6) {
        const grams = Math.min(ML_PER_DROP, left);
        const qx = lx - mx;
        const qy = ly - my;
        this.addDrop(centre.x + c * qx - s * qy, centre.y + s * qx + c * qy, this.vx[body.start], this.vy[body.start], grams, body.source);
        left -= grams;
      }
      row++;
    }
    if (left > 1e-9) this.drained[body.source] += left;
  }

  addDrop(x, y, vx, vy, grams, source) {
    if (this.nd >= MAX_DROPS) {
      this.drained[source] += grams;
      return;
    }
    const i = this.nd++;
    this.dx[i] = this.dpx[i] = x;
    this.dy[i] = this.dpy[i] = y;
    this.dvx[i] = vx;
    this.dvy[i] = vy;
    this.dm[i] = grams;
    this.dsrc[i] = source;
  }

  removeDrop(i) {
    const j = --this.nd;
    if (i === j) return;
    this.dx[i] = this.dx[j];
    this.dy[i] = this.dy[j];
    this.dpx[i] = this.dpx[j];
    this.dpy[i] = this.dpy[j];
    this.dvx[i] = this.dvx[j];
    this.dvy[i] = this.dvy[j];
    this.dm[i] = this.dm[j];
    this.dsrc[i] = this.dsrc[j];
  }

  updateMass(body) {
    // Very light shells are given a floor so heavy liquid cannot blow them apart.
    const dryEach = Math.max(0.9, body.def.dry / body.count);
    for (let p = body.start; p < body.start + body.count; p++) {
      this.inv[p] = 1 / (dryEach + this.water[p]);
    }
  }

  // Grabbing ---------------------------------------------------------------

  pick(x, y, reach) {
    let best = -1;
    let bestD = reach * reach;
    for (let p = 0; p < this.n; p++) {
      const d = (this.x[p] - x) ** 2 + (this.y[p] - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best >= 0) return best;
    // Inside a hollow object counts as touching it.
    for (let b = this.bodies.length - 1; b >= 0; b--) {
      const body = this.bodies[b];
      if (!body.def.rigid) continue;
      const centre = this.centreOf(body);
      if (Math.hypot(centre.x - x, centre.y - y) < 24) return body.start;
    }
    return -1;
  }

  centreOf(body) {
    let x = 0;
    let y = 0;
    for (let p = body.start; p < body.start + body.count; p++) {
      x += this.x[p];
      y += this.y[p];
    }
    return { x: x / body.count, y: y / body.count };
  }

  rotateBody(body, angle) {
    const o = this.centreOf(body);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    for (let p = body.start; p < body.start + body.count; p++) {
      const ax = this.x[p] - o.x;
      const ay = this.y[p] - o.y;
      const bx = this.px[p] - o.x;
      const by = this.py[p] - o.y;
      this.x[p] = o.x + c * ax - s * ay;
      this.y[p] = o.y + s * ax + c * ay;
      this.px[p] = o.x + c * bx - s * by;
      this.py[p] = o.y + s * bx + c * by;
    }
    // Liquid inside a container turns with it a little, so it can pour.
    body.angle += angle;
  }

  solveGrab(h) {
    const g = this.grab;
    if (!g) return;
    const body = this.bodies[this.owner[g.p]];
    const ex = g.tx - this.x[g.p];
    const ey = g.ty - this.y[g.p];
    if (body.def.rigid) {
      const k = 0.07;
      for (let p = body.start; p < body.start + body.count; p++) {
        this.x[p] += ex * k;
        this.y[p] += ey * k;
      }
      this.x[g.p] += ex * 0.16;
      this.y[g.p] += ey * 0.16;
      const centre = this.centreOf(body);
      const drain = GEOM.drain;
      const overDrain = body.well && !body.capped && centre.x > drain.l - 28 && centre.x < drain.r + 28 && centre.y < drain.rim + 10;
      let spin = (g.spin || 0) * h * 3.4;
      if (overDrain) {
        const target = -2.15;
        let diff = target - body.angle;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        spin = Math.max(-4.5 * h, Math.min(4.5 * h, diff));
      }
      if (spin) this.rotateBody(body, spin);
    } else {
      this.x[g.p] += ex * 0.4;
      this.y[g.p] += ey * 0.4;
      for (const off of [-1, 1]) {
        const q = g.p + off;
        if (q >= body.start && q < body.start + body.count) {
          this.x[q] += ex * 0.12;
          this.y[q] += ey * 0.12;
        }
      }
    }
  }

  // Stepping ---------------------------------------------------------------

  step() {
    const h = DT / SUB;
    this.fall();
    for (let s = 0; s < SUB; s++) {
      this.integrate(h);
      this.buildGrid();
      this.solveLiquid();
      this.solveContacts();
      this.solveDropContacts();
      this.solveGrab(h);
      this.solveBodies();
      this.solveWalls();
      this.updateVelocities(h);
    }
    this.drainDrops();
    this.buildGrid();
    this.absorb();
    this.wick();
    if (this.collectEvents) this.collectImpacts();
    this.frame++;
  }

  // Time passing with everything at rest: only the water keeps moving.
  soak(frames) {
    this.buildGrid();
    const pairs = this.gatherPairs();
    for (let f = 0; f < frames; f++) {
      if (this.nd) this.absorb();
      this.flow(pairs);
    }
    for (const body of this.bodies) this.updateMass(body);
  }

  integrate(h) {
    const dv = GRAVITY * h;
    const { x, y, px, py, vx, vy, n } = this;
    for (let p = 0; p < n; p++) {
      vy[p] += dv;
      px[p] = x[p];
      py[p] = y[p];
      x[p] += vx[p] * h;
      y[p] += vy[p] * h;
    }
    const { dx, dy, dpx, dpy, dvx, dvy, nd } = this;
    for (let i = 0; i < nd; i++) {
      dvy[i] += dv;
      dpx[i] = dx[i];
      dpy[i] = dy[i];
      dx[i] += dvx[i] * h;
      dy[i] += dvy[i] * h;
    }
  }

  buildGrid() {
    const { headS, nextS, headD, nextD } = this;
    headS.fill(-1);
    for (let p = 0; p < this.n; p++) {
      const c = cellY(this.y[p]) * COLS + cellX(this.x[p]);
      nextS[p] = headS[c];
      headS[c] = p;
    }
    headD.fill(-1);
    for (let i = 0; i < this.nd; i++) {
      const c = cellY(this.dy[i]) * COLS + cellX(this.dx[i]);
      nextD[i] = headD[c];
      headD[c] = i;
    }
  }

  solveLiquid() {
    const { dx, dy, headD, nextD, _nb: nb, _nq: nq } = this;
    for (let i = 0; i < this.nd; i++) {
      const cx = cellX(dx[i]);
      const cy = cellY(dy[i]);
      let m = 0;
      let rho = 0;
      let near = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          for (let j = headD[(cy + oy) * COLS + cx + ox]; j >= 0; j = nextD[j]) {
            if (j === i) continue;
            const ex = dx[j] - dx[i];
            const ey = dy[j] - dy[i];
            const d2 = ex * ex + ey * ey;
            if (d2 >= HF * HF || m >= 128) continue;
            const q = 1 - Math.sqrt(d2) / HF;
            nb[m] = j;
            nq[m] = q;
            m++;
            rho += q * q;
            near += q * q * q;
          }
        }
      }
      const P = LIQ_STIFF * (rho - LIQ_REST);
      const Pn = LIQ_NEAR * near;
      for (let k = 0; k < m; k++) {
        const j = nb[k];
        const q = nq[k];
        let ex = dx[j] - dx[i];
        let ey = dy[j] - dy[i];
        let d = Math.sqrt(ex * ex + ey * ey);
        if (d < 1e-6) {
          ex = 0;
          ey = 1;
          d = 1;
        }
        let push = (P * q + Pn * q * q) * 0.5;
        if (push > 0.9) push = 0.9;
        if (push < -0.25) push = -0.25;
        const ux = (ex / d) * push;
        const uy = (ey / d) * push;
        dx[j] += ux;
        dy[j] += uy;
        dx[i] -= ux;
        dy[i] -= uy;
      }
    }
  }

  solveContacts() {
    const { x, y, px, py, inv, owner, local, headS, nextS, bodies } = this;
    const D = 2 * R;
    const D2 = D * D;
    for (let i = 0; i < this.n; i++) {
      const cx = cellX(x[i]);
      const cy = cellY(y[i]);
      const bi = owner[i];
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          for (let j = headS[(cy + oy) * COLS + cx + ox]; j >= 0; j = nextS[j]) {
            if (j <= i) continue;
            const ex = x[i] - x[j];
            const ey = y[i] - y[j];
            const d2 = ex * ex + ey * ey;
            if (d2 >= D2 || d2 < 1e-10) continue;
            if (owner[j] === bi) {
              if (!bodies[bi].selfCollide || Math.abs(local[i] - local[j]) <= 2) continue;
            }
            const d = Math.sqrt(d2);
            let pen = D - d;
            if (pen > 2.2) pen = 2.2;
            const nx = ex / d;
            const ny = ey / d;
            const si = inv[i] / (inv[i] + inv[j]);
            const sj = 1 - si;
            x[i] += nx * pen * si;
            y[i] += ny * pen * si;
            x[j] -= nx * pen * sj;
            y[j] -= ny * pen * sj;
            const rx = x[i] - px[i] - (x[j] - px[j]);
            const ry = y[i] - py[i] - (y[j] - py[j]);
            const rn = rx * nx + ry * ny;
            const tx = rx - rn * nx;
            const ty = ry - rn * ny;
            const tl = Math.sqrt(tx * tx + ty * ty);
            if (tl < 1e-9) continue;
            const k = tl < MU_S * pen ? 1 : Math.min((MU_K * pen) / tl, 1);
            x[i] -= tx * k * si;
            y[i] -= ty * k * si;
            x[j] += tx * k * sj;
            y[j] += ty * k * sj;
          }
        }
      }
    }
  }

  solveDropContacts() {
    const { x, y, inv, dx, dy, dm, headS, nextS } = this;
    const D = R + RF;
    const D2 = D * D;
    for (let i = 0; i < this.nd; i++) {
      const cx = cellX(dx[i]);
      const cy = cellY(dy[i]);
      const wd = 1 / Math.max(0.6, dm[i]);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          for (let p = headS[(cy + oy) * COLS + cx + ox]; p >= 0; p = nextS[p]) {
            const ex = dx[i] - x[p];
            const ey = dy[i] - y[p];
            const d2 = ex * ex + ey * ey;
            if (d2 >= D2 || d2 < 1e-10) continue;
            const d = Math.sqrt(d2);
            const pen = Math.min(D - d, 2.5);
            const s = wd / (wd + inv[p]);
            dx[i] += (ex / d) * pen * s;
            dy[i] += (ey / d) * pen * s;
            x[p] -= (ex / d) * pen * (1 - s);
            y[p] -= (ey / d) * pen * (1 - s);
          }
        }
      }
    }
  }

  solveDistance(list, stiffness, passes) {
    const { x, y, inv } = this;
    for (let pass = 0; pass < passes; pass++) {
      for (let k = 0; k < list.length; k += 3) {
        const a = list[k];
        const b = list[k + 1];
        const ex = x[b] - x[a];
        const ey = y[b] - y[a];
        const d = Math.sqrt(ex * ex + ey * ey);
        if (d < 1e-9) continue;
        const c = ((d - list[k + 2]) / d) * stiffness;
        const s = inv[a] / (inv[a] + inv[b]);
        x[a] += ex * c * s;
        y[a] += ey * c * s;
        x[b] -= ex * c * (1 - s);
        y[b] -= ey * c * (1 - s);
      }
    }
  }

  matchShape(body, stiffness) {
    const { x, y, inv } = this;
    const { start, count, rest } = body;
    let cx = 0;
    let cy = 0;
    let rx = 0;
    let ry = 0;
    let total = 0;
    for (let i = 0; i < count; i++) {
      const m = 1 / inv[start + i];
      cx += x[start + i] * m;
      cy += y[start + i] * m;
      rx += rest[i * 2] * m;
      ry += rest[i * 2 + 1] * m;
      total += m;
    }
    cx /= total;
    cy /= total;
    rx /= total;
    ry /= total;
    let dot = 0;
    let cross = 0;
    for (let i = 0; i < count; i++) {
      const m = 1 / inv[start + i];
      const qx = rest[i * 2] - rx;
      const qy = rest[i * 2 + 1] - ry;
      const ax = x[start + i] - cx;
      const ay = y[start + i] - cy;
      dot += m * (qx * ax + qy * ay);
      cross += m * (qx * ay - qy * ax);
    }
    const len = Math.sqrt(dot * dot + cross * cross);
    if (len < 1e-9) return;
    const c = dot / len;
    const s = cross / len;
    body.angle = Math.atan2(s, c);
    for (let i = 0; i < count; i++) {
      const qx = rest[i * 2] - rx;
      const qy = rest[i * 2 + 1] - ry;
      const p = start + i;
      x[p] += (cx + c * qx - s * qy - x[p]) * stiffness;
      y[p] += (cy + s * qx + c * qy - y[p]) * stiffness;
    }
  }

  solveBodies() {
    for (const body of this.bodies) {
      const wet = body.capTotal > 0 ? Math.min(1, body.water / body.capTotal) : 0;
      const slack = 1 - 0.9 * Math.min(1, wet * 3.2);
      if (body.def.rigid) {
        if (body.def.rigid < 1) {
          this.solveDistance(body.stretch, 0.8, 1);
          this.matchShape(body, body.def.rigid * Math.max(0.03, slack ** 2));
        } else {
          this.matchShape(body, 1);
        }
      } else {
        this.solveDistance(body.stretch, 0.92, 2);
        if (body.bend.length) this.solveDistance(body.bend, body.def.bend * slack, 1);
      }
    }
  }

  wallCollide(x, y, px, py, i, radius) {
    const reach = radius + GEOM.wall;
    for (let s = 0; s < SEGMENTS.length; s++) {
      const wx = SEGMENTS[s][0];
      const top = SEGMENTS[s][1];
      const ex = x[i] - wx;
      if (ex > reach || ex < -reach) continue;
      if (y[i] < top - reach) continue;
      if (y[i] >= top) {
        const side = px[i] >= wx ? 1 : -1;
        x[i] = wx + side * reach;
        y[i] -= (y[i] - py[i]) * 0.12;
      } else {
        const ey = y[i] - top;
        const d = Math.sqrt(ex * ex + ey * ey);
        if (d < reach && d > 1e-9) {
          x[i] = wx + (ex / d) * reach;
          y[i] = top + (ey / d) * reach;
        }
      }
    }
    if (y[i] > GEOM.ground - radius) {
      y[i] = GEOM.ground - radius;
      x[i] -= (x[i] - px[i]) * (radius === R ? 0.35 : 0.04);
    }
    if (x[i] < GEOM.xMin + radius) x[i] = GEOM.xMin + radius;
    else if (x[i] > GEOM.xMax - radius) x[i] = GEOM.xMax - radius;
    if (y[i] < GEOM.yMin + radius) y[i] = GEOM.yMin + radius;
  }

  solveWalls() {
    for (let p = 0; p < this.n; p++) this.wallCollide(this.x, this.y, this.px, this.py, p, R);
    for (let i = 0; i < this.nd; i++) this.wallCollide(this.dx, this.dy, this.dpx, this.dpy, i, RF);
  }

  updateVelocities(h) {
    const inv = 1 / h;
    const { x, y, px, py, vx, vy } = this;
    for (let p = 0; p < this.n; p++) {
      let ux = (x[p] - px[p]) * inv;
      let uy = (y[p] - py[p]) * inv;
      const s2 = ux * ux + uy * uy;
      if (s2 > VMAX * VMAX) {
        const k = VMAX / Math.sqrt(s2);
        ux *= k;
        uy *= k;
      } else if (s2 < 144) {
        ux *= 0.82;
        uy *= 0.82;
      }
      vx[p] = ux * 0.9993;
      vy[p] = uy * 0.9993;
    }
    const { dx, dy, dpx, dpy, dvx, dvy } = this;
    for (let i = 0; i < this.nd; i++) {
      let ux = (dx[i] - dpx[i]) * inv;
      let uy = (dy[i] - dpy[i]) * inv;
      const s2 = ux * ux + uy * uy;
      if (s2 > VMAX * VMAX) {
        const k = VMAX / Math.sqrt(s2);
        ux *= k;
        uy *= k;
      }
      dvx[i] = ux * 0.998;
      dvy[i] = uy * 0.998;
    }
  }

  drainDrops() {
    const d = GEOM.drain;
    for (let i = this.nd - 1; i >= 0; i--) {
      if (this.dx[i] > d.l && this.dx[i] < d.r && this.dy[i] > d.rim + 14) {
        this.drained[this.dsrc[i]] += this.dm[i];
        if (this.collectEvents) this.events.push({ kind: 'drain', x: this.dx[i], y: this.dy[i] });
        this.removeDrop(i);
      }
    }
  }

  // Soaking ----------------------------------------------------------------

  absorb() {
    const { x, y, cap, water, mix, headS, nextS, dx, dy, dm, dsrc } = this;
    const reach = R + RF + 1.8;
    for (let i = this.nd - 1; i >= 0; i--) {
      const cx = cellX(dx[i]);
      const cy = cellY(dy[i]);
      let best = -1;
      let bestRoom = 1e-6;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          for (let p = headS[(cy + oy) * COLS + cx + ox]; p >= 0; p = nextS[p]) {
            if (cap[p] <= 0) continue;
            const room = cap[p] - water[p];
            if (room <= bestRoom) continue;
            if ((x[p] - dx[i]) ** 2 + (y[p] - dy[i]) ** 2 > reach * reach) continue;
            best = p;
            bestRoom = room;
          }
        }
      }
      if (best < 0) continue;
      let amount = Math.min(dm[i], ABSORB_PER_FRAME, bestRoom);
      if (dm[i] - amount < 0.03) amount = dm[i];
      water[best] += amount;
      mix[best * MAX_SOURCES + dsrc[i]] += amount;
      this.bodies[this.owner[best]].water += amount;
      dm[i] -= amount;
      if (this.collectEvents && (this.frame + i) % 9 === 0) {
        this.events.push({ kind: 'soak', x: x[best], y: y[best] });
      }
      if (dm[i] <= 1e-9) this.removeDrop(i);
    }
  }

  // Pairs of absorbent particles that water can travel between.
  gatherPairs() {
    const { x, y, cap, owner, headS, nextS, pairA, pairB, pairR } = this;
    let m = 0;
    const limit = pairA.length;
    for (const body of this.bodies) {
      if (body.capTotal <= 0) continue;
      const list = body.stretch;
      for (let k = 0; k < list.length && m < limit; k += 3) {
        pairA[m] = list[k];
        pairB[m] = list[k + 1];
        pairR[m] = WICK_INSIDE;
        m++;
      }
    }
    const reach = 2 * R + 2.6;
    for (let i = 0; i < this.n; i++) {
      if (cap[i] <= 0) continue;
      const cx = cellX(x[i]);
      const cy = cellY(y[i]);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          for (let j = headS[(cy + oy) * COLS + cx + ox]; j >= 0 && m < limit; j = nextS[j]) {
            if (j <= i || cap[j] <= 0 || owner[j] === owner[i]) continue;
            if ((x[i] - x[j]) ** 2 + (y[i] - y[j]) ** 2 > reach * reach) continue;
            pairA[m] = i;
            pairB[m] = j;
            pairR[m] = WICK_ACROSS;
            m++;
          }
        }
      }
    }
    return m;
  }

  wick() {
    this.flow(this.gatherPairs());
    if (this.frame % 6 === 0) {
      for (const body of this.bodies) if (body.capTotal > 0) this.updateMass(body);
    }
  }

  // One round of capillary flow. Fluxes are computed from the same starting
  // state and limited so no particle gives more than it has free or takes
  // more than it can hold. Water is moved, never made or lost.
  flow(m) {
    const { y, cap, water, residual, mix, owner, bodies, pairA, pairB, pairQ, pairR, outSum, inSum } = this;
    outSum.fill(0, 0, this.n);
    inSum.fill(0, 0, this.n);
    for (let k = 0; k < m; k++) {
      let a = pairA[k];
      let b = pairB[k];
      pairQ[k] = 0;
      if (water[a] <= 0 && water[b] <= 0) continue;
      let diff = water[a] / cap[a] - water[b] / cap[b] - (WICK_GRAVITY * (y[a] - y[b])) / 12;
      if (diff < 0) {
        const t = a;
        a = b;
        b = t;
        diff = -diff;
        pairA[k] = a;
        pairB[k] = b;
      }
      const free = water[a] - residual[a] * cap[a];
      const room = cap[b] - water[b];
      if (free <= 1e-7 || room <= 1e-7) continue;
      const q = Math.min(pairR[k] * diff * Math.min(cap[a], cap[b]), free, room);
      pairQ[k] = q;
      outSum[a] += q;
      inSum[b] += q;
    }
    // Limits are taken before anything moves.
    for (let p = 0; p < this.n; p++) {
      if (outSum[p] > 0) outSum[p] = Math.min(1, (water[p] - residual[p] * cap[p]) / outSum[p]);
      if (inSum[p] > 0) inSum[p] = Math.min(1, (cap[p] - water[p]) / inSum[p]);
    }
    const sources = this.sources.length;
    for (let k = 0; k < m; k++) {
      if (pairQ[k] <= 0) continue;
      const a = pairA[k];
      const b = pairB[k];
      const q = Math.min(pairQ[k] * Math.min(outSum[a], inSum[b]), water[a]);
      if (q <= 0) continue;
      const share = q / water[a];
      for (let s = 0; s < sources; s++) {
        const moved = mix[a * MAX_SOURCES + s] * share;
        if (moved === 0) continue;
        mix[a * MAX_SOURCES + s] -= moved;
        mix[b * MAX_SOURCES + s] += moved;
      }
      water[a] -= q;
      water[b] += q;
      bodies[owner[a]].water -= q;
      bodies[owner[b]].water += q;
    }
  }

  collectImpacts() {
    for (const body of this.bodies) {
      let sx = 0;
      let sy = 0;
      for (let p = body.start; p < body.start + body.count; p++) {
        sx += this.vx[p];
        sy += this.vy[p];
      }
      const speed = Math.hypot(sx, sy) / body.count;
      const drop = body.speed - speed;
      if (drop > 150 && this.frame - body.born > 4) {
        const c = this.centreOf(body);
        this.events.push({ kind: 'hit', family: body.def.family, strength: Math.min(1, drop / 900), x: c.x, y: c.y });
      }
      body.speed = speed;
    }
  }

  // Totals -----------------------------------------------------------------

  // Grams of liquid in each place, for the books and for the tests.
  waterBalance() {
    let inSolids = 0;
    for (let p = 0; p < this.n; p++) inSolids += this.water[p];
    let loose = 0;
    for (let i = 0; i < this.nd; i++) loose += this.dm[i];
    let drained = 0;
    let sealed = 0;
    for (let s = 0; s < MAX_SOURCES; s++) {
      drained += this.drained[s];
      sealed += this.sealed[s];
    }
    const added = this.sources.reduce((t, s) => t + s.grams, 0);
    return { added, inSolids, loose, drained, sealed };
  }
}

module.exports = { World, GEOM, R, RF, DT, SUB, MAX_SOURCES, ML_PER_MM, MAX_RAIN };
