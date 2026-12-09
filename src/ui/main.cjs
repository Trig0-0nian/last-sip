'use strict';

const { createStore } = require('./store.cjs');
const { createApp, esc } = require('./app.cjs');
const { Sound } = require('../audio/sound.cjs');
const { translate } = require('../intl/i18n.cjs');
const money = require('../intl/money.cjs');
const { createBinView } = require('./bin-view.cjs');
const { createFixView } = require('./fix-view.cjs');
const { createKitView } = require('./kit-view.cjs');
const { createActView } = require('./act-view.cjs');
const { createLiveView } = require('./live-view.cjs');

const store = createStore();
const sound = new Sound();
const app = createApp({ store, sound });
const { views } = app;
const sections = {};
document.querySelectorAll('section.view').forEach((el) => {
  sections[el.dataset.view] = el;
});

// Look and words -------------------------------------------------------------

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const theme = store.get().theme;
  const dark = theme === 'dark' || (theme === 'auto' && darkQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = dark ? '#0A1430' : '#EDF1F9';
}
if (darkQuery.addEventListener) darkQuery.addEventListener('change', applyTheme);
applyTheme();

function applyWords() {
  document.documentElement.lang = app.lang;
  translate(document, app.t);
  const badge = document.querySelector('[data-locale-badge]');
  if (badge) badge.textContent = `${app.lang === 'bn' ? 'বাং' : 'EN'} · ${app.code}`;
  showSound();
}

// Sound --------------------------------------------------------------------

const soundButton = document.querySelector('.sound');
function showSound() {
  const on = !store.get().muted;
  soundButton.setAttribute('aria-pressed', String(on));
  soundButton.querySelector('.visually-hidden').textContent = app.t(on ? 'sound.on' : 'sound.off');
}
function toggleSound() {
  store.set({ muted: !store.get().muted });
  sound.setMuted(store.get().muted);
  showSound();
}
soundButton.addEventListener('click', toggleSound);
document.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey && !(e.target.closest && e.target.closest('input, select, textarea')) && !document.querySelector('dialog[open]')) toggleSound();
});
sound.muted = store.get().muted;
soundButton.setAttribute('aria-pressed', String(!sound.muted));

// Settings -------------------------------------------------------------------

const dialog = document.querySelector('[data-settings]');
const settingsForm = dialog.querySelector('form');

function fillSettings() {
  const s = store.get();
  const f = settingsForm.elements;
  const currency = f.currency;
  if (currency.dataset.lang !== app.lang) {
    const names = money.CODES.map((code) => [code, money.nameOf(code, app.lang)]).sort((a, b) => a[1].localeCompare(b[1], app.lang));
    currency.innerHTML = names.map(([code, name]) => `<option value="${code}">${esc(name)} (${code})</option>`).join('');
    currency.dataset.lang = app.lang;
  }
  currency.value = s.currency;
  f.lang.value = app.lang;
  f.units.value = s.units === 'us' ? 'us' : 'metric';
  f.theme.value = s.theme || 'auto';
  if (document.activeElement !== f.price) {
    f.price.value = app.tidy(app.shownPrice());
  }
  dialog.querySelector('[data-set-price]').textContent = app.t('set.price', { unit: app.u.weightUnit });
  dialog.querySelector('[data-symbol]').textContent = app.code;
  const live = s.rates && s.rates.table;
  dialog.querySelector('[data-rates-note]').textContent = live
    ? app.t('set.ratesLive', { date: app.date(s.rates.at) })
    : app.t('set.ratesSaved', { date: app.date(`${money.RATES_DATE}T12:00:00`) });
}

function openSettings() {
  fillSettings();
  if (dialog.showModal) dialog.showModal();
  else dialog.setAttribute('open', '');
}
document.querySelectorAll('[data-open-settings]').forEach((b) => b.addEventListener('click', openSettings));

