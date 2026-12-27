'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('../src/deep.js');

const data = { size: 5, pieRule: true, moves: [1, 'swap', 12, 14, 17] };
const tick = () => new Promise(resolve => setImmediate(resolve));

test('a solved winning child prompts a distance check even if its parent has an outcome proof', async () => {
  const game = { size: 5, moves: [5,18,20,6,0,2,22,12,17,24,7,9,23,21,19,3] };
  const task = create(game, [], () => {}, { lanes: 1, createEngine: () => ({
    close() {}, async run(cells, size, side, options) {
      const k = cells.filter(Boolean).length;
      const solved = k === 16 || k === 15 && options.timeMs > 350;
      return { index: k === 15 ? (solved ? 11 : 3) : cells.indexOf(0), solved, depth: 1,
        budgetMs: options.timeMs, proven: k >= 15 ? 2 : undefined };
    }
  }) });
  task.start(350, true);
  await tick();
  const { checked, results } = task.snapshot();
  assert.equal(checked[0], 15);
  assert.equal(results[15].recheck.reason, 'distance');
  assert.equal(results[15].index, 11);
  assert.ok(results[15].solved);
});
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

test('a proved child contradicting a failed forecast and an unresolved reply get priority', async () => {
  const game = { size: 5, pieRule: false, moves: [24, 2, 12, 18, 19, 14, 11] };
  const task = create(game, [2, 3, 4, 5], () => {}, { lanes: 1, createEngine: () => ({
    close() {}, async run(cells, size, side, options) {
      const k = cells.filter(Boolean).length, retry = options.timeMs > 350;
      const index = k === 6 ? (retry ? 11 : 5) : cells.indexOf(0);
      return { index, score: 3, depth: retry ? 3 : 1, pv: [index], candidates: [{ index, score: 3 }],
        budgetMs: options.timeMs, proven: k === 7 || k === 6 && retry ? 1 : k === 3 ? 2 : undefined };
    }
  }) });
  task.start(350, true);
  await tick();
  const snap = task.snapshot();
  assert.deepEqual(snap.checked.slice(0, 2), [6, 4]);
  assert.deepEqual(snap.results[6].recheck, {
    step: 6, initialBest: 5, initialDepth: 1, initialScore: 3, initialBudgetMs: 350,
    initialWinner: 0, previousWinner: 0, childWinner: 1,
    finalBest: 11, finalDepth: 3, finalScore: 3, finalWinner: 1,
    kept: false, budgetMs: 1050, reason: 'conflict'
  });
  assert.equal(snap.results[4].recheck.reason, 'missing');
  assert.equal(snap.results[6].proven, 1);
});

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
  assert.equal(task.snapshot().status, 'running');
  assert.equal(calls[5].options.played, undefined);
  assert.equal(calls[5].cells[17], 2);
  calls[5].resolve({ index: 19 });
  await tick();
  assert.equal(task.snapshot().status, 'complete');
  assert.equal(task.snapshot().total, 3);
  assert.deepEqual(task.snapshot().results.map(r => r?.index), [undefined, undefined, 10, 12, 11, 19]);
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

test('a completed game has no outgoing analysis, an unfinished one verifies its final position', async () => {
  const match = { size: 5, moves: [0, 1, 5, 6, 10, 11, 15, 16, 20] };
  for (const terminal of [false, true]) {
    const moves = terminal ? match.moves : match.moves.slice(0, -1);
    const calls = [];
    const task = create({ ...match, moves }, [], () => {}, {
      lanes: 1, createEngine: () => ({ close() {}, async run(c, n, s, o) {
        calls.push(o.played);
        return { index: c.indexOf(0) };
      } })
    });
    task.start(350);
    await tick();
    assert.equal(task.snapshot().total, moves.length);
    assert.equal(task.snapshot().count, moves.length);
    assert.equal(task.snapshot().status, 'complete');
    assert.deepEqual(calls, terminal ? moves : [...moves, undefined]);
  }
});

test('the last missed win is evaluated without visiting the last position in the UI', async () => {
  const rules = require('../src/rules.js'), ai = require('../src/ai.js'), report = require('../src/report.js');
  const moves = 'D5 A3 C1 E3 A2 D2 B5 A1 D1 B2 E4 D4 C3 A4 B1'.split(' ').map(m => rules.parseCoord(m, 5));
  const game = { size: 5, moves };
  const task = create(game, [15], () => {}, { lanes: 1, createEngine: () => ({
    close() {}, async run(cells, size, side, options) {
      return cells.filter(Boolean).length < 14 ? { index: cells.indexOf(0), depth: 0 } :
        ai.chooseMove(cells, size, side, options);
    }
  }) });
  task.start(350);
  await tick();
  const review = report.build(game, task.snapshot().results);
  while (review.advance()) {}
  const row = review.result().rows.at(-1);
  assert.deepEqual([row.grade, row.before, row.after, row.lostWin], [5, 98, -98, true]);
});
