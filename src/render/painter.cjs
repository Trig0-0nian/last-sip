'use strict';

// Draws things from their particle positions. A "shape" is
// { type, closed, capped, count, x[], y[], sat[], rest }.

const T = require('./theme.cjs');

const PAPER_LAYER = new Set(['news', 'page', 'carton']);

function tracePath(ctx, s, closed, smooth) {
  const { x, y, count } = s;
  ctx.beginPath();
  if (!smooth) {
    ctx.moveTo(x[0], y[0]);
    for (let i = 1; i < count; i++) ctx.lineTo(x[i], y[i]);
    if (closed) ctx.closePath();
    return;
  }
  ctx.moveTo(x[0], y[0]);
  for (let i = 1; i < count - 1; i++) {
    ctx.quadraticCurveTo(x[i], y[i], (x[i] + x[i + 1]) / 2, (y[i] + y[i + 1]) / 2);
  }
  ctx.lineTo(x[count - 1], y[count - 1]);
}

function stroke(ctx, colour, width) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.stroke();
}

function widthOf(type) {
  return { news: 12.5, page: 11.5, carton: 9, cup: 8.5, bottle: 7, can: 7, peel: 14, wrapper: 9 }[type];
}

// Base drawing of a thing, without any wetness.
function drawBase(ctx, s) {
  const { type, x, y, count, rest } = s;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (type === 'news' || type === 'page') {
    tracePath(ctx, s, false, true);
    stroke(ctx, type === 'news' ? T.paper : '#FFFFFF', widthOf(type));
    return;
  }

  if (type === 'carton') {
    tracePath(ctx, s, true, false);
    ctx.fillStyle = T.card;
    ctx.fill();
    stroke(ctx, '#E6EEFD', widthOf(type));
    return;
  }

  if (type === 'cup') {
    tracePath(ctx, s, true, false);
    ctx.fillStyle = 'rgba(243,247,255,0.13)';
    ctx.fill();
    tracePath(ctx, s, false, false);
    stroke(ctx, T.white, widthOf(type));
    const a = 3;
    const b = count - 4;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.moveTo(x[a], y[a]);
    ctx.lineTo(x[b], y[b]);
    stroke(ctx, 'rgba(143,176,240,0.75)', 11);
    ctx.lineCap = 'round';
    ctx.fillStyle = T.white;
    for (const i of [0, count - 1]) {
      ctx.beginPath();
      ctx.arc(x[i], y[i], 6, 0, 7);
      ctx.fill();
    }
    return;
  }

  if (type === 'bottle') {
    tracePath(ctx, s, true, false);
    ctx.fillStyle = 'rgba(160,205,255,0.2)';
    ctx.fill();
    if (s.capped && s.sealedGrams > 0) {
      ctx.save();
      ctx.clip();
      let lo = Infinity;
      let hi = -Infinity;
      let left = Infinity;
      let right = -Infinity;
      for (let i = 0; i < count; i++) {
        lo = Math.min(lo, y[i]);
        hi = Math.max(hi, y[i]);
        left = Math.min(left, x[i]);
        right = Math.max(right, x[i]);
      }
      const depth = Math.min(hi - lo, 7 + s.sealedGrams * 0.8);
      ctx.fillStyle = 'rgba(242,155,47,0.85)';
      ctx.fillRect(left, hi - depth, right - left, depth);
      ctx.restore();
    }
    tracePath(ctx, s, s.closed, false);
    stroke(ctx, 'rgba(216,234,255,0.92)', widthOf(type));
    // label band, chosen from the rest shape so it turns with the bottle
    ctx.beginPath();
    const band = [];
    for (let i = 0; i < count; i++) {
      const ry = rest[i * 2 + 1];
      if (ry > -8 && ry < 22 && Math.abs(rest[i * 2]) > 18) band.push(i);
    }
    const lefts = band.filter((i) => rest[i * 2] < 0);
    const rights = band.filter((i) => rest[i * 2] > 0);
    if (lefts.length && rights.length) {
      for (const i of lefts) ctx.lineTo(x[i], y[i]);
      for (const i of rights) ctx.lineTo(x[i], y[i]);
      ctx.closePath();
      ctx.fillStyle = 'rgba(143,176,240,0.55)';
      ctx.fill();
    }
    if (s.capped) {
      let top = Infinity;
      for (let i = 0; i < count; i++) top = Math.min(top, rest[i * 2 + 1]);
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        if (rest[i * 2 + 1] < top + 1) ctx.lineTo(x[i], y[i]);
      }
      stroke(ctx, T.mist, 13);
    }
    return;
  }

  if (type === 'can') {
    tracePath(ctx, s, true, false);
    ctx.fillStyle = T.metal;
    ctx.fill();
    stroke(ctx, '#DAE6FF', widthOf(type));
    for (const level of [-19, 19]) {
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        if (Math.abs(rest[i * 2 + 1] - level) < 7 && Math.abs(rest[i * 2]) > 15) ctx.lineTo(x[i], y[i]);
      }
      stroke(ctx, 'rgba(20,53,122,0.4)', 2.5);
    }
    return;
  }

  if (type === 'peel') {
    const half = widthOf(type) / 2;
    ctx.beginPath();
    const upper = [];
    const lower = [];
    for (let i = 0; i < count; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(count - 1, i + 1);
      const tx = x[b] - x[a];
      const ty = y[b] - y[a];
      const len = Math.hypot(tx, ty) || 1;
      const taper = half * (0.35 + 0.8 * Math.sin((Math.PI * (i + 0.5)) / count));
      upper.push([x[i] - (ty / len) * taper, y[i] + (tx / len) * taper]);
      lower.push([x[i] + (ty / len) * taper, y[i] - (tx / len) * taper]);
    }
    for (const p of upper) ctx.lineTo(p[0], p[1]);
    for (let i = lower.length - 1; i >= 0; i--) ctx.lineTo(lower[i][0], lower[i][1]);
    ctx.closePath();
    ctx.fillStyle = T.peel;
    ctx.fill();
    stroke(ctx, T.peel, 3);
    tracePath(ctx, s, false, true);
    stroke(ctx, 'rgba(150,100,20,0.5)', 1.8);
    ctx.fillStyle = '#6E4A12';
    ctx.beginPath();
    ctx.arc(x[count - 1], y[count - 1], 3.4, 0, 7);
    ctx.fill();
    return;
  }

  // snack wrapper
  tracePath(ctx, s, false, false);
  stroke(ctx, T.film, widthOf(type));
  ctx.beginPath();
  for (let i = 0; i < count; i++) ctx.lineTo(x[i] + (i % 2 ? 1.5 : -1.5), y[i] + (i % 2 ? -3 : 2));
  stroke(ctx, 'rgba(255,255,255,0.75)', 1.4);
}

