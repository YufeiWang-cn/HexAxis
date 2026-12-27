'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { build } = require('../src/report.js');
const { createEvidence, promote, measurement } = require('../src/evidence.js');
const { witness } = require('../src/review.js');
const { html } = require('../src/export.js');
const rules = require('../src/rules.js');
const moves = 'C2.B4.A5.D5.D4.C1.E2.A1.B1.D3.E3.C5.B3.B2'.split('.').map(c => rules.parseCoord(c, 5));
const options = { size: 5, pieRule: false };
const m = { options, moves, cursor: 13 };

function search(k, step, timeMs) {
  const { cells, side } = rules.replay(5, moves.slice(0, k), false);
  let t = 0;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => t += step });
  try {
    const result = ai.chooseMove(cells, 5, side, { level: 'hard', analysis: true, timeMs, played: moves[k] });
    return { ...result, ms: Math.round(t) };
  } finally { delete performance.now; }
}

function review(parent, child) {
  const job = build({ ...options, moves }, [...Array(13), parent, child]);
  while (job.advance()) {}
  return job.result();
}

test('the measured B2 score survives child proof, report rebuild and both HTML languages', () => {
  const parent = search(13, .6, 800), child = search(14, .001, 2000);
  assert.equal(parent.played.score, 1);
  assert.equal(parent.proofs.length, 1);
  assert.ok(child.solved);
  const book = createEvidence(witness);
  book.collect(m, 14, child);
  const updated = book.resolve(m, 13, parent);
  assert.equal(measurement(updated), parent);
  const report = review(structuredClone(updated), child);
  const row = report.rows.at(-1);
  assert.equal(row.reason, 'lostWin');
  assert.equal(row.rawPlayedScore, 1);
  assert.equal(row.playedScore, null);
  assert.equal(row.added, 1);
  assert.equal(row.origins[15], 'proofDirect');
  assert.equal(row.origins[6], 'proofChild');
  const render = lang => html({ report, ...options, lang, deep: true });
  assert.match(render('zh-CN'), /实战着原始估分 B2 · \+1.*本轮搜索 1 · 补证 1.*B2 · 红方必胜 · 残局精解 · 8 手 · 子局回推/s);
  assert.match(render('en'), /Original move estimate B2 · \+1.*This search 1 · Added 1.*8 plies · From child/s);
  assert.equal(parent.proofs.length, 1);
});

test('a later exact certificate for the same winning move is credited to the merged proof set', () => {
  const quick = search(13, .6, 800), full = search(13, .001, 2000);
  assert.equal(quick.index, full.index);
  assert.equal(quick.proofType, 'virtual');
  assert.equal(full.proofType, 'exact');
  const updated = promote(quick, full);
  const row = review(updated).rows.at(-1);
  assert.equal(row.added, 12);
  assert.equal(row.origins[15], 'proofExtra');
  assert.equal(row.rawPlayedScore, 1);
  assert.equal(row.budgetMs, 800);
  const withheld = review({ ...updated, conflict: true, conflictReason: 'winner' }).rows.at(-1);
  assert.equal(withheld.grade, null);
  assert.deepEqual(withheld.proofs, []);
  assert.equal(withheld.rawPlayedScore, null);
  assert.equal(withheld.added, 0);
});

test('explicit reuse keeps the search origin in the selected measurement and revision log', () => {
  const quick = search(13, .6, 800), full = search(13, .001, 5000);
  const selected = promote(quick, { ...full, reusedPosition: true }, true);
  const report = review(selected);
  const row = report.rows.at(-1);
  assert.equal(row.reusedPosition, true);
  assert.equal(row.added, 0);
  assert.equal(row.history.at(-1).reusedPosition, true);
  assert.match(html({ ...options, report, lang: 'en', deep: true }), /Manual review · Reused position analysis/);
});
