'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const { chooseMove, shouldSwap } = require('../src/ai.js');
const sizes = [5, 7, 9, 11, 13];

test('opening policy and eligibility to swap', () => {
  for (const size of sizes) {
    const cells = new Uint8Array(size * size);
    const center = (cells.length - 1) / 2;
    assert.equal(shouldSwap(cells, size), false);
    assert.equal(chooseMove(cells, size, 1).index, center);
    const offer = chooseMove(cells, size, 1, { pieRule: true }).index;
    assert.ok(offer >= 0 && offer < cells.length && offer !== center);
    cells[center] = 1;
    assert.equal(shouldSwap(cells, size), true);
    cells[0] = 2;
    assert.equal(shouldSwap(cells, size), false);
    cells[center] = 0;
    assert.equal(shouldSwap(cells, size), false);
    cells[0] = 1;
    assert.equal(shouldSwap(cells, size), false);
  }
});

test('all levels finish a chain or block the single winning move in either direction', () => {
  for (const size of sizes) {
    for (const side of [1, 2]) {
      const cells = new Uint8Array(size * size);
      const mid = Math.floor(size / 2), gap = mid * size + mid;
      for (let i = 0; i < size; i++) {
        if (i !== mid) cells[side === 1 ? i * size + mid : mid * size + i] = side;
      }
      const original = cells.slice();
      for (const level of ['easy', 'normal', 'hard']) {
        const options = { level, timeMs: 0 };
        assert.equal(chooseMove(cells, size, side, options).index, gap);
        assert.equal(chooseMove(cells, size, rules.other(side), options).index, gap);
      }
      assert.deepEqual(cells, original);
      cells[gap] = side;
      for (const turn of [1, 2]) assert.equal(chooseMove(cells, size, turn).index, -1);
    }
  }
});

test('recognizes angled connections and a forced reply on the goal edge', () => {
  const cells = new Uint8Array(25);
  for (const i of [8, 12, 16, 20]) cells[i] = 1;
  cells[4] = 2;
  for (const turn of [1, 2]) assert.equal(chooseMove(cells, 5, turn, { timeMs: 0 }).index, 3);
});

test('finds a fork through the two interchangeable cells of a bridge', () => {
  const cells = new Uint8Array(25);
  for (const i of [2, 7, 16]) cells[i] = 1;
  for (const i of [0, 5, 20]) cells[i] = 2;
  const result = chooseMove(cells, 5, 1, { level: 'normal', timeMs: 0 });
  assert.ok(result.score > 0);
  cells[result.index] = 1;
  let wins = 0;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i]) continue;
    cells[i] = 1;
    if (rules.winningPath(cells, 5, 1).length) wins++;
    cells[i] = 0;
  }
  assert.ok(wins >= 2);
});

test('returns a legal fallback on deadline without changing the board', () => {
  for (const size of sizes) {
    const cells = new Uint8Array(size * size);
    cells[(cells.length - 1) / 2] = 1;
    const original = cells.slice();
    for (const timeMs of [0, 4]) {
      const answer = chooseMove(cells, size, 2, { level: 'hard', timeMs });
      assert.equal(cells[answer.index], 0);
      assert.ok(answer.nodes > 0 && answer.depth >= 0 && Number.isFinite(answer.score));
      assert.deepEqual(cells, original);
    }
  }
});

// Independent endgame oracle. No connection heuristics or move ordering.
function canWin(cells, turn, known = new Map()) {
  const key = cells.join('');
  if (known.has(key)) return known.get(key);
  if (rules.winningPath(cells, 5, rules.other(turn)).length) return false;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i]) continue;
    cells[i] = turn;
    const wins = !canWin(cells, rules.other(turn), known);
    cells[i] = 0;
    if (wins) {
      known.set(key, true);
      return true;
    }
  }
  known.set(key, false);
  return false;
}

test('multi-ply wins and losses agree with independent search', () => {
  const examples = [
    ['1020201010121012001210202', 2],
    ['1012102110120010200202120', 2],
    ['1210021210022210101200201', 1]
  ];
  for (const [position, side] of examples) {
    const cells = Uint8Array.from(position, Number);
    const known = new Map();
    const expected = canWin(cells, side, known);
    const answer = chooseMove(cells, 5, side, { level: 'hard' });
    assert.equal(cells[answer.index], 0);
    assert.equal(answer.score > 0, expected);
    cells[answer.index] = side;
    assert.equal(!canWin(cells, rules.other(side), known), expected);
  }
});

test('agrees with exhaustive play in small endgames', () => {
  let seed = 8723;
  let checked = 0;
  for (let sample = 0; sample < 100 && checked < 12; sample++) {
    const order = Array.from({ length: 25 }, (_, i) => i);
    for (let i = 24; i > 0; i--) {
      seed = Math.imul(seed, 1664525) + 1013904223 >>> 0;
      const j = seed % (i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    const cells = new Uint8Array(25);
    for (let i = 0; i < 19; i++) cells[order[i]] = i % 2 + 1;
    if (rules.winningPath(cells, 5, 1).length || rules.winningPath(cells, 5, 2).length) continue;
    const expected = canWin(cells, 2);
    const answer = chooseMove(cells, 5, 2, { level: 'hard' });
    assert.equal(cells[answer.index], 0);
    assert.equal(answer.score > 0, expected);
    cells[answer.index] = 2;
    assert.equal(!canWin(cells, 1), expected);
    checked++;
  }
  assert.equal(checked, 12);
});
