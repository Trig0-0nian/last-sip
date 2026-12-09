'use strict';

// Builds index.html from src/. No packages needed.
//   node tools/build.cjs [--source https://github.com/NAME/last-sip] [--live https://NAME.github.io/last-sip/]

const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const src = path.join(root, 'src');
const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] || '' : '';
};

function bundle(entry) {
  const defs = new Map();
  const visit = (id) => {
    if (defs.has(id)) return;
    const code = read(src, id);
    const map = {};
    defs.set(id, { code, map });
    for (const m of code.matchAll(/require\('(\.[^']+)'\)/g)) {
      const dep = path.posix.normalize(path.posix.join(path.posix.dirname(id), m[1]));
      map[m[1]] = dep;
      visit(dep);
    }
  };
  visit(entry);
  const body = [...defs].map(([id, d]) => `${JSON.stringify(id)}: [function (require, module, exports) {\n${d.code}\n}, ${JSON.stringify(d.map)}]`).join(',\n');
  return `(function () {
var defs = {${body}};
var cache = {};
function load(id) {
  if (cache[id]) return cache[id].exports;
  var module = { exports: {} };
  cache[id] = module;
  var def = defs[id];
  def[0](function (name) { return load(def[1][name]); }, module, module.exports);
  return module.exports;
}
load(${JSON.stringify(entry)});
})();`;
}

const font = (file) => `data:font/woff2;base64,${fs.readFileSync(path.join(root, 'assets/fonts', file)).toString('base64')}`;
const BANGLA_RANGE = 'U+0951-0952,U+0964-0965,U+0980-09FE,U+1CD0,U+1CD2,U+1CD5-1CD6,U+1CD8,U+1CE1,U+1CEA,U+1CED,U+1CF2,U+1CF5-1CF7,U+200C-200D,U+25CC,U+A8F1';
const fonts = `
@font-face { font-family: Bricolage; src: url(${font('bricolage.woff2')}) format("woff2"); font-weight: 200 800; font-stretch: 75% 100%; font-display: block; }
@font-face { font-family: Taka; src: url(${font('taka.woff2')}) format("woff2"); unicode-range: U+09F3; font-display: block; }
@font-face { font-family: Bangla; src: url(${font('bangla.woff2')}) format("woff2"); font-weight: 100 900; unicode-range: ${BANGLA_RANGE}; font-display: swap; }`;

const css = read(src, 'styles.css').replace('/*{{FONTS}}*/', () => fonts);
const safe = (js) => js.replace(/<\/(script)/gi, '<\\/$1');
const worker = bundle('ui/worker.cjs');
const js = [
  `window.LAST_SIP_WORKER = ${JSON.stringify(worker)};`,
  `window.LAST_SIP_SOURCE = ${JSON.stringify(arg('source'))};`,
  `window.LAST_SIP_LIVE = ${JSON.stringify(arg('live'))};`,
  bundle('ui/main.cjs'),
].join('\n');

const html = read(src, 'shell.html')
  .replace('/*{{CSS}}*/', () => css)
  .replace('/*{{JS}}*/', () => safe(js));
fs.writeFileSync(path.join(root, 'index.html'), html);

// The service worker gets a version made from the page, so a new build replaces
// the old copy on people's phones.
// (The template is a .txt file so that email services do not block the zip.)
if (fs.existsSync(path.join(src, 'service-worker.txt'))) {
  let h = 2166136261;
  for (let i = 0; i < html.length; i++) h = Math.imul(h ^ html.charCodeAt(i), 16777619);
  fs.writeFileSync(path.join(root, 'sw.js'), read(src, 'service-worker.txt').replace('{{VERSION}}', (h >>> 0).toString(36)));
}
console.log(`index.html ${(html.length / 1024).toFixed(0)} KB`);
