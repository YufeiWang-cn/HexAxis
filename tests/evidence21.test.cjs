'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const ai = require('../src/ai.js');
const engine = require('../src/engine.js');
const archive = require('../src/archive.js');
const { createEvidence, prefer, promote, validExact } = require('../src/evidence.js');
const { witness, timeline } = require('../src/review.js');
const { assessment } = require('../src/compare.js');
const { build } = require('../src/report.js');
const prefix = 'C2.B4.A5.D5.D4.C1.E2.A1.B1.D3.E3.C5.B3'.split('.').map(c => rules.parseCoord(c, 5));
const options = { size: 5, pieRule: false };
const state = rules.replay(5, prefix, false);
const m = { options, cursor: prefix.length, moves: prefix, state };
// The fixture needs every continuation. Do not let a busy CI runner
// truncate the exact pass before the evidence assertions even start.
function solve() {
  let ticks = 0;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => ++ticks / 1000 });
  try {
    const r = ai.chooseMove(state.cells, 5, 2, { analysis: true, level: 'hard', timeMs: 5000 });
    return { ...r, ms: Math.round(ticks / 1000) };
  } finally { delete performance.now; }
}
const exact = solve();
const b2 = { index: 6, score: 1, pv: [6] };
const estimate = { ...b2, depth: 1, nodes: 297, ms: 71, budgetMs: 800, played: b2, candidates: [b2] };

test('a shared exact position never upgrades a positive heuristic reply to a win', () => {
  const shared = witness({ side: 2, best: exact.index, winner: 2, solved: true, pv: exact.pv });
  const result = prefer(estimate, shared);
  assert.equal(result.raw, estimate);
  assert.equal(assessment(result, 2, 6).winner, undefined);
  assert.deepEqual(assessment(result, 2, exact.index), { winner: 2, type: 'exact' });
});

test('all twelve solved choices follow the position, including B2 outside the winning line', () => {
  assert.equal(exact.solved, true);
  assert.equal(exact.proofs.length, 12);
  assert.deepEqual(exact.proofs.filter(p => p.proven === 2).map(p => p.index), [15]);
  const book = createEvidence(witness);
  book.remember(m, exact);
  book.observe(m, timeline()(5, prefix, 13, exact));
  for (const p of exact.proofs) {
    const branch = { ...m, moves: prefix.concat(p.index) };
    const r = book.known(branch, 13);
    assert.equal(r.proofs.length, 12);
    assert.equal(r.played.index, p.index);
    assert.equal(r.played.proven, p.proven);
    assert.equal(r.raw, undefined);
    assert.equal(r.budgetMs, 0);
    assert.ok(engine.validAnalysis(r, state.cells, 2, p.index));
    assert.deepEqual(assessment(r, 2, p.index), { winner: p.proven, type: 'exact' });
    if (p.index === 6) {
      const current = book.resolve(branch, 13, prefer(r, estimate));
      const job = build({ ...options, moves: branch.moves, analyses: [...Array(13), current] });
      while (job.advance()) {}
      const row = job.result().rows.at(-1);
      assert.equal(row.reason, 'lostWin');
      assert.deepEqual([row.best, row.afterWinner, row.rawBest, row.budgetMs], [15, 1, 6, 800]);
    }
  }
  assert.equal(book.known(m, 13).played, undefined);
  assert.equal(book.known({ ...m, options: { ...options, pieRule: true } }, 13), undefined);
});

test('one known refutation cannot authorize a manual replacement of the measured ranking', () => {
  const moves = [14,25,22,38,20,43,19,30,11,1,48,0,27,24,37,26,23,47];
  const branch = { options: { size: 7, pieRule: false }, moves, cursor: 17 };
  const played = { index: 47, proven: 1, proofType: 'virtual', pv: [47, 34], score: -750000 };
  const make = (index, score, depth, budgetMs) => {
    const choice = { index, score, pv: [index] };
    return { ...choice, candidates: [choice], depth, budgetMs, nodes: 15, ms: budgetMs,
      proofs: [played], played };
  };
  const a = make(34, 276, 1, 350), b = make(12, -181, 2, 2000);
  const book = createEvidence(witness);
  book.remember(branch, b);
  const known = book.known(branch, 17);
  assert.equal(promote(a, known), a);
  const automatic = promote({ ...a, proofs: [], played: undefined }, known);
  assert.equal(automatic.index, a.index);
  assert.equal(automatic.candidates, a.candidates);
  assert.equal(automatic.played.proven, 1);
  const applied = promote(automatic, b, true);
  assert.equal(applied.index, 12);
  assert.equal(applied.history.at(-1).manual, true);
  assert.equal(applied.history.at(-1).nextBudgetMs, 2000);
  assert.equal(promote(applied, known), applied);
});

