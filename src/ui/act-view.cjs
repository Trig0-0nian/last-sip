'use strict';

// Take action: what a year of dry paper adds up to, a poster for the bin,
// the bins you have weighed, and your buyer's number. All of it offline.

const { drawPoster, LANGS } = require('./poster.cjs');
const { esc, shareOrSave, download, toBlob } = require('./app.cjs');

// Sample canteen, drain bucket, twelve days (see tools/estimate.cjs).
const SAMPLE = { id: 'drain', gainKg: 20 };

// US EPA rules of thumb for each short ton (907 kg) of paper recycled.
const PER_KG = {
  trees: 17 / 907.18,
  litres: 26498 / 907.18, // 7,000 gallons
  m3: 2.523 / 907.18, // 3.3 cubic yards
};

function createActView(root, app) {
  const { store } = app;
  const t = (...a) => app.t(...a);
  const $ = (sel) => root.querySelector(sel);
  const impact = $('[data-impact]');
  const from = $('[data-year-from]');
  const posterForm = $('[data-poster]');
  const posterCanvas = $('[data-poster-canvas]');
  const history = $('[data-history]');
  const buyerForm = $('[data-buyer]');

  let posterTimer = 0;
  let visible = false;

  // A year ------------------------------------------------------------------

  function chosen() {
    const r = store.get().result;
    if (r && r.best) return { ...r.best, own: true, place: r.place };
    return { ...SAMPLE, own: false };
  }

  function showYear() {
    const fix = chosen();
    const kg = fix.gainKg * 12;
    from.textContent = fix.own ? t('act.from', { fix: t(`sc.${fix.id}`) }) : t('act.default');
    const tiles = [
      ['money', app.money(kg * app.price()), t('act.money')],
      ['paper', app.u.weight(kg, 0), t('act.paper')],
      ['trees', app.u.num(kg * PER_KG.trees, 1), t('act.trees')],
      ['water', app.u.water(kg * PER_KG.litres), t('act.water')],
      ['space', app.u.space(kg * PER_KG.m3), t('act.space')],
    ];
    impact.innerHTML = tiles
      .map(([id, value, label]) => `<div class="tile ${id}"><strong>${esc(value)}</strong><span>${esc(label)}</span></div>`)
      .join('');
  }

  // Poster ------------------------------------------------------------------

  function fillPosterForm() {
    const s = store.get();
    const select = posterForm.elements.lang;
    if (!select.options.length) {
      for (const [code, [, name]] of Object.entries(LANGS)) select.add(new Option(name, code));
    }
    select.value = s.posterLang && LANGS[s.posterLang] ? s.posterLang : app.lang;
    if (document.activeElement !== posterForm.elements.link) posterForm.elements.link.value = s.link || '';
  }

  function renderPoster() {
    const s = store.get();
    const fix = chosen();
    drawPoster(posterCanvas, {
      lang: posterForm.elements.lang.value,
      fix: fix.id,
      kg: posterForm.elements.stat.checked ? fix.gainKg : null,
      unit: s.units === 'us' ? 'us' : 'metric',
      link: (s.link || '').trim(),
    });
    posterCanvas.setAttribute('aria-label', t('po.alt'));
  }

  function schedulePoster() {
    clearTimeout(posterTimer);
    posterTimer = setTimeout(renderPoster, 120);
  }

  async function posterBlob() {
    renderPoster();
    return toBlob(posterCanvas);
  }

  function printPoster() {
    renderPoster();
    let holder = document.querySelector('.print-poster');
    if (!holder) {
      holder = document.createElement('div');
      holder.className = 'print-poster';
      document.body.append(holder);
    }
    holder.innerHTML = '';
    const img = new Image();
    img.alt = '';
    img.src = posterCanvas.toDataURL('image/png');
    holder.append(img);
    document.body.classList.add('printing-poster');
    const done = () => {
      document.body.classList.remove('printing-poster');
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    img.decode().catch(() => {}).then(() => window.print());
  }

  posterForm.addEventListener('input', (e) => {
    if (e.target.name === 'link') store.set({ link: e.target.value.trim() });
    if (e.target.name === 'lang') store.set({ posterLang: e.target.value });
    schedulePoster();
  });
  posterForm.addEventListener('submit', (e) => e.preventDefault());
  root.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-poster-act]');
    if (act) {
      const name = act.dataset.posterAct;
      if (name === 'print') printPoster();
      else {
        const blob = await posterBlob();
        if (!blob) return;
        const file = `last-sip-poster-${posterForm.elements.lang.value}.png`;
        if (name === 'share') await shareOrSave(blob, file, 'Last Sip');
        else download(blob, file);
      }
      return;
    }
    const hist = e.target.closest('[data-hist-act]');
    if (hist) {
      store.set({ bins: [] });
      showHistory();
    }
  });

  // History -----------------------------------------------------------------

  function showHistory() {
    const bins = (store.get().bins || []).filter((b) => b.paperKg > 0);
    if (!bins.length) {
      history.innerHTML = `<p class="empty">${esc(t('hist.none'))}</p>`;
      return;
    }
    const share = (b) => b.sellableKg / b.paperKg;
    const avg = bins.reduce((a, b) => a + share(b), 0) / bins.length;
    const recent = bins.slice(-14);
    const bars = recent
      .map((b) => {
        const s = share(b);
        const tags = [b.pour ? t('hist.poured') : '', b.rain > 0 ? t('bin.rain') : ''].filter(Boolean).join(', ');
        const title = `${t('hist.bin', { date: app.date(b.at, false), pct: app.pct(s) })}${tags ? ` (${tags})` : ''}`;
        return `<li title="${esc(title)}"><span class="bar"><span style="height:${Math.max(3, Math.round(s * 100))}%"></span></span><span class="when">${esc(app.date(b.at, false))}</span>${b.pour ? '<i class="dot pour" aria-hidden="true"></i>' : ''}${b.rain > 0 ? '<i class="dot rain" aria-hidden="true"></i>' : ''}<span class="visually-hidden">${esc(title)}</span></li>`;
      })
      .join('');
    history.innerHTML = `
      <p class="avg">${esc(t('hist.avg', { pct: app.pct(avg) }))}</p>
      <ol class="bars">${bars}</ol>
      <p class="legend"><i class="dot pour" aria-hidden="true"></i> ${esc(t('hist.poured'))} <i class="dot rain" aria-hidden="true"></i> ${esc(t('bin.rain'))}</p>
      <button type="button" data-hist-act="clear">${esc(t('hist.clear'))}</button>`;
  }

  // Buyer -------------------------------------------------------------------

  const round = (v) => app.tidy(v);

  function fillBuyer() {
    const b = store.get().buyer || {};
    const f = buyerForm.elements;
    if (document.activeElement !== f.name) f.name.value = b.name || '';
    if (document.activeElement !== f.phone) f.phone.value = b.phone || '';
    if (document.activeElement !== f.price) f.price.value = round(app.shownPrice());
    buyerForm.querySelector('[data-buyer-price]').textContent = t('by.price', { unit: app.u.weightUnit });
    buyerForm.querySelector('[data-symbol]').textContent = app.code;
    showBuyerLinks();
  }

  function message() {
    const r = store.get().result;
    const unit = app.u.weightUnit;
    if (r && r.rows) {
      const best = r.best ? r.rows.find((x) => x.id === r.best.id) : r.rows.find((x) => x.id === 'asis');
      if (best && best.keptKg > 0) return t('by.text', { kg: app.u.weight(best.keptKg, 0), unit });
    }
    return t('by.text2', { unit });
  }

  function showBuyerLinks() {
    const phone = (store.get().buyer.phone || '').replace(/[^\d+]/g, '');
    const links = root.querySelector('[data-buyer-links]');
    if (phone.length < 5) {
      links.innerHTML = '';
      return;
    }
    const text = encodeURIComponent(message());
    let html = `<a class="button solid" href="tel:${phone}">${esc(t('by.call'))}</a>`;
    html += `<a class="button" href="sms:${phone}?body=${text}">${esc(t('by.message'))}</a>`;
    if (phone.startsWith('+')) html += `<a class="button" rel="noopener" target="_blank" href="https://wa.me/${phone.slice(1)}?text=${text}">WhatsApp</a>`;
    links.innerHTML = html;
  }

  buyerForm.addEventListener('input', (e) => {
    const f = buyerForm.elements;
    if (e.target === f.name || e.target === f.phone) {
      store.set({ buyer: { name: f.name.value.slice(0, 80), phone: f.phone.value.slice(0, 32) } });
      showBuyerLinks();
    }
  });
  buyerForm.addEventListener('change', (e) => {
    if (e.target.name === 'price') {
      const v = Number(e.target.value);
      store.setPrice(v > 0 ? app.u.fromPerUnit(v) : 0);
      e.target.value = round(app.shownPrice());
    }
  });
  buyerForm.addEventListener('submit', (e) => e.preventDefault());

  function all() {
    showYear();
    fillPosterForm();
    showHistory();
    fillBuyer();
    if (visible) schedulePoster();
  }

  return {
    show() {
      visible = true;
      all();
      renderPoster();
    },
    hide() {
      visible = false;
    },
    relabel: all,
  };
}

module.exports = { createActView, SAMPLE, PER_KG };
