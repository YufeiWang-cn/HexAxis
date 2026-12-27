'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const ai = require('../src/ai.js');
const { create } = require('../src/deep.js');
const { validate, keyOf } = require('../src/archive.js');

const data = { size: 5, moves: [2, 'swap', 6, 8, 7], pieRule: true };
const delay = () => new Promise(resolve => setImmediate(resolve));

test('archive keys distinguish rule and moves, omit clocks and notes', () => {
  assert.notEqual(keyOf(data), keyOf({ ...data, pieRule: false }));
  assert.notEqual(keyOf(data), keyOf({ ...data, moves: data.moves.slice(0, -1) }));
  assert.equal(keyOf(data), keyOf({ ...data, times: [12], note: 'local' }));
});

test('restore only verified snapshots for positions in this game, including its nonterminal tail', async () => {
  const task = create(data, [], () => {}, { createEngine: () => ({
    close() {}, async run(cells, size, side, options) {
      return { ...ai.chooseMove(cells, size, side, { ...options, timeMs: 0 }), ms: 1 };
    }
  }) });
  task.start(350);
  await delay();
  const saved = task.snapshot();
  assert.equal(validate(data, { ...saved, tail: false }).tail, true);
  for (const edit of [s => s.results.pop(), s => s.results[2].index = 2,
    s => s.results[2].pv.push(2), s => s.results[2].pairs = [[33, 99]],
    s => s.results[2].iterations = [{ depth: 9, score: 0, index: 2 }],
    s => s.results[2].carrier = ['bad'], s => s.checks = [15], s => s.budgetMs = 100000]) {
    const bad = structuredClone(saved);
    edit(bad);
    assert.equal(validate(data, bad), null);
  }
  const paused = structuredClone(saved);
  paused.status = 'running';
  paused.checks = null;
  paused.results[3] = null;
  const calls = [];
  const restored = create(data, [], () => {}, { resume: validate(data, paused), createEngine: () => ({
    close() {}, async run(cells, size, side, options) {
      calls.push(options.played);
      assert.deepEqual(cells, rules.replay(5, data.moves.slice(0, 3), true).cells);
      return saved.results[3];
    }
  }) });
  assert.equal(restored.snapshot().status, 'paused');
  restored.start();
  await delay();
  assert.deepEqual(calls, [8]);
  assert.equal(restored.snapshot().status, 'complete');
});

test('verification is bounded and keeps stronger prior results', async () => {
  const calls = [];
  const game = { size: 5, pieRule: false, moves: [0, 1, 5, 6, 10, 11, 15, 16, 20] };
  const task = create(game, [5], () => {}, { lanes: 1, createEngine: () => ({
    close() {}, async run(cells, size, side, options) {
      calls.push(options);
      return { depth: options.timeMs === 350 ? 2 : 1, index: cells.indexOf(0), candidates: [],
        budgetMs: options.timeMs, proven: options.played === 20 ? side : undefined };
    }
  }) });
  task.start(350, true);
  await delay();
  const state = task.snapshot();
  assert.equal(state.status, 'complete');
  assert.equal(state.checked.length, 4);
  assert.equal(state.checked[0], 4);
  assert.equal(state.results[4].depth, 2);
  assert.ok(!state.checked.includes(8));
  assert.equal(calls.filter(x => x.timeMs === 1050).length, 4);
});
