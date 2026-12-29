'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { search } = require('./strength23.cjs');
const { baseline, extension } = require('./corpus25.cjs');
const { retried, boundary, holdout } = require('./corpus26.cjs');

test('disjoint v2.6 groups retain all 76 unresolved cases and count each labelled board once', () => {
  const prior = [...baseline(), ...[31, 32].flatMap(extension).filter(p => p.wins !== null)];
  const seen = new Set(prior.map(p => p.cells.join('')));
  assert.equal(seen.size, 218);
  for (const [group, known, unknown, wins, unique] of [
    [retried(), 7, 40, 4, 1], [holdout(), 53, 11, 39, 4], [boundary(), 71, 25, 50, 7]
  ]) {
    const solved = group.filter(p => p.wins !== null);
    assert.equal(solved.length, known);
    assert.equal(group.length - known, unknown);
    assert.equal(solved.filter(p => p.wins.length > 0).length, wins);
    assert.equal(solved.filter(p => p.wins.length === 1).length, unique);
    for (const p of group) {
      assert.equal(p.cells.filter(x => !x).length, p.empty);
      assert.equal(p.cells[p.played], 0);
      assert.ok(!seen.has(p.cells.join('')), 'duplicate ' + p.seed);
      seen.add(p.cells.join(''));
    }
  }
});

test('rotated 33-cell requests share their caller’s cap and never change the reference winner', () => {
  let checked = 0, tried = 0, proved = 0;
  for (const board of boundary()) {
    if (!board.wins) continue;
    const last = board.cells.length - 1;
    const cells = board.cells.slice().reverse();
    const p = { ...board, cells, wins: board.wins.map(i => last - i), played: last - board.played };
    for (const cap of [0, 2048]) {
      const r = search(ai, p, true, { cap, timeMs: 350 });
      const child = r.stats.childReview;
      checked++;
      if (cap === 0) assert.equal(child, undefined);
      if (!child) continue;
      tried++;
      assert.ok(child.bitNodes <= r.stats.bitNodes && child.bitNodes <= cap);
      assert.equal(child.index, p.played);
      if (!child.proven) continue;
      proved++;
      assert.equal(r.played.proven, child.proven);
      assert.equal(r.played.pv[0], p.played);
    }
  }
  assert.equal(checked, 142);
  assert.ok(tried >= 20 && proved >= 20);
});
