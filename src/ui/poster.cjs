'use strict';

// A printable A4 poster for above the bin, in the language of the people who
// will read it. Drawn on this device, so it works offline.

const qrcode = require('../vendor/qrcode.cjs');
const { paintGround } = require('../render/ground.cjs');
const T = require('../render/theme.cjs');

qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

// [locale, name, right to left]
const LANGS = {
  en: ['en', 'English'],
  bn: ['bn-BD', 'বাংলা'],
  hi: ['hi-IN', 'हिन्दी'],
  ur: ['ur-PK', 'اردو', true],
  ar: ['ar', 'العربية', true],
  es: ['es', 'Español'],
  fr: ['fr', 'Français'],
  pt: ['pt', 'Português'],
  id: ['id', 'Bahasa Indonesia'],
  sw: ['sw', 'Kiswahili'],
  tr: ['tr', 'Türkçe'],
  zh: ['zh-CN', '中文'],
};

// head.{fix}, body, stat, thanks, scan
const WORDS = {
  en: {
    drain: 'Pour your cup here first', paper: 'Paper only in this box', wet: 'Cups and food in this bin', lid: 'Close the lid after use', none: 'Empty your cup before you bin it',
    body: 'The last sip in a cup soaks the paper under it. Wet paper cannot be recycled.',
    stat: 'Keeping it dry saves about {kg} of paper a month.', thanks: 'Thank you', scan: 'Scan to see why',
  },
  bn: {
    drain: 'আগে কাপের চা এখানে ঢালুন', paper: 'এই বাক্সে শুধু কাগজ', wet: 'কাপ আর খাবার এই বিনে', lid: 'ব্যবহারের পর ঢাকনা বন্ধ করুন', none: 'ফেলার আগে কাপ খালি করুন',
    body: 'কাপের শেষ চুমুক নিচের কাগজ ভিজিয়ে দেয়। ভেজা কাগজ রিসাইকেল করা যায় না।',
    stat: 'শুকনো রাখলে মাসে প্রায় {kg} কাগজ বাঁচে।', thanks: 'ধন্যবাদ', scan: 'কেন, জানতে স্ক্যান করুন',
  },
  hi: {
    drain: 'पहले अपना कप यहाँ खाली करें', paper: 'इस डिब्बे में सिर्फ़ कागज़', wet: 'कप और खाना इस डिब्बे में', lid: 'इस्तेमाल के बाद ढक्कन बंद करें', none: 'फेंकने से पहले कप खाली करें',
    body: 'कप की आख़िरी घूँट नीचे के कागज़ को भिगो देती है। गीला कागज़ रीसायकल नहीं हो सकता।',
    stat: 'सूखा रखने से हर महीने लगभग {kg} कागज़ बचता है।', thanks: 'धन्यवाद', scan: 'क्यों, जानने के लिए स्कैन करें',
  },
  ur: {
    drain: 'پہلے اپنا کپ یہاں خالی کریں', paper: 'اس ڈبے میں صرف کاغذ', wet: 'کپ اور کھانا اس ڈبے میں', lid: 'استعمال کے بعد ڈھکن بند کریں', none: 'پھینکنے سے پہلے کپ خالی کریں',
    body: 'کپ کا آخری گھونٹ نیچے کے کاغذ کو بھگو دیتا ہے۔ گیلا کاغذ ری سائیکل نہیں ہو سکتا۔',
    stat: 'خشک رکھنے سے ہر مہینے تقریباً {kg} کاغذ بچتا ہے۔', thanks: 'شکریہ', scan: 'وجہ جاننے کے لیے اسکین کریں',
  },
  ar: {
    drain: 'أفرغ كوبك هنا أولاً', paper: 'ورق فقط في هذا الصندوق', wet: 'الأكواب والطعام في هذه السلة', lid: 'أغلق الغطاء بعد الاستخدام', none: 'أفرغ كوبك قبل رميه',
    body: 'آخر رشفة في الكوب تبلل الورق تحته. الورق المبلل لا يمكن إعادة تدويره.',
    stat: 'إبقاؤه جافاً يوفر نحو {kg} من الورق كل شهر.', thanks: 'شكراً', scan: 'امسح لتعرف السبب',
  },
  es: {
    drain: 'Vacía tu vaso aquí primero', paper: 'Solo papel en esta caja', wet: 'Vasos y comida en este cubo', lid: 'Cierra la tapa después de usar', none: 'Vacía tu vaso antes de tirarlo',
    body: 'El último sorbo de un vaso moja el papel de abajo. El papel mojado no se puede reciclar.',
    stat: 'Mantenerlo seco ahorra unos {kg} de papel al mes.', thanks: 'Gracias', scan: 'Escanea para saber por qué',
  },
  fr: {
    drain: 'Videz votre gobelet ici d’abord', paper: 'Papier uniquement dans cette boîte', wet: 'Gobelets et nourriture dans cette poubelle', lid: 'Fermez le couvercle après usage', none: 'Videz votre gobelet avant de le jeter',
    body: 'La dernière gorgée d’un gobelet mouille le papier en dessous. Le papier mouillé ne se recycle pas.',
    stat: 'Le garder au sec sauve environ {kg} de papier par mois.', thanks: 'Merci', scan: 'Scannez pour savoir pourquoi',
  },
  pt: {
    drain: 'Esvazie o seu copo aqui primeiro', paper: 'Só papel nesta caixa', wet: 'Copos e comida neste lixo', lid: 'Feche a tampa depois de usar', none: 'Esvazie o copo antes de deitar fora',
    body: 'O último gole de um copo molha o papel de baixo. Papel molhado não pode ser reciclado.',
    stat: 'Mantê-lo seco poupa cerca de {kg} de papel por mês.', thanks: 'Obrigado', scan: 'Leia o código para saber porquê',
  },
  id: {
    drain: 'Tuang sisa minumanmu di sini dulu', paper: 'Khusus kertas di kotak ini', wet: 'Gelas dan sisa makanan di tempat sampah ini', lid: 'Tutup kembali setelah dipakai', none: 'Kosongkan gelasmu sebelum dibuang',
    body: 'Tegukan terakhir di gelas membasahi kertas di bawahnya. Kertas basah tidak bisa didaur ulang.',
    stat: 'Menjaganya kering menyelamatkan sekitar {kg} kertas sebulan.', thanks: 'Terima kasih', scan: 'Pindai untuk tahu alasannya',
  },
  sw: {
    drain: 'Mwaga kikombe chako hapa kwanza', paper: 'Karatasi pekee kwenye sanduku hili', wet: 'Vikombe na chakula kwenye pipa hili', lid: 'Funga kifuniko baada ya kutumia', none: 'Mwaga kikombe chako kabla ya kukitupa',
    body: 'Funda la mwisho kwenye kikombe hulowesha karatasi iliyo chini yake. Karatasi iliyolowa haiwezi kurejelezwa.',
    stat: 'Kuiweka kavu huokoa karibu {kg} za karatasi kwa mwezi.', thanks: 'Asante', scan: 'Changanua kujua sababu',
  },
  tr: {
    drain: 'Önce bardağını buraya boşalt', paper: 'Bu kutuya sadece kâğıt', wet: 'Bardaklar ve yiyecekler bu kutuya', lid: 'Kullandıktan sonra kapağı kapat', none: 'Atmadan önce bardağını boşalt',
    body: 'Bardaktaki son yudum altındaki kâğıdı ıslatır. Islak kâğıt geri dönüştürülemez.',
    stat: 'Kuru tutmak ayda yaklaşık {kg} kâğıt kurtarır.', thanks: 'Teşekkürler', scan: 'Nedenini öğrenmek için tara',
  },
  zh: {
    drain: '请先把杯子倒空在这里', paper: '此箱只放纸张', wet: '杯子和食物请放这个桶', lid: '用后请盖好盖子', none: '扔掉前请先倒空杯子',
    body: '杯中最后一口会浸湿下面的纸。湿纸无法回收。',
    stat: '保持干燥，每月可多回收约{kg}纸张。', thanks: '谢谢', scan: '扫码了解原因',
  },
};

