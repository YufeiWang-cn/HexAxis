'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { proveFrontier } = require('../src/search.js');
const { winningPath } = require('../src/rules.js');
const { search } = require('./strength23.cjs');
const { holdout } = require('./corpus23.cjs');
const { extended, audit, cacheBoard } = require('./corpus24.cjs');

test('expanded reference labels partition the old exclusions and the unseen 31-vacancy set', () => {
  const all = audit();
  for (const [empty, labeled, unknown, winnable, unique] of [
    [28, 5, 9, 3, 1], [29, 8, 17, 8, 0], [30, 12, 21, 9, 1], [31, 30, 34, 18, 5]
  ]) {
    const old = empty === 31 ? [] : holdout(empty);
    const group = extended(empty);
    const known = group.filter(board => board.wins !== null);
    assert.equal(new Set(old.concat(group).map(p => p.seed)).size, 64);
    assert.equal(group.length - known.length, unknown);
    assert.equal(known.length, labeled);
    assert.equal(known.filter(p => p.wins.length).length, winnable);
    assert.equal(known.filter(p => p.wins.length === 1).length, unique);
    assert.ok(group.every(p => p.played === p.cells.indexOf(0)));
    all.push(...old, ...group);
  }
  assert.equal(new Set(all.map(p => p.cells.join(''))).size, all.length);
});

test('30-cell continuations agree with the reference after rotation and colour transposition', () => {
  const p = extended(31)[0];
  assert.equal(p.seed, 431000);
  assert.ok(!p.wins.includes(p.played));
  for (const index of [p.played, p.wins[0]]) {
    const cells = p.cells.slice();
    cells[index] = p.side;
    const winner = p.wins.includes(index) ? p.side : 3 - p.side;
    let expected;
    for (const swap of [false, true]) for (const turn of [false, true]) {
      const map = i => {
        const j = swap ? i % 7 * 7 + Math.floor(i / 7) : i;
        return turn ? 48 - j : j;
      };
      const colour = side => swap && side ? 3 - side : side;
      const board = cells.slice(), next = colour(3 - p.side);
      cells.forEach((v, i) => { board[map(i)] = colour(v); });
      const before = board.slice();
      const answer = proveFrontier(board, next, -1, visits => visits < 8192, null, null, true);
      assert.deepEqual(board, before);
      assert.equal(answer?.winner, colour(winner));
      expected ??= answer.pv;
      assert.deepEqual(answer.pv, expected.map(map));
      for (const [k, move] of answer.pv.entries()) {
        const side = k % 2 ? 3 - next : next;
        assert.equal(board[move], 0);
        board[move] = side;
        assert.equal(!!winningPath(board, 7, side).length, k === answer.pv.length - 1);
        if (k === answer.pv.length - 1) assert.equal(side, answer.winner);
      }
    }
  }
});

test('reusing a win across analysis requests does not reuse the previous played-move marker', () => {
  const board = cacheBoard();
  const instance = { chooseMove: ai.createSearch() };
  const long = search(instance, board, true, { timeMs: 2000, step: .5 });
  assert.equal(long.played.proven, 3 - board.side);
  const best = { ...board, played: long.index };
  const changed = search(instance, best, true, { timeMs: 0 });
  assert.equal(changed.played.index, long.index);
  assert.equal(changed.played.proven, board.side);
  assert.equal(changed.stats.bitNodes, 0);
  const restored = search(instance, board, true, { timeMs: 0 });
  assert.equal(restored.played.index, board.played);
  assert.equal(restored.played.proven, 3 - board.side);
});
