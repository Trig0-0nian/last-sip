'use strict';

// The home view: one bin you can watch, pull apart, rain on, replay and weigh.

const { Session, PLACES, makeQueue, makeItem, customPlace } = require('../sim/session.cjs');
const { weigh, worstSource } = require('../sim/ledger.cjs');
const { GEOM, R, ML_PER_MM, MAX_RAIN } = require('../sim/world.cjs');
const { shapeOf } = require('../sim/items.cjs');
const { Painter, shapeFromBody, spriteOf } = require('../render/painter.cjs');
const { paintGround } = require('../render/ground.cjs');
const T = require('../render/theme.cjs');
const { measured } = require('./store.cjs');
const { esc, shareOrSave, download, toBlob } = require('./app.cjs');

const FIRST_SEED = 12;
const OPENING = ['news', 'carton', 'news', 'page', 'cup', 'page', 'cup'];
const SOAK_FRAMES = 480;
const TRAY = ['cup', 'news', 'page', 'carton', 'bottle', 'can', 'peel', 'wrapper'];
const RAIN_MM = [['drizzle', 1], ['shower', 3], ['downpour', 5]];
const MAX_BINS = 40;

const VIEW_BOX = { x0: -26, x1: 618, y0: 150, y1: 738 };
// Pixels the scene may use. Fewer on slow devices, chosen as it runs.
const PIXEL_BUDGET = [2.6e6, 1.9e6, 1.4e6, 1.0e6];

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const buzz = (ms) => {
  if (navigator.vibrate) navigator.vibrate(ms);
};
const total = (list) => list.reduce((a, b) => a + b, 0);

function placeFor(settings) {
  if (settings.place === 'mine') {
    const own = customPlace(settings.myBin);
    if (own) return own;
  }
  return PLACES[settings.place] || PLACES.canteen;
}

