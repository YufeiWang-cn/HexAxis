'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseMove } = require('../src/ai.js');
const { proveFrontier } = require('../src/search.js');
const { replay, winningPath } = require('../src/rules.js');

function checkWin(cells, side, choice) {
  const copy = cells.slice();
  assert.equal(choice.pv[0], choice.index);
  for (const [k, move] of choice.pv.entries()) {
    assert.equal(copy[move], 0);
    copy[move] = side;
    assert.equal(!!winningPath(copy, 5, side).length, k + 1 === choice.pv.length);
    side = 3 - side;
  }
  assert.equal(3 - side, choice.proven);
}

test('frontier tracing cannot lose the winner at a clock or slice boundary', () => {
  for (const [raw, side, move, cutoff] of [
    ['0000010000002210010200001', 2, 7, 256],
    ['1000000202010000000100002', 1, 12, 1792]
  ]) {
    const cells = Uint8Array.from(raw, Number), emitted = [];
    const result = proveFrontier(cells, side, -1, n => n < cutoff, p => emitted.push(p));
    assert.equal(result.move, move);
    assert.equal(result.winner, side);
    assert.deepEqual(emitted.find(p => p.index === move)?.pv, result.pv);
    checkWin(cells, side, { index: move, pv: result.pv, proven: side });
  }
});

test('a later interrupted iteration retains the completed winning child in play and review', t => {
  // The ninth read exhausts the frontier slice. The remaining ticks
  // interrupt normal PVS after proving C2 but before finishing depth 3.
  let tick;
  t.mock.method(performance, 'now', () => ++tick + (tick >= 9 ? 840 : 0));
  const moves = [0, 2, 9, 4, 13];
  const { cells, side } = replay(5, moves, false);
  for (const analysis of [false, true]) {
    tick = 0;
    const result = chooseMove(cells, 5, side,
      { level: 'hard', timeMs: 1260, analysis, played: 7 });
    assert.equal(result.stats.recovered, true);
    assert.ok(result.stats.bitNodes < 256);
    assert.equal(result.index, 7);
    assert.equal(result.proven, side);
    assert.equal(result.solved, undefined);
    assert.equal(result.candidates[0].index, 7);
    assert.equal(result.candidates[0].score, result.score);
    if (analysis) {
      assert.equal(result.iterations.at(-1).index, 3); // Preserve depth 2 history.
      assert.equal(result.played.proven, side);
      checkWin(cells, side, result.played);
    }
    assert.deepEqual(cells, replay(5, moves, false).cells);
  }
});

test('interrupting the first iteration on a wide board keeps a proved root move', t => {
  const moves = [43, 10, 5, 13, 16, 41, 2, 35, 46, 39, 20, 24, 34, 4, 45, 22, 36, 17, 38, 6, 26];
  const { cells, side } = replay(7, moves, false);
  let tick = 0;
  t.mock.method(performance, 'now', () => ++tick);
  const play = chooseMove(cells, 7, side, { level: 'hard', timeMs: 80 });
  const scan = chooseMove(cells, 7, side, { level: 'hard', timeMs: 120, analysis: true, played: 19 });
  for (const r of [play, scan]) {
    assert.equal(r.stats.bitNodes, 0);
    assert.equal(r.stats.recovered, true);
    assert.equal(r.depth, 0);
    assert.equal(r.index, 19);
    assert.equal(r.proven, side);
  }
  assert.deepEqual(scan.iterations, []);
  assert.equal(replay(7, moves.concat(scan.played.pv), false).winner, side);
});

test('a completed exact child proves a win without certifying the unfinished root distance', t => {
  const cells = Uint8Array.from('2112012111120020021002021', Number);
  let tick = 0;
  t.mock.method(performance, 'now', () => ++tick);
  const answer = chooseMove(cells, 5, 2, { level: 'hard', timeMs: 40, analysis: true });
  assert.equal(answer.stats.recovered, true);
  assert.equal(answer.index, 13);
  assert.equal(answer.proven, 2);
  assert.equal(answer.proofType, 'search');
  assert.equal(answer.solved, undefined);
  checkWin(cells, 2, answer);
});

test('twenty-empty analysis proves the winning move and refutes the recorded error', t => {
  t.mock.method(performance, 'now', () => 0);
  for (const [moves, played] of [
    [[24, 2, 12, 18, 19], 14],
    [[24, 19, 15, 2, 22], 13],
    [[0, 2, 9, 4, 13], 3]
  ]) {
    const { cells, side } = replay(5, moves, false);
    const before = cells.slice();
    const answer = chooseMove(cells, 5, side, { level: 'hard', timeMs: 350, analysis: true, played });
    assert.ok(answer.stats.bitNodes > 0 && answer.stats.bitNodes < 100000);
    assert.ok(answer.stats.provedMoves >= 2);
    assert.equal(answer.proven, side);
    assert.equal(answer.solved, undefined);
    if (played === 14) assert.ok([8, 21].includes(answer.index));
    assert.equal(answer.played.index, played);
    assert.equal(answer.played.proven, 3 - side);
    checkWin(cells, side, answer);
    checkWin(cells, side, answer.played);
    assert.deepEqual(cells, before);
  }
});

test('preferred root ordering cannot turn a refuted subset into a proven loss', () => {
  const { cells, side } = replay(5, [24, 2, 12, 18, 19], false);
  const seen = [];
  const partial = proveFrontier(cells, side, 14, () => !seen.length, p => seen.push(p), [14]);
  assert.equal(partial, null);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].index, 14);
  assert.equal(seen[0].proven, 3 - side);
  const complete = proveFrontier(cells, side, 14, n => n < 100000, null, [14]);
  assert.equal(complete.winner, side);
  assert.ok([8, 21].includes(complete.move));
});

test('hard play rechecks the leading pair after a 9x9 midgame reversal', t => {
  const moves = [56, 54, 8, 32, 18, 72, 70, 37, 48, 75, 55, 74, 7, 58, 61,
    5, 28, 44, 53, 76, 11, 20, 57, 3, 59, 69, 43, 26, 52];
  const { cells, side } = replay(9, moves, false);
  let tick = 0;
  t.mock.method(performance, 'now', () => tick += .45);
  const result = chooseMove(cells, 9, side, { level: 'hard' });
  assert.ok(result.stats.switches >= 2);
  assert.ok(result.stats.pairChecks >= 2);
  assert.ok(Number.isFinite(result.stats.verifiedGap) && result.stats.verifiedGap >= 0);
  assert.equal(result.budgetReason, 'unstable');
  assert.equal(result.budgetMs, 1550);
  assert.ok(tick <= 1551);
  assert.equal(cells[result.index], 0);
});
