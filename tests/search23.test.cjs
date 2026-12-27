'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseMove, createSearch } = require('../src/ai.js');
const { validAnalysis } = require('../src/engine.js');
const { proveFrontier } = require('../src/search.js');
const { winningPath } = require('../src/rules.js');
const { geometry } = require('./corpus.cjs');
const seven = geometry(7);

function clock(t) {
  const descriptor = Object.getOwnPropertyDescriptor(performance, 'now');
  const simulated = { time: 0, step: .1 };
  Object.defineProperty(performance, 'now', {
    configurable: true, value: () => simulated.time += simulated.step
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(performance, 'now', descriptor);
    else delete performance.now;
  });
  return simulated;
}

test('recovery uses a complete mandatory defense set but never a partial refutation', t => {
  const timer = clock(t);
  for (const [seed, free, played, step, cap, defenses] of [
    [608, 25, 22, 3, undefined, [27, 33, 34]],
    [713, 27, 23, .1, 4096, [19]]
  ]) {
    const { cells, side } = seven.sample(seed, free);
    timer.step = step;
    const run = frontierNodeLimit => chooseMove(cells, 7, side,
      { level: 'hard', timeMs: 350, analysis: true, played, frontierNodeLimit });
    const full = run(cap);
    assert.ok(validAnalysis(full, cells, side, played));
    assert.deepEqual(full.mustPlay, defenses);
    assert.ok(defenses.every(i => full.proofs.some(p => p.index === i && p.proven === 3 - side)));
    assert.equal(full.proven, 3 - side);
    assert.equal(full.proofType, 'search');
    assert.equal(full.solved, undefined);
    // At the original clock PVS alone can still finish the proof. Leave
    // exactly one compulsory move unresolved to test the negative branch.
    timer.step = 4;
    const partial = run(0);
    assert.ok(validAnalysis(partial, cells, side, played));
    assert.deepEqual(partial.mustPlay, defenses);
    assert.equal(defenses.filter(i => !partial.proofs.some(p => p.index === i)).length, 1);
    assert.equal(partial.proven, undefined);
  }
});

// All winning root placements, independently enumerated with strength21-oracle.cjs.
const challenges = [
  [82152, [19]],
  [82255, [23]],
  [82336, [3, 8, 16, 18, 24, 29], 36],
  [82457, [7, 8, 9, 14, 15, 16, 21, 23, 24, 25, 29, 36, 37, 42, 43], 47]
];

test('27–29 cell continuations preserve winning and losing lines in all orientations', () => {
  // Each pair is a known winning choice and a known refutation from the
  // independent holdout. Exercise the high tag bits and traced memo moves.
  for (const [seed, free, win, loss] of [[258032, 28, 10, 0], [259017, 29, 8, 0], [260006, 30, 2, 0]]) {
    const { cells, side } = seven.sample(seed, free);
    for (const choice of [win, loss]) {
      const after = cells.slice();
      after[choice] = side;
      const probe = (board, player) =>
        proveFrontier(board, player, -1, visits => visits < 4096, null, null, true);
      const reference = probe(after, 3 - side);
      assert.equal(reference.winner, choice === win ? side : 3 - side);
      for (const swap of [false, true]) for (const rotate of [false, true]) {
        const map = i => {
          const j = swap ? i % 7 * 7 + Math.floor(i / 7) : i;
          return rotate ? 48 - j : j;
        };
        const color = c => swap && c ? 3 - c : c;
        const board = after.slice();
        after.forEach((v, i) => { board[map(i)] = color(v); });
        const answer = probe(board, color(3 - side));
        assert.equal(answer.winner, color(reference.winner));
        assert.deepEqual(answer.pv, reference.pv.map(map));
        for (const [j, move] of answer.pv.entries()) {
          const player = color(j % 2 ? side : 3 - side);
          assert.equal(board[move], 0);
          board[move] = player;
          assert.equal(!!winningPath(board, 7, player).length, j === answer.pv.length - 1);
        }
      }
    }
  }
});

test('28 vacancies keep disputed moves and settle the recorded refutation across budgets', t => {
  const timer = clock(t);
  for (const [seed, wins, played] of challenges) {
    const { cells, side } = seven.sample(seed, 28);
    const before = cells.slice(), search = createSearch();
    for (const timeMs of [350, 800, 2000]) for (const analysis of [false, true]) {
      timer.time = 0;
      const r = search(cells, 7, side, { level: 'hard', analysis, timeMs, played });
      assert.ok(timer.time <= timeMs + .31);
      assert.ok(wins.includes(r.index), 'seed ' + seed + ', move ' + r.index);
      assert.equal(r.proven, side);
      assert.equal(r.solved, undefined);
      assert.deepEqual(cells, before);
      if (!analysis) continue;
      assert.ok(validAnalysis(r, cells, side, played));
      if (played !== undefined) assert.equal(r.played.proven, 3 - side);
      for (const proof of r.proofs) {
        assert.equal(proof.proven, wins.includes(proof.index) ? side : 3 - side);
        if (proof.proofType !== 'search') continue;
        const after = before.slice();
        for (const [j, move] of proof.pv.entries()) {
          const player = j % 2 ? 3 - side : side;
          assert.equal(after[move], 0);
          after[move] = player;
          if (j === proof.pv.length - 1) assert.equal(player, proof.proven);
          assert.equal(!!winningPath(after, 7, player).length, j === proof.pv.length - 1);
        }
      }
    }
  }
});
