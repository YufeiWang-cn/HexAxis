'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseMove, createSearch } = require('../src/ai.js');
const { Table, keyOf, WIN } = require('../src/search.js');
const { winningPath, other, replay } = require('../src/rules.js');
const { puzzle } = require('../src/match.js');

// A separate terminal-only minimax reference. No threat shortcuts, distance
// approximations, electrical evaluation or search controller are shared.
function oracle(cells, side, memo = new Map(), ply = 0) {
  const key = cells.join('');
  if (memo.has(key)) return memo.get(key);
  if (winningPath(cells, 5, other(side)).length) return -WIN + ply;
  let best = -Infinity;
  for (let i = 0; i < cells.length; i++) {
    if (cells[i]) continue;
    cells[i] = side;
    const score = -oracle(cells, other(side), memo, ply + 1);
    cells[i] = 0;
    best = Math.max(best, score);
  }
  memo.set(key, best);
  return best;
}

test('generated endgames match exhaustive scores, optimal moves and distances', () => {
  const search = createSearch(128);
  let seed = 134053, checked = 0;
  for (let n = 0; n < 100 && checked < 18; n++) {
    const cells = new Uint8Array(25);
    const order = Array.from(cells.keys());
    for (let i = 24; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = seed % (i + 1);
      [order[i], order[j]] = [order[j], order[i]];
    }
    const occupied = 17 + checked % 4;
    for (let i = 0; i < occupied; i++) cells[order[i]] = i % 2 + 1;
    if ([1, 2].some(s => winningPath(cells, 5, s).length)) continue;
    const side = occupied % 2 + 1;
    const before = cells.slice();
    const result = search(cells, 5, side, { level: 'hard', analysis: true, timeMs: 2000 });
    assert.ok(result.solved);
    assert.deepEqual(cells, before);
    assert.equal(result.score, oracle(cells, side));
    assert.equal(result.index, result.pv[0]);
    assert.equal(result.candidates[0].score, result.score);
    for (const { index, score, pv } of result.candidates) {
      const after = cells.slice();
      assert.equal(index, pv[0]);
      after[index] = side;
      assert.equal(score, -oracle(after, other(side), new Map(), 1));
      assert.equal(pv.length, WIN - Math.abs(score));
      const position = cells.slice();
      for (let k = 0; k < pv.length; k++) {
        const color = k % 2 ? other(side) : side;
        assert.equal(position[pv[k]], 0);
        position[pv[k]] = color;
        assert.equal(!!winningPath(position, 5, color).length, k === pv.length - 1);
      }
    }
    const warm = search(cells, 5, side, { level: 'normal' });
    assert.equal(warm.score, result.score);
    assert.ok(warm.stats.reused > 0);
    checked++;
  }
  assert.equal(checked, 18);
});

test('ordering bonuses cannot change the static analysis of a timed-out root', () => {
  const search = createSearch();
  const cells = new Uint8Array(49);
  cells[24] = 1;
  const options = { level: 'easy', analysis: true, timeMs: 0 };
  const cold = search(cells, 7, 2, options);
  const completed = search(cells, 7, 2, { ...options, timeMs: 1500 });
  assert.equal(completed.depth, 1);
  const warm = search(cells, 7, 2, options);
  assert.ok(warm.stats.reused);
  assert.equal(warm.depth, 0);
  assert.equal(warm.solved, undefined);
  assert.deepEqual(warm.candidates, cold.candidates);
});

test('a solved position retains its exact score and line with no time left', () => {
  const search = createSearch();
  const cells = Uint8Array.from('0211202210012020110202111', Number);
  const solved = search(cells, 5, 2, { level: 'hard', timeMs: 1500 });
  assert.equal(solved.score, WIN - 3);
  assert.deepEqual(solved.pv, [13, 0, 5]);
  for (const analysis of [true, false]) {
    const warm = search(cells, 5, 2, { level: 'normal', analysis, timeMs: 0 });
    assert.ok(warm.solved);
    assert.equal(warm.score, solved.score);
    assert.deepEqual(warm.pv, solved.pv);
    assert.equal(warm.candidates.length, 1);
    assert.ok(warm.stats.reused);
    assert.equal(warm.nodes, 0);
  }
});