const W = 1240;
const H = 1754;
const FONT = 'Bricolage, Bangla, "Noto Sans", "Noto Sans Devanagari", "Noto Naskh Arabic", "Noto Sans Arabic", "Noto Sans SC", "Noto Sans CJK SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

// Splits text into lines that fit. Languages without spaces are split by character.
function lines(g, text, width) {
  const spaced = /\s/.test(text);
  const parts = spaced ? text.split(/\s+/) : Array.from(text);
  const out = [];
  let row = '';
  for (const part of parts) {
    const next = row ? (spaced ? `${row} ${part}` : row + part) : part;
    const stick = !spaced && /^[，。、！？：；）」]$/.test(part);
    if (g.measureText(next).width > width && row && !stick) {
      out.push(row);
      row = part;
    } else row = next;
  }
  if (row) out.push(row);
  return out;
}

// The largest font size (up to max) at which text fits in maxLines.
function fit(g, text, weight, max, min, width, maxLines) {
  for (let size = max; size >= min; size -= 4) {
    g.font = `${weight} ${size}px ${FONT}`;
    const rows = lines(g, text, width);
    if (rows.length <= maxLines && rows.every((r) => g.measureText(r).width <= width)) return { size, rows };
  }
  g.font = `${weight} ${min}px ${FONT}`;
  return { size: min, rows: lines(g, text, width) };
}