// Printed lines and corrugation, drawn over any stain so the ink stays on top.
function drawInk(ctx, s) {
  const { type, x, y, count, rest } = s;
  ctx.lineCap = 'butt';
  if (type === 'news') {
    for (let i = 0; i < count - 1; i++) {
      const tx = x[i + 1] - x[i];
      const ty = y[i + 1] - y[i];
      const len = Math.hypot(tx, ty) || 1;
      const nx = -ty / len;
      const ny = tx / len;
      if (i === 1 || i === 2) {
        ctx.beginPath();
        ctx.moveTo(x[i], y[i]);
        ctx.lineTo(x[i + 1], y[i + 1]);
        stroke(ctx, T.ink, 4);
        continue;
      }
      for (const off of [-3, 0.4, 3.6]) {
        const from = (i * 7 + off * 3) % 3 === 0 ? 0.3 : 0.12;
        ctx.beginPath();
        ctx.moveTo(x[i] + tx * from + nx * off, y[i] + ty * from + ny * off);
        ctx.lineTo(x[i] + tx * 0.9 + nx * off, y[i] + ty * 0.9 + ny * off);
        stroke(ctx, T.ink, 1.1);
      }
    }
  } else if (type === 'page') {
    for (const off of [-2.4, 2.4]) {
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const a = Math.max(0, i - 1);
        const b = Math.min(count - 1, i + 1);
        const tx = x[b] - x[a];
        const ty = y[b] - y[a];
        const len = Math.hypot(tx, ty) || 1;
        ctx.lineTo(x[i] - (ty / len) * off, y[i] + (tx / len) * off);
      }
      stroke(ctx, 'rgba(70,120,225,0.55)', 1.2);
    }
  } else if (type === 'carton') {
    const top = [];
    const bottom = [];
    for (let i = 0; i < count; i++) {
      if (rest[i * 2 + 1] < -9) top.push(i);
      else if (rest[i * 2 + 1] > 9) bottom.push(i);
    }
    top.sort((a, b) => rest[a * 2] - rest[b * 2]);
    bottom.sort((a, b) => rest[a * 2] - rest[b * 2]);
    const n = Math.min(top.length, bottom.length);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const j = i % 2 ? top[i] : bottom[i];
      ctx.lineTo(x[j], y[j]);
    }
    ctx.lineJoin = 'round';
    stroke(ctx, 'rgba(20,53,122,0.34)', 2);
  }
}

