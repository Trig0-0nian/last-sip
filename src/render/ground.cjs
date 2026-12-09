'use strict';

// The blue field behind the bin, coated by hand: ragged edges, bristle marks
// and grain. Painted once for each size of the stage.

const { createRng } = require('../sim/rng.cjs');
const T = require('./theme.cjs');

function edgeNoise(rng) {
  const waves = [0, 1, 2, 3].map((i) => ({
    f: rng.range(0.006, 0.014) * (1 + i * 2.7),
    p: rng.range(0, 7),
    a: 1 / (1 + i * 1.4),
  }));
  const total = waves.reduce((t, w) => t + w.a, 0);
  return (s) => waves.reduce((t, w) => t + Math.sin(s * w.f + w.p) * w.a, 0) / total;
}

function paintGround(canvas, width, height, dpr, margin, seed = 21) {
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const rng = createRng(seed);
  const m = margin;
  const sides = [edgeNoise(rng), edgeNoise(rng), edgeNoise(rng), edgeNoise(rng)];
  const amp = m * 0.55;

  ctx.beginPath();
  for (let x = m; x <= width - m; x += 6) ctx.lineTo(x, m + sides[0](x) * amp);
  for (let y = m; y <= height - m; y += 6) ctx.lineTo(width - m + sides[1](y) * amp, y);
  for (let x = width - m; x >= m; x -= 6) ctx.lineTo(x, height - m + sides[2](x) * amp);
  for (let y = height - m; y >= m; y -= 6) ctx.lineTo(m + sides[3](y) * amp, y);
  ctx.closePath();
  ctx.fillStyle = T.prussian;
  ctx.fill();

  // Bristles dragged past the left and right edges.
  ctx.lineCap = 'round';
  for (let i = 0; i < Math.round(height / 3.2); i++) {
    const left = rng() < 0.5;
    const y = rng.range(m, height - m);
    const inner = left ? m + 14 : width - m - 14;
    const reach = rng() ** 2 * m * 1.5;
    ctx.strokeStyle = `rgba(20,53,122,${rng.range(0.25, 0.9)})`;
    ctx.lineWidth = rng.range(0.6, 2.6);
    ctx.beginPath();
    ctx.moveTo(inner, y);
    ctx.lineTo(left ? m - reach : width - m + reach, y + rng.range(-3, 3));
    ctx.stroke();
  }

  ctx.save();
  ctx.globalCompositeOperation = 'source-atop';

  // Uneven coating.
  for (let i = 0; i < 90; i++) {
    const y = rng.range(0, height);
    const x = rng.range(-width * 0.2, width * 0.8);
    const len = rng.range(width * 0.2, width * 0.9);
    ctx.strokeStyle = rng() < 0.5 ? 'rgba(62,112,205,0.075)' : 'rgba(5,19,58,0.085)';
    ctx.lineWidth = rng.range(6, 44);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + len / 2, y + rng.range(-22, 22), x + len, y + rng.range(-16, 16));
    ctx.stroke();
  }

  const pool = ctx.createLinearGradient(0, 0, 0, height);
  pool.addColorStop(0, 'rgba(6,22,66,0.06)');
  pool.addColorStop(0.55, 'rgba(6,22,66,0)');
  pool.addColorStop(1, 'rgba(6,22,66,0.42)');
  ctx.fillStyle = pool;
  ctx.fillRect(0, 0, width, height);

  const grains = Math.min(9000, Math.round((width * height) / 150));
  for (let i = 0; i < grains; i++) {
    ctx.fillStyle = rng() < 0.55 ? 'rgba(220,235,255,0.07)' : 'rgba(3,12,40,0.14)';
    const s = rng.range(0.6, 1.8);
    ctx.fillRect(rng.range(0, width), rng.range(0, height), s, s);
  }
  ctx.restore();
}

module.exports = { paintGround };
