'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const deep = require('../src/deep.js');
const engine = require('../src/engine.js');
const archive = require('../src/archive.js');

const game = { size: 7, moves: [24, 23, 17], pieRule: false };
function estimate(index, played, depth, budgetMs) {
  const best = { index, score: 9, pv: [index] };
  return { ...best, candidates: [best], nodes: 42, ms: 12, depth, budgetMs,
    played: played != null ? { index: played, score: 2, pv: [played] } : undefined };
}
async function scan(data, auto = true, ms = 350) {
  const job = deep.create(data, [2], () => {}, { lanes: 1, createEngine: () => ({
    close() {},
    run(cells, size, side, o) {
      return estimate(cells.indexOf(0), o.played, o.independentReview ? 3 : 2, o.timeMs);
    }
  }) });
  job.start(ms, auto);
  await new Promise(resolve => setImmediate(resolve));
  const result = structuredClone(job.snapshot());
  assert.equal(result.status, 'complete');
  assert.deepEqual(archive.validate(data, result), result);
  return result;
}
function reject(data, snapshot, mutate) {
  const copy = structuredClone(snapshot);
  mutate(copy);
  assert.equal(archive.validate(data, copy), null);
  assert.throws(() => deep.create(data, [], () => {}, { resume: copy }), /recheck|history/i);
}

test('direct proof sets stay bound to the worker in frozen, checked and single-pass reports', async () => {
  const moves = 'B1.C1.A2.D1.D3.E1.A4.C2.B4.E2.A5.B3.C5.C3.D5.G4.C6.B5.G6.D7.F7.A1'
    .split('.').map(c => rules.parseCoord(c, 7));
  const data = { ...game, moves };
  for (const [auto, ms] of [[true, 350], [false, 350], [true, 2000]]) {
    const saved = await scan(data, auto, ms);
    for (const k of new Set([21, ...saved.checked])) {
      const row = saved.results[k], index = moves[k] ?? row.index;
      const side = 1 + k % 2;
      const bogus = { index, score: 750000, proven: side, proofType: 'search', pv: [index] };
      reject(data, saved, s => { s.results[k].proofs = [bogus]; });
      const manual = structuredClone(saved);
      const position = rules.replay(7, moves.slice(0, k), false);
      const next = estimate(position.cells.indexOf(0), moves[k], 6, 5000);
      manual.results[k] = engine.promote(manual.results[k], next, true);
      assert.ok(archive.validate(data, manual));
      reject(data, manual, s => { s.results[k].proofs = [bogus]; });
    }
  }
});

test('manual adoption cannot lose its receipt, change its evidence or exceed a fallback budget', async () => {
  for (const auto of [true, false]) {
    const saved = await scan(game, auto);
    for (const k of [0, 1]) {
      const updated = structuredClone(saved);
      const accepted = estimate(8, game.moves[k], 6, 2000);
      updated.results[k] = engine.promote(updated.results[k], accepted, true);
      assert.ok(archive.validate(game, updated));
      reject(game, updated, s => { delete s.results[k].history.at(-1).adoption; });
      reject(game, updated, s => {
        delete s.results[k].history.at(-1).adoption;
        delete s.results[k].history.at(-1).adoptionVersion;
        s.results[k].played = { ...accepted.played, score: 750000, proven: k + 1, proofType: 'search' };
      });
      reject(game, updated, s => { s.results[k].limited = true; });
      reject(game, updated, s => {
        s.results[k].limited = true;
        s.results[k].history.at(-1).adoption = engine.adoption(s.results[k]);
      });
    }
  }
});

test('every restore path requires all decisions and the nonterminal tail, except the swap window', async () => {
  for (const data of [game, { ...game, pieRule: true, moves: [24, 'swap', 23, 17] }]) {
    for (const [auto, ms] of [[true, 350], [false, 350], [false, 2000]]) {
      const saved = await scan(data, auto, ms);
      assert.equal(deep.create(data, [], () => {}, { resume: saved }).snapshot().status, 'complete');
      for (let k = data.pieRule ? 2 : 0; k <= data.moves.length; k++) {
        reject(data, saved, s => { s.results[k] = null; });
      }
    }
  }
});

test('a newly reachable 36-empty turn is shortlisted after the priority move', async () => {
  const moves = 'B2.D1.E2.A3.G2.C3.D5.A4.C6.B4.A7.F4.D7'.split('.').map(c => rules.parseCoord(c, 7));
  const saved = await scan({ ...game, moves });
  assert.deepEqual(saved.checks.slice(0, 2), [1, 13]);
  assert.equal(saved.checkPlan[1].reason, 'unstable');
});
