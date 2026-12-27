'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const { build, stable } = require('../src/report.js');
const { html } = require('../src/export.js');
const { assessment } = require('../src/compare.js');
const { createEvidence } = require('../src/evidence.js');
const { witness } = require('../src/review.js');

function report(data, records = []) {
  const job = build(data, records);
  while (job.advance()) {}
  return job.result();
}

const moves = 'A1.C1.G1.E1.A2.F2.B3.A3.C4.G5.G4.A6.F5.B6.E6.F6.A7.B7.E7.C7.F7'
  .split('.').map(c => rules.parseCoord(c, 7));
const data = { size: 7, moves, pieRule: false };
const state = rules.replay(7, moves, false);
const match = { options: data, state, cursor: moves.length, moves };
const candidates = [13, 26, 31, 20, 32].map((index, i) => ({ index, score: 22 - i, pv: [index] }));
const first = { ...candidates[0], candidates, depth: 4, nodes: 19976, ms: 310, budgetMs: 800,
  iterations: [1, 2, 3, 4].map(depth => ({ depth, index: 13, score: 22 })) };
const records = result => [...Array(moves.length), result];

test('a stable first pass is retained as history when all five ranked choices have been refuted', () => {
  const book = createEvidence(witness);
  const replies = [8, 13, 19, 31, 13];
  for (const [j, c] of candidates.entries()) {
    const index = replies[j];
    book.collect({ ...match, moves: moves.concat(c.index) }, moves.length + 1,
      { index, score: 750000, pv: [index], proven: 1, proofType: 'search' });
  }
  const decision = book.resolve(match, moves.length, first);
  assert.ok(stable(first));
  assert.equal(stable(decision), false);
  assert.equal(decision.fallback, true);
  assert.equal(decision.raw, first);
  assert.equal(decision.proven, undefined);
  const summary = report(data, records(decision)), tail = summary.tail;
  assert.equal(tail.rawBest, 13);
  assert.equal(tail.confidence, 'uncertain');
  assert.equal(tail.best, decision.index);
  assert.equal(state.cells[tail.best], 0);
  assert.ok(!candidates.some(c => c.index === tail.best));
  assert.deepEqual(tail.pv, [tail.best]);
  assert.deepEqual(assessment(decision, 2, tail.best), {});
  assert.equal(assessment(decision, 2, 13).winner, 1);
  assert.equal(tail.refuted.length, 5);
  assert.equal(tail.fallback, true);
  const { validate } = require('../src/archive.js');
  const restore = r => validate(data, structuredClone({ status: 'paused', budgetMs: 800, auto: false,
    results: records(r), checked: [], checks: null, checkPlan: null }));
  assert.ok(restore(decision));
  assert.equal(restore({ ...decision, proofs: decision.proofs.slice(1) }), null);
  assert.equal(restore({ ...decision, raw: undefined }), null);
  assert.equal(restore({ ...decision, adjusted: undefined }), null);
  assert.equal(restore({ ...decision, fallback: undefined }), null);
  assert.equal(restore({ ...decision, candidates: [{ ...decision.candidates[0], score: 8 }], score: 8 }), null);
  assert.equal(restore({ ...first, adjusted: true, raw: first }), null);
  const render = lang => html({ ...data, lang, report: summary, deep: true });
  assert.match(render('zh-CN'), /原首选已被反驳.*榜外备选.*待核实/s);
  assert.match(render('en'), /Original pick refuted.*Outside shortlist.*Unverified/s);
  assert.doesNotMatch(render('en'), /Blue to play　G2/);
});

test('direct reports with refuted raw candidates cannot recommend a known loser', () => {
  const proofs = candidates.map(c => ({ ...c, score: -750000, proven: 1, proofType: 'search' }));
  const r = { ...first, proofs };
  const { tail } = report(data, records(r));
  assert.equal(tail.best, undefined);
  assert.deepEqual(tail.pv, []);
  assert.equal(tail.confidence, 'uncertain');
  const played = report({ ...data, moves: moves.concat(19) }, records(r)).rows.at(-1);
  assert.equal(played.best, undefined);
  assert.equal(played.grade, null);
  assert.equal(played.gap, null);
});

test('no outside choice is fabricated when every legal move is refuted', () => {
  const proofs = [...state.cells.keys()].filter(i => !state.cells[i]).map(index => ({
    index, score: -750000, proven: 1, proofType: 'search', pv: [index]
  }));
  const result = createEvidence(witness).resolve(match, moves.length, { ...first, proofs });
  assert.equal(result.fallback, undefined);
  const { tail } = report(data, records(result));
  assert.equal(tail.best, undefined);
  assert.equal(tail.confidence, 'uncertain');
  assert.equal(tail.proofs.length, 28);
});

test('played outcomes are separate from grades, exclude swap decisions and include conflicts', () => {
  const game = { size: 5, moves: [0, 'swap', 1, 2, 3, 4], pieRule: true };
  const result = report(game, [null, null, null, { conflict: true }, null, null,
    { index: 5, score: 750000, pv: [5], proven: 2, proofType: 'search' }]);
  assert.deepEqual(result.rows.map(row => row.moveStatus),
    [null, null, 'disputed', 'disputed', 'unsettled', 'confirmed']);
  assert.deepEqual(result.audit, { total: 4, confirmed: 1, disputed: 2, unsettled: 1 });
  assert.equal(result.coverage.rated, 0);
  const en = html({ ...game, lang: 'en', report: result, deep: true });
  assert.match(en, /Played moves.*1\/4.*Unverified.*1.*Conflicts.*2/s);
});