function createBinView(root, app) {
  const { store, sound } = app;
  const $ = (sel) => root.querySelector(sel);
  const stage = $('.stage');
  const ground = $('.ground');
  const scene = $('.scene');
  const ctx = scene.getContext('2d');
  const card = $('[data-card]');
  const slipWrap = $('[data-slip-wrap]');
  const slip = $('[data-slip]');
  const banner = $('[data-banner]');
  const hint = $('[data-hint]');
  const tray = $('.tray');
  const rainMenu = $('[data-rain-menu]');
  const rainButton = $('[data-act="rain"]');
  const out = {
    kept: $('[data-out="kept"]'),
    lost: $('[data-out="lost"]'),
    count: $('[data-out="count"]'),
    meter: $('[data-out="meter"]'),
    meterText: $('[data-out="meter-text"]'),
  };
  const painter = new Painter();
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const camera = { scale: 1, ox: 0, oy: 0, dpr: 1, w: 0, h: 0 };
  const t = (...a) => app.t(...a);

  let session = null;
  let ghost = null;
  let seed = FIRST_SEED;
  let mode = 'live'; // live | replay | compare | settle | soak | sort | slip
  let paused = false;
  let pourFirst = false;
  let focus = null; // what the trace card is about
  let replayInfo = null;
  let showOriginal = false;
  let sorting = null;
  let soaked = 0;
  let settleLeft = 0;
  let visible = true;
  let running = false;
  let last = 0;
  let carry = 0;
  let frameNo = 0;
  let thrownByHand = 0;
  let quality = 0;
  let drawCost = 8;
  let calmFrames = 0;
  let lastDrawn = 0;
  const shown = { kept: 0, lost: 0 };
  let target = { value: 0, lost: 0, share: 1, paper: 0 };
  let pours = [];

  const settings = () => store.get();
  const options = () => ({ price: app.price(), limit: settings().limit });
  const place = () => {
    const base = placeFor(settings());
    const m = measured(settings());
    return m.leftoverMl === null ? base : { ...base, leftoverMl: m.leftoverMl };
  };

  // Words that come from the model ------------------------------------------

  const sourceName = (s) => t(`src.${s.kind}`, { n: s.n });
  const liquid = (s) => t(`liq.${s.kind}`);
  const ml = (v) => app.u.volume(v);
  const things = (n) => t('n.thing', { n });

  // Layout -----------------------------------------------------------------

  function layout() {
    const rect = stage.getBoundingClientRect();
    if (!rect.width) return;
    const w = rect.width;
    const h = rect.height;
    const device = Math.min(2, window.devicePixelRatio || 1);
    const dpr = Math.max(Math.min(1, device), Math.min(device, Math.sqrt(PIXEL_BUDGET[quality] / (w * h))));
    const narrow = w < 760;
    const sized = camera.w !== w || camera.h !== h;
    camera.dpr = dpr;
    camera.w = w;
    camera.h = h;
    scene.width = Math.round(w * dpr);
    scene.height = Math.round(h * dpr);
    if (sized) paintGround(ground, w, h, Math.min(device, 1.5), narrow ? 9 : 17);
    const area = narrow
      ? { x: 14, y: 150, w: w - 28, h: h - 150 - 176 }
      : { x: 282, y: 14, w: w - 282 - 28, h: h - 14 - 88 };
    const spanX = VIEW_BOX.x1 - VIEW_BOX.x0;
    const spanY = VIEW_BOX.y1 - VIEW_BOX.y0;
    camera.scale = Math.max(0.2, Math.min(area.w / spanX, area.h / spanY));
    camera.ox = area.x + (area.w - spanX * camera.scale) / 2 - VIEW_BOX.x0 * camera.scale;
    camera.oy = area.y + area.h - VIEW_BOX.y1 * camera.scale;
    draw(performance.now());
  }

  function toWorld(clientX, clientY) {
    const rect = scene.getBoundingClientRect();
    return {
      x: (clientX - rect.left - camera.ox) / camera.scale,
      y: (clientY - rect.top - camera.oy) / camera.scale,
    };
  }

  // Sessions ---------------------------------------------------------------

  function fresh(nextSeed = seed + 1) {
    seed = nextSeed;
    const queue = makeQueue(seed, place(), OPENING);
    session = new Session({ queue, interval: 36, absorbScale: measured(settings()).absorbScale });
    session.world.collectEvents = true;
    session.pourFirst = pourFirst;
    session.nextFeed = 30;
    ghost = null;
    mode = 'live';
    sorting = null;
    soaked = 0;
    thrownByHand = 0;
    pours = [];
    shown.kept = shown.lost = 0;
    target = { value: 0, lost: 0, share: 1, paper: 0 };
    closeCard();
    closeRain();
    slipWrap.hidden = true;
    banner.hidden = true;
    setPaused(false);
    updateHud(true);
  }

  function setPaused(value) {
    paused = value;
    const button = $('[data-act="pause"]');
    button.querySelector('span').textContent = t(paused ? 'bin.resume' : 'bin.pause');
    button.setAttribute('aria-pressed', String(paused));
  }

  function setPour(value) {
    pourFirst = value;
    if (session) session.pourFirst = value;
    $('[data-act="pour"]').setAttribute('aria-pressed', String(value));
  }

  function throwOf(type) {
    thrownByHand++;
    const next = makeItem(type, seed + 7001, thrownByHand, place());
    if (type === 'cup' || type === 'bottle') {
      next.item.ml = place().leftoverMl;
      next.item.capped = false;
    }
    return next;
  }

  // Draws a quick arc of tea to the drain when a cup is poured before it goes in.
  function showPour(at) {
    pours.push({ x: at.x, y: at.y + 30, t: 0 });
  }

  function spawn(item, at) {
    const before = total(session.world.drained);
    session.spawn(item, at);
    if (total(session.world.drained) > before + 1) {
      showPour(at);
      sound.emit('drain');
    }
  }

  // True once the settled pile reaches the rim.
  function overflowing() {
    const w = session.world;
    for (const body of w.bodies) {
      if (w.frame - body.born < 90 || (w.grab && w.owner[w.grab.p] === body.id)) continue;
      for (let p = body.start; p < body.start + body.count; p++) {
        if (w.y[p] < GEOM.bin.rim - 12 && Math.abs(w.vy[p]) < 60 && w.x[p] > GEOM.bin.l && w.x[p] < GEOM.bin.r) return true;
      }
    }
    return false;
  }

  let bannerTimer = 0;
  function say(text, ms = 2600) {
    banner.textContent = text;
    banner.hidden = false;
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
      if (mode === 'live') banner.hidden = true;
    }, ms);
  }

  function dropFromTop(type) {
    if (mode !== 'live') return;
    if (overflowing()) {
      say(t('bin.fullBanner'));
      return;
    }
    const next = throwOf(type);
    next.at.angle *= 0.6;
    spawn(next.item, next.at);
    setPaused(false);
  }

  // Rain -------------------------------------------------------------------

  function today() {
    const w = settings().weather;
    if (!w || !w.days || !w.days.length) return null;
    const day = w.days[0];
    if (!(day.mm > 0) || Date.now() - w.fetched > 36 * 3600 * 1000) return null;
    return { mm: day.mm, name: (settings().spot && settings().spot.name) || '' };
  }

  function openRain() {
    if (mode !== 'live') return;
    const now = today();
    let html = `<p class="menu-title">${esc(t('rain.title'))}</p>`;
    for (const [word, mm] of RAIN_MM) {
      html += `<button type="button" data-rain="${mm}"><span>${esc(t(`rain.${word}`))}</span><small>${esc(app.u.rain(mm))}</small></button>`;
    }
    if (now) {
      html += `<button type="button" data-rain="${now.mm}" class="today"><span>${esc(t('rain.today', { place: now.name }))}</span><small>${esc(app.u.rain(now.mm))}</small></button>`;
    }
    html += `<p class="menu-note">${esc(t('rain.note'))}</p>`;
    rainMenu.innerHTML = html;
    rainMenu.hidden = false;
    rainButton.setAttribute('aria-expanded', 'true');
    const first = rainMenu.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }

  function closeRain() {
    rainMenu.hidden = true;
    rainButton.setAttribute('aria-expanded', 'false');
  }

  function rain(mm) {
    closeRain();
    if (mode !== 'live' || !(mm > 0)) return;
    const grams = Math.min(MAX_RAIN, mm * ML_PER_MM);
    session.rain(grams, seed * 31 + session.world.frame);
    setPaused(false);
    hint.classList.add('gone');
    sound.emit('rain');
    say(t('rain.banner', { mm: app.u.rain(Math.min(mm, MAX_RAIN / ML_PER_MM)) }), 3400);
  }

  // HUD --------------------------------------------------------------------

  const shownWorld = () => (mode === 'replay' || (mode === 'compare' && !showOriginal) ? ghost.world : session.world);

  function updateHud(force) {
    const world = shownWorld();
    if (force || frameNo % 8 === 0) {
      const report = weigh(world, options());
      if (report.value < target.value - 0.02 * app.price() && !reduced) {
        out.kept.classList.remove('drop');
        void out.kept.offsetWidth;
        out.kept.classList.add('drop');
      }
      target = {
        value: report.value,
        lost: report.lost,
        paper: report.paperKg,
        share: report.paperKg > 0 ? report.sellableKg / report.paperKg : 1,
      };
      if (focus && mode === 'live' && frameNo % 24 === 0) renderCard();
      const share = app.pct(target.share);
      out.meter.style.transform = `scaleX(${target.paper > 0 ? target.share : 0})`;
      const text = target.paper > 0 ? t('bin.meterShort', { pct: share }) : '';
      if (out.meterText.textContent !== text) out.meterText.textContent = text;
    }
    const k = force ? 1 : 0.18;
    shown.kept += (target.value - shown.kept) * k;
    shown.lost += (target.lost - shown.lost) * k;
    const near = app.price() * 0.0003;
    if (Math.abs(target.value - shown.kept) < near) shown.kept = target.value;
    if (Math.abs(target.lost - shown.lost) < near) shown.lost = target.lost;
    const kept = app.money(shown.kept);
    const lost = app.money(shown.lost);
    if (out.kept.textContent !== kept) out.kept.textContent = kept;
    if (out.lost.textContent !== lost) out.lost.textContent = lost;

    const inside = world.bodies.length;
    let text;
    if (!inside) text = t('bin.nothing');
    else if (session.finished && mode === 'live') text = t('bin.full', { n: things(inside) });
    else if (mode === 'live') text = t('bin.progress', { fed: session.fed, total: session.total }) + (thrownByHand ? t('bin.yours', { n: thrownByHand }) : '');
    else text = t('bin.inside', { n: things(inside) });
    if (out.count.textContent !== text) out.count.textContent = text;
  }

  // Tracing a spill --------------------------------------------------------

  function closeCard() {
    focus = null;
    card.hidden = true;
    card.innerHTML = '';
  }

  function openTrace(bodyId) {
    const body = session.world.bodies[bodyId];
    if (!body) return;
    focus = body.source >= 0 ? { source: body.source } : { body: bodyId };
    hint.classList.add('gone');
    closeRain();
    renderCard(true);
  }

  function cycleSpills(step) {
    const sources = session.world.sources;
    if (!sources.length || mode !== 'live') return;
    const now = focus && focus.source !== undefined ? focus.source : step > 0 ? -1 : 0;
    focus = { source: (now + step + sources.length) % sources.length };
    renderCard(true);
  }

  const closeButton = () => `<button type="button" class="close" data-card-act="close" aria-label="${esc(t('card.close'))}">×</button>`;

  function renderCard(isNew) {
    if (!focus) return;
    const report = weigh(session.world, options());
    let html = closeButton();

    if (focus.source !== undefined) {
      const s = report.sources[focus.source];
      if (!s) return;
      html += `<h2>${esc(sourceName(s))}</h2>`;
      if (s.kind !== 'rain' && s.drained >= s.grams - 2.5) {
        html += `<p>${esc(t('card.poured'))}</p>`;
      } else if (s.sealed >= s.grams - 0.1 && s.kind !== 'rain') {
        html += `<p>${esc(t('card.sealed', { ml: ml(s.grams) }))}</p>`;
      } else {
        html += `<p><span class="figure${s.cost > 0 ? '' : ' good'}">${esc(app.money(s.cost))}</span> ${esc(t('card.spoiled'))}</p>`;
        const held = s.kind === 'rain'
          ? t('card.rained', { ml: ml(s.grams) })
          : s.kind === 'peel'
            ? t('card.carried', { ml: ml(s.grams) })
            : t('card.had', { ml: ml(s.grams), liquid: liquid(s) });
        const reach = s.reached.length ? t('card.reached', { n: t('n.other', { n: s.reached.length }) }) : t('card.noReach');
        html += `<p>${esc(held)} ${esc(reach)}</p>`;
        const again = s.kind === 'rain' ? 'card.replayRain' : s.kind === 'peel' ? 'card.replayPeel' : 'card.replayCup';
        html += `<button type="button" class="solid" data-card-act="replay">${esc(t(again))}</button>`;
      }
    } else {
      const item = report.items[focus.body];
      if (!item) return;
      html += `<h2>${esc(t(`item.${item.type}`))}</h2>`;
      if (!item.paper) {
        html += `<p>${esc(t(`card.why.${item.type}`))}</p>`;
      } else {
        const worth = item.dryKg * report.price;
        if (item.sellable) {
          html += `<p><span class="figure good">${esc(app.money(worth))}</span> ${esc(t('card.stillSells'))}</p>`;
          html += `<p>${esc(item.water > 0.5 ? t('card.taken', { g: app.u.grams(item.water) }) : t('card.dry'))}</p>`;
        } else {
          html += `<p><span class="figure">${esc(app.money(worth))}</span> ${esc(t('card.lost'))}</p>`;
          html += `<p>${esc(t('card.carrying', { g: app.u.grams(item.water), pct: app.pct(item.ratio) }))}</p>`;
        }
        const from = report.sources
          .map((s) => ({ s, grams: item.from[s.id] }))
          .filter((x) => x.grams >= 0.5)
          .sort((a, b) => b.grams - a.grams)
          .slice(0, 4);
        if (from.length) {
          html += `<p>${esc(t('card.from'))}</p><ul>`;
          for (const { s, grams } of from) {
            html += `<li><button type="button" data-card-act="source" data-source="${s.id}"><span>${esc(sourceName(s))}</span><span>${esc(app.u.grams(grams))}</span></button></li>`;
          }
          html += '</ul>';
        }
      }
    }
    if (card.innerHTML !== html) card.innerHTML = html;
    if (isNew) {
      card.hidden = false;
      card.style.animation = 'none';
      void card.offsetWidth;
      card.style.animation = '';
    }
  }

  const rainFrom = () => ({ x: (GEOM.bin.l + GEOM.bin.r) / 2, y: GEOM.bin.rim - 70 });

  let traceCache = null;
  function highlightFor(world) {
    if (!focus || mode !== 'live') return null;
    const lit = new Set();
    const links = [];
    const report = traceCache && frameNo % 12 ? traceCache : weigh(world, options());
    traceCache = report;
    if (focus.source !== undefined) {
      const s = report.sources[focus.source];
      if (!s) return null;
      let from = rainFrom();
      if (s.bodyId >= 0 && world.bodies[s.bodyId]) {
        lit.add(s.bodyId);
        from = world.centreOf(world.bodies[s.bodyId]);
      }
      for (const id of s.reached) {
        lit.add(id);
        links.push({ from, to: world.centreOf(world.bodies[id]) });
      }
    } else {
      const item = report.items[focus.body];
      if (!item) return null;
      lit.add(focus.body);
      const to = world.centreOf(world.bodies[focus.body]);
      for (const s of report.sources) {
        if (item.from[s.id] >= 0.5 && s.bodyId !== focus.body) {
          const from = s.bodyId >= 0 ? world.centreOf(world.bodies[s.bodyId]) : rainFrom();
          if (s.bodyId >= 0) lit.add(s.bodyId);
          links.push({ from, to });
        }
      }
    }
    return { lit, links };
  }

  // Replaying with one thing changed ---------------------------------------

  function replayTitle() {
    if (replayInfo.kind === 'rain') return t('rp.titleRain');
    if (replayInfo.kind === 'peel') return t('rp.titlePeel');
    return t('rp.titleCup', { label: replayInfo.label });
  }

  function startReplay(sourceId) {
    const source = session.world.sources[sourceId];
    if (!source) return;
    const label = sourceName(source);
    replayInfo = { label, kind: source.kind, until: session.world.frame, back: mode };
    ghost = session.counterfactual(source.bodyId);
    session.release();
    closeCard();
    closeRain();
    slipWrap.hidden = true;
    mode = 'replay';
    replayInfo.text = source.kind === 'rain' ? t('rp.rain') : source.kind === 'peel' ? t('rp.peel', { label }) : t('rp.cup', { label });
    banner.textContent = replayInfo.text;
    banner.hidden = false;
  }

  function finishReplay() {
    if (soaked) ghost.world.soak(soaked);
    mode = 'compare';
    showOriginal = false;
    const was = weigh(session.world, options());
    const now = weigh(ghost.world, options());
    const saved = was.lost - now.lost;
    const tiny = app.price() * 0.003;
    const verdict = saved > tiny ? t('rp.more', { money: app.money(saved) }) : saved < -tiny ? t('rp.worse') : t('rp.same');
    card.innerHTML = `
      ${closeButton()}
      <h2>${esc(replayTitle())}</h2>
      <div class="pair">
        <p><span class="figure">${esc(app.money(was.lost))}</span>${esc(t('rp.was'))}</p>
        <p><span class="figure good">${esc(app.money(now.lost))}</span>${esc(t('rp.now'))}</p>
      </div>
      <p>${esc(verdict)}</p>
      <button type="button" class="solid" data-card-act="hold">${esc(t('rp.hold'))}</button>
      <button type="button" data-card-act="back">${esc(t('rp.back'))}</button>`;
    card.hidden = false;
    banner.textContent = replayTitle();
    updateHud(true);
  }

  function holdOriginal(down) {
    if (mode !== 'compare' || showOriginal === down) return;
    showOriginal = down;
    banner.textContent = down ? t('rp.asHappened') : replayTitle();
    updateHud(true);
    draw(performance.now());
  }

  function leaveReplay() {
    ghost = null;
    banner.hidden = true;
    closeCard();
    mode = replayInfo.back;
    if (mode === 'slip') slipWrap.hidden = false;
    updateHud(true);
  }

  // Collection day ---------------------------------------------------------

  function weighBin() {
    if (mode !== 'live') return;
    if (!session.world.bodies.length) return;
    session.release();
    session.feeding = false;
    closeCard();
    closeRain();
    mode = 'settle';
    settleLeft = 90;
    soaked = 0;
    setPaused(false);
    hint.classList.add('gone');
    banner.textContent = t('col.waiting');
    banner.hidden = false;
  }

  function startSort(now) {
    const world = session.world;
    const report = weigh(world, options());
    const order = world.bodies.slice().sort((a, b) => world.centreOf(a).y - world.centreOf(b).y);
    const floor = GEOM.ground - 10;
    const piles = { sells: { x: 112, y: floor }, wet: { x: 328, y: floor } };
    const heights = { sells: 0, wet: 0 };
    const flights = order.map((body, i) => {
      const shape = shapeFromBody(world, body);
      const sprite = spriteOf(shape, camera.scale * camera.dpr);
      const item = report.items[body.id];
      const kind = item.paper ? (item.sellable ? 'sells' : 'wet') : 'other';
      let tilt = body.angle;
      if (!body.def.rigid) {
        tilt = Math.atan2(shape.y[body.count - 1] - shape.y[0], shape.x[body.count - 1] - shape.x[0]);
      }
      tilt = Math.atan2(Math.sin(tilt), Math.cos(tilt));
      if (tilt > Math.PI / 2) tilt -= Math.PI;
      if (tilt < -Math.PI / 2) tilt += Math.PI;
      let end;
      if (kind === 'other') {
        end = { x: sprite.cx + (sprite.cx < 220 ? -60 : 60), y: GEOM.bin.rim - 220 };
      } else {
        const thick = body.type === 'carton' ? 16 : 10;
        end = { x: piles[kind].x + ((i * 37) % 21) - 10, y: piles[kind].y - heights[kind] - thick / 2 };
        heights[kind] += thick;
      }
      return {
        id: body.id, sprite, kind, tilt,
        from: { x: sprite.cx, y: sprite.cy },
        to: end,
        delay: i * (reduced ? 0 : 0.055),
        landed: false,
        value: item.paper ? item.dryKg * report.price : 0,
      };
    });
    const labelY = GEOM.ground - Math.max(heights.sells, heights.wet) - 62;
    sorting = { start: now, flights, report, totals: { sells: 0, wet: 0 }, done: false, labelY, at: Date.now() };
    mode = 'sort';
    banner.textContent = t('col.sorting');
  }

  function drawSorting(now) {
    const time = (now - sorting.start) / 1000;
    const duration = reduced ? 0.01 : 0.55;
    let all = true;
    for (const f of sorting.flights) {
      const k = Math.min(1, Math.max(0, (time - f.delay) / duration));
      if (k <= 0) {
        all = false;
        continue;
      }
      if (k < 1) all = false;
      else if (!f.landed) {
        f.landed = true;
        if (f.kind !== 'other') {
          sorting.totals[f.kind] += f.value;
          sound.emit(f.kind === 'sells' ? 'scale' : 'reject');
          buzz(4);
        }
      }
      const e = ease(k);
      const lift = Math.sin(Math.PI * e) * (f.kind === 'other' ? 20 : 70);
      const x = f.from.x + (f.to.x - f.from.x) * e;
      const y = f.from.y + (f.to.y - f.from.y) * e - lift;
      ctx.save();
      ctx.translate(x, y);
      if (f.kind === 'other') {
        ctx.globalAlpha = 1 - e;
        ctx.rotate(e * 1.4);
      } else {
        ctx.rotate(-f.tilt * e);
        ctx.scale(1, 1 - 0.3 * e);
      }
      ctx.drawImage(f.sprite.canvas, -f.sprite.w / 2, -f.sprite.h / 2, f.sprite.w, f.sprite.h);
      ctx.restore();
    }
    const lastLift = sorting.flights.length ? sorting.flights[sorting.flights.length - 1].delay : 0;
    ctx.save();
    ctx.globalAlpha = reduced ? 1 : Math.max(0, Math.min(1, (time - lastLift - 0.1) / 0.35));
    ctx.textAlign = 'center';
    for (const [kind, label, x, colour] of [['sells', t('col.sells'), 112, T.white], ['wet', t('col.wet'), 328, T.tea]]) {
      ctx.fillStyle = colour;
      ctx.font = '750 30px Bricolage, Taka, Bangla, system-ui, sans-serif';
      const sum = all ? (kind === 'sells' ? sorting.report.value : sorting.report.lost) : sorting.totals[kind];
      ctx.fillText(app.money(sum), x, sorting.labelY);
      ctx.font = '500 19px Bricolage, Bangla, system-ui, sans-serif';
      ctx.fillText(label, x, sorting.labelY + 24);
    }
    ctx.restore();
    if (all && !sorting.done && time > lastLift + duration + 0.35) {
      sorting.done = true;
      remember();
      showSlip();
    }
  }

  // Each weighed bin is kept, so the Act page can show a history.
  function remember() {
    const r = sorting.report;
    const bins = (settings().bins || []).slice(-(MAX_BINS - 1));
    bins.push({
      at: sorting.at,
      place: settings().place,
      paperKg: r.paperKg,
      sellableKg: r.sellableKg,
      pour: pourFirst,
      rain: session.world.rainSource >= 0 ? session.world.sources[session.world.rainSource].grams : 0,
    });
    store.set({ bins });
  }

  function showSlip() {
    const r = sorting.report;
    const worst = worstSource(r);
    const unit = app.u.weightUnit;
    const blame = worst
      ? t('slip.worst', { label: sourceName(worst), ml: ml(worst.grams), liquid: liquid(worst) })
      : t('slip.none');
    const again = worst && (worst.kind === 'rain' ? t('slip.replayRain') : worst.kind === 'peel' ? t('slip.replayPeel') : t('slip.replayCup', { label: sourceName(worst) }));
    const canShare = !!(navigator.canShare && typeof File === 'function');
    slip.innerHTML = `
      <h2 id="slip-title">${esc(t('slip.title'))}</h2>
      <p class="date">${esc(app.date(sorting.at))}</p>
      <dl>
        <div><dt>${esc(t('slip.paper'))}</dt><dd>${esc(app.u.weight(r.paperKg))}</dd></div>
        <div><dt>${esc(t('slip.wet'))}</dt><dd>${esc(app.u.weight(r.spoiledKg))}</dd></div>
        <div><dt>${esc(t('slip.takes', { price: app.money(app.shownPrice(), { whole: true }), unit }))}</dt><dd>${esc(app.u.weight(r.sellableKg))}</dd></div>
      </dl>
      <p class="total"><span>${esc(t('slip.get'))}</span><strong>${esc(app.money(r.value))}</strong></p>
      <p class="behind">${esc(r.lost > app.price() * 0.0003 ? t('slip.behind', { money: app.money(r.lost) }) : t('slip.all'))}</p>
      <p class="blame">${esc(blame)}</p>
      ${worst ? `<button type="button" class="solid" data-slip-act="replay" data-source="${worst.id}">${esc(again)}</button>` : ''}
      <button type="button" data-slip-act="fix">${esc(t('slip.fix'))}</button>
      <button type="button" data-slip-act="again">${esc(t('slip.again'))}</button>
      <div class="pair-buttons">
        <button type="button" data-slip-act="save">${esc(t('slip.save'))}</button>
        ${canShare ? `<button type="button" data-slip-act="share">${esc(t('slip.share'))}</button>` : ''}
      </div>`;
    slipWrap.hidden = false;
    banner.hidden = true;
    mode = 'slip';
    sound.emit('slip');
  }

  function slipPicture() {
    const r = sorting.report;
    const worst = worstSource(r);
    const font = 'Bricolage, Taka, Bangla, system-ui, sans-serif';
    const c = document.createElement('canvas');
    c.width = 720;
    c.height = 860;
    const g = c.getContext('2d');
    g.fillStyle = '#fbfcff';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = T.prussian;
    g.fillRect(0, 0, c.width, 14);
    g.fillStyle = '#0e2762';
    g.font = `750 60px ${font}`;
    g.fillText(t('slip.title'), 56, 112);
    g.font = `400 26px ${font}`;
    g.fillText(`Last Sip, ${app.date(sorting.at)}`, 56, 154);
    const rows = [
      [t('slip.paper'), app.u.weight(r.paperKg)],
      [t('slip.wet'), app.u.weight(r.spoiledKg)],
      [t('slip.takesShort'), app.u.weight(r.sellableKg)],
      [t('slip.priceRow', { unit: app.u.weightUnit }), app.money(app.shownPrice())],
      [t('slip.get'), app.money(r.value)],
      [t('slip.behindRow'), app.money(r.lost)],
    ];
    rows.forEach(([k, v], i) => {
      const y = 244 + i * 74;
      g.fillStyle = '#c3cfe8';
      g.fillRect(56, y + 22, 608, 2);
      g.fillStyle = '#0e2762';
      g.font = `500 28px ${font}`;
      g.textAlign = 'left';
      g.fillText(k, 56, y);
      g.font = `750 36px ${font}`;
      g.textAlign = 'right';
      g.fillText(v, 664, y);
    });
    g.textAlign = 'left';
    g.fillStyle = '#92480a';
    g.font = `600 25px ${font}`;
    const blame = worst ? t('slip.worst', { label: sourceName(worst), ml: ml(worst.grams), liquid: liquid(worst) }) : t('slip.none');
    wrapText(g, blame, 56, 732, 608, 32);
    g.fillStyle = '#46598c';
    g.font = `400 21px ${font}`;
    g.fillText(t('slip.disclaimer'), 56, 820);
    return c;
  }

  function wrapText(g, text, x, y, width, line) {
    const words = text.split(' ');
    let row = '';
    for (const word of words) {
      const next = row ? `${row} ${word}` : word;
      if (g.measureText(next).width > width && row) {
        g.fillText(row, x, y);
        row = word;
        y += line;
      } else row = next;
    }
    if (row) g.fillText(row, x, y);
  }

  async function saveSlip(share) {
    const blob = await toBlob(slipPicture());
    if (!blob) return;
    if (share) {
      const how = await shareOrSave(blob, 'last-sip-slip.png', t('slip.title'));
      if (how === 'saved') app.toast(t('slip.save'));
    } else download(blob, 'last-sip-slip.png');
  }

  // Drawing ----------------------------------------------------------------

  const words = {
    get drain() {
      return t('bin.drain');
    },
    volume: (v) => ml(v),
  };

  function draw(now) {
    if (!session) return;
    const { dpr, scale, ox, oy } = camera;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, scene.width, scene.height);
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, ox * dpr, oy * dpr);

    const world = shownWorld();

    if (mode === 'sort' || (mode === 'slip' && sorting)) {
      const gone = new Set();
      const time = (now - sorting.start) / 1000;
      for (const f of sorting.flights) if (time > f.delay) gone.add(f.id);
      emptying(world, gone);
      drawSorting(now);
      return;
    }

    const trace = highlightFor(world);
    painter.scene(ctx, world, GEOM, {
      lit: trace ? trace.lit : null,
      links: trace ? trace.links : null,
      held: world.grab ? world.owner[world.grab.p] : -1,
      time: now,
      words,
    });

    pours = pours.filter((p) => p.t < 1);
    for (const p of pours) {
      const mid = { x: (p.x + 544) / 2, y: Math.min(p.y, 520) - 90 };
      const head = Math.min(1, p.t * 1.7);
      const tail = Math.max(0, p.t * 1.7 - 0.7);
      ctx.strokeStyle = T.tea;
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let k = tail; k <= head; k += 0.04) {
        const u = 1 - k;
        ctx.lineTo(u * u * p.x + 2 * u * k * mid.x + k * k * 544, u * u * p.y + 2 * u * k * mid.y + k * k * 600);
      }
      ctx.stroke();
      p.t += 0.03;
    }
  }

  // The bin with some things already lifted out.
  function emptying(world, gone) {
    const left = world.bodies.filter((b) => !gone.has(b.id));
    painter.scene(ctx, { bodies: [], drained: world.drained, nd: 0, dx: world.dx, dy: world.dy, dm: world.dm }, GEOM, { words });
    painter.group(ctx, left.map((b) => shapeFromBody(world, b)), 1);
  }

  // When nothing moves, there is no need to paint sixty times a second.
  function calm(world) {
    if (mode !== 'live' && mode !== 'compare') return false;
    if (world.grab || pours.length || (focus && mode === 'live') || world.raining) return false;
    for (let i = 0; i < world.nd; i++) if (Math.abs(world.dvy[i]) > 25 || Math.abs(world.dvx[i]) > 25) return false;
    for (const body of world.bodies) {
      for (let p = body.start; p < body.start + body.count; p += 2) {
        if (Math.abs(world.vy[p]) > 12 || Math.abs(world.vx[p]) > 12) return false;
      }
    }
    return true;
  }

  // Keeps the frame time in budget by using fewer pixels on slow devices.
  // Both the script time and the time between frames count, because on many
  // phones the painting itself happens after the script has finished.
  let gap = 16.7;
  let judged = 0;
  function judge(cost, interval) {
    drawCost = drawCost * 0.92 + cost * 0.08;
    gap = gap * 0.94 + Math.min(100, interval) * 0.06;
    if (++judged < 90 || quality >= PIXEL_BUDGET.length - 1) return;
    if (drawCost > 11 || gap > 24) {
      quality++;
      judged = 0;
      drawCost = 8;
      gap = 16.7;
      layout();
    }
  }

  // Loop -------------------------------------------------------------------

  function step() {
    const world = session.world;
    if (mode === 'live') {
      if (!paused) {
        if (session.feeding && session.fed < session.total && frameNo % 30 === 0 && overflowing()) session.feeding = false;
        const fedBefore = session.fed;
        const drainedBefore = pourFirst ? total(world.drained) : 0;
        session.tick();
        if (pourFirst && session.fed > fedBefore && total(world.drained) > drainedBefore + 1) {
          showPour(session.queue[session.fed - 1].at);
          sound.emit('drain');
        }
      }
    } else if (mode === 'settle') {
      session.tick();
      if (--settleLeft <= 0 && !world.raining) mode = 'soak';
    } else if (mode === 'soak') {
      world.soak(8);
      soaked += 8;
      if (soaked >= SOAK_FRAMES) startSort(performance.now());
    } else if (mode === 'replay') {
      // Fast forward, but never more work in one frame than the screen can take.
      const begin = performance.now();
      while (ghost.world.frame < replayInfo.until && performance.now() - begin < 9) ghost.tick();
      const done = ghost.world.frame / Math.max(1, replayInfo.until);
      const text = `${replayInfo.text} · ${app.pct(Math.min(1, done))}`;
      if (banner.textContent !== text) banner.textContent = text;
      if (ghost.world.frame >= replayInfo.until) finishReplay();
    }
    const events = world.events;
    if (events.length) {
      sound.world(events);
      if (world.grab && events.some((e) => e.kind === 'hit')) buzz(5);
      events.length = 0;
    }
  }

  let drewLast = false;
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    const interval = now - last;
    const dt = Math.min(0.05, interval / 1000 || 0);
    last = now;
    carry += dt;
    let steps = 0;
    while (carry >= 1 / 60 - 0.002 && steps < 2) {
      step();
      carry -= 1 / 60;
      steps++;
      frameNo++;
    }
    if (carry > 1 / 30) carry = 0;
    if (!steps) return;
    const quiet = calm(shownWorld());
    calmFrames = quiet ? calmFrames + 1 : 0;
    if (calmFrames > 20 && frameNo - lastDrawn < 6) {
      drewLast = false;
      updateHud(false);
      return;
    }
    const begin = performance.now();
    draw(now);
    lastDrawn = frameNo;
    if (!quiet && drewLast && !document.hidden) judge(performance.now() - begin, interval);
    drewLast = true;
    updateHud(false);
  }

  function setRunning() {
    const should = visible && !document.hidden && !root.hidden;
    if (should && !running) {
      running = true;
      drewLast = false;
      last = performance.now();
      requestAnimationFrame(frame);
    } else if (!should) {
      running = false;
    }
  }

  // Input ------------------------------------------------------------------

  let pointer = null;
  let spin = 0;

  function reachFor(event) {
    return (event.pointerType === 'touch' ? 24 : 14) / camera.scale + R;
  }

  function beginGrab() {
    if (!pointer || pointer.grabbing || mode !== 'live') return;
    pointer.grabbing = true;
    session.grab(pointer.p, pointer.at.x, pointer.at.y);
    setPaused(false);
    sound.emit('grab');
    buzz(8);
    scene.classList.add('holding');
    hint.classList.add('gone');
    closeCard();
    closeRain();
  }

  function endPointer(cancelled) {
    if (!pointer) return;
    clearTimeout(pointer.timer);
    if (pointer.grabbing) session.release();
    else if (!cancelled && mode === 'live') openTrace(session.world.owner[pointer.p]);
    pointer = null;
    spin = 0;
    scene.classList.remove('holding');
  }

  scene.addEventListener('pointerdown', (e) => {
    sound.unlock();
    closeRain();
    if (mode !== 'live' || e.button > 0 || pointer) return;
    const at = toWorld(e.clientX, e.clientY);
    const p = session.world.pick(at.x, at.y, reachFor(e));
    if (p < 0) {
      closeCard();
      return;
    }
    scene.setPointerCapture(e.pointerId);
    pointer = { id: e.pointerId, p, at, x: e.clientX, y: e.clientY, grabbing: false };
    pointer.timer = setTimeout(beginGrab, 220);
  });

  scene.addEventListener('pointermove', (e) => {
    const at = toWorld(e.clientX, e.clientY);
    if (pointer && pointer.id === e.pointerId) {
      pointer.at = at;
      if (!pointer.grabbing && Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) > 6) beginGrab();
      if (pointer.grabbing) session.drag(at.x, at.y, spin);
    } else if (mode === 'live' && e.pointerType === 'mouse') {
      scene.classList.toggle('can-grab', session.world.pick(at.x, at.y, reachFor(e)) >= 0);
    }
  });
  scene.addEventListener('pointerup', () => endPointer(false));
  scene.addEventListener('pointercancel', () => endPointer(true));

  // Touching an object drags it; touching empty blue still scrolls the page.
  scene.addEventListener('touchstart', (e) => {
    if (mode !== 'live') return;
    const touch = e.changedTouches[0];
    const at = toWorld(touch.clientX, touch.clientY);
    if (session.world.pick(at.x, at.y, 24 / camera.scale + R) >= 0) e.preventDefault();
  }, { passive: false });

  // The wheel turns whatever is being carried, whether it was picked up in
  // the bin or dragged out of the tray.
  let wheelTimer = 0;
  window.addEventListener('wheel', (e) => {
    if (mode !== 'live' || !session.world.grab) return;
    e.preventDefault();
    spin = Math.sign(e.deltaY);
    const g = session.world.grab;
    session.drag(g.tx, g.ty, spin);
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      spin = 0;
      const held = session.world.grab;
      if (held) session.drag(held.tx, held.ty, 0);
    }, 140);
  }, { passive: false });

  // The tray: tap to drop from above, or drag out and throw.
  TRAY.forEach((type, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.type = type;
    button.setAttribute('aria-keyshortcuts', String(index + 1));
    const icon = document.createElement('canvas');
    const label = document.createElement('span');
    button.append(icon, label);
    tray.append(button);

    let drag = null;
    button.addEventListener('pointerdown', (e) => {
      sound.unlock();
      closeRain();
      if (mode !== 'live' || e.button > 0) return;
      drag = { x: e.clientX, y: e.clientY, spawned: false, id: e.pointerId };
      button.setPointerCapture(e.pointerId);
    });
    button.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== e.pointerId || mode !== 'live') return;
      const at = toWorld(e.clientX, e.clientY);
      if (!drag.spawned) {
        if (overflowing()) {
          say(t('bin.fullBanner'));
          drag = null;
          return;
        }
        const lifted = drag.y - e.clientY > 14 || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 60;
        if (!lifted) return;
        const next = throwOf(type);
        const where = { x: at.x, y: Math.min(at.y, 660), angle: next.at.angle * 0.25, vx: 0, vy: 0 };
        spawn(next.item, where);
        const body = session.world.bodies[session.world.bodies.length - 1];
        session.grab(body.start + Math.floor(body.count / 2), at.x, at.y);
        drag.spawned = true;
        setPaused(false);
        hint.classList.add('gone');
        closeCard();
      } else {
        session.drag(at.x, at.y, spin);
      }
    });
    const finish = (cancelled) => (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      if (drag.spawned) session.release();
      else if (!cancelled && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 12) dropFromTop(type);
      drag = null;
    };
    button.addEventListener('pointerup', finish(false));
    button.addEventListener('pointercancel', finish(true));
    button.addEventListener('click', (e) => {
      if (e.detail === 0) dropFromTop(type); // keyboard
    });
  });

  function drawIcons() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    tray.querySelectorAll('button').forEach((button) => {
      const type = button.dataset.type;
      const shape = shapeOf(type, 5, false);
      const turn = type === 'news' || type === 'page' || type === 'carton' || type === 'wrapper' ? -0.2 : type === 'peel' ? 0.1 : 0;
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const rest = new Float64Array(shape.pts.length * 2);
      shape.pts.forEach(([x, y], i) => {
        rest[i * 2] = x;
        rest[i * 2 + 1] = y;
      });
      const sprite = spriteOf({
        type, closed: shape.closed, capped: false, count: shape.pts.length, rest, sealedGrams: 0,
        x: shape.pts.map(([x, y]) => c * x - s * y),
        y: shape.pts.map(([x, y]) => s * x + c * y),
        sat: shape.pts.map(() => 0),
      }, 1.2);
      const icon = button.querySelector('canvas');
      const w = 58;
      const h = 40;
      icon.width = w * dpr;
      icon.height = h * dpr;
      const g = icon.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const k = Math.min(w / sprite.w, h / sprite.h, 0.5) * 1.12;
      g.drawImage(sprite.canvas, (w - sprite.w * k) / 2, (h - sprite.h * k) / 2, sprite.w * k, sprite.h * k);
      if (type === 'cup') {
        g.fillStyle = T.tea;
        g.fillRect(w / 2 - 15 * k, h / 2 - 8 * k, 30 * k, 26 * k);
      }
    });
  }

  function labelTray() {
    tray.setAttribute('aria-label', t('bin.throw'));
    tray.querySelectorAll('button').forEach((button) => {
      button.querySelector('span').textContent = t(`item.${button.dataset.type}`);
    });
  }

  root.addEventListener('click', (e) => {
    const rainPick = e.target.closest('[data-rain]');
    if (rainPick) {
      rain(Number(rainPick.dataset.rain));
      return;
    }
    const act = e.target.closest('[data-act]');
    if (act) {
      sound.unlock();
      const name = act.dataset.act;
      if (name !== 'rain') closeRain();
      if (name === 'weigh') weighBin();
      else if (name === 'pour') setPour(!pourFirst);
      else if (name === 'pause') setPaused(!paused);
      else if (name === 'fresh') fresh();
      else if (name === 'rain') {
        if (rainMenu.hidden) openRain();
        else closeRain();
      }
      return;
    }
    const cardAct = e.target.closest('[data-card-act]');
    if (cardAct) {
      const name = cardAct.dataset.cardAct;
      if (name === 'close') {
        if (mode === 'compare') leaveReplay();
        else closeCard();
      } else if (name === 'source') {
        focus = { source: Number(cardAct.dataset.source) };
        renderCard(true);
      } else if (name === 'replay') startReplay(focus.source);
      else if (name === 'back') leaveReplay();
      return;
    }
    const slipAct = e.target.closest('[data-slip-act]');
    if (slipAct) {
      const name = slipAct.dataset.slipAct;
      if (name === 'again') fresh();
      else if (name === 'save') saveSlip(false);
      else if (name === 'share') saveSlip(true);
      else if (name === 'fix') app.go('#/fix');
      else if (name === 'replay') startReplay(Number(slipAct.dataset.source));
    }
  });

  card.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('[data-card-act="hold"]')) return;
    e.target.setPointerCapture(e.pointerId);
    holdOriginal(true);
  });
  card.addEventListener('pointerup', () => holdOriginal(false));
  card.addEventListener('pointercancel', () => holdOriginal(false));
  card.addEventListener('keydown', (e) => {
    if ((e.key === ' ' || e.key === 'Enter') && e.target.closest('[data-card-act="hold"]')) {
      e.preventDefault();
      holdOriginal(true);
    }
  });
  card.addEventListener('keyup', () => holdOriginal(false));

  document.addEventListener('keydown', (e) => {
    if (root.hidden || e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.querySelector('dialog[open]')) return;
    const onControl = e.target.closest && e.target.closest('button, a, input, select, textarea');
    const onField = e.target.closest && e.target.closest('input, select, textarea');
    if (onField) return;
    const key = e.key.toLowerCase();
    if (key === 'escape') {
      if (!rainMenu.hidden) closeRain();
      else if (mode === 'compare') leaveReplay();
      else if (mode === 'slip') fresh();
      else closeCard();
    } else if (key === ' ' && !onControl) {
      const rect = stage.getBoundingClientRect();
      if (rect.bottom < window.innerHeight * 0.4) return;
      e.preventDefault();
      if (mode === 'live') setPaused(!paused);
    } else if (key === 'p') setPour(!pourFirst);
    else if (key === 'n') fresh();
    else if (key === 'w') weighBin();
    else if (key === 'r') {
      if (rainMenu.hidden) openRain();
      else closeRain();
    } else if (key === '[') cycleSpills(-1);
    else if (key === ']') cycleSpills(1);
    else if (key === 'q' || key === 'e') {
      spin = key === 'q' ? -1 : 1;
      const g = session.world.grab;
      if (g) session.drag(g.tx, g.ty, spin);
    } else if (/^[1-8]$/.test(key)) dropFromTop(TRAY[Number(key) - 1]);
  });
  document.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (key === 'q' || key === 'e') {
      spin = 0;
      const g = session && session.world.grab;
      if (g) session.drag(g.tx, g.ty, 0);
    }
  });

  document.addEventListener('visibilitychange', setRunning);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      visible = entries[0].intersectionRatio > 0.04;
      setRunning();
    }, { threshold: [0, 0.05, 0.3] }).observe(stage);
  }
  if ('ResizeObserver' in window) new ResizeObserver(layout).observe(stage);
  else window.addEventListener('resize', layout);

  // Words change with the language ------------------------------------------

  function relabel() {
    labelTray();
    setPaused(paused);
    updateHud(true);
    if (focus && mode === 'live') renderCard();
    if (mode === 'compare') finishCardText();
    if (mode === 'slip' && sorting) {
      sorting.report = weigh(session.world, options());
      if (!slipWrap.hidden) showSlip();
    }
    if (!rainMenu.hidden) openRain();
    draw(performance.now());
  }

  function finishCardText() {
    const was = weigh(session.world, options());
    const now = weigh(ghost.world, options());
    const figures = card.querySelectorAll('.figure');
    if (figures.length === 2) {
      figures[0].textContent = app.money(was.lost);
      figures[1].textContent = app.money(now.lost);
    }
  }

  // Start ------------------------------------------------------------------

  labelTray();
  fresh(FIRST_SEED);
  drawIcons();
  layout();
  if (reduced) {
    // No show: the bin arrives already half full and waits.
    session.nextFeed = 0;
    for (let i = 0; i < 640; i++) session.tick();
    session.world.events.length = 0;
    setPaused(true);
    updateHud(true);
    draw(performance.now());
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => draw(performance.now()));

  return {
    show() {
      layout();
      setRunning();
      if (app.pendingRain) {
        const mm = app.pendingRain;
        app.pendingRain = 0;
        if (mode !== 'live') fresh();
        setTimeout(() => rain(mm), 400);
      }
    },
    hide() {
      running = false;
      closeRain();
    },
    // Settings changed elsewhere that need a new bin.
    refresh: () => fresh(seed),
    redraw: () => {
      updateHud(true);
      if (focus && mode === 'live') renderCard();
      if (mode === 'slip' && sorting) {
        sorting.report = weigh(session.world, options());
        if (!slipWrap.hidden) showSlip();
      }
    },
    relabel,
    // Used by the tests and the demo recorder.
    probe: () => ({ session, ghost, mode, camera, focus, paused, quality, drawCost }),
  };
}

module.exports = { createBinView, placeFor, FIRST_SEED, OPENING };
