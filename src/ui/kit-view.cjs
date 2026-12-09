'use strict';

// The field kit: measure a real bin, and say whether a fix worked.

const DAYS = 7;

function number(v) {
  const n = Number(v);
  return v === '' || v === undefined || !Number.isFinite(n) || n < 0 ? null : n;
}

function weekSummary(audit) {
  const out = {};
  for (const week of ['before', 'after']) {
    let all = 0;
    let took = 0;
    let days = 0;
    for (let d = 0; d < DAYS; d++) {
      const a = number(audit[`${week}-all-${d}`]);
      const b = number(audit[`${week}-took-${d}`]);
      if (a === null || b === null || a <= 0) continue;
      all += a;
      took += Math.min(a, b);
      days++;
    }
    out[week] = { all, took, days, share: days ? took / all : null };
  }
  return out;
}

function createKitView(root, app, { onChange }) {
  const { store } = app;
  const t = (...a) => app.t(...a);
  const sheet = root.querySelector('[data-sheet]');
  const results = {
    cup: root.querySelector('[data-result="cup"]'),
    strip: root.querySelector('[data-result="strip"]'),
    weeks: root.querySelector('[data-result="weeks"]'),
  };
  const name = (d) => t('kit.dayN', { n: d + 1 });

  for (let d = 0; d < DAYS; d++) {
    const tr = document.createElement('tr');
    tr.innerHTML = `<th scope="row"></th>${['before-all', 'before-took', 'after-all', 'after-took']
      .map((k) => `<td><input type="number" min="0" step="0.01" inputmode="decimal" data-audit="${k}-${d}"></td>`)
      .join('')}`;
    sheet.append(tr);
  }

  function label() {
    sheet.querySelectorAll('tr').forEach((tr, d) => {
      tr.querySelector('th').textContent = name(d);
      tr.querySelectorAll('input').forEach((input) => {
        const k = input.dataset.audit;
        input.setAttribute('aria-label', `${name(d)}, ${t(k.startsWith('before') ? 'kit.before' : 'kit.after')}, ${t(k.includes('-all-') ? 'kit.all' : 'kit.took')}`);
      });
    });
  }

  const fields = () => root.querySelectorAll('[data-audit]');

  function fill() {
    const audit = store.get().audit || {};
    fields().forEach((el) => {
      const v = audit[el.dataset.audit];
      if (el.type === 'checkbox') el.checked = !!v;
      else el.value = v ?? '';
    });
  }

  function show() {
    const a = store.get().audit || {};
    const cups = number(a.cups);
    const jug = number(a.jug);
    results.cup.textContent = cups && jug !== null ? t('kit.cupRes', { ml: Math.round(jug / cups) }) : '';

    const dry = number(a.dry);
    const wet = number(a.wet);
    if (dry && wet !== null && wet > dry) {
      const ratio = (wet - dry) / dry;
      results.strip.textContent = t('kit.stripRes', { r: app.u.num(ratio, 1) });
    } else if (dry && wet !== null) {
      results.strip.textContent = t('kit.stripBad');
    } else {
      results.strip.textContent = '';
    }

    const w = weekSummary(a);
    if (w.before.days >= 3 && w.after.days >= 3) {
      const change = (w.after.share - w.before.share) * 100;
      const extra = (w.after.share - w.before.share) * (w.after.all / w.after.days);
      let text = t(change >= 0 ? 'kit.up' : 'kit.down', {
        before: app.pct(w.before.share),
        after: app.pct(w.after.share),
        change: app.u.num(Math.abs(change)),
        extra: app.u.num(Math.abs(extra), 2),
      });
      if (extra > 0) text += ` ${t('kit.worth', { money: app.money(extra * 26 * app.price()) })}`;
      results.weeks.textContent = text;
    } else {
      const need = Math.max(0, 3 - w.before.days) + Math.max(0, 3 - w.after.days);
      results.weeks.textContent = need ? t('kit.need', { n: need }) : '';
    }
  }

  root.addEventListener('input', (e) => {
    const key = e.target.dataset && e.target.dataset.audit;
    if (!key) return;
    const audit = { ...(store.get().audit || {}) };
    audit[key] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    store.set({ audit });
    show();
    if (['cups', 'jug', 'dry', 'wet', 'use'].includes(key)) onChange();
  });
  // Checkboxes report through "change" in some browsers.
  root.addEventListener('change', (e) => {
    if (e.target.type === 'checkbox' && e.target.dataset.audit) e.target.dispatchEvent(new Event('input', { bubbles: true }));
  });

  root.addEventListener('click', (e) => {
    const act = e.target.closest('[data-kit]');
    if (!act) return;
    const name = act.dataset.kit;
    if (name === 'print') window.print();
    else if (name === 'clear') {
      store.set({ audit: {} });
      fill();
      show();
      onChange();
    } else if (name === 'csv') {
      const a = store.get().audit || {};
      const lines = ['day,before_all_kg,before_buyer_took_kg,after_all_kg,after_buyer_took_kg'];
      for (let d = 0; d < DAYS; d++) {
        lines.push([`day ${d + 1}`, ...['before-all', 'before-took', 'after-all', 'after-took'].map((k) => a[`${k}-${d}`] ?? '')].join(','));
      }
      lines.push('', `cups_checked,${a.cups ?? ''}`, `liquid_ml,${a.jug ?? ''}`, `strip_dry_g,${a.dry ?? ''}`, `strip_wet_g,${a.wet ?? ''}`);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' }));
      link.download = 'last-sip-field-sheet.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    }
  });

  label();
  fill();
  show();
  return {
    show() {},
    hide() {},
    relabel() {
      label();
      show();
    },
  };
}

module.exports = { createKitView, weekSummary };
