'use strict';

// Works out the sample figure used on the Take action page before anyone has
// run their own comparison: the school canteen, a drain bucket, twelve days.
//   node tools/estimate.cjs

const { PLACES } = require('../src/sim/session.cjs');
const { runTrial, summarise } = require('../src/sim/study.cjs');

const trials = [];
for (let d = 1; d <= 12; d++) {
  for (const scenario of ['asis', 'drain']) {
    trials.push(runTrial({ place: PLACES.canteen, scenario, seed: (d * 7919) % 100003, follow: 0.6, limit: 0.1, absorbScale: 1, rainMm: 0 }));
  }
}
const drain = summarise(trials, { price: 15, fillsPerDay: 3 }).find((r) => r.id === 'drain');
console.log(`Drain bucket in the canteen: ${drain.gainKg.toFixed(1)} kg more paper sold a month (likely ${drain.gainLoKg.toFixed(1)} to ${drain.gainHiKg.toFixed(1)}).`);
