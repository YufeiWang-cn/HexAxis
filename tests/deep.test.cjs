'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('../src/deep.js');

const data = { size: 5, pieRule: true, moves: [1, 'swap', 12, 14, 17] };
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  const calls = [], closed = [];
  function createEngine() {
    return {
      run(cells, size, side, options) {
        return new Promise((resolve, reject) => calls.push({ cells, size, side, options, resolve, reject }));
      },
      close() { closed.push(this); }
    };
  }
  return { calls, closed, createEngine };
}

test('global scan prioritizes key turns, excludes swap and resumes each pending turn once', async () => {
  const { calls, closed, createEngine } = deferred();
  const updates = [];
  const task = create(data, [4, 4], s => updates.push(s.status), { createEngine, lanes: 2 });
  task.start(800);
  assert.deepEqual(calls.map(c => c.options.played), [14, 12]);
  assert.equal(calls[0].cells[14], 0);
  assert.equal(calls[0].cells[12], 2);
  assert.equal(calls[0].side, 1);
  calls[1].resolve({ index: 10 });
  await tick();
  assert.equal(calls[2].options.played, 17);
  task.pause();
  assert.equal(closed.length, 2);
  calls[0].resolve({ index: 99 });
  calls[2].reject(Error('late'));
  await tick();
  assert.equal(task.snapshot().count, 1);
  task.start();
  assert.deepEqual(calls.slice(3).map(c => c.options.played), [14, 17]);
  calls[4].resolve({ index: 11 });
  calls[3].resolve({ index: 12 });
  await tick();
  assert.equal(task.snapshot().status, 'complete');
  assert.equal(task.snapshot().total, 3);
  assert.deepEqual(task.snapshot().results.map(r => r?.index), [undefined, undefined, 10, 12, 11]);
  assert.equal(closed.length, 4);
  assert.ok(!updates.includes('failed'));
});

test('a failed lane is retryable and new budgets discard all previous scores', async () => {
  const { calls, createEngine } = deferred();
  const task = create(data, [], () => {}, { createEngine, lanes: 1 });
  task.start(350);
  calls[0].resolve({ index: 0 });
  await tick();
  calls[1].reject(Error('offline'));
  await tick();
  assert.equal(task.snapshot().status, 'failed');
  task.start(2000);
  assert.equal(task.snapshot().count, 0);
  assert.equal(calls[2].options.timeMs, 2000);
  task.dispose();
  calls[2].resolve({ index: 1 });
  await tick();
  assert.equal(task.snapshot().count, 0);
});
