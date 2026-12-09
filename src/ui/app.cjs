'use strict';

// What every view shares: settings, words, money and units in the person's
// own language, currency and measures.

const money = require('../intl/money.cjs');
const { createUnits } = require('../intl/units.cjs');
const { createT } = require('../intl/i18n.cjs');

function createApp({ store, sound }) {
  const listeners = [];
  const app = {
    store,
    sound,
    t: null,
    u: null,
    lang: 'en',
    code: 'USD',
    online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    views: {},
    on(fn) {
      listeners.push(fn);
    },
    // Money in the chosen currency.
    money(amount, { sign = false, whole = false } = {}) {
      const text = money.format(Math.abs(amount), app.code, app.lang, { whole });
      if (!sign && amount >= -0.0005) return text;
      if (amount < -0.0005) return `−${text}`;
      return `+${text}`;
    },
    // The paper price per kg, and per kg or lb as shown.
    price: () => store.price(),
    shownPrice: () => app.u.perUnit(store.price()),
    // A price as typed in a box: whole above 100, cents above 1, else two figures.
    tidy: (v) => (v >= 100 ? Math.round(v) : v >= 1 ? Math.round(v * 100) / 100 : Number(v.toPrecision(2))),
    convert: (amount, from) => money.convert(amount, from, app.code, store.rates()),
    pct: (share) => `${app.u.num(Math.round(share * 100))}%`,
    date(at, long = true) {
      const d = at ? new Date(at) : new Date();
      const options = long ? { day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short' };
      return d.toLocaleDateString(app.lang === 'bn' ? 'bn-BD' : 'en-GB', options);
    },
    go(hash) {
      if (window.location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
      else window.location.hash = hash;
    },
    // Short notices at the bottom of the screen.
    toast(text) {
      let el = document.querySelector('.toast');
      if (!el) {
        el = document.createElement('p');
        el.className = 'toast';
        el.setAttribute('role', 'status');
        document.body.append(el);
      }
      el.textContent = text;
      el.classList.remove('show');
      void el.offsetWidth;
      el.classList.add('show');
      clearTimeout(app.toastTimer);
      app.toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
    },
  };

  function refresh() {
    const s = store.get();
    app.lang = s.lang === 'bn' ? 'bn' : 'en';
    app.code = s.currency;
    app.t = createT(app.lang);
    app.u = createUnits(s.units === 'us' ? 'us' : 'metric', app.lang);
  }
  refresh();

  store.watch((data, patch) => {
    if ('lang' in patch || 'currency' in patch || 'units' in patch || 'rates' in patch) {
      refresh();
      listeners.forEach((fn) => fn());
    }
  });

  return app;
}

// Escapes text for HTML built from strings (names from maps, typed names).
function esc(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Saves a canvas or blob as a file, or offers it to share where phones can.
async function shareOrSave(blob, name, text) {
  const file = typeof File === 'function' ? new File([blob], name, { type: blob.type }) : null;
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text });
      return 'shared';
    } catch (error) {
      if (error && error.name === 'AbortError') return 'cancelled';
    }
  }
  download(blob, name);
  return 'saved';
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const toBlob = (canvas) => new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

module.exports = { createApp, esc, shareOrSave, download, toBlob };