test('a proved child can cross a fork without lending its distance to the parent', () => {
  const book = createEvidence(witness);
  const win = exact.proofs.find(p => p.proven === state.side);
  book.collect(m, 13, { ...estimate, proofs: [win] });
  const branch = { ...m, moves: prefix.concat(6) };
  const shared = book.known(branch, 13);
  assert.equal(book.move(branch, 6), win.index);
  assert.equal(shared.solved, false);
  assert.equal(shared.proven, state.side);
  assert.equal(shared.budgetMs, 0);
  assert.equal(shared.played, undefined);
  assert.deepEqual(assessment(shared, state.side, win.index), { winner: state.side, type: 'exact' });
  assert.equal(assessment(shared, state.side, 6).winner, undefined);
});

test('returning through a sibling does not convert an inferred win to independent evidence', () => {
  const branch = { options, moves: [0,1,2], cursor: 2, state: rules.replay(5, [0,1], false) };
  const sibling = { ...branch, moves: [0,1,3] };
  const point = { side: 1, winner: 1, best: 2, pv: [2,4] };
  for (const independent of [false, true]) {
    const book = createEvidence(witness);
    book.observe(branch, [{}, {}, { ...point, inferredFrom: 3 }, { side: 2, winner: 1, best: 4, pv: [4] }]);
    assert.equal(book.move(sibling, 5), 2);
    book.observe(sibling, [{}, {}, point]);
    if (independent) {
      const line = { index: 2, pv: [2,4], proven: 1, proofType: 'search', score: 750000 };
      book.collect(sibling, 2, { ...line, candidates: [line] });
    }
    book.observe(branch, [{}, {}, {}, { conflict: true }]);
    assert.equal(book.move(sibling, 5), independent ? 2 : 5);
  }
});

test('200 conflicts invalidate sibling hints and stale analysis without affecting unrelated positions', () => {
  for (let i = 0; i < 200; i++) {
    const a = i % 49, b = (a + 1 + Math.floor(i / 49)) % 49;
    const free = Array.from({ length: 49 }, (_, k) => k).filter(k => k !== a && k !== b);
    const branch = { options: { size: 7, pieRule: false }, moves: [a,b,free[0]], cursor: 2,
      state: rules.replay(7, [a,b], false) };
    const sibling = { ...branch, moves: [a,b,free[1]] };
    const other = { ...branch, moves: [b,a,free[2]] };
    const book = createEvidence(witness), update = timeline();
    const line = winner => witness({ side: 1, winner, best: free[3], pv: [free[3]] });
    const good = line(1), conflict = prefer(good, line(2));
    book.observe(branch, update(7, branch.moves, 2, good));
    book.observe(other, [{}, {}, { winner: 1, side: 1, best: free[3], pv: [free[3]] }]);
    assert.equal(book.move(sibling, free[4]), free[3]);
    book.observe(branch, update(7, branch.moves, 2, conflict));
    book.remember(branch, conflict);
    assert.equal(book.move(sibling, free[4], good), free[4]);
    assert.equal(book.resolve(sibling, 2, good).conflict, true);
    assert.equal(book.move(other, free[4]), free[3]);
  }
});

test('the exact verifier replays every line and rejects bad roots, raw searches, choices and proofs', () => {
  const data = { ...options, moves: prefix.concat(6) };
  const results = Array(15).fill(null);
  results[13] = { ...exact, played: exact.proofs.find(p => p.index === 6) };
  const snapshot = { results, checks: null, checked: [], checkPlan: null, status: 'paused', budgetMs: 350, auto: false };
  assert.ok(archive.validate(data, snapshot));
  const bad = { index: 6, proven: 2, proofType: 'exact', pv: [6], score: 999999 };
  assert.equal(validExact(bad, state.cells, 2), false);
  assert.equal(validExact({ ...exact, score: exact.score - 2 }, state.cells, 2), false);
  for (const fn of [r => r.played = bad, r => r.candidates[0].pv.pop(),
    r => r.proofs[0].pv.pop(), r => r.pv.pop(), r => r.proofs[0].score++]) {
    const copy = structuredClone(snapshot);
    fn(copy.results[13]);
    assert.equal(archive.validate(data, copy), null);
  }
  results[13] = { ...witness({ side: 2, best: exact.index, winner: 2, solved: true, pv: exact.pv }),
    raw: { ...estimate, played: bad } };
  assert.equal(archive.validate(data, snapshot), null);
  results[13] = { ...witness({ side: 2, best: exact.index, winner: 2, solved: true, pv: exact.pv }),
    inferredFrom: 999 };
  assert.equal(archive.validate(data, snapshot), null);
  const incomplete = witness({ side: 1, winner: 1, best: 9, pv: [9], solved: true });
  const initial = rules.replay(7, [0,1], false);
  assert.equal(engine.validAnalysis(incomplete, initial.cells, 1, 2), false);
});
