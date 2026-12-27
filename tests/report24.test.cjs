'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const { build } = require('../src/report.js');
const { html } = require('../src/export.js');
const { createEvidence, promote } = require('../src/engine.js');
const { timeline, witness } = require('../src/review.js');

const moves = 'C1.A1.A2.E1.B2.G2.E2.B3.F2.E3.A3.F3.D3.A5.A7.C6.C7.D7'.split('.').map(c => rules.parseCoord(c, 7));
const data = { size: 7, moves, pieRule: false };
function report(r, game = data) {
  const job = build(game, [...Array(moves.length), r]);
  while (job.advance()) {}
  return job.result();
}
function estimate(...indices) {
  const candidates = indices.map((index, i) => ({ index, score: -25 - i, pv: [index] }));
  return { ...candidates[0], candidates, depth: 2, budgetMs: 800, nodes: 100, ms: 14 };
}

test('a child-derived winning root remains inspectable in the final position, rows and both exports', () => {
  const book = createEvidence(witness);
  const child = { ...estimate(29), score: -750000, pv: [29, 32], proofType: 'search', proven: 1 };
  child.candidates = [{ index: 29, score: child.score, pv: child.pv, proven: 1, proofType: 'search' }];
  const prefix = { ...data, cursor: moves.length, options: data, state: rules.replay(7, moves, false) };
  const branch = { ...prefix, moves: moves.concat(24), cursor: 19 };
  book.remember(branch, child);
  book.observe(branch, timeline()(7, branch.moves, 19, child));
  const result = book.resolve(prefix, 18, promote(estimate(23, 24), book.known(prefix, 18)));
  const before = structuredClone(result);
  const summary = report(result);
  const tail = summary.tail;
  assert.equal(tail.rawBest, 23);
  assert.equal(tail.best, 24);
  assert.equal(tail.winner, 1);
  assert.equal(tail.proofs.length, 1);
  assert.equal(tail.origins[24], 'proofChild');
  assert.equal(tail.proofs[0].childType, 'search');
  assert.equal(tail.added, 1);
  assert.equal(tail.proofs[0].childSource, undefined);
  const en = html({ ...data, report: summary, deep: true, lang: 'en' });
  assert.match(en, /D4 · Red wins with best play.*From child · Child reply B5/s);
  const zh = html({ ...data, report: summary, deep: true, lang: 'zh-CN' });
  assert.match(zh, /D4 · 红方必胜.*子局回推 · 子局应手 B5/s);
  const actual = report(result, { ...data, moves: moves.concat(1) }).rows.at(-1);
  assert.deepEqual(actual.proofs, tail.proofs);
  assert.deepEqual(result, before);
});

test('one move retains its continuation and virtual example, with separate cache attribution', () => {
  const line = { index: 24, score: 750000, pv: [24, 29, 32], proven: 1, proofType: 'search',
    virtualWitness: { pv: [24, 16], carrier: [16, 20], pairs: [] }, reusedProof: true };
  const original = { ...estimate(23, 24), candidates: [line], ...line, proofs: [line] };
  const summary = report(original);
  const { proofs, origins, added } = summary.tail;
  assert.equal(proofs.length, 1);
  assert.equal(origins[24], 'proofCached');
  assert.equal(added, 0);
  assert.notEqual(proofs[0].virtualWitness, line.virtualWitness);
  assert.deepEqual(proofs[0].virtualWitness.pv, [24, 16]);
  const en = html({ ...data, report: summary, deep: true, lang: 'en' });
  assert.match(en, /Cached proof.*D4 → B5 → E5.*Virtual connection.*D4 → C3/s);
  const zh = html({ ...data, report: summary, deep: true, lang: 'zh-CN' });
  assert.match(zh, /复用证明.*D4 → B5 → E5.*虚连接.*D4 → C3/s);
});

test('proofs present only in played or candidates are counted once and conflicts stay hidden', () => {
  const r = estimate(23, 24);
  const c = { index: 24, pv: [24], proven: 1, proofType: 'search', score: 750000 };
  r.candidates[1] = r.played = c;
  const row = report(r, { ...data, moves: moves.concat(24) }).rows.at(-1);
  assert.equal(row.proofs.length, 1);
  assert.equal(row.origins[24], 'proofDirect');
  assert.equal(row.added, 0);
  assert.deepEqual(report({ ...r, conflict: true }).tail.proofs, []);
});

test('withdrawing a nested proof also restores the original pick and clears the refuted list', () => {
  const game = { size: 5, moves: [0, 1, 2, 3], pieRule: false };
  const m = { options: game, moves: game.moves, cursor: 2 };
  const book = createEvidence(witness);
  const source = { index: 4, proven: 2, proofType: 'search', pv: [4], score: -750000 };
  book.observe(m, timeline()(5, game.moves, 4, source));
  for (const raw of [estimate(2, 4), estimate(2)]) {
    const adjusted = book.resolve(m, 2, raw);
    const previous = structuredClone(adjusted);
    assert.notEqual(adjusted.index, 2);
    const job = build(game, [null, null, adjusted, estimate(3), { conflict: true }]);
    while (job.advance()) {}
    const row = job.result().rows[2];
    assert.deepEqual([row.rawBest, row.best, row.afterWinner, row.grade, row.fallback], [2, 2, null, null, false]);
    assert.deepEqual(row.pv, [2]);
    assert.deepEqual(row.refuted, []);
    assert.deepEqual(row.proofs, []);
    assert.deepEqual(adjusted, previous);
  }
});

test('a later virtual witness on the same principal line is additional evidence', () => {
  const game = { size: 5, moves: [0, 1, 2], pieRule: false };
  const proof = { index: 2, proven: 2, proofType: 'search', pv: [2, 3], score: -750000 };
  const raw = { ...estimate(5), played: proof, proofs: [proof] };
  const extra = { ...proof, virtualWitness: { pv: [2, 4], carrier: [4], pairs: [] } };
  const updated = promote(raw, { ...estimate(5), played: extra, proofs: [extra] });
  const job = build(game, [null, null, updated, estimate(3)]);
  while (job.advance()) {}
  const row = job.result().rows[2];
  assert.equal(row.origins[2], 'proofExtra');
  assert.equal(row.added, 1);
  assert.deepEqual(row.proofs[0].virtualWitness, extra.virtualWitness);
  assert.equal(raw.played.virtualWitness, undefined);
});
