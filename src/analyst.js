'use strict';
importScripts('rules.js', 'search.js', 'resistance.js', 'virtual.js', 'schedule.js', 'ai.js', 'evidence.js', 'review.js', 'report.js');

self.onmessage = ({ data }) => {
  const job = HexReport.build(data);
  let step = 0;
  while (job.advance()) {
    if (++step % 4 === 0) self.postMessage({ step });
  }
  self.postMessage({ report: job.result() });
};