test('partial analysis preserves an exact main line until a full shortlist is available', t => {
  const search = createSearch();
  const cells = Uint8Array.from('1012120012122010120020121', Number);
  const options = { level: 'hard', analysis: true, timeMs: 1500 };
  const solved = search(cells, 5, 2, { ...options, analysis: false });
  assert.ok(solved.solved);
  let tick = 0;
  const clock = t.mock.method(performance, 'now', () => tick++);
  const partial = search(cells, 5, 2, { ...options, timeMs: 2 });
  clock.mock.restore();
  assert.ok(partial.solved);
  assert.equal(partial.score, solved.score);
  assert.deepEqual(partial.pv, solved.pv);
  assert.equal(partial.candidates.length, 1);
  const full = search(cells, 5, 2, options);
  assert.ok(full.candidates.length > 1);
  const expected = structuredClone(full.candidates);
  // The result belongs to its caller, including every variation array.
  full.pv[0] = -1;
  full.candidates[0].pv[0] = -1;
  full.candidates.pop();
  for (const timeMs of [0, 1500]) {
    const cached = search(cells, 5, 2, { ...options, timeMs });
    assert.ok(cached.solved);
    assert.ok(cached.stats.reused);
    assert.equal(cached.nodes, 0);
    assert.deepEqual(cached.pv, expected[0].pv);
    assert.deepEqual(cached.candidates, expected);
  }
  assert.equal(search(cells, 5, 2, { timeMs: 0 }).candidates.length, 1);
});

test('position keys include the player, and table capacity bounds storage', () => {
  const table = new Table(4);
  const position = new Uint8Array(25);
  assert.notEqual(keyOf(position, 1), keyOf(position, 2));
  for (let i = 0; i < 80; i++) {
    table.put(i, { move: i % 25 });
    assert.ok(table.entries.size <= 4);
  }
  assert.equal(table.get(0), undefined);
  table.start();
  assert.ok(table.get(79));
  assert.equal(table.reused, 1);
});

test('PVS, full-window analysis and a warm table find the same forced tactic', () => {
  const { moves, size } = puzzle();
  const { cells, side } = replay(size, moves.slice(0, 11));
  const options = { level: 'hard', timeMs: 3000 };
  const search = createSearch(512);
  const analyzed = search(cells, size, side, { ...options, analysis: true });
  assert.equal(analyzed.index, 40);
  assert.equal(analyzed.stats.network, true);
  assert.equal(analyzed.stats.virtual, true);
  assert.ok(analyzed.stats.scouts > 0);
  assert.ok(analyzed.candidates.length > 1);
  const cold = chooseMove(cells, size, side, options);
  const warm = search(cells, size, side, options);
  assert.equal(warm.index, analyzed.index);
  assert.equal(cold.index, analyzed.index);
  assert.ok(warm.stats.reused > 0);
  assert.ok(warm.stats.entries <= 512);
  assert.ok(Math.min(warm.score, cold.score, analyzed.score) > WIN / 2);
});

test('an interrupted exact search restores the board and returns a legal fallback', t => {
  const cells = Uint8Array.from('1012120012122010120020121', Number);
  const before = cells.slice();
  assert.equal(cells.filter(x => !x).length, 8);
  let tick = 0;
  t.mock.method(performance, 'now', () => tick++);
  const result = chooseMove(cells, 5, 2, { level: 'hard', timeMs: 3, analysis: true });
  assert.equal(result.solved, undefined);
  assert.ok(result.nodes >= 2);
  assert.deepEqual(cells, before);
  assert.equal(cells[result.index], 0);
  assert.equal(result.pv[0], result.index);
});
