'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { timeline, witness } = require('../src/review.js');
const { build } = require('../src/report.js');
const { create } = require('../src/deep.js');
const { validate } = require('../src/archive.js');
const { html } = require('../src/export.js');

function complete(data, results) {
  const task = build(data, results);
  while (task.advance()) {}
  return task.result();
}

test('a proved loss covers every reply and exposes a missed win one ply later', () => {
  const moves = [15, 22, 21, 18, 23, 9, 12, 13, 14, 17, 0];
  const proofs = [];
  proofs[9] = { index: 16, proven: 1, proofType: 'virtual', pv: [16], score: -750000 };
  proofs[10] = { index: 11, depth: 3, score: 120, pv: [11, 0] };
  proofs[11] = { index: 16, proven: 2, proofType: 'dfpn', pv: [16], score: 750000 };
  const result = complete({ size: 5, moves }, proofs), row = result.rows.at(-1);
  assert.deepEqual(result.proofScores.slice(-3), [98, 98, -98]);
  assert.equal(row.reason, 'lostWin');
  assert.equal(row.grade, 5);
  assert.equal(row.beforeWinner, 1);
  assert.equal(row.afterWinner, 2);
  assert.equal(row.beforeProofType, 'forcedLoss');
  assert.equal(row.afterProofType, 'dfpn');
  assert.equal(row.beforeDistance, null);
  assert.equal(row.rawBest, 11);
  assert.equal(row.best, undefined);
  assert.deepEqual(row.pv, []);
  assert.equal(result.players[1].lostWins, 1);
  assert.ok(result.keys.includes(11));
  const update = timeline();
  for (const move of [17, 16, 11]) {
    const child = update(5, [...moves.slice(0, 9), move], 9, proofs[9]).at(-1);
    assert.equal(child.winner, 1);
    assert.equal(child.distance, undefined);
    assert.equal(child.best, undefined);
    assert.deepEqual(child.pv, []);
    assert.equal(witness(child), null);
  }
});

test('an inherited outcome can be refined, but a conflict retracts unconfirmed inferences', () => {
  const moves = [40, 39], update = timeline();
  const proof = { index: 31, proven: 1, proofType: 'search', pv: [31] };
  const points = update(9, moves, 1, proof);
  assert.equal(points[2].proofType, 'forcedLoss');
  update(9, moves, 1, { ...proof, conflict: true });
  assert.equal(points[1].winner, undefined);
  assert.equal(points[2].winner, undefined);
  const refine = timeline();
  refine(9, moves, 1, proof);
  const refined = refine(9, moves, 2, { ...proof, proofType: 'dfpn' });
  assert.equal(refined[2].proofType, 'dfpn');
  assert.equal(refined[2].best, 31);
  const conflict = { ...proof, conflict: true, proofs: [{ ...proof, index: 39, pv: [39] }] };
  const blocked = complete({ size: 9, moves }, [null, conflict]);
  assert.deepEqual(blocked.proofScores, [null, null, null]);
  for (const row of blocked.rows) {
    assert.equal(row.conflict, true);
    assert.equal(row.grade, null);
    assert.equal(row.estimateGrade, undefined);
    assert.equal(row.best, undefined);
    assert.deepEqual(row.playedPv, []);
  }
  assert.deepEqual(blocked.rows[1].proofs, []);
});

test('a proved winning alternative outranks an unproved favorite, but one loss proves no root loss', () => {
  const data = { size: 9, moves: [40, 39] };
  const win = { index: 30, proven: 2, proofType: 'dfpn', pv: [30], score: 750000 };
  const loss = { index: 39, proven: 1, proofType: 'search', pv: [39, 38], score: -750000 };
  const raw = { index: 31, depth: 2, score: 50, pv: [31, 32] };
  const result = complete(data, [null, { ...raw, proofs: [loss, win] }]);
  const row = result.rows[1];
  assert.equal(row.best, 30);
  assert.equal(row.rawBest, 31);
  assert.equal(row.reason, 'lostWin');
  assert.equal(row.beforeDistance, null);
  assert.equal(row.beforeProofType, 'dfpn');
  const partial = complete(data, [null, { ...raw, proofs: [loss] }]);
  assert.equal(partial.proofScores[1], null);
  assert.equal(partial.rows[1].grade, null);
});

