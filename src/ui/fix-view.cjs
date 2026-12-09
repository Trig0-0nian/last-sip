'use strict';

// Compares fixes for one place on the same days of rubbish.

const { PLACES } = require('../sim/session.cjs');
const { scenariosFor, runTrial, summarise, recommend } = require('../sim/study.cjs');
const { GEOM } = require('../sim/world.cjs');
const { drawThumb } = require('../render/painter.cjs');
const { measured } = require('./store.cjs');
const { placeFor } = require('./bin-view.cjs');
const { esc, download } = require('./app.cjs');

const BATCH = 12;
const MAX_DAYS = 48;
const SVG = 'http://www.w3.org/2000/svg';
const COSTS = ['drain', 'paper', 'wet', 'lid', 'twice'];

function createFixView(root, app) {
  const { store } = app;
  const t = (...a) => app.t(...a);
  const form = root.querySelector('[data-setup]');
  const places = form.querySelector('.places');
  const rowsEl = root.querySelector('[data-rows]');
  const verdict = root.querySelector('[data-verdict]');
  const progress = root.querySelector('[data-progress]');
  const more = root.querySelector('[data-more]');
  const after = root.querySelector('[data-after]');
  const submit = form.querySelector('[type="submit"]');
  const priceInput = form.elements.price;
  const costBox = form.querySelector('[data-costs]');
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);

  let trials = [];
  let seeds = 0;
  let jobId = 0;
  let workers = [];
  let running = false;
  let dirty = true;
  let inputs = null;
  let lastRows = null;

  const dial = (name) => form.elements[name];
  const formats = {
    share: (v) => app.pct(v / 100),
    ml: (v) => app.u.volume(Number(v)),
    follow: (v) => app.pct(v / 100),
    limit: (v) => t('fix.ofWeight', { pct: app.pct(v / 100) }),
    fills: (v) => (Number(v) === 1 ? t('fix.once') : t('fix.times', { n: Number(v) })),
    rain: (v) => (Number(v) > 0 ? app.u.rain(Number(v)) : t('fix.noRain')),
  };

  function showDial(name) {
    const input = dial(name);
    input.parentElement.querySelector('output').textContent = formats[name](input.value);
  }

  // Places ------------------------------------------------------------------

  function buildPlaces() {
    const chosen = form.elements.place ? form.elements.place.value : store.get().place;
    const ids = Object.keys(PLACES);
    if (store.get().myBin) ids.push('mine');
    let html = `<legend>${esc(t('fix.where'))}</legend>`;
    for (const id of ids) {
      html += `<label><input type="radio" name="place" value="${id}"><span>${esc(t(`place.${id}`))}</span></label>`;
    }
    html += `<a class="own" href="#/live/scan">${esc(t('fix.own'))}</a>`;
    places.innerHTML = html;
    const value = ids.includes(chosen) ? chosen : 'canteen';
    form.elements.place.value = value;
  }

  function loadPlace(id, keepShared) {
    const s = store.get();
    const p = placeFor({ ...s, place: id });
    const m = measured(s);
    form.elements.place.value = id;
    dial('share').value = Math.round(p.leftoverShare * 100);
    dial('ml').value = Math.round(m.leftoverMl ?? p.leftoverMl);
    dial('fills').value = p.fillsPerDay;
    if (!keepShared) {
      dial('follow').value = Math.round(s.follow * 100);
      dial('limit').value = Math.round(s.limit * 100);
      dial('rain').value = s.rainMm || 0;
    }
    Object.keys(formats).forEach(showDial);
    showMoney();
  }

  // Money fields ------------------------------------------------------------

  const round = (v) => app.tidy(v);

  function showMoney() {
    const unit = app.u.weightUnit;
    form.querySelector('[data-price-label]').textContent = t('fix.price', { unit });
    form.querySelectorAll('[data-symbol]').forEach((el) => {
      el.textContent = app.code;
    });
    if (document.activeElement !== priceInput) priceInput.value = round(app.shownPrice());
    let html = '';
    for (const id of COSTS) {
      const label = id === 'twice' ? t('fix.costDaily') : t(`sc.${id}`);
      html += `<label><span>${esc(label)}</span><span class="money-field"><span data-symbol>${esc(app.code)}</span><input type="number" min="0" step="any" inputmode="decimal" data-cost="${id}" value="${round(store.cost(id))}"></span></label>`;
    }
    if (!costBox.contains(document.activeElement)) costBox.innerHTML = html;
  }

  function read() {
    const s = store.get();
    const id = form.elements.place.value || 'canteen';
    const base = placeFor({ ...s, place: id });
    return {
      placeId: id,
      place: {
        ...base,
        leftoverShare: Number(dial('share').value) / 100,
        leftoverMl: Number(dial('ml').value),
        fillsPerDay: Number(dial('fills').value),
      },
      follow: Number(dial('follow').value) / 100,
      price: app.price(),
      limit: Number(dial('limit').value) / 100,
      rainMm: Number(dial('rain').value),
      absorbScale: measured(s).absorbScale,
      costs: Object.fromEntries(COSTS.map((c) => [c, store.cost(c)])),
      code: app.code,
    };
  }

  // Rows --------------------------------------------------------------------

  function buildRows() {
    rowsEl.innerHTML = '';
    const list = scenariosFor(inputs ? inputs.rainMm : Number(dial('rain').value));
    for (const sc of list) {
      const tr = document.createElement('tr');
      tr.dataset.id = sc.id;
      const thumbs = Array.from({ length: BATCH * Math.max(1, Math.ceil(seeds / BATCH)) }, () => '<canvas aria-hidden="true"></canvas>').join('');
      tr.innerHTML = `
        <th scope="row"><span class="name">${esc(t(`sc.${sc.id}`))}</span></th>
        <td><div class="thumbs">${thumbs}</div></td>
        <td><svg class="plot" role="img" aria-label=""></svg></td>
        <td class="worth"><strong></strong><span></span></td>`;
      rowsEl.append(tr);
    }
  }

  function placeThumb(result) {
    const tr = rowsEl.querySelector(`tr[data-id="${result.scenario}"]`);
    const canvas = tr && tr.querySelectorAll('.thumbs canvas')[result.display - 1];
    if (!canvas || !result.snapshot) return;
    drawThumb(canvas, result.snapshot, GEOM, dpr());
    canvas.classList.add('in');
    const share = result.paperKg ? result.sellableKg / result.paperKg : 0;
    canvas.setAttribute('aria-hidden', 'false');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', t('fix.dayLabel', { n: result.display, pct: app.pct(share) }));
  }

  const weightPerMonth = (kg) => app.u.weight(kg, 1);

  function plot(svg, row, domain) {
    const width = svg.clientWidth || 260;
    const pad = 22;
    const x = (v) => pad + ((v - domain[0]) / (domain[1] - domain[0])) * (width - pad * 2);
    svg.setAttribute('viewBox', `0 0 ${width} 46`);
    svg.innerHTML = '';
    const add = (tag, attrs, text) => {
      const el = document.createElementNS(SVG, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      if (text) el.textContent = text;
      svg.append(el);
      return el;
    };
    add('line', { x1: x(0), x2: x(0), y1: 20, y2: 44, stroke: 'rgba(169,193,240,0.55)', 'stroke-width': 1 });
    if (row.id === 'asis') {
      add('text', { x: x(0) + 8, y: 36 }, t('fix.now'));
      svg.setAttribute('aria-label', t('fix.now'));
      return;
    }
    add('line', { x1: x(row.gainLoKg), x2: x(row.gainHiKg), y1: 32, y2: 32, stroke: '#A9C1F0', 'stroke-width': 2, 'stroke-linecap': 'round' });
    for (const v of [row.gainLoKg, row.gainHiKg]) add('line', { x1: x(v), x2: x(v), y1: 27, y2: 37, stroke: '#A9C1F0', 'stroke-width': 2, 'stroke-linecap': 'round' });
    const dot = add('circle', { cx: x(row.gainKg), cy: 32, r: 6.5, fill: row.clear ? '#F3F7FF' : '#14357A', stroke: '#F3F7FF', 'stroke-width': 2 });
    const label = `${row.gainKg >= 0 ? '+' : '−'}${weightPerMonth(Math.abs(row.gainKg))}`;
    const lx = Math.max(34, Math.min(width - 34, x(row.gainKg)));
    add('text', { x: lx, y: 14, 'text-anchor': 'middle', 'font-weight': 650 }, label);
    const text = t('fix.perMonth', { kg: label, lo: weightPerMonth(row.gainLoKg), hi: weightPerMonth(row.gainHiKg) });
    add('title', {}, text);
    dot.setAttribute('aria-hidden', 'true');
    svg.setAttribute('aria-label', text);
  }

  const days = (n) => t('n.day', { n });

  function render(final) {
    const setup = inputs;
    const rows = summarise(trials, {
      price: setup.price,
      fillsPerDay: setup.place.fillsPerDay,
      costs: Object.fromEntries(COSTS.map((id) => [id, id === 'twice' ? { cost: 0, daily: setup.costs.twice } : { cost: setup.costs[id], daily: 0 }])),
    });
    if (!rows.length) return;
    lastRows = rows;
    let lo = 0;
    let hi = 1;
    for (const r of rows) {
      if (!Number.isFinite(r.gainLoKg) || !Number.isFinite(r.gainHiKg)) continue;
      lo = Math.min(lo, r.gainLoKg);
      hi = Math.max(hi, r.gainHiKg);
    }
    const span = hi - lo;
    const domain = [lo - span * 0.06, hi + span * 0.18];
    const best = final ? recommend(rows) : null;
    for (const r of rows) {
      const tr = rowsEl.querySelector(`tr[data-id="${r.id}"]`);
      if (!tr) continue;
      tr.classList.toggle('pick', !!best && best.id === r.id);
      tr.querySelector('th').dataset.best = t('fix.best');
      if (r.trials >= 2) plot(tr.querySelector('svg'), r, domain);
      const strong = tr.querySelector('.worth strong');
      const small = tr.querySelector('.worth span');
      if (r.id === 'asis') {
        strong.textContent = app.money(r.keptKg * setup.price);
        small.textContent = t('fix.sold', { kg: app.u.weight(r.keptKg, 0) });
      } else {
        strong.textContent = app.money(r.netValue, { sign: true });
        const cost = r.daily ? t('fix.afterWork', { money: app.money(r.daily * 26) }) : r.setup ? t('fix.costOnce', { money: app.money(r.setup) }) : t('fix.free');
        let note = t('fix.month', { cost });
        if (final && r.paybackDays !== null && r.setup) note += t('fix.payback', { days: days(r.paybackDays) });
        if (final && !r.clear) note = t('fix.noClear');
        small.textContent = note;
      }
    }
    if (final) {
      if (best) {
        const pays = best.paybackDays ? ` ${t('fix.pays', { days: days(best.paybackDays) })}` : '';
        verdict.textContent = `${t(`advice.${best.id}`)} ${t('fix.verdict', { kg: app.u.weight(best.gainKg, 0), money: app.money(best.gainValue) })}${pays}`;
      } else {
        verdict.textContent = t('fix.nothing');
      }
      after.hidden = false;
      save(rows, best);
    }
  }

  // Kept for the Act page and the poster.
  function save(rows, best) {
    store.set({
      result: {
        at: Date.now(),
        place: inputs.placeId,
        code: inputs.code,
        price: inputs.price,
        days: seeds,
        rainMm: inputs.rainMm,
        best: best ? { id: best.id, gainKg: best.gainKg, setup: best.setup, daily: best.daily, paybackDays: best.paybackDays } : null,
        rows: rows.map((r) => ({ id: r.id, gainKg: r.gainKg, lo: r.gainLoKg, hi: r.gainHiKg, keptKg: r.keptKg, clear: r.clear })),
      },
    });
  }

  // Running -----------------------------------------------------------------

  function makeWorkers() {
    if (workers.length || !window.LAST_SIP_WORKER) return;
    const cores = navigator.hardwareConcurrency || 2;
    const count = Math.max(1, Math.min(4, cores - 1));
    try {
      const url = URL.createObjectURL(new Blob([window.LAST_SIP_WORKER], { type: 'text/javascript' }));
      for (let i = 0; i < count; i++) workers.push(new Worker(url));
    } catch (error) {
      workers = [];
    }
  }

  function setBusy(busy) {
    running = busy;
    submit.disabled = busy;
    more.disabled = busy;
    form.querySelectorAll('input').forEach((el) => {
      el.disabled = busy;
    });
    root.classList.toggle('busy', busy);
  }

  // Stops a comparison that no longer matches the settings.
  function cancel() {
    if (!running) return;
    jobId++;
    workers.forEach((w) => w.terminate());
    workers = [];
    setBusy(false);
  }

  function run(add) {
    if (running) return;
    if (!add) {
      inputs = read();
      trials = [];
      seeds = 0;
      verdict.textContent = '';
      after.hidden = true;
      dirty = false;
    }
    const first = seeds + 1;
    seeds += BATCH;
    if (!add) buildRows();
    else {
      rowsEl.querySelectorAll('.thumbs').forEach((box) => {
        for (let i = 0; i < BATCH; i++) box.insertAdjacentHTML('beforeend', '<canvas aria-hidden="true"></canvas>');
      });
    }
    const list = scenariosFor(inputs.rainMm);
    const jobs = [];
    for (let d = first; d <= seeds; d++) {
      for (const sc of list) {
        jobs.push({
          place: inputs.place,
          follow: inputs.follow,
          limit: inputs.limit,
          absorbScale: inputs.absorbScale,
          rainMm: inputs.rainMm,
          scenario: sc.id,
          seed: (d * 7919) % 100003,
          display: d,
        });
      }
    }
    const count = jobs.length;
    let doneCount = 0;
    setBusy(true);
    more.hidden = true;
    const id = ++jobId;
    const started = performance.now();

    const take = (result) => {
      trials.push(result);
      placeThumb(result);
      doneCount++;
      const left = ((performance.now() - started) / doneCount) * (count - doneCount);
      progress.textContent = doneCount < count
        ? t('fix.progress', { done: doneCount, total: count }) + (doneCount > 4 ? t('fix.eta', { s: Math.max(1, Math.round(left / 1000)) }) : '')
        : t('fix.compared', { bins: t('n.bin', { n: trials.length }), days: days(seeds) });
      root.querySelector('[data-bar]').style.transform = `scaleX(${doneCount / count})`;
      if (doneCount % 5 === 0) render(false);
      if (doneCount === count) {
        render(true);
        setBusy(false);
        more.hidden = seeds >= MAX_DAYS;
      }
    };

    makeWorkers();
    if (workers.length) {
      const share = workers.map(() => []);
      jobs.forEach((j, i) => share[Math.floor(i / list.length) % workers.length].push(j));
      workers.forEach((w, i) => {
        w.onmessage = (e) => {
          if (e.data.job !== id || e.data.done) return;
          take(e.data.result);
        };
        w.postMessage({ job: id, jobs: share[i] });
      });
    } else {
      // No workers (blocked by the browser): run in small slices instead.
      let i = 0;
      const slice = () => {
        if (id !== jobId) return;
        const job = jobs[i++];
        const result = runTrial(job);
        result.display = job.display;
        take(result);
        if (i < jobs.length) setTimeout(slice, 0);
      };
      setTimeout(slice, 30);
    }
  }

  // After a comparison ------------------------------------------------------

  function summaryText() {
    const r = store.get().result;
    const best = r && r.best;
    if (!best) return t('fix.nothing');
    const value = best.gainKg * app.price();
    return `${t(`advice.${best.id}`)} ${t('fix.verdict', { kg: app.u.weight(best.gainKg, 0), money: app.money(value) })}`;
  }

  async function shareResult() {
    const link = store.get().link;
    const text = `Last Sip: ${summaryText()}${link ? ` ${link}` : ''}`;
    if (navigator.share) {
      try {
        await navigator.share({ text });
        return;
      } catch (error) {
        if (error && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      app.toast(t('copied'));
    } catch (error) {
      app.toast(text);
    }
  }

  function csv() {
    if (!lastRows) return;
    const s = inputs;
    const quote = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [['option', 'extra_kg_a_month', 'likely_low_kg', 'likely_high_kg', `worth_a_month_${s.code}`, `after_costs_a_month_${s.code}`, `setup_cost_${s.code}`, 'clear_gain'].join(',')];
    for (const r of lastRows) {
      lines.push([quote(app.t(`sc.${r.id}`)), r.gainKg.toFixed(2), Number.isFinite(r.gainLoKg) ? r.gainLoKg.toFixed(2) : '', Number.isFinite(r.gainHiKg) ? r.gainHiKg.toFixed(2) : '', r.gainValue.toFixed(2), r.netValue.toFixed(2), r.setup, r.clear ? 'yes' : 'no'].join(','));
    }
    lines.push('', `place,${quote(t(`place.${s.placeId}`))}`, `days_compared,${seeds}`, `price_per_kg_${s.code},${s.price}`, `cups_with_something_left,${s.place.leftoverShare}`, `ml_left_in_each,${s.place.leftoverMl}`, `people_who_go_along,${s.follow}`, `buyer_limit,${s.limit}`, `fills_a_day,${s.place.fillsPerDay}`, `rain_mm_a_day,${s.rainMm}`);
    download(new Blob([`${lines.join('\n')}\n`], { type: 'text/csv' }), 'last-sip-comparison.csv');
  }

  // Events ------------------------------------------------------------------

  form.addEventListener('change', (e) => {
    if (e.target.name === 'place') loadPlace(e.target.value, true);
    if (e.target.name === 'price') {
      const v = Number(priceInput.value);
      store.setPrice(v > 0 ? app.u.fromPerUnit(v) : 0);
      if (!(v > 0)) priceInput.value = round(app.shownPrice());
    }
    if (e.target.dataset.cost) {
      const v = e.target.value === '' ? '' : Number(e.target.value);
      store.setCost(e.target.dataset.cost, v);
    }
    if (e.target.name === 'rain' && !running) {
      inputs = null;
      buildRows();
    }
    const v = read();
    store.set({ place: v.placeId, follow: v.follow, limit: v.limit, rainMm: v.rainMm });
    dirty = true;
  });
  form.addEventListener('input', (e) => {
    if (e.target.type === 'range') showDial(e.target.name);
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    run(false);
  });
  more.addEventListener('click', () => run(true));
  root.addEventListener('click', (e) => {
    const act = e.target.closest('[data-fix-act]');
    if (!act) return;
    const name = act.dataset.fixAct;
    if (name === 'poster') app.go('#/act/poster');
    else if (name === 'share') shareResult();
    else if (name === 'csv') csv();
  });

  buildPlaces();
  loadPlace(form.elements.place.value);
  buildRows();

  let fitTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(() => {
      if (!trials.length || root.hidden) return;
      render(!running);
      for (const r of trials) placeThumb(r);
    }, 150);
  });

  let lastMeasured = JSON.stringify(measured(store.get()));
  let lastMine = JSON.stringify(store.get().myBin);

  return {
    show() {
      const s = store.get();
      const now = JSON.stringify(measured(s));
      const mine = JSON.stringify(s.myBin);
      const changed = mine !== lastMine || now !== lastMeasured || Number(dial('rain').value) !== (s.rainMm || 0) || (s.place === 'mine' && form.elements.place.value !== 'mine');
      if (changed) cancel();
      if (s.place === 'mine' && s.myBin && form.elements.place.value !== 'mine') {
        lastMine = mine;
        buildPlaces();
        loadPlace('mine', true);
        dirty = true;
      }
      if (mine !== lastMine && !running) {
        lastMine = mine;
        buildPlaces();
        loadPlace(s.place === 'mine' && s.myBin ? 'mine' : form.elements.place.value, true);
        dirty = true;
      }
      if (now !== lastMeasured && !running) {
        lastMeasured = now;
        loadPlace(form.elements.place.value || 'canteen', true);
        dirty = true;
      }
      if (Number(dial('rain').value) !== (s.rainMm || 0) && !running) {
        dial('rain').value = s.rainMm || 0;
        showDial('rain');
        inputs = null;
        buildRows();
        dirty = true;
      }
      if (dirty && !running) run(false);
    },
    hide() {},
    // Price or currency changed elsewhere.
    relabel() {
      const chosen = form.elements.place.value;
      buildPlaces();
      form.elements.place.value = chosen;
      Object.keys(formats).forEach(showDial);
      showMoney();
      rowsEl.querySelectorAll('tr').forEach((tr) => {
        tr.querySelector('.name').textContent = t(`sc.${tr.dataset.id}`);
      });
      if (inputs && trials.length) {
        inputs.price = app.price();
        inputs.code = app.code;
        inputs.costs = Object.fromEntries(COSTS.map((c) => [c, store.cost(c)]));
        render(!running);
        for (const r of trials) placeThumb(r);
      }
    },
    probe: () => ({ trials, running, seeds }),
  };
}

module.exports = { createFixView };