settingsForm.addEventListener('change', (e) => {
  const f = settingsForm.elements;
  const name = e.target.name;
  if (name === 'lang') store.set({ lang: f.lang.value });
  else if (name === 'currency') store.set({ currency: f.currency.value });
  else if (name === 'units') store.set({ units: f.units.value });
  else if (name === 'theme') {
    store.set({ theme: f.theme.value });
    applyTheme();
  } else if (name === 'price') {
    const v = Number(f.price.value);
    store.setPrice(v > 0 ? app.u.fromPerUnit(v) : 0);
  }
  fillSettings();
});
settingsForm.addEventListener('submit', (e) => {
  e.preventDefault();
  dialog.close();
});
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) dialog.close();
});

// Install as an app, where the browser offers it.
let installPrompt = null;
const installButton = dialog.querySelector('[data-install]');
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  installButton.hidden = false;
});
installButton.addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => {});
  installPrompt = null;
  installButton.hidden = true;
});

// Views --------------------------------------------------------------------

views.bin = createBinView(sections.bin, app);
views.fix = createFixView(sections.fix, app);
views.kit = createKitView(sections.kit, app, {
  onChange() {
    views.bin.refresh();
  },
});
views.act = createActView(sections.act, app);
views.live = createLiveView(sections.live, app);
views.method = { show() {}, hide() {}, relabel() {} };

let binPlace = store.get().place;
let binMine = JSON.stringify(store.get().myBin);
store.watch((data, patch) => {
  if ('prices' in patch || 'limit' in patch) {
    views.bin.redraw();
    views.fix.relabel();
    views.kit.relabel();
  }
  const mine = JSON.stringify(data.myBin);
  if (data.place !== binPlace || (data.place === 'mine' && mine !== binMine)) {
    binPlace = data.place;
    binMine = mine;
    views.bin.refresh();
  }
});

app.on(() => {
  applyWords();
  for (const view of Object.values(views)) if (view.relabel) view.relabel();
  setTitle(current);
});

// Routing ------------------------------------------------------------------

let current = null;

function setTitle(name) {
  const key = { fix: 'nav.fix', live: 'nav.live', act: 'nav.act', kit: 'nav.kit', method: 'nav.method' }[name];
  document.title = key ? `${app.t(key)} · Last Sip` : 'Last Sip';
}

function route(first) {
  const parts = window.location.hash.replace(/^#\/?/, '').split('/');
  const name = sections[parts[0]] ? parts[0] : 'bin';
  const anchor = parts[1];
  if (current !== name) {
    if (current) views[current].hide();
    const swap = () => {
      for (const [key, el] of Object.entries(sections)) el.hidden = key !== name;
      document.body.dataset.view = name;
      document.querySelectorAll('[data-nav]').forEach((a) => {
        if (a.dataset.nav === name) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      });
      setTitle(name);
      current = name;
      views[name].show();
      if (!first && !anchor) {
        window.scrollTo(0, 0);
        document.getElementById('main').focus({ preventScroll: true });
      }
    };
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!first && document.startViewTransition && !calm) document.startViewTransition(swap);
    else swap();
  }
  if (anchor) {
    setTimeout(() => {
      const target = document.getElementById(anchor);
      if (target) target.scrollIntoView({ block: 'start' });
    }, 60);
  }
}

window.addEventListener('hashchange', () => route(false));
applyWords();
route(true);

// Optional link to the code, set at build time.
const source = document.querySelector('[data-source]');
if (window.LAST_SIP_SOURCE) {
  source.href = window.LAST_SIP_SOURCE;
  source.hidden = false;
}

// Online extras that run by themselves: today's exchange rates, once a day.
function dailyRates() {
  const r = store.get().rates;
  if (navigator.onLine && (!r || Date.now() - r.fetched > 24 * 3600 * 1000)) views.live.refreshRates();
}
setTimeout(dailyRates, 2500);
window.addEventListener('online', dailyRates);

// Works offline and installs as an app when served over the web.
if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

// Small hooks for the automated tests and the demo recorder.
window.lastSip = { views, store, sound, app };