function makeSprite(rgb, inner) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(${rgb},1)`);
  grad.addColorStop(inner, `rgba(${rgb},0.85)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

let sprites = null;
function getSprites() {
  if (!sprites) sprites = { stain: makeSprite('236,146,44', 0.5), tide: makeSprite('150,74,8', 0.3) };
  return sprites;
}

// Soft stains, clipped to whatever is already on the canvas.
function drawStains(ctx, s) {
  const { count, x, y, sat } = s;
  if (!sat) return;
  const { stain, tide } = getSprites();
  const reach = s.type === 'carton' ? 17 : 12.5;
  for (let i = 0; i < count; i++) {
    if (sat[i] < 0.015) continue;
    ctx.globalAlpha = Math.min(0.94, 0.16 + sat[i] * 2.4);
    ctx.drawImage(stain, x[i] - reach, y[i] - reach, reach * 2, reach * 2);
  }
  // Like a ring left by a cup, the edge of a stain dries darkest.
  for (let i = 0; i < count; i++) {
    if (sat[i] < 0.08) continue;
    const before = i > 0 ? sat[i - 1] : 1;
    const after = i < count - 1 ? sat[i + 1] : 1;
    if (Math.min(before, after) > 0.03) continue;
    ctx.globalAlpha = 0.7;
    ctx.drawImage(tide, x[i] - 7.5, y[i] - 7.5, 15, 15);
  }
  ctx.globalAlpha = 1;
}

function outline(ctx, s, colour, extra) {
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const smooth = s.type === 'news' || s.type === 'page' || s.type === 'peel';
  tracePath(ctx, s, s.closed, smooth);
  stroke(ctx, colour, widthOf(s.type) + extra);
}

// Rain still in the air is drawn as streaks; everything that has landed
// joins the same warm pool as the tea.
function drawRain(ctx, n, dx, dy, dvy, dsrc, rainSource) {
  if (rainSource < 0 || !dvy) return;
  ctx.strokeStyle = T.teaPale;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    if (dsrc[i] !== rainSource || dvy[i] < 300) continue;
    const len = Math.min(26, dvy[i] * 0.03);
    ctx.moveTo(dx[i], dy[i] - len);
    ctx.lineTo(dx[i], dy[i]);
  }
  ctx.stroke();
}

function drawDrops(ctx, n, dx, dy, dm, skip) {
  if (!n) return;
  const order = [];
  for (let i = 0; i < n; i++) if (!skip || !skip(i)) order.push(i);
  order.sort((a, b) => dx[a] - dx[b]);
  const radius = (i) => 2.2 + 2.9 * Math.sqrt(Math.min(1, dm[i] / 1.5));

  ctx.fillStyle = T.tea;
  ctx.strokeStyle = T.tea;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const i of order) {
    ctx.moveTo(dx[i] + radius(i), dy[i]);
    ctx.arc(dx[i], dy[i], radius(i), 0, 7);
  }
  ctx.fill();

  ctx.lineWidth = 7.5;
  ctx.beginPath();
  for (let a = 0; a < order.length; a++) {
    const i = order[a];
    for (let b = a + 1; b < order.length; b++) {
      const j = order[b];
      if (dx[j] - dx[i] > 12) break;
      if ((dx[j] - dx[i]) ** 2 + (dy[j] - dy[i]) ** 2 < 144) {
        ctx.moveTo(dx[i], dy[i]);
        ctx.lineTo(dx[j], dy[j]);
      }
    }
  }
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,236,205,0.75)';
  ctx.beginPath();
  for (let a = 0; a < order.length; a += 3) {
    const i = order[a];
    ctx.moveTo(dx[i], dy[i] - 1.6);
    ctx.arc(dx[i] - 1.4, dy[i] - 1.6, 1.2, 0, 7);
  }
  ctx.fill();
}

