'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const ai = require('../src/ai.js');
const report = require('../src/report.js');
const { html } = require('../src/export.js');
const { solve } = require('./strength21-oracle.cjs');
const { search } = require('./strength23.cjs');
const corpus = require('./corpus29.cjs').corpus();
const previous = require('./corpus28.cjs').corpus();
const older = require('./corpus27.cjs').corpus();
const boards = [...Object.values(corpus), ...Object.values(previous), older.holdout34].flat();
function request(seed, played) {
  const p = boards.find(x => x.seed === seed);
  assert.deepEqual(solve(p, 25000), p.wins);
  assert.equal(p.cells[played], 0);
  return { ...p, played };
}
function inspect(p, r) {
  const lists = [1, 2].map(n => Array.from(p.cells.keys()).filter(i => p.cells[i] === n));
  const k = p.cells.length - p.empty;
  const moves = Array.from({ length: k }, (_, i) => lists[i % 2][i >> 1]).concat(p.played);
  const data = { size: p.size, moves, pieRule: false };
  const batch = Array(moves.length + 1).fill(null).with(k, { ...r, ms: r.budgetMs });
  const job = report.build(data, batch);
  while (job.advance()) {}
  const result = job.result();
  return { row: result.rows[k], output: lang => html({ ...data, report: result, lang, deep: true }) };
}

test('36 vacancies: only B5 wins, C1 is a verified loss in both languages', () => {
  const p = request(8960824, 2);
  assert.deepEqual(p.wins, [29]);
  const r = search(ai, p, true, {});
  const c = r.stats.childReview;
  assert.deepEqual([r.index, r.proven, r.played.proven, c.remaining, c.index], [29, 2, 1, 35, 2]);
  const { row, output } = inspect(p, r);
  assert.deepEqual(row.childReview, c);
  assert.ok(row.lostWin && row.directPlayed && row.bothKnown);
  assert.match(output('en'), /Played move check C1.*36 → 35 open cells.*Red wins/);
  assert.match(output('zh'), /实战着补查 C1.*36 → 35 空格.*红方必胜/);
  for (const opts of [{ cap: 0 }, { cap: 127 }, { timeMs: 0 }]) {
    assert.equal(search(ai, p, true, opts).stats.childReview, undefined);
  }
  assert.equal(search(ai, p, false, {}).stats.childReview, undefined);
  for (const cap of [128, 8192, 65536]) {
    const s = search(ai, p, true, { cap });
    const trace = s.stats.childReview;
    assert.ok(trace && trace.bitNodes <= trace.limit && trace.limit <= cap);
    assert.ok(trace.nodes <= s.nodes && trace.budgetMs <= (cap <= 8192 ? 50 : 90));
  }
});

test('the 34-cell budget grows by small blocks without a cliff at 100 ms', () => {
  const p = request(5440707, 20);
  for (const timeMs of [551, 552, 800]) {
    const r = search(ai, p, true, { timeMs });
    assert.equal(r.played.proven, p.side);
    assert.equal(r.stats.childReview.replies.limit, ai.replyLimit(r.stats.childReview.budgetMs, 33, 65536));
  }
  for (let ms = 1; ms <= 180; ms++) {
    const delta = ai.replyLimit(ms, 33, Infinity) - ai.replyLimit(ms - 1, 33, Infinity);
    assert.ok(delta >= 0 && delta <= 256 && delta % 128 === 0);
    assert.equal(ai.replyLimit(ms, 33, 128), 128);
  }
});

test('nested checks prove D1 without trading away earlier virtual refutations', () => {
  for (const [seed, played] of [[5451341, 3], [5451132, 51], [9450913, 50], [9450913, 58]]) {
    const p = request(seed, played);
    const r = search(ai, p, true, {});
    assert.equal(r.played.proven, p.wins.includes(played) ? p.side : 3 - p.side);
    const c = r.stats.childReview;
    assert.deepEqual(inspect(p, r).row.childReview, c);
    if (seed === 5451341) {
      assert.equal(c.replies.required, 5);
      assert.equal(c.replies.solved, 5);
      assert.ok(c.replies.probes > 0 && c.bitNodes > 0 && c.bitNodes <= c.replies.limit);
      assert.equal(c.bitNodes, r.stats.bitNodes);
    }
  }
});

test('one final defense closes the previous 0/6 winning-move coverage gap', () => {
  const p = request(9450908, 15);
  assert.deepEqual(p.wins, [15, 17, 21, 23, 29, 35]);
  const r = search(ai, p, true, {});
  assert.equal(r.proven, p.side);
  assert.equal(r.played.proven, p.side);
  const trace = r.stats.childReview;
  assert.equal(trace.replies.required, 5);
  assert.equal(trace.replies.solved, 5);
  assert.ok(trace.replies.entries.every(entry => entry.winner === p.side));
  assert.deepEqual(inspect(p, r).row.childReview, trace);
});

test('unstarted checks do not count as examined and never produce 0/0 in reports', () => {
  for (const [seed, played, step, required] of [[5451322, 15, .4, 6], [8451311, 62, 1, 1]]) {
    const p = request(seed, played);
    const r = search(ai, p, true, { step });
    const c = r.stats.childReview, replies = c.replies;
    assert.deepEqual([replies.required, replies.checked, replies.solved, replies.probes], [required, 0, 0, 0]);
    assert.ok(replies.entries.every(entry => entry.method === 'skipped'));
    const { row, output } = inspect(p, r);
    assert.deepEqual(row.childReview, c);
    assert.match(output('en'), new RegExp('Unchecked ' + required));
    assert.doesNotMatch(output('en'), /Replies proven 0\//);
    assert.match(output('zh'), /未检查/);
  }
});

test('fabricated or inconsistent reply counters never reach a report', () => {
  const p = request(6450800, 15);
  for (const n of [0, 9]) {
    const r = search(ai, p, true, {});
    r.stats.childReview.replies = { required: n, checked: n, solved: n, probes: 0 };
    const { row } = inspect(p, r);
    assert.equal(row.childReview, null);
    assert.ok(row.directPlayed);
  }
  const q = request(7341333, 13);
  const r = search(ai, q, true, { cap: 128 });
  const a = r.stats.childReview.replies;
  assert.ok(!r.played.proven && a.solved < a.required);
  for (const change of [
    x => { x.solved = x.required; },
    x => { x.entries[1].index = x.entries[0].index; },
    x => { x.entries[0].index = q.played; },
    x => { x.limit += 128; },
    x => { x.entries.forEach(e => { e.winner = q.side; e.method = 'known'; });
      x.solved = x.checked = x.required; x.probes = 0; }
  ]) {
    const bad = structuredClone(r);
    change(bad.stats.childReview.replies);
    assert.equal(inspect(q, bad).row.childReview, null);
  }
});
