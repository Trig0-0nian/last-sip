'use strict';

// Live extras: things that need a connection. Each one waits for a tap,
// and each one says so plainly when there is no connection.

const online = require('../net/online.cjs');
const vision = require('../net/vision.cjs');
const money = require('../intl/money.cjs');
const { esc } = require('./app.cjs');
const T = require('../render/theme.cjs');

const ITEMS = ['cup', 'bottle', 'peel', 'news', 'page', 'carton', 'can', 'wrapper'];
const START = { cup: 8, bottle: 4, peel: 2, news: 4, page: 6, carton: 3, can: 1, wrapper: 2 };
const MAX_ITEMS = 42;
const RADII = [1, 2, 5, 10];

function createLiveView(root, app) {
  const { store } = app;
  const t = (...a) => app.t(...a);
  const $ = (sel) => root.querySelector(sel);
  const net = $('[data-net]');
  const spotEl = $('[data-spot]');
  const towns = $('[data-towns]');
  const townForm = $('[data-town]');
  const weatherEl = $('[data-weather]');
  const ratesEl = $('[data-rates]');
  const nearbyEl = $('[data-nearby]');
  const radar = $('[data-radar]');
  const radius = $('[data-radius]');
  const photo = $('[data-photo]');
  const preview = $('[data-preview]');
  const scanStatus = $('[data-scan-status]');
  const countsEl = $('[data-counts]');

  let counts = { ...(store.get().myBin || START) };
  let places = [];
  let busy = {};

  // Small helpers -----------------------------------------------------------

  function say(el, text, kind = '') {
    el.innerHTML = text ? `<p class="note ${kind}">${esc(text)}</p>` : '';
  }

  async function task(name, button, work) {
    if (busy[name]) return;
    if (!navigator.onLine) {
      app.toast(t('live.needNet'));
      return;
    }
    busy[name] = true;
    if (button) {
      button.disabled = true;
      button.classList.add('working');
    }
    try {
      await work();
    } finally {
      busy[name] = false;
      if (button) {
        button.disabled = false;
        button.classList.remove('working');
      }
    }
  }

  function showNet() {
    const on = navigator.onLine !== false;
    net.className = `net ${on ? 'on' : 'off'}`;
    net.textContent = on ? t('live.online') : t('live.offline');
  }

  // Where -------------------------------------------------------------------

  function showSpot() {
    const spot = store.get().spot;
    spotEl.textContent = spot ? t('live.at', { name: spot.name || t('live.here') }) : '';
  }

  function setSpot(spot) {
    store.set({ spot: { name: spot.name, lat: online.roundCoord(spot.lat), lon: online.roundCoord(spot.lon) }, weather: null });
    towns.innerHTML = '';
    showSpot();
    weatherEl.innerHTML = '';
    nearbyEl.innerHTML = '';
    drawRadar([]);
  }

  function locate(button) {
    if (!navigator.geolocation) {
      app.toast(t('live.denied'));
      return;
    }
    button.disabled = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        button.disabled = false;
        setSpot({ name: '', lat: pos.coords.latitude, lon: pos.coords.longitude });
      },
      () => {
        button.disabled = false;
        app.toast(t('live.denied'));
        townForm.elements.q.focus();
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 },
    );
  }

  async function searchTown(button) {
    const q = townForm.elements.q.value.trim();
    if (q.length < 2) return;
    await task('town', button, async () => {
      try {
        places = await online.findPlace(q, app.lang);
      } catch (error) {
        say(towns, t('live.failed'), 'bad');
        return;
      }
      if (!places.length) {
        towns.innerHTML = `<li class="note">${esc(t('live.noMatch'))}</li>`;
        return;
      }
      towns.innerHTML = places
        .map((p, i) => `<li><button type="button" data-town-pick="${i}"><strong>${esc(p.name)}</strong> <span>${esc(p.region)}</span></button></li>`)
        .join('');
    });
  }

  const needSpot = () => {
    const spot = store.get().spot;
    if (!spot) {
      app.toast(t('live.pickFirst'));
      $('#where').scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    return spot;
  };

  // Weather -----------------------------------------------------------------

  function showWeather() {
    const w = store.get().weather;
    if (!w || !w.days || !w.days.length) return;
    const today = w.days[0];
    const mm = today.mm;
    const advice = mm >= 0.2 ? t('wx.adviceWet') : w.humidity >= 85 ? t('wx.adviceHumid') : t('wx.adviceFine');
    const onBin = mm >= 0.2 ? t('wx.onBin', { ml: app.u.volume(mm * 160) }) : t('wx.dry');
    const dayName = (date, i) => (i === 0 ? t('wx.today') : new Date(`${date}T12:00:00`).toLocaleDateString(app.lang === 'bn' ? 'bn-BD' : 'en-GB', { weekday: 'short' }));
    const daysHtml = w.days
      .slice(0, 5)
      .map((d, i) => `<li class="${d.mm >= 0.2 ? 'wet' : ''}"><span class="d">${esc(dayName(d.date, i))}</span><span class="drop" style="--fill:${Math.min(1, d.mm / 20)}"></span><span class="mm">${esc(app.u.rain(d.mm))}</span><span class="pc">${esc(app.pct(d.chance / 100))}</span></li>`)
      .join('');
    const time = new Date(w.fetched).toLocaleTimeString(app.lang === 'bn' ? 'bn-BD' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
    weatherEl.innerHTML = `
      <p class="now">${esc(t('wx.now', { temp: app.u.temp(w.temp), humidity: app.pct(w.humidity / 100) }))}</p>
      <p class="big ${mm >= 0.2 ? 'wet' : ''}">${esc(onBin)}</p>
      <p>${esc(advice)}</p>
      <ol class="days">${daysHtml}</ol>
      <div class="row">
        ${mm >= 0.2 ? `<button type="button" class="solid" data-live="try-rain">${esc(t('wx.try'))}</button>` : ''}
        <button type="button" data-live="use-rain">${esc(t('wx.use'))}</button>
      </div>
      <p class="credit">${esc(t('wx.credit', { time }))} <a href="https://open-meteo.com/" rel="noopener" target="_blank">open-meteo.com</a></p>`;
  }

  async function getWeather(button) {
    const spot = needSpot();
    if (!spot) return;
    await task('weather', button, async () => {
      say(weatherEl, t('live.working'));
      try {
        store.set({ weather: await online.fetchWeather(spot.lat, spot.lon) });
        showWeather();
      } catch (error) {
        say(weatherEl, t('live.failed'), 'bad');
      }
    });
  }

  // Nearby ------------------------------------------------------------------

  function fillRadius() {
    const keep = radius.value || '2';
    radius.innerHTML = RADII.map((km) => `<option value="${km}">${esc(app.u.distance(km))}</option>`).join('');
    radius.value = keep;
  }

  function drawRadar(list, km = Number(radius.value) || 2) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = radar.clientWidth || 260;
    radar.width = size * dpr;
    radar.height = size * dpr;
    const g = radar.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const c = size / 2;
    const r = c - 18;
    g.fillStyle = T.prussian;
    g.beginPath();
    g.arc(c, c, c - 2, 0, 7);
    g.fill();
    g.strokeStyle = 'rgba(169,193,240,0.35)';
    g.lineWidth = 1;
    for (const k of [1 / 3, 2 / 3, 1]) {
      g.beginPath();
      g.arc(c, c, r * k, 0, 7);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(c, c - r);
    g.lineTo(c, c + r);
    g.moveTo(c - r, c);
    g.lineTo(c + r, c);
    g.stroke();
    g.fillStyle = T.mist;
    g.font = '700 12px Bricolage, Bangla, system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(t('nb.north'), c, 13);
    g.fillStyle = T.white;
    g.beginPath();
    g.arc(c, c, 5, 0, 7);
    g.fill();
    list.forEach((p, i) => {
      const d = Math.min(1, p.km / km) * r;
      const x = c + Math.sin(p.bearing) * d;
      const y = c - Math.cos(p.bearing) * d;
      g.fillStyle = p.paper ? T.tea : T.mist;
      g.beginPath();
      g.arc(x, y, 9, 0, 7);
      g.fill();
      g.fillStyle = T.deep;
      g.font = '700 10px Bricolage, system-ui, sans-serif';
      g.fillText(String(i + 1), x, y + 3.5);
    });
  }

  function showNearby(list, km) {
    drawRadar(list, km);
    if (!list.length) {
      say(nearbyEl, t('nb.none'));
      return;
    }
    nearbyEl.innerHTML = `<ol class="places-list">${list
      .map((p, i) => {
        const name = p.name || t('nb.unnamed');
        const map = `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=18/${p.lat}/${p.lon}`;
        const tags = [t(p.kind === 'dealer' ? 'nb.dealer' : 'nb.point'), t(p.paper ? 'nb.paper' : 'nb.check')];
        return `<li>
          <span class="num ${p.paper ? 'paper' : ''}">${i + 1}</span>
          <div class="info"><strong>${esc(name)}</strong><span>${esc(app.u.distance(p.km))} · ${esc(tags.join(' · '))}</span>${p.hours ? `<span class="hours">${esc(p.hours)}</span>` : ''}</div>
          <div class="acts">
            <a class="button" href="${esc(map)}" rel="noopener" target="_blank">${esc(t('nb.map'))}</a>
            ${p.phone ? `<a class="button" href="tel:${esc(p.phone.replace(/[^\d+]/g, ''))}">${esc(t('nb.call'))}</a>` : ''}
            <button type="button" data-buyer-pick="${i}">${esc(t('nb.save'))}</button>
          </div>
        </li>`;
      })
      .join('')}</ol>`;
  }

  let nearby = [];
  async function findNearby(button) {
    const spot = needSpot();
    if (!spot) return;
    const km = Number(radius.value) || 2;
    await task('nearby', button, async () => {
      say(nearbyEl, t('live.working'));
      try {
        nearby = await online.fetchNearby(spot.lat, spot.lon, km);
        showNearby(nearby, km);
      } catch (error) {
        say(nearbyEl, t('live.failed'), 'bad');
      }
    });
  }

  // Rates -------------------------------------------------------------------

  function showRates() {
    const s = store.get();
    const live = s.rates && s.rates.table;
    const rate = (live || money.RATES)[app.code] || 1;
    const date = live ? app.date(s.rates.at) : app.date(`${money.RATES_DATE}T12:00:00`);
    ratesEl.innerHTML = `
      <p class="big">${esc(t('rt.line', { amount: money.format(rate, app.code, app.lang) }))}</p>
      <p>${esc(t(live ? 'set.ratesLive' : 'set.ratesSaved', { date }))}</p>`;
  }

  async function refreshRates(button, quiet) {
    await task('rates', button, async () => {
      try {
        store.set({ rates: await online.fetchRates() });
        if (!quiet) app.toast(t('set.ratesLive', { date: app.date(store.get().rates.at) }));
      } catch (error) {
        if (!quiet) app.toast(t('live.failed'));
      }
      showRates();
    });
  }

  // Photo -------------------------------------------------------------------

  function totalCount() {
    return ITEMS.reduce((a, k) => a + (counts[k] || 0), 0);
  }

  function showCounts() {
    countsEl.innerHTML = ITEMS.map((k) => `
      <div class="count-row">
        <span class="name">${esc(t(`item.${k}`))}</span>
        <button type="button" data-step="-1" data-item="${k}" aria-label="${esc(`${t('ph.less')}: ${t(`item.${k}`)}`)}">−</button>
        <output>${esc(app.u.num(counts[k] || 0))}</output>
        <button type="button" data-step="1" data-item="${k}" aria-label="${esc(`${t('ph.more')}: ${t(`item.${k}`)}`)}">+</button>
      </div>`).join('');
  }

  function step(item, by) {
    const now = counts[item] || 0;
    if (by > 0 && totalCount() >= MAX_ITEMS) return;
    counts[item] = Math.max(0, Math.min(MAX_ITEMS, now + by));
    showCounts();
    const button = countsEl.querySelector(`[data-item="${item}"][data-step="${by}"]`);
    if (button) button.focus();
  }

  function paperCount() {
    return (counts.news || 0) + (counts.page || 0) + (counts.carton || 0);
  }

  function useCounts(where) {
    if (!paperCount()) {
      scanStatus.textContent = t('ph.needPaper');
      return;
    }
    const myBin = {};
    for (const k of ITEMS) if (counts[k]) myBin[k] = counts[k];
    store.set({ myBin, place: 'mine' });
    if (app.views.bin) app.views.bin.refresh();
    app.go(where);
  }

  async function scan(file) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    try {
      img.src = url;
      await img.decode();
    } catch (error) {
      URL.revokeObjectURL(url);
      scanStatus.textContent = t('ph.failed');
      return;
    }
    const k = Math.min(1, 960 / Math.max(img.naturalWidth, img.naturalHeight));
    preview.width = Math.round(img.naturalWidth * k);
    preview.height = Math.round(img.naturalHeight * k);
    const g = preview.getContext('2d');
    g.drawImage(img, 0, 0, preview.width, preview.height);
    URL.revokeObjectURL(url);
    preview.hidden = false;
    if (!navigator.onLine && !window.cocoSsd) {
      scanStatus.textContent = t('ph.failed');
      return;
    }
    scanStatus.textContent = t('ph.looking');
    root.querySelector('#scan').classList.add('looking');
    try {
      const found = await vision.recognise(preview);
      for (const type of ['cup', 'bottle', 'peel', 'page']) counts[type] = Math.min(MAX_ITEMS, found.counts[type] || 0);
      g.lineWidth = 4;
      g.font = '700 18px Bricolage, Bangla, system-ui, sans-serif';
      for (const b of found.boxes) {
        const [x, y, w, h] = b.box;
        g.strokeStyle = b.type === 'page' ? T.white : T.tea;
        g.strokeRect(x, y, w, h);
        const label = t(`item.${b.type}`);
        const width = g.measureText(label).width + 12;
        g.fillStyle = g.strokeStyle;
        g.fillRect(x, Math.max(0, y - 24), width, 24);
        g.fillStyle = T.deep;
        g.fillText(label, x + 6, Math.max(18, y - 6));
      }
      const n = found.boxes.length;
      scanStatus.textContent = n ? t('ph.found', { n: t('n.thing', { n }) }) : t('ph.nothing');
      showCounts();
    } catch (error) {
      scanStatus.textContent = t('ph.failed');
    } finally {
      root.querySelector('#scan').classList.remove('looking');
    }
  }

  // Events ------------------------------------------------------------------

  root.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-town-pick]');
    if (pick) {
      const p = places[Number(pick.dataset.townPick)];
      if (p) setSpot({ name: p.region ? `${p.name}, ${p.region.split(',')[0]}` : p.name, lat: p.lat, lon: p.lon });
      return;
    }
    const buyer = e.target.closest('[data-buyer-pick]');
    if (buyer) {
      const p = nearby[Number(buyer.dataset.buyerPick)];
      if (p) {
        store.set({ buyer: { ...store.get().buyer, name: p.name || t('nb.unnamed'), phone: p.phone || store.get().buyer.phone || '' } });
        buyer.textContent = t('nb.saved');
        app.toast(`${t('by.title')}: ${p.name || t('nb.unnamed')}`);
      }
      return;
    }
    const stepper = e.target.closest('[data-step]');
    if (stepper) {
      step(stepper.dataset.item, Number(stepper.dataset.step));
      return;
    }
    const act = e.target.closest('[data-live]');
    if (!act) return;
    const name = act.dataset.live;
    if (name === 'locate') locate(act);
    else if (name === 'weather') getWeather(act);
    else if (name === 'nearby') findNearby(act);
    else if (name === 'rates') refreshRates(act, false);
    else if (name === 'fill') useCounts('#/');
    else if (name === 'compare') useCounts('#/fix');
    else if (name === 'try-rain') {
      const w = store.get().weather;
      if (w && w.days[0]) {
        app.pendingRain = w.days[0].mm;
        app.go('#/');
      }
    } else if (name === 'use-rain') {
      const w = store.get().weather;
      if (w && w.days[0]) {
        store.set({ rainMm: Math.min(20, Math.round(w.days[0].mm * 2) / 2) });
        app.go('#/fix');
      }
    }
  });
  townForm.addEventListener('submit', (e) => {
    e.preventDefault();
    searchTown(townForm.querySelector('[type="submit"]'));
  });
  photo.addEventListener('change', () => {
    scan(photo.files && photo.files[0]);
    photo.value = '';
  });
  radius.addEventListener('change', () => {
    if (nearby.length) showNearby(nearby.filter((p) => p.km <= Number(radius.value)), Number(radius.value));
  });
  window.addEventListener('online', showNet);
  window.addEventListener('offline', showNet);

  function all() {
    showNet();
    showSpot();
    fillRadius();
    showWeather();
    showRates();
    showCounts();
    drawRadar(nearby, Number(radius.value) || 2);
    if (nearby.length) showNearby(nearby, Number(radius.value) || 2);
  }

  fillRadius();
  radius.value = '2';

  return {
    show() {
      counts = { ...(store.get().myBin || counts) };
      all();
    },
    hide() {},
    relabel: all,
    refreshRates: () => refreshRates(null, true),
  };
}

module.exports = { createLiveView, ITEMS };