// Reads a body out of the world into a shape the painter understands.
function shapeFromBody(world, body, store) {
  const s = store || { x: [], y: [], sat: [] };
  s.type = body.type;
  s.closed = body.closed;
  s.capped = body.capped;
  s.count = body.count;
  s.rest = body.rest;
  s.id = body.id;
  s.sealedGrams = body.capped && body.source >= 0 ? world.sealed[body.source] : 0;
  for (let i = 0; i < body.count; i++) {
    const p = body.start + i;
    s.x[i] = world.x[p];
    s.y[i] = world.y[p];
    s.sat[i] = world.cap[p] > 0 ? world.water[p] / world.cap[p] : 0;
  }
  // A peel is wet by nature; only show what it picks up from others.
  if (body.type === 'peel') s.sat.fill(0, 0, body.count);
  return s;
}

function drawBinShell(ctx, GEOM, drainedGrams, words = {}) {
  const { bin, drain, ground } = GEOM;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // A soft shadow under the bin and the bucket.
  ctx.fillStyle = 'rgba(3,12,40,0.32)';
  ctx.beginPath();
  ctx.ellipse((bin.l + bin.r) / 2 + 8, ground + 9, (bin.r - bin.l) / 2 + 26, 9, 0, 0, 7);
  ctx.ellipse((drain.l + drain.r) / 2 + 5, ground + 8, (drain.r - drain.l) / 2 + 14, 6, 0, 0, 7);
  ctx.fill();

  ctx.fillStyle = 'rgba(5,20,62,0.34)';
  ctx.fillRect(bin.l, bin.rim, bin.r - bin.l, ground - bin.rim);
  // Light catching the inside of the walls.
  const sheen = ctx.createLinearGradient(bin.l, 0, bin.r, 0);
  sheen.addColorStop(0, 'rgba(169,193,240,0.16)');
  sheen.addColorStop(0.12, 'rgba(169,193,240,0)');
  sheen.addColorStop(0.9, 'rgba(169,193,240,0)');
  sheen.addColorStop(1, 'rgba(169,193,240,0.08)');
  ctx.fillStyle = sheen;
  ctx.fillRect(bin.l, bin.rim, bin.r - bin.l, ground - bin.rim);

  ctx.beginPath();
  ctx.moveTo(GEOM.xMin - 400, ground + 4);
  ctx.lineTo(GEOM.xMax + 400, ground + 4);
  stroke(ctx, 'rgba(169,193,240,0.28)', 2);

  ctx.beginPath();
  ctx.moveTo(bin.l, bin.rim);
  ctx.lineTo(bin.l, ground + 2);
  ctx.lineTo(bin.r, ground + 2);
  ctx.lineTo(bin.r, bin.rim);
  stroke(ctx, T.white, 7);
  ctx.beginPath();
  ctx.moveTo(bin.l - 13, bin.rim);
  ctx.lineTo(bin.l, bin.rim);
  ctx.moveTo(bin.r, bin.rim);
  ctx.lineTo(bin.r + 13, bin.rim);
  stroke(ctx, T.white, 7);

  const depth = Math.min(ground - drain.rim - 6, drainedGrams * 0.22);
  if (depth > 0.5) {
    ctx.fillStyle = T.tea;
    ctx.fillRect(drain.l + 4, ground - depth, drain.r - drain.l - 8, depth);
  }
  ctx.beginPath();
  ctx.moveTo(drain.l - 8, drain.rim - 3);
  ctx.lineTo(drain.l, drain.rim);
  ctx.lineTo(drain.l, ground + 2);
  ctx.lineTo(drain.r, ground + 2);
  ctx.lineTo(drain.r, drain.rim);
  ctx.lineTo(drain.r + 8, drain.rim - 3);
  stroke(ctx, T.mist, 6);

  ctx.fillStyle = T.mist;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = "600 19px Bricolage, Taka, Bangla, system-ui, sans-serif";
  const mid = (drain.l + drain.r) / 2;
  const label = drainedGrams >= 1 ? (words.volume ? words.volume(drainedGrams) : `${Math.round(drainedGrams)} ml`) : words.drain || 'Drain';
  ctx.fillText(label, mid, ground + 30);
}