test('the same child with opposing claims cannot be used to grade either adjacent move', () => {
  const data = { size: 9, moves: [40, 39, 41] };
  const played = { index: 39, proven: 1, proofType: 'search', pv: [39, 38], score: -750000 };
  const child = { index: 31, proven: 2, proofType: 'virtual', pv: [31], score: -750000 };
  const result = complete(data, [null, { played }, child]);
  assert.equal(result.proofScores[2], null);
  assert.equal(result.searchScores[2], null);
  assert.deepEqual(result.keys, []);
  for (const row of result.rows.slice(1)) {
    assert.equal(row.conflict, true);
    assert.equal(row.grade, null);
    assert.equal(row.reason, 'unverified');
  }
});

test('a contradicted root loss or winning move cannot be counted as a real reversal', () => {
  const game = { size: 9, moves: [40, 39, 41] };
  for (const [index, winner] of [[41, 1], [31, 2]]) {
    const root = { index, proven: winner, proofType: 'virtual', pv: [index] };
    const child = { index: 30, proven: 3 - winner, proofType: 'search', pv: [30] };
    const result = complete(game, [null, null, root, child]);
    assert.deepEqual(result.proofScores, [null, null, null, null]);
    assert.equal(result.rows[0].after, result.scores[1]);
    assert.equal(result.rows[2].conflict, true);
    assert.equal(result.rows[2].grade, null);
    assert.equal(result.rows[2].lostWin, false);
    assert.deepEqual(result.keys, []);
  }
});

test('a shared certificate retains the independent search trace and only its matching played proof', () => {
  const best = { index: 31, score: 440, pv: [31, 32] };
  const raw = { ...best, candidates: [best], nodes: 42, budgetMs: 350, ms: 319, depth: 3,
    iterations: [{ index: 31, depth: 2, score: 420 }, { index: 31, depth: 3, score: 440 }] };
  const proof = { index: 30, proven: 2, proofType: 'continuation', pv: [30], score: 750000 };
  const played = { index: 39, proven: 1, proofType: 'virtual', pv: [39, 38], score: -750000 };
  const analysis = { ...proof, shared: true, raw, proofs: [proof, played], candidates: [proof],
    depth: 0, budgetMs: 0, nodes: 0, ms: 0 };
  const tail = complete({ size: 9, moves: [40] }, [null, analysis]).tail;
  assert.equal(tail.best, 30);
  assert.equal(tail.winner, 2);
  assert.equal(tail.searchScore, -72);
  const report = complete({ size: 9, moves: [40, 39] }, [null, analysis]);
  const row = report.rows.at(-1);
  assert.equal(row.reason, 'lostWin');
  assert.equal(row.best, 30);
  assert.deepEqual(row.playedPv, [39, 38]);
  assert.equal(report.searchScores[1], -72);
  for (const entry of [row, tail]) {
    assert.equal(entry.shared, true);
    assert.equal(entry.rawBest, 31);
    assert.equal(entry.rawScore, 440);
    assert.equal(entry.depth, 3);
    assert.equal(entry.budgetMs, 350);
    assert.equal(entry.searchMs, 319);
    assert.equal(entry.nodes, 42);
    assert.deepEqual(entry.candidates, raw.candidates);
    assert.deepEqual(entry.iterations, raw.iterations);
    assert.deepEqual(entry.proofs, [proof, played]);
  }
  const other = complete({ size: 9, moves: [40, 41] }, [null, analysis]);
  assert.equal(other.proofScores[2], null);
  best.pv.length = played.pv.length = 0;
  assert.deepEqual(tail.candidates[0].pv, [31, 32]);
  assert.deepEqual(row.proofs[1].pv, [39, 38]);
});

