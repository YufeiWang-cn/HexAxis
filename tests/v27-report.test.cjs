'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const ai = require('../src/ai.js');
const engine = require('../src/engine.js');
const review = require('../src/review.js');
const archive = require('../src/archive.js');
const report = require('../src/report.js');
const { html } = require('../src/export.js');

function game(sequence, size = 5) {
  const moves = sequence.split('.').map(c => rules.parseCoord(c, size));
  return { moves, size, pieRule: false };
}

function analyze(data, search, timeMs = 2000, independentReview = false) {
  const { size, moves } = data;
  const { cells, side } = rules.replay(size, moves.slice(0, -1), false);
  const r = search(cells, size, side, { level: 'hard', timeMs, analysis: true,
    played: moves.at(-1), independentReview });
  assert.ok(engine.validAnalysis(r, cells, side, moves.at(-1)));
  return { ...r, ms: timeMs };
}

function build(data, r) {
  const results = Array(data.moves.length + 1).fill(null).with(-2, r);
  const job = report.build(data, results);
  while (job.advance()) {}
  return job.result();
}
const row = (data, r) => build(data, r).rows.at(-1);

test('show two verified win lengths without claiming the fastest win or grading it', t => {
  let clock = 0;
  t.mock.method(performance, 'now', () => clock += .01);
  const data = game('A2.D4.A5.B2.A1.C1.C5.C3.C4.E5.C2.E2.D5.B5.E4.D1');
  const ledger = engine.createEvidence(review.witness);
  const m = { options: { size: 5, pieRule: false }, moves: data.moves };
  for (const index of [3, 11]) {
    const moves = data.moves.with(-1, index);
    const { cells, side } = rules.replay(5, moves, false);
    const result = ai.chooseMove(cells, 5, side, { analysis: true, level: 'hard', timeMs: 2000 });
    assert.ok(result.solved);
    ledger.collect({ ...m, moves }, 16, result);
    const report = build(data, ledger.known(m, 15)), r = report.rows.at(-1);
    assert.equal(r.best, index);
    assert.deepEqual(r.playedPv, [3, 4, 8, 10, 15, 11, 16]);
    assert.equal(r.fasterDistance, index === 11 ? 5 : undefined);
    if (index === 11) {
      assert.deepEqual(r.pv, [11, 1, 8, 10, 15]);
      assert.match(html({ ...data, lang: 'zh-CN', report }), /已知更快胜线 B3 · 5 手，实战 D1 · 7 手/);
      assert.match(html({ ...data, lang: 'en', report }), /Known faster win B3 · 5 plies, played D1 · 7 plies/);
    }
    assert.equal(r.afterDistance, 6);
    assert.equal(r.lossOfTempo, null);
    assert.equal(r.beforeDistance, null);
    assert.equal(r.grade, null);
    assert.equal(r.reason, 'proven');
  }
});

test('exact child hits retain their source through an archive round trip and independent verification', t => {
  let clock = 0;
  t.mock.method(performance, 'now', () => clock += .01);
  const data = game('B2.D1.D2.B3.E3.D3.A4.B4.D4.C4.E4.C5.A5.B1');
  const search = ai.createSearch();
  const first = analyze(data, search);
  assert.ok(first.nodes > 0 && first.solved);
  assert.equal(row(data, first).directPlayed, true);
  for (const ms of [0, 350]) {
    const r = analyze(data, search, ms);
    assert.equal(r.nodes, 0);
    assert.deepEqual(r.played, { ...first.played, reusedProof: true });
    assert.equal(r.stats.reusedProofs, r.proofs.length);
    assert.ok(r.proofs.length > 5 && r.proofs.every(p => p.reusedProof));
    const a = row(data, r);
    assert.equal(a.directPlayed, false);
    assert.equal(a.moveStatus, 'confirmed');
    assert.equal(a.origins[1], 'proofCached');
    if (!ms) continue;
    const saved = archive.validate(data, structuredClone({ status: 'paused', budgetMs: ms, auto: false,
      checks: null, checked: [], checkPlan: null, results: Array(15).fill(null).with(13, r) }));
    assert.ok(saved);
    assert.equal(row(data, saved.results[13]).directPlayed, false);
  }
  const fresh = analyze(data, search, 2000, true);
  assert.deepEqual(fresh.played, first.played);
  assert.equal(row(data, fresh).directPlayed, true);
});

test('cached exact children stay separate from a freshly ranked root', t => {
  let clock = 0;
  t.mock.method(performance, 'now', () => clock += .01);
  const data = game('B2.D1.D2.B3.E3.D3.A4.B4.D4.C4.E4.C5.A5.B1');
  const search = ai.createSearch();
  const { cells, side } = rules.replay(5, data.moves, false);
  assert.ok(search(cells, 5, side, { analysis: true, level: 'hard', timeMs: 2000 }).solved);
  const r = analyze(data, search);
  assert.ok(r.nodes > 0 && r.solved);
  assert.equal(r.played.reusedProof, true);
  assert.ok(r.proofs.some(p => !p.reusedProof));
  assert.equal(row(data, r).directPlayed, false);
  assert.equal(row(data, r).origins[1], 'proofCached');
});

test('34-cell diagnostics follow the search allowance and never substitute for evidence', t => {
  let clock = 0;
  t.mock.method(performance, 'now', () => clock += .1);
  const data = game('F1.C1.D2.A3.D3.B3.G3.B4.E4.C5.D5.F5.F6.C6.E7.E3', 7);
  const r = analyze(data, ai.chooseMove);
  const check = r.stats.childReview;
  assert.equal(check.remaining, 33);
  assert.equal(check.budgetMs, 180);
  assert.equal(check.limit, 65536);
  const measured = row(data, r);
  assert.deepEqual(measured.childReview, check);
  assert.equal(measured.lostWin, true);
  assert.equal(measured.directPlayed, true);
  assert.equal(measured.best, 38);
  for (const edit of [{ phase: 'extra' }, { stop: 'limit' }, { remaining: 32 }, { limit: 32767 },
    { budgetMs: 181 }, { limit: 8192 }, { limit: 65664 }]) {
    const altered = row(data, { ...r, stats: { ...r.stats, childReview: { ...check, ...edit } } });
    assert.equal(altered.childReview, null);
    assert.equal(altered.directPlayed, true);
  }
});