function drawCup(g, x, y, s, tilt) {
  g.save();
  g.translate(x, y);
  g.rotate(tilt);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-40 * s, -55 * s);
  g.lineTo(-30 * s, 55 * s);
  g.lineTo(30 * s, 55 * s);
  g.lineTo(40 * s, -55 * s);
  g.fillStyle = 'rgba(243,247,255,0.14)';
  g.fill();
  g.strokeStyle = T.white;
  g.lineWidth = 9 * s;
  g.stroke();
  g.beginPath();
  g.moveTo(-34 * s, 20 * s);
  g.lineTo(-30 * s, 52 * s);
  g.lineTo(30 * s, 52 * s);
  g.lineTo(34 * s, 20 * s);
  g.closePath();
  g.fillStyle = T.tea;
  g.fill();
  g.restore();
}

function drawBin(g, x, y, w, h, { lid = false, label = '' } = {}) {
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.fillStyle = 'rgba(5,20,62,0.35)';
  g.fillRect(x, y, w, h);
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x + 8, y + h);
  g.lineTo(x + w - 8, y + h);
  g.lineTo(x + w, y);
  g.strokeStyle = T.white;
  g.lineWidth = 10;
  g.stroke();
  if (lid) {
    g.beginPath();
    g.moveTo(x - 16, y - 14);
    g.lineTo(x + w + 16, y - 14);
    g.lineWidth = 14;
    g.stroke();
    g.beginPath();
    g.moveTo(x + w / 2 - 30, y - 30);
    g.lineTo(x + w / 2 + 30, y - 30);
    g.lineWidth = 10;
    g.stroke();
  }
  if (label) {
    g.fillStyle = T.mist;
    g.font = `700 34px ${FONT}`;
    g.textAlign = 'center';
    g.fillText(label, x + w / 2, y + h / 2 + 12);
  }
}

function drawPaper(g, x, y, angle) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.fillStyle = T.paper;
  g.fillRect(-70, -12, 140, 24);
  g.fillStyle = 'rgba(20,53,122,0.45)';
  for (let i = 0; i < 3; i++) g.fillRect(-58, -6 + i * 6, 100 - i * 18, 2.5);
  g.restore();
}

// A picture for each kind of fix, in the same blue and white as the app.
function illustrate(g, fix, top) {
  const cx = W / 2;
  if (fix === 'drain' || fix === 'none') {
    // A cup tips its last sip into a bucket.
    drawCup(g, cx - 180, top + 120, 1.6, 2.1);
    g.strokeStyle = T.tea;
    g.lineWidth = 16;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(cx - 108, top + 168);
    g.quadraticCurveTo(cx + 10, top + 150, cx + 90, top + 290);
    g.stroke();
    drawBin(g, cx + 10, top + 290, 200, 170);
    g.fillStyle = T.tea;
    g.fillRect(cx + 26, top + 400, 168, 52);
    if (fix === 'none') {
      g.setLineDash([4, 26]);
      g.strokeStyle = T.mist;
      g.lineWidth = 9;
      g.beginPath();
      g.moveTo(cx - 330, top + 360);
      g.lineTo(cx - 60, top + 360);
      g.stroke();
      g.setLineDash([]);
    }
  } else if (fix === 'paper') {
    drawBin(g, cx - 330, top + 200, 260, 260);
    drawBin(g, cx + 70, top + 200, 260, 260);
    for (let i = 0; i < 4; i++) drawPaper(g, cx + 200 + (i % 2 ? 14 : -14), top + 430 - i * 30, (i % 2 ? 0.08 : -0.06));
    drawCup(g, cx - 220, top + 400, 0.8, 1.2);
    drawCup(g, cx - 160, top + 410, 0.8, -1.4);
  } else if (fix === 'wet') {
    drawBin(g, cx - 330, top + 200, 260, 260);
    drawBin(g, cx + 70, top + 200, 260, 260);
    drawCup(g, cx - 230, top + 400, 0.8, 1.2);
    drawCup(g, cx - 160, top + 405, 0.8, -1.3);
    g.fillStyle = T.tea;
    g.fillRect(cx - 316, top + 430, 232, 26);
    for (let i = 0; i < 3; i++) drawPaper(g, cx + 200, top + 430 - i * 30, (i % 2 ? 0.06 : -0.05));
  } else if (fix === 'lid') {
    drawBin(g, cx - 160, top + 190, 320, 280, { lid: true });
    g.strokeStyle = T.teaPale;
    g.lineWidth = 6;
    g.lineCap = 'round';
    for (let i = 0; i < 16; i++) {
      const x = cx - 300 + ((i * 97) % 600);
      const y = top + 10 + ((i * 53) % 120);
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x - 6, y + 36);
      g.stroke();
    }
    for (let i = 0; i < 3; i++) drawPaper(g, cx, top + 440 - i * 30, (i % 2 ? 0.05 : -0.04));
  } else {
    drawBin(g, cx - 160, top + 190, 320, 280);
  }
}