// A deterministic mock makes one check change its neighbour's trigger.
// The test exercises ordering and persistence, not the strength of the AI.
async function batch(game, pause, reload) {
  const expectedStatus = pause ? 'paused' : 'complete';
  const createEngine = () => ({
    close() {},
    async run(cells, size, side, options) {
      const k = cells.filter(Boolean).length, retry = options.timeMs > 350;
      const index = game.moves[k] ?? cells.indexOf(0);
      const proved = k === 3 || k === 2 && retry;
      const choice = { index, pv: [index], score: proved ? (side === 1 ? 750000 : -750000) : 1 };
      if (proved) Object.assign(choice, { proven: 1, proofType: 'search' });
      return { ...choice, candidates: [choice], depth: retry ? 3 : 2, nodes: 32, ms: 5, budgetMs: options.timeMs };
    }
  });
  const options = { lanes: 1, createEngine };
  let task = create(game, [3], s => {
    if (pause && s.status === 'running' && s.checked.length === 1) {
      pause = false;
      task.pause();
    }
  }, options);
  task.start(350, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(task.snapshot().status, expectedStatus);
  if (task.snapshot().status === 'paused') {
    const snapshot = task.snapshot();
    assert.deepEqual(snapshot.checks, [2, 1]);
    assert.deepEqual(snapshot.checked, [2]);
    assert.equal(snapshot.checkPlan[1].reason, 'unstable');
    assert.equal(snapshot.checkPlan[1].childWinner, 0);
    assert.equal(snapshot.results[2].proven, 1);
    if (reload) {
      const resume = validate(game, structuredClone(snapshot));
      assert.deepEqual(resume?.checkPlan, snapshot.checkPlan);
      task.dispose();
      task = create(game, [3], () => {}, { ...options, resume });
    }
    snapshot.checkPlan[1].reason = 'conflict';
    task.start();
    await new Promise(resolve => setImmediate(resolve));
  }
  const done = task.snapshot();
  assert.equal(done.status, 'complete');
  assert.deepEqual(validate(game, structuredClone(done)), done);
  assert.equal(done.results[1].recheck.reason, 'unstable');
  assert.equal(done.results[1].recheck.initialDepth, 2);
  assert.equal(done.results[1].recheck.finalDepth, 3);
  assert.equal(done.results[2].recheck.initialWinner, 0);
  assert.equal(done.results[2].recheck.finalWinner, 1);
  return done;
}

test('100 synthetic queues preserve recheck causes and identical exports across pause or reload', async () => {
  for (let seed = 0; seed < 100; seed++) {
    const moves = [seed % 81, (seed + 1 + Math.floor(seed / 81)) % 81, (seed + 17) % 81];
    const game = { size: 9, pieRule: false, moves };
    const normal = await batch(game, false), resumed = await batch(game, true, seed % 2 === 0);
    assert.deepEqual(resumed, normal);
    const render = snapshot => html({ report: complete(game, snapshot.results), size: 9,
      pieRule: false, lang: seed % 3 ? 'zh-CN' : 'en', deep: true });
    assert.equal(render(resumed), render(normal));
  }
});

test('the browser report worker and local fallback use the same search measurements', () => {
  const { readFileSync } = require('node:fs');
  const { createContext, runInContext } = require('node:vm');
  let answer;
  const context = createContext({
    performance, importScripts: (...names) => names.forEach(load),
    postMessage: message => { if (message.report) answer = structuredClone(message.report); }
  });
  context.self = context;
  function load(name) {
    const file = require.resolve('../src/' + name);
    runInContext(readFileSync(file, 'utf8'), context, { filename: file });
  }
  load('analyst.js');
  const raw = { index: 31, depth: 3, score: 440, pv: [31, 32], budgetMs: 350 };
  const data = { size: 9, moves: [40, 39], analyses: [null,
    { index: 30, proven: 2, proofType: 'continuation', pv: [30], shared: true, raw }] };
  context.onmessage({ data: structuredClone(data) });
  assert.deepEqual(answer, complete(data));
  assert.equal(answer.searchScores[1], -72);
});
