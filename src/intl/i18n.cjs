'use strict';

const STRINGS = require('./strings.cjs');

const LANGS = ['en', 'bn'];
const digits = new Intl.NumberFormat('bn-BD', { useGrouping: false });

function createT(lang = 'en') {
  const column = Math.max(0, LANGS.indexOf(lang));
  const t = (key, vars) => {
    let entry = STRINGS[key];
    if (vars && vars.n === 1 && STRINGS[`${key}.one`]) entry = STRINGS[`${key}.one`];
    if (!entry) return key;
    const text = entry[column] ?? entry[0];
    if (!vars) return text;
    return text.replace(/\{(\w+)\}/g, (whole, name) => {
      const v = vars[name];
      if (v === undefined) return whole;
      return typeof v === 'number' && lang === 'bn' ? digits.format(v) : String(v);
    });
  };
  t.lang = LANGS[column];
  return t;
}

// Fills in the words in a piece of the page.
//   data-i18n="key"        text
//   data-i18n-label="key"  aria-label
//   data-i18n-ph="key"     placeholder
function translate(root, t) {
  root.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-label]').forEach((el) => {
    el.setAttribute('aria-label', t(el.dataset.i18nLabel));
  });
  root.querySelectorAll('[data-i18n-ph]').forEach((el) => {
    el.setAttribute('placeholder', t(el.dataset.i18nPh));
  });
}

module.exports = { createT, translate, LANGS };