class Painter {
  constructor() {
    this.layer = document.createElement('canvas');
    this.pool = [];
  }

  shapes(world) {
    const out = [];
    for (let i = 0; i < world.bodies.length; i++) {
      if (!this.pool[i]) this.pool[i] = { x: [], y: [], sat: [] };
      out.push(shapeFromBody(world, world.bodies[i], this.pool[i]));
    }
    return out;
  }

  // Paper is drawn on its own layer so stains stay inside it. The layer only
  // covers the paper, not the whole screen, which keeps big screens fast.
  paperLayer(ctx, shapes, alpha) {
    const { layer } = this;
    const main = ctx.canvas;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const s of shapes) {
      for (let i = 0; i < s.count; i++) {
        if (s.x[i] < x0) x0 = s.x[i];
        if (s.x[i] > x1) x1 = s.x[i];
        if (s.y[i] < y0) y0 = s.y[i];
        if (s.y[i] > y1) y1 = s.y[i];
      }
    }
    const m = ctx.getTransform();
    const pad = 22;
    const left = Math.max(0, Math.floor((x0 - pad) * m.a + m.e));
    const top = Math.max(0, Math.floor((y0 - pad) * m.d + m.f));
    const right = Math.min(main.width, Math.ceil((x1 + pad) * m.a + m.e));
    const bottom = Math.min(main.height, Math.ceil((y1 + pad) * m.d + m.f));
    const w = right - left;
    const h = bottom - top;
    if (w <= 0 || h <= 0) return;
    // Grow in steps so the layer is not reallocated every frame.
    if (layer.width < w || layer.height < h || layer.width > w * 2.5 + 256 || layer.height > h * 2.5 + 256) {
      layer.width = Math.min(main.width, Math.ceil((w + 64) / 64) * 64);
      layer.height = Math.min(main.height, Math.ceil((h + 64) / 64) * 64);
    }
    const g = this.layerCtx || (this.layerCtx = layer.getContext('2d'));
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, w, h);
    g.setTransform(m.a, m.b, m.c, m.d, m.e - left, m.f - top);
    for (const s of shapes) drawBase(g, s);
    g.globalCompositeOperation = 'source-atop';
    for (const s of shapes) drawStains(g, s);
    for (const s of shapes) drawInk(g, s);
    g.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.drawImage(layer, 0, 0, w, h, left, top, w, h);
    ctx.restore();
  }

  group(ctx, shapes, alpha) {
    if (!shapes.length) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(3, 6);
    for (const s of shapes) outline(ctx, s, T.shadow, 1);
    ctx.restore();

    const papers = shapes.filter((s) => PAPER_LAYER.has(s.type));
    if (papers.length) this.paperLayer(ctx, papers, alpha);

    ctx.save();
    ctx.globalAlpha = alpha;
    for (const s of shapes) {
      if (PAPER_LAYER.has(s.type)) continue;
      drawBase(ctx, s);
    }
    ctx.restore();
  }

  /**
   * view: { lit: Set<bodyId> | null, links: [{from, to}], held: bodyId, time }
   */
  scene(ctx, world, GEOM, view = {}) {
    drawBinShell(ctx, GEOM, world.drained.reduce((a, b) => a + b, 0), view.words);
    const shapes = this.shapes(world);
    if (view.lit) {
      const dim = shapes.filter((s) => !view.lit.has(s.id));
      const lit = shapes.filter((s) => view.lit.has(s.id));
      this.group(ctx, dim, 0.2);
      for (const s of lit) outline(ctx, s, T.tea, 8);
      this.group(ctx, lit, 1);
    } else {
      if (view.held >= 0 && shapes[view.held]) outline(ctx, shapes[view.held], 'rgba(255,255,255,0.35)', 12);
      this.group(ctx, shapes, 1);
    }
    ctx.globalAlpha = view.lit ? 0.35 : 1;
    const rain = world.rainSource ?? -1;
    const falling = rain >= 0 && world.dvy ? (i) => world.dsrc[i] === rain && world.dvy[i] >= 300 : null;
    drawDrops(ctx, world.nd, world.dx, world.dy, world.dm, falling);
    if (falling) drawRain(ctx, world.nd, world.dx, world.dy, world.dvy, world.dsrc, rain);
    ctx.globalAlpha = 1;

    if (view.links && view.links.length) {
      ctx.setLineDash([2, 10]);
      ctx.lineDashOffset = -((view.time || 0) / 28) % 12;
      ctx.lineCap = 'round';
      for (const link of view.links) {
        ctx.beginPath();
        ctx.moveTo(link.from.x, link.from.y);
        const lift = 30 + Math.abs(link.to.x - link.from.x) * 0.18;
        ctx.quadraticCurveTo((link.from.x + link.to.x) / 2, Math.min(link.from.y, link.to.y) - lift, link.to.x, link.to.y);
        stroke(ctx, T.teaPale, 4);
      }
      ctx.setLineDash([]);
      for (const link of view.links) {
        ctx.beginPath();
        ctx.arc(link.to.x, link.to.y, 5.5, 0, 7);
        ctx.fillStyle = T.teaPale;
        ctx.fill();
      }
    }
  }
}

