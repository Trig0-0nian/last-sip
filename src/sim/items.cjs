'use strict';

const { createRng } = require('./rng.cjs');

// World units: the bin is 440 units wide and stands for a 40 cm bin, so one
// unit is a little under a millimetre.
const SPACING = 9.5;

// Masses in grams, absorbency in grams of water per gram of dry material.
// Sources and the reasoning for each number are listed on the Method page.
const CATALOGUE = {
  news: {
    name: 'Newspaper', family: 'paper', dry: 90, absorb: 1.8, residual: 0.12,
    stretch: 1, bend: 0.22, rigid: 0, drawWidth: 13,
  },
  page: {
    name: 'Notebook pages', family: 'paper', dry: 45, absorb: 1.4, residual: 0.12,
    stretch: 1, bend: 0.34, rigid: 0, drawWidth: 12,
  },
  carton: {
    name: 'Cardboard', family: 'paper', dry: 150, absorb: 1.5, residual: 0.12,
    stretch: 1, bend: 0, rigid: 0.9, drawWidth: 13,
  },
  cup: {
    name: 'Tea cup', family: 'cup', dry: 8, absorb: 0, residual: 0,
    stretch: 1, bend: 0, rigid: 1, drawWidth: 11,
  },
  bottle: {
    name: 'Plastic bottle', family: 'plastic', dry: 22, absorb: 0, residual: 0,
    stretch: 1, bend: 0, rigid: 1, drawWidth: 11,
  },
  can: {
    name: 'Drink can', family: 'metal', dry: 15, absorb: 0, residual: 0,
    stretch: 1, bend: 0, rigid: 1, drawWidth: 11,
  },
  peel: {
    name: 'Banana peel', family: 'food', dry: 12, absorb: 2.6, residual: 0.5,
    stretch: 1, bend: 0.18, rigid: 0, drawWidth: 14,
  },
  wrapper: {
    name: 'Snack wrapper', family: 'film', dry: 4, absorb: 0, residual: 0,
    stretch: 1, bend: 0.08, rigid: 0, drawWidth: 11,
  },
};

// Grams of liquid carried by one liquid particle.
const ML_PER_DROP = 1.5;

function resample(path, spacing) {
  const out = [path[0].slice()];
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = path[i - 1];
    const [bx, by] = path[i];
    const len = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.round(len / spacing));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
    }
  }
  return out;
}

// A sheet seen edge on: a polyline with a few permanent creases.
function sheet(rng, length, creases, depth) {
  const knots = [[-length / 2, 0]];
  for (let i = 1; i < creases; i++) {
    const x = -length / 2 + (length * i) / creases;
    const y = (i % 2 ? -1 : 1) * rng.range(depth * 0.3, depth);
    knots.push([x + rng.range(-3, 3), y]);
  }
  knots.push([length / 2, 0]);
  return resample(knots, SPACING);
}

function arc(rng, length, sag) {
  const pts = [];
  const n = Math.round(length / SPACING);
  for (let i = 0; i <= n; i++) {
    const t = i / n - 0.5;
    pts.push([t * length, sag * (4 * t * t - 0.5) + rng.range(-1, 1)]);
  }
  return pts;
}

// Returns the rest shape of an item: points, which of them form a loop, and
// the rectangle inside a container where liquid starts.
function shapeOf(type, shapeSeed, capped) {
  const rng = createRng(shapeSeed);
  switch (type) {
    case 'news':
      return { pts: sheet(rng, rng.range(140, 168), 4, 11), closed: false };
    case 'page':
      return { pts: sheet(rng, rng.range(84, 108), 3, 9), closed: false };
    case 'carton': {
      const w = rng.range(96, 128);
      const h = 24;
      const loop = resample(
        [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2], [-w / 2, -h / 2]],
        SPACING,
      );
      loop.pop();
      return { pts: loop, closed: true };
    }
    case 'cup':
      return {
        pts: resample([[-25, -28], [-18, 26], [18, 26], [25, -28]], SPACING - 0.5),
        closed: false,
        well: { top: -18, bottom: 17, halfTop: 15, halfBottom: 10 },
      };
    case 'bottle': {
      const path = [
        [-12, -62], [-12, -48], [-24, -32], [-24, 52], [24, 52], [24, -32], [12, -48], [12, -62],
      ];
      if (capped) path.push([0, -62], [-12, -62]);
      const pts = resample(path, SPACING - 0.5);
      if (capped) pts.pop();
      return { pts, closed: !!capped, well: { top: -24, bottom: 43, halfTop: 15, halfBottom: 15 } };
    }
    case 'can': {
      const loop = resample([[-19, -31], [19, -31], [19, 31], [-19, 31], [-19, -31]], SPACING);
      loop.pop();
      return { pts: loop, closed: true };
    }
    case 'peel':
      return { pts: arc(rng, rng.range(78, 96), 30), closed: false };
    case 'wrapper':
      return { pts: sheet(rng, rng.range(64, 84), 5, 10), closed: false };
    default:
      throw new Error(`Unknown item type: ${type}`);
  }
}

module.exports = { CATALOGUE, ML_PER_DROP, SPACING, shapeOf, resample };
