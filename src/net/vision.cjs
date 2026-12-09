'use strict';

// "What is in my bin?" from a photo. The recogniser (TensorFlow.js with the
// COCO-SSD model) is downloaded the first time it is used and then runs on the
// device: the photo is never uploaded.

// Pinned versions, checked against these hashes before they may run.
const SCRIPTS = [
  ['https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js', 'sha384-vE8hbVJ4lezako5rlvE7bY0BVzWlFhZncPlckrqNwcUQpVtgbENTgZ8TBbnPjZre'],
  ['https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js', 'sha384-7qLdgfEQyO9ZQi9ArRHigK+IBto4XPk468jAqc+fnsXaZIcMAhQeLwzggRK7aESl'],
];

// What the model can name that a bin holds. It has no idea of newspaper, cans
// or wrappers, so those are added by hand.
const AS_ITEM = {
  cup: 'cup',
  'wine glass': 'cup',
  bottle: 'bottle',
  banana: 'peel',
  apple: 'peel',
  orange: 'peel',
  book: 'page',
};

function countsFrom(predictions, threshold = 0.4) {
  const counts = {};
  const boxes = [];
  for (const p of predictions || []) {
    const type = AS_ITEM[p.class];
    if (!type || p.score < threshold) continue;
    counts[type] = (counts[type] || 0) + 1;
    boxes.push({ type, score: p.score, box: p.bbox });
  }
  return { counts, boxes };
}

const loaded = new Map();
function loadScript(src, integrity) {
  if (!loaded.has(src)) {
    loaded.set(src, new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src;
      el.integrity = integrity;
      el.crossOrigin = 'anonymous';
      el.onload = resolve;
      el.onerror = () => {
        loaded.delete(src);
        el.remove();
        reject(new Error('Could not download the recogniser'));
      };
      document.head.append(el);
    }));
  }
  return loaded.get(src);
}

let model = null;
async function getModel() {
  if (!model) {
    model = (async () => {
      if (!window.cocoSsd) for (const [src, integrity] of SCRIPTS) await loadScript(src, integrity);
      return window.cocoSsd.load({ base: 'lite_mobilenet_v2' });
    })().catch((error) => {
      model = null;
      throw error;
    });
  }
  return model;
}

async function recognise(image) {
  const m = await getModel();
  return countsFrom(await m.detect(image, 40, 0.3));
}

module.exports = { recognise, countsFrom, AS_ITEM };
