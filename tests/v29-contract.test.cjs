'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createContext, runInContext } = require('node:vm');
const ai = require('../src/ai.js');
const { corpus } = require('./corpus29.cjs');
const { search } = require('./strength23.cjs');
const source = name => readFileSync(join(__dirname, '..', name), 'utf8');

// Execute the real browser loading paths before comparing worker messages.
// A missing registration must fail even when the synchronous fallback works.
function worker(offline) {
  let answer;
  const port = createContext({ performance, postMessage: reply => { answer = structuredClone(reply); } });
  port.self = port;
  if (offline) {
    const page = createContext({
      location: { protocol: 'file:' },
      Blob: class Blob { constructor(parts) { this.code = parts.join(''); } },
      URL: { createObjectURL: blob => blob.code, revokeObjectURL() {} }
    });
    for (const [, file] of source('index.html').matchAll(/<script defer src="([^"]+)"/g)) {
      runInContext(source(file), page, { filename: file });
      if (page.HexAI) break;
    }
    page.HexOffline.create(class Worker {
      constructor(code) { runInContext(code, port, { filename: 'offline-worker.js' }); }
    });
  } else {
    port.importScripts = (...files) => {
      for (const file of files) runInContext(source('src/' + file), port, { filename: file });
    };
    runInContext(source('src/worker.js'), port);
  }
  let id = 0;
  return { chooseMove(cells, size, side, options) {
    const data = structuredClone({ id: ++id, cells, size, side, options });
    port.onmessage({ data });
    assert.equal(answer.id, id);
    assert.deepEqual(data.cells, cells);
    return answer.result;
  } };
}

test('online and offline workers match the Node engine on cold, cached and independent 36-cell searches', () => {
  const p = { ...corpus().small36.find(board => board.seed === 8960824), played: 2 };
  const engines = [{ chooseMove: ai.createSearch() }, worker(false), worker(true)];
  for (const [timeMs, independentReview] of [[350, false], [0, false], [350, true]]) {
    const results = engines.map(engine => search({
      chooseMove: (cells, size, side, opts) => engine.chooseMove(cells, size, side, { ...opts, independentReview })
    }, p, true, { timeMs }));
    const [reference, online, offline] = results;
    assert.equal(reference.played.proven, 1);
    assert.equal(!!reference.played.reusedProof, timeMs === 0);
    assert.deepEqual(online, reference);
    assert.deepEqual(offline, reference);
  }
});
