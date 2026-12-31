'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const rules = require('../src/rules.js');
const report = require('../src/report.js');
const { html } = require('../src/export.js');
const { geometry } = require('./corpus.cjs');
const { solve } = require('./strength21-oracle.cjs');
const { search } = require('./strength23.cjs');
const { corpus } = require('./corpus28.cjs');
const { holdout34, audit34 } = require('./corpus27.cjs').corpus();
const { small35, holdout35 } = corpus();

function board(group, seed, played) {
  const p = group.find(x => x.seed === seed);
  assert.deepEqual(solve(p, 25000), p.wins);
  return { ...p, played };
}

function snapshot(p, r) {
  const moves = [];
  const lists = [1, 2].map(n => Array.from(p.cells.keys()).filter(i => p.cells[i] === n));
  for (let i = 0; i < p.cells.length - p.empty; i++) moves.push(lists[i % 2][i >> 1]);
  assert.deepEqual(rules.replay(p.size, moves, false).cells, p.cells);
  const k = moves.length;
  moves.push(p.played);
  const data = { size: p.size, moves, pieRule: false };
  const batch = Array(moves.length + 1).fill(null);
  batch[k] = { ...r, ms: r.budgetMs };
  const job = report.build(data, batch);
  while (job.advance()) {}
  const result = job.result();
  return { row: result.rows[k], output: lang => html({ ...data, report: result, lang, deep: true }) };
}

test('35 cells: Red must play F2, B3 loses and the child check reaches both report formats', () => {
  const p = board(small35, 6450800, 15);
  assert.deepEqual(p.wins, [12]);
  const r = search(ai, p, true, {});
  const c = r.stats.childReview;
  assert.deepEqual([r.index, r.proven, r.played.proven, c.remaining, c.index, c.stop], [12, 1, 2, 34, 15, 'proved']);
  assert.ok(c.nodes <= r.nodes && c.budgetMs <= 90 && c.bitNodes <= c.limit);
  const { row, output } = snapshot(p, r);
  assert.deepEqual(row.childReview, c);
  assert.ok(row.lostWin && row.directPlayed && row.bothKnown);
  assert.match(output('en'), /Played move check B3.*35 → 34 open cells.*Blue wins/);
  assert.match(output('zh'), /实战着补查 B3.*35 → 34 空格.*蓝方必胜/);
  for (const edit of [{ remaining: 33 }, { limit: 32769 }, { replies: { required: 2, checked: 1, solved: 2, probes: 0 } }]) {
    const changed = snapshot(p, { ...r, stats: { ...r.stats, childReview: { ...c, ...edit } } });
    assert.equal(changed.row.childReview, null);
    assert.ok(changed.row.directPlayed);
  }
});

test('35-cell review honors caps, isolates independent rechecks and stops at the 36-cell boundary', () => {
  const p = board(small35, 6450800, 15);
  for (const limits of [{ cap: 0 }, { cap: 127 }, { timeMs: 0 }]) {
    assert.equal(search(ai, p, true, limits).stats.childReview, undefined);
  }
  assert.equal(search(ai, p, false, {}).stats.childReview, undefined);
  const shared = { chooseMove: ai.createSearch() };
  const cold = search(shared, p, true, { cap: 255 });
  assert.equal(cold.stats.childReview.limit, 128);
  const cached = search(shared, p, true, { timeMs: 0 });
  assert.ok(cached.played.reusedProof);
  assert.equal(cached.stats.childReview, undefined);
  const independent = shared.chooseMove(p.cells, p.size, p.side, { level: 'hard', analysis: true,
    played: p.played, independentReview: true, timeMs: 0 });
  assert.equal(independent.stats.reusedProofs, 0);
  assert.ok(!independent.played?.proven);
  const q = geometry(7).sample(6450800, 36);
  assert.ok(q);
  const before = q.cells.slice();
  const next = ai.chooseMove(q.cells, 7, q.side, { level: 'hard', analysis: true, timeMs: 100,
    played: q.cells.indexOf(0) });
  assert.deepEqual(q.cells, before);
  assert.equal(next.stats.childReview, undefined);
  const finished = Uint8Array.from({ length: 49 }, (_, i) => i % 7 === 0 ? 1 : i % 7 === 1 ? 2 : 0);
  const terminal = ai.chooseMove(finished, 7, 2, { level: 'hard', analysis: true, played: 2 });
  assert.equal(terminal.index, -1);
  assert.equal(terminal.stats.childReview, undefined);
});

test('35-cell review protects a close root race and still checks a low-ranked refutation', () => {
  const p = board(holdout35, 8451311, 32);
  const near = search(ai, p, true, {});
  const far = search(ai, { ...p, played: 23 }, true, {});
  assert.equal(near.proven, p.side);
  assert.equal(near.played.proven, p.side);
  assert.equal(far.proven, p.side);
  assert.equal(far.played.proven, 3 - p.side);
  assert.ok(near.stats.childReview.budgetMs < far.stats.childReview.budgetMs);
});

test('a proved 34-cell choice needs every forced defense, partial coverage stays unknown', () => {
  const p = board(holdout34, 7341333, 13);
  const partial = search(ai, p, true, { cap: 128 });
  const a = partial.stats.childReview;
  assert.ok(a.replies.solved < a.replies.required);
  assert.ok(!partial.played?.proven && !a.proven);
  const r = search(ai, p, true, {});
  const b = r.stats.childReview;
  assert.equal(r.played.proven, p.side);
  assert.equal(b.replies.required, 5);
  assert.equal(b.replies.solved, 5);
  assert.ok(b.replies.probes && b.bitNodes > 0 && b.bitNodes <= b.nodes && b.nodes <= r.nodes);
  assert.deepEqual(snapshot(p, r).row.childReview, b);
  for (const edit of [{ solved: 6 }, { required: 4 }, { checked: -1 }, { probes: 6 }]) {
    const bad = { ...b, replies: { ...b.replies, ...edit } };
    const changed = snapshot(p, { ...r, stats: { ...r.stats, childReview: bad } });
    assert.equal(changed.row.childReview, null);
  }
});

test('a single opposing reply proves a move loses but leaves the root unsettled', () => {
  const p = board(audit34, 3140900, 7);
  const r = search(ai, p, true, {});
  assert.equal(r.played.proven, 3 - p.side);
  assert.equal(r.stats.childReview.replies.solved, 1);
  assert.equal(r.proven, undefined);
});
