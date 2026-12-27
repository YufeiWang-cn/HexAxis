'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const { prefer, promote, createEvidence, measurement } = require('../src/evidence.js');
const { validAnalysis } = require('../src/engine.js');
const { validate } = require('../src/archive.js');
const { build } = require('../src/report.js');
const { witness } = require('../src/review.js');
const { html } = require('../src/export.js');

function sample(depth = 3, budgetMs = 350) {
  const best = { index: 37, pv: [37, 23], score: 44 };
  return { ...best, candidates: [best, { index: 23, score: 36, pv: [23] }], played: best,
    iterations: [{ depth, index: 37, score: 44 }], depth, budgetMs, ms: 313, nodes: 12345 };
}
const win = witness({ side: 1, winner: 1, best: 23, pv: [23, 3] });
const loss = { index: 37, proven: 2, pv: [37, 23], score: -750000, proofType: 'search' };
const data = { size: 7, moves: 'D7.D6.E7.F5.E5.E3.G2.G1.D5.E6.B5.B4.A4.B2.F3.G5.A6.G3.A3.A1.F6.E1.D2.F7.B1.C2.C6'
  .split('.').map(c => rules.parseCoord(c, 7)), pieRule: false };

test('promotion preserves the complete measured search through report, reload and bilingual HTML', () => {
  const original = { ...sample(), played: loss, proofs: [loss] };
  const promoted = promote(original, win);
  assert.equal(promoted.index, 23);
  assert.equal(promoted.played, loss);
  assert.equal(measurement(promoted), original);
  assert.equal(promote(promoted, win), promoted);
  const results = Array(28).fill(null);
  results[26] = promoted;
  const snapshot = { results, checks: null, checked: [], checkPlan: null, status: 'paused', budgetMs: 350, auto: false };
  const restored = validate(data, structuredClone(snapshot));
  assert.deepEqual(restored.results[26].raw, original);
  const work = build(data, restored.results);
  while (work.advance()) {}
  const report = work.result(), row = report.rows.at(-1);
  assert.deepEqual([row.rawBest, row.best, row.beforeWinner, row.afterWinner, row.reason], [37, 23, 1, 2, 'lostWin']);
  assert.deepEqual([row.depth, row.nodes, row.searchMs, row.budgetMs], [3, 12345, 313, 350]);
  assert.deepEqual(row.candidates, original.candidates);
  assert.deepEqual(row.iterations, original.iterations);
  for (const language of ['zh', 'en']) {
    const file = html({ report, size: 7, lang: language, deep: true });
    assert.ok(file.includes(language === 'zh' ? '原始搜索' : 'Original search'));
    assert.ok(file.includes('12345') && file.includes('313 ms'));
    assert.match(file, /C6.*C4/);
    assert.ok(!file.includes('<script'));
  }
  for (const corrupt of [r => r.raw.index = 48, r => r.raw.raw = original, r => r.raw.nodes = -1,
    r => r.raw.budgetMs = 10001, r => r.proofs.push(loss), r => r.proofs[0].pv = [37, 37],
    r => r.history[0].nextWinner = 9]) {
    const bad = structuredClone(snapshot);
    corrupt(bad.results[26]);
    assert.equal(validate(data, bad), null);
  }
});

test('one hundred alternating promotions preserve the strongest measurement without nesting or side effects', () => {
  let decision = win;
  for (let i = 0; i < 100; i++) {
    const sampleNow = sample(1 + i % 5, [350, 800, 2000, 5000, 10000][i % 5]);
    decision = i % 2 ? prefer(sampleNow, decision) : prefer(decision, sampleNow);
    assert.equal(decision.proven, 1);
    assert.equal(decision.index, 23);
    assert.equal(decision.raw.depth, Math.min(5, i + 1));
    assert.equal(decision.raw.raw, undefined);
    assert.equal(decision.raw.candidates[0].index, 37);
    assert.equal(decision.raw.proven, undefined);
  }
  assert.equal(win.raw, undefined);
});

test('a late reply rules out the leader without assigning the root a winner', () => {
  const book = createEvidence(witness);
  const m = { options: { size: 7, pieRule: false }, moves: data.moves, cursor: 26,
    state: rules.replay(7, data.moves.slice(0, -1), false) };
  const points = Array.from({ length: 27 }, () => ({}));
  points.push({ best: 23, pv: [23], winner: 2, side: 2 });
  book.observe(m, points);
  const original = sample();
  const pick = book.resolve(m, 26, original);
  assert.equal(pick.raw, original);
  assert.equal(pick.index, 23);
  assert.equal(pick.proven, undefined);
  assert.equal(pick.played.proven, 2);
  assert.equal(book.resolve(m, 26, pick), pick);
  assert.equal(book.move(m, 37, pick), 23);
  assert.ok(validAnalysis(pick, m.state.cells, 1, 37));
  const analyses = [];
  analyses[26] = pick;
  const work = build(data, analyses);
  while (work.advance()) {}
  const row = work.result().rows.at(-1);
  assert.equal(row.grade, null);
  assert.equal(row.rawBest, 37);
  assert.equal(row.best, 23);
});

test('a board certificate does not silently replace the batch measurement', () => {
  const batch = sample(), manual = sample(5, 10000);
  const withFact = prefer(win, manual);
  const automatic = promote(batch, withFact);
  assert.equal(automatic.index, 23);
  assert.equal(automatic.raw, batch);
  assert.equal(promote(automatic, withFact), automatic);
  const applied = promote(automatic, withFact, true);
  assert.equal(applied.raw, manual);
  assert.equal(applied.history.at(-1).nextBudgetMs, 10000);
  assert.equal(applied.history.at(-1).manual, true);
  assert.equal(promote(applied, withFact), applied);
});

test('a conflict at either the root or a played choice cannot become a verdict', () => {
  const opposite = witness({ side: 1, winner: 2, best: 23, pv: [23] });
  const a = { ...sample(), proofs: [loss] };
  const b = { ...sample(4), played: { ...loss, proven: 1, score: 750000 } };
  for (const r of [prefer(win, opposite), prefer(opposite, win), prefer(a, b), prefer(b, a)]) {
    assert.equal(r.conflict, true);
    assert.equal(r.proven, undefined);
    assert.equal(r.played?.proven, undefined);
    assert.equal(r.proofs, undefined);
    assert.equal(measurement(r), r);
  }
});

test('shared evidence applies to board, hint and AI only for the same legal prefix', () => {
  const moves = data.moves.slice(0, -1), state = rules.replay(7, moves, false);
  const m = { options: { size: 7, pieRule: false }, moves, cursor: moves.length, state };
  const book = createEvidence(witness);
  const points = Array.from({ length: 26 }, () => ({}));
  points.push({ best: 23, pv: [23], winner: 1, side: 1 });
  assert.equal(book.observe(m, points), true);
  assert.equal(book.observe(m, points), false);
  assert.equal(book.move(m, 37), 23);
  assert.equal(book.move(m, 'swap'), 'swap');
  for (const options of [{ size: 7, pieRule: true }, { size: 9, pieRule: false }]) {
    assert.equal(book.move({ ...m, options }, 37), 37);
  }
  assert.equal(book.move({ ...m, state: { ...state, canSwap: true } }, 37), 37);
  assert.equal(book.move({ ...m, moves: moves.toReversed() }, 37), 37);
  assert.ok(validAnalysis(win, state.cells, state.side));
  assert.ok(!validAnalysis({ ...win, proofs: [{ ...loss, index: 23, pv: [23] }] }, state.cells, state.side));
});