// One thing on its own canvas, trimmed to size, for the tray and for lifting
// things out of the bin.
function spriteOf(shape, scale) {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < shape.count; i++) {
    x0 = Math.min(x0, shape.x[i]);
    y0 = Math.min(y0, shape.y[i]);
    x1 = Math.max(x1, shape.x[i]);
    y1 = Math.max(y1, shape.y[i]);
  }
  const pad = 16;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil((x1 - x0 + pad * 2) * scale));
  canvas.height = Math.max(1, Math.ceil((y1 - y0 + pad * 2) * scale));
  const ctx = canvas.getContext('2d');
  ctx.setTransform(scale, 0, 0, scale, (pad - x0) * scale, (pad - y0) * scale);
  drawBase(ctx, shape);
  if (PAPER_LAYER.has(shape.type)) {
    ctx.globalCompositeOperation = 'source-atop';
    drawStains(ctx, shape);
    drawInk(ctx, shape);
    ctx.globalCompositeOperation = 'source-over';
  }
  return {
    canvas,
    cx: (x0 + x1) / 2,
    cy: (y0 + y1) / 2,
    w: x1 - x0 + pad * 2,
    h: y1 - y0 + pad * 2,
  };
}

// A whole bin at thumbnail size: white paper still sells, tea paper does not.
function drawThumb(canvas, snapshot, GEOM, dpr) {
  const w = canvas.clientWidth || 56;
  const h = canvas.clientHeight || 50;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  const spanX = GEOM.bin.r - GEOM.bin.l + 24;
  const spanY = GEOM.ground - GEOM.bin.rim + 70;
  const k = Math.min((w * dpr) / spanX, (h * dpr) / spanY);
  ctx.setTransform(k, 0, 0, k, (w * dpr - spanX * k) / 2 + 12 * k, h * dpr - (GEOM.ground + 12) * k);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const b of snapshot.bodies) {
    const paper = PAPER_LAYER.has(b.type);
    ctx.beginPath();
    for (let i = 0; i < b.pts.length; i += 2) ctx.lineTo(b.pts[i], b.pts[i + 1]);
    if (b.closed) ctx.closePath();
    ctx.strokeStyle = paper ? (b.spoiled ? T.tea : T.white) : 'rgba(150,178,236,0.34)';
    ctx.lineWidth = paper ? (b.type === 'carton' ? 26 : 17) : 11;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(GEOM.bin.l, GEOM.bin.rim);
  ctx.lineTo(GEOM.bin.l, GEOM.ground + 4);
  ctx.lineTo(GEOM.bin.r, GEOM.ground + 4);
  ctx.lineTo(GEOM.bin.r, GEOM.bin.rim);
  ctx.strokeStyle = T.mist;
  ctx.lineWidth = 9;
  ctx.stroke();
}

module.exports = { Painter, shapeFromBody, spriteOf, drawThumb, drawDrops, PAPER_LAYER };