function drawQr(g, text, x, y, size) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 3;
  const cell = size / (n + quiet * 2);
  g.fillStyle = '#FFFFFF';
  g.fillRect(x, y, size, size);
  g.fillStyle = T.deep;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) g.fillRect(Math.floor(x + (c + quiet) * cell), Math.floor(y + (r + quiet) * cell), Math.ceil(cell), Math.ceil(cell));
    }
  }
}

/**
 * options: { lang, fix ('drain' | 'paper' | 'wet' | 'lid' | 'twice' | null),
 *            kg (number or null), unit ('metric' | 'us'), link }
 */
function drawPoster(canvas, { lang = 'en', fix = 'drain', kg = null, unit = 'metric', link = '' }) {
  const words = WORDS[lang] || WORDS.en;
  const [locale, , rtl] = LANGS[lang] || LANGS.en;
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  g.fillStyle = '#FBFCFF';
  g.fillRect(0, 0, W, H);

  const coat = document.createElement('canvas');
  paintGround(coat, W, H, 1, 46, 33);
  g.drawImage(coat, 0, 0);

  const side = 112;
  const width = W - side * 2;
  const align = (x) => (rtl ? W - x : x);
  g.direction = rtl ? 'rtl' : 'ltr';
  g.textAlign = rtl ? 'right' : 'left';
  g.textBaseline = 'alphabetic';

  g.fillStyle = T.mist;
  g.font = `700 34px ${FONT}`;
  g.fillText('LAST SIP', align(side), 168);

  const key = fix === 'twice' || !words[fix] ? 'none' : fix;
  const head = fit(g, words[key], 800, 150, 72, width, 3);
  g.fillStyle = T.white;
  let y = 168 + head.size * 1.12;
  for (const row of head.rows) {
    g.font = `800 ${head.size}px ${FONT}`;
    g.fillText(row, align(side), y);
    y += head.size * 1.04;
  }

  const headEnd = y - head.size * 0.6;

  // Lay out from the bottom up: thank you and the code, then the words, and
  // the picture gets the space that is left.
  const hasLink = /^https?:\/\/\S+$/i.test(link || '');
  const base = H - 140;
  const size = 240;
  const qx = rtl ? side : W - side - size;
  const qy = base - size + 20;
  const textBottom = hasLink ? qy - 56 : base - 150;

  const body = fit(g, words.body, 500, 50, 32, width, 4);
  let stat = null;
  if (kg > 0) {
    const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(unit === 'us' ? kg * 2.2046226218 : kg);
    const amount = `${number} ${unit === 'us' ? 'lb' : lang === 'bn' ? 'কেজি' : 'kg'}`;
    stat = fit(g, words.stat.replace('{kg}', amount), 750, 52, 34, width, 3);
  }
  const bodyH = body.rows.length * body.size * 1.3;
  const statH = stat ? 26 + stat.rows.length * stat.size * 1.25 : 0;
  const textTop = textBottom - bodyH - statH;

  const room = textTop - headEnd - 70;
  const k = Math.max(0.6, Math.min(1.3, room / 480));
  const pictureTop = headEnd + 30 + Math.max(0, (room - 480 * k) / 2);
  g.save();
  g.textAlign = 'left';
  g.direction = 'ltr';
  g.translate(W / 2, pictureTop);
  g.scale(k, k);
  g.translate(-W / 2, -pictureTop);
  illustrate(g, key, pictureTop);
  g.restore();

  y = textTop + body.size;
  g.fillStyle = T.mist;
  for (const row of body.rows) {
    g.font = `500 ${body.size}px ${FONT}`;
    g.fillText(row, align(side), y);
    y += body.size * 1.3;
  }
  if (stat) {
    y += 26 - body.size * 0.3 + stat.size * 0.3;
    g.fillStyle = T.tea;
    for (const row of stat.rows) {
      g.font = `750 ${stat.size}px ${FONT}`;
      g.fillText(row, align(side), y);
      y += stat.size * 1.25;
    }
  }

  g.fillStyle = T.white;
  g.font = `800 96px ${FONT}`;
  g.fillText(words.thanks, align(side), base);
  if (hasLink) {
    drawQr(g, link, qx, qy, size);
    g.fillStyle = T.mist;
    g.font = `600 26px ${FONT}`;
    g.textAlign = 'center';
    g.fillText(words.scan, qx + size / 2, qy + size + 42);
  }
  return canvas;
}

module.exports = { drawPoster, LANGS, WORDS };
