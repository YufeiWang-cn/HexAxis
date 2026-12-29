'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { createChildProbe } = require('../src/search.js');
const { winningPath } = require('../src/rules.js');
const { baseline, extension } = require('./corpus25.cjs');
const { clocks } = require('./strength25.cjs');
const { pressure } = require('./strength24.cjs');

test('unresolved 31- and 32-cell positions respect shared work limits without assuming a winner', () => {
  const unresolved = [31, 32].flatMap(extension).filter(p => p.wins === null);
  const measured = pressure(ai, unresolved);
  assert.equal(measured.positions, 69);
  assert.ok(measured.bitNodes > 0 && measured.bitNodes <= measured.positions * measured.cap);
});

test('pooled coverage counts every legal placement once and retains unresolved positions', () => {
  const layouts = new Set();
  for (const [group, known, unknown, placements, winning, unique] of [
    [baseline(), 189, 0, 5289, 132, 15],
    [extension(31), 12, 22, 372, 10, 3],
    [extension(32), 17, 47, 544, 8, 1]
  ]) {
    const labeled = group.filter(board => board.wins !== null);
    assert.equal(labeled.length, known);
    assert.equal(group.length - known, unknown);
    assert.equal(labeled.reduce((n, p) => n + p.cells.filter(v => !v).length, 0), placements);
    assert.equal(labeled.filter(p => p.wins.length).length, winning);
    assert.equal(labeled.filter(p => p.wins.length === 1).length, unique);
    for (const { cells, seed } of group) {
      const key = cells.join('');
      assert.ok(!layouts.has(key), 'duplicate position ' + seed);
      layouts.add(key);
    }
  }
});

test('both slow-clock challenges pick and prove a win in play and review at every budget', () => {
  const results = clocks(ai, baseline());
  assert.deepEqual(results.missed, []);
  assert.equal(results.calls, 16);
  assert.equal(results.wins, results.calls);
  assert.equal(results.proven, results.calls);
  assert.equal(results.regressions, 0);
});

test('31-bit child search preserves the outcome across 544 moves and their rotations', () => {
  const labels = extension(32).filter(board => board.wins !== null);
  const limit = 8192;
  let solved = 0, attempts = 0;
  for (const { cells, side, wins, seed } of labels) {
    for (const move of cells.keys()) {
      if (cells[move]) continue;
      const after = cells.slice();
      after[move] = side;
      const winner = wins.includes(move) ? side : 3 - side;
      const label = seed + '/' + move;
      for (const rotated of [false, true]) {
        const board = rotated ? after.slice().reverse() : after.slice();
        const original = board.slice();
        let visits = 0;
        const proof = createChildProbe(board, 3 - side)(n => (visits = n) < limit);
        attempts++;
        assert.deepEqual(board, original, label);
        assert.ok(visits > 0 && visits <= limit, label);
        if (!proof) continue;
        solved++;
        assert.equal(proof.winner, winner, label);
        assert.ok(proof.pv.length, label);
        for (const [k, i] of proof.pv.entries()) {
          const player = k % 2 ? side : 3 - side;
          assert.equal(board[i], 0, label);
          board[i] = player;
          const terminal = !!winningPath(board, 7, player).length;
          assert.equal(terminal, k === proof.pv.length - 1, label);
          if (terminal) assert.equal(player, winner, label);
        }
      }
    }
  }
  assert.equal(attempts, 1088);
  assert.ok(solved >= 1042, 'missing bounded child proofs');
});
