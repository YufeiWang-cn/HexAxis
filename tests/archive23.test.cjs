'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validate } = require('../src/archive.js');
const { create } = require('../src/deep.js');

const data = { size: 5, moves: [0, 1], pieRule: false };
function initial(index) {
  const c = { index, score: 9, pv: [index] };
  return { ...c, candidates: [c], depth: 2, budgetMs: 350, nodes: 1, ms: 1 };
}
function pending() {
  const plan = { step: 1, reason: 'unstable', initialBest: 1, initialDepth: 2, initialScore: 9,
    initialBudgetMs: 350, initialWinner: 0, childWinner: 0, previousWinner: 0 };
  const results = [0, 1, 2].map(initial);
  results[2].limited = true;
  return { results, firstPass: results.slice(), checks: [1], checked: [], status: 'paused',
    checkPlan: [plan], auto: true, budgetMs: 350 };
}

test('a pending recheck cannot report a different initial measurement or supporting neighbours', () => {
  assert.ok(validate(data, pending()));
  for (const patch of [{ initialBest: 3 }, { initialScore: 999 }, { initialDepth: 9 },
    { initialBudgetMs: 2000 }, { initialWinner: 1 }, { childWinner: 2 }, { previousWinner: 2 }]) {
    const resume = pending();
    Object.assign(resume.checkPlan[0], patch);
    assert.equal(validate(data, resume), null, JSON.stringify(patch));
    assert.throws(() => create(data, [], () => {}, { resume }), /recheck/i);
  }
});

test('out-of-order completion preserves the original neighbouring result at resume', async () => {
  const state = pending();
  delete state.firstPass[2].limited;
  const second = { ...state.checkPlan[0], step: 2, initialBest: 2 };
  state.checks.push(2);
  state.checkPlan.push({ ...second, receipt: { kept: false,
    first: { index: 2, score: 9, depth: 2, budgetMs: 350, limited: false,
      solved: false, width: 1, plies: 1, support: 0, winner: 0, reusedPosition: false },
    attempt: { index: 2, score: 750000, depth: 3, budgetMs: 1050, limited: false,
      solved: false, width: 1, plies: 1, support: 0, winner: 1, reusedPosition: false } } });
  state.checked.push(2);
  const win = { index: 2, score: 750000, proven: 1, proofType: 'search', pv: [2] };
  state.results[2] = { ...initial(2), ...win, candidates: [win], budgetMs: 1050, depth: 3,
    recheck: { ...second, finalBest: 2, finalDepth: 3, finalScore: win.score,
      finalWinner: 1, budgetMs: 1050, kept: false } };
  const resume = validate(data, structuredClone(state));
  assert.ok(resume);
  const calls = [];
  const task = create(data, [], () => {}, { resume, createEngine: () => ({
    close() {}, async run(cells, size, side, options) {
      calls.push(options.played);
      return { ...initial(1), depth: 3, budgetMs: options.timeMs };
    }
  }) });
  task.start();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [1]);
  const complete = validate(data, task.snapshot());
  assert.equal(complete.status, 'complete');
  assert.equal(complete.results[1].recheck.childWinner, 0);
  assert.equal(complete.results[2].proven, 1);
});
