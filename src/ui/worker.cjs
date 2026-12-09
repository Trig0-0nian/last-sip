'use strict';

// Runs comparison trials off the main thread.
const { runTrial } = require('../sim/study.cjs');

self.onmessage = (event) => {
  const { job, jobs } = event.data;
  for (const t of jobs) {
    const result = runTrial(t);
    result.display = t.display;
    self.postMessage({ job, result });
  }
  self.postMessage({ job, done: true });
};
