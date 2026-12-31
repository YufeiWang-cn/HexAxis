'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const { chooseMove, createSearch, shouldSwap, evaluate, scoreMoves, budgetMs, maxBudgetMs } = require('../src/ai.js');
const sizes = [5, 7, 9, 11, 13];

function transpose(cells, size) {
  const result = new Uint8Array(cells.length);
  for (let i = 0; i < cells.length; i++) {
    if (cells[i]) result[i % size * size + Math.floor(i / size)] = rules.other(cells[i]);
  }
  return result;
}

function checkVariation(cells, size, side, result) {
  assert.equal(result.pv[0], result.index);
  const expected = { index: result.index, score: result.score, pv: result.pv };
  if (result.proven) Object.assign(expected, { proven: result.proven, proofType: result.proofType });
  if (result.reusedProof) expected.reusedProof = true;
  assert.deepEqual(result.candidates[0], expected);
  assert.ok(result.candidates.length <= 5);
  const seen = new Set();
  let last = Infinity;
  for (const { index, score, pv } of result.candidates) {
    assert.equal(pv[0], index);
    const position = cells.slice();
    for (const [k, move] of pv.entries()) {
      assert.equal(position[move], 0);
      assert.equal(rules.winningPath(position, size, k % 2 ? side : rules.other(side)).length, 0);
      position[move] = k % 2 ? rules.other(side) : side;
    }
    assert.equal(cells[index], 0);
    assert.ok(!seen.has(index));
    seen.add(index);
    assert.ok(Number.isFinite(score) && score <= last);
    last = score;
  }
  const copy = cells.slice();
  for (const move of result.pv) {
    assert.equal(copy[move], 0);
    assert.equal(rules.winningPath(copy, size, rules.other(side)).length, 0);
    copy[move] = side;
    side = rules.other(side);
  }
}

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

test('pie offers are repeatable in review and swap decisions are invariant under rotation', () => {
  for (const n of sizes) {
    const cells = new Uint8Array(n * n);
    const policy = { pieRule: true, analysis: true, timeMs: 0 };
    const first = chooseMove(cells, n, 1, policy);
    assert.deepEqual(chooseMove(cells, n, 1, policy).candidates, first.candidates);
    assert.equal(first.candidates.length, 5);
    for (let i = 0; i < cells.length; i++) {
      cells[i] = 1;
      assert.equal(shouldSwap(cells, n), shouldSwap(cells.slice().reverse(), n));
      cells[i] = 0;
    }
    cells[n - 1] = 1;
    assert.ok(shouldSwap(cells, n));
  }
});

test('ordering demotes an enclosed interior only if neither side can connect new groups', () => {
  const cells = new Uint8Array(49);
  const rank = () => chooseMove(cells, 7, 1, { level: 'hard', timeMs: 0, analysis: true });
  for (const i of [23, 17, 18]) cells[i] = 1;
  for (const i of [25, 31, 30]) cells[i] = 2;
  const result = rank();
  assert.equal(result.stats.deadCells, 1);
  assert.ok(result.candidates.every(c => c.index !== 24));
  cells[17] = 0;
  assert.equal(rank().stats.deadCells, 0);
  cells[17] = 2;
  assert.equal(rank().stats.deadCells, 0);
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

test('a sole immediate block can inherit a solved reply before the first depth or deadline', () => {
  for (const [position, block, expected] of [
    ['1201212220010101221000021', 10, 999995],
    ['1110002010102210202211022', 15, -999996]
  ]) {
    const cells = Uint8Array.from(position, Number), original = cells.slice();
    const child = cells.slice();
    child[block] = 1;
    const search = createSearch();
    const zero = { level: 'normal', analysis: true, timeMs: 0 };
    const cold = search(cells, 5, 1, zero);
    assert.equal(cold.solved, undefined);
    assert.deepEqual(cold.pv, [block]);
    // Same stones, wrong side. No proof can be transferred from this entry.
    assert.ok(search(child, 5, 1, { timeMs: 1500 }).solved);
    assert.equal(search(cells, 5, 1, zero).solved, undefined);
    const exact = search(child, 5, 2, { timeMs: 1500 });
    assert.ok(exact.solved);
    for (const options of [zero, { level: 'hard' }]) {
      const answer = search(cells, 5, 1, options);
      assert.equal(answer.solved, true);
      assert.equal(answer.index, block);
      assert.equal(answer.score, expected);
      assert.equal(answer.depth, exact.depth + 1);
      assert.deepEqual(answer.pv, [block, ...exact.pv]);
      assert.equal(answer.candidates.length, 1);
      assert.ok(answer.stats.reused);
      assert.equal(answer.nodes, 1);
      assert.equal(answer.reusedProof, true);
      assert.equal(answer.budgetReason, options.timeMs === 0 ? 'fixed' : 'forced');
      checkVariation(cells, 5, 1, answer);
      const final = cells.slice();
      answer.pv.forEach((move, i) => { final[move] = i % 2 + 1; });
      assert.ok(rules.winningPath(final, 5, expected > 0 ? 1 : 2).length);
      answer.pv[1] = -1;
      assert.deepEqual(cells, original);
    }
    assert.deepEqual(search(child, 5, 2, zero).pv, exact.pv);
  }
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

test('proves a double bridge in both orientations without searching children', () => {
  for (const size of sizes) {
    const m = (size - 1) / 2, key = m * size + m;
    const cells = new Uint8Array(size * size);
    for (let r = 0; r <= m - 2; r++) {
      const top = r * size + m + 1;
      cells[top] = cells[cells.length - 1 - top] = 1;
      cells[r * size] = cells[cells.length - 1 - r * size] = 2;
    }
    // Independent proof. Each of four choices joins the two actual
    // chains. The opponent can never claim both cells of either pair.
    for (const a of [key - size, key - size + 1]) {
      for (const b of [key + size - 1, key + size]) {
        const copy = cells.slice();
        copy[a] = copy[key] = copy[b] = 1;
        assert.ok(rules.winningPath(copy, size, 1).length);
      }
    }
    for (const side of [1, 2]) {
      const position = side === 1 ? cells : transpose(cells, size);
      const result = chooseMove(position, size, side, { level: 'hard', timeMs: 0, analysis: true });
      assert.equal(result.nodes, 1);
      assert.equal(result.index, key);
      assert.equal(result.pv.length, 5);
      checkVariation(position, size, side, result);
      const final = position.slice();
      result.pv.forEach((move, i) => { final[move] = i % 2 ? rules.other(side) : side; });
      assert.ok(rules.winningPath(final, size, side).length);
    }
    cells[key - size] = 2;
    const cut = chooseMove(cells, size, 1, { level: 'hard', timeMs: 0 });
    assert.ok(Math.abs(cut.score) < 500000);
  }
});

test('a second winning bridge is certified independently of the principal choice', () => {
  const { cells } = rules.replay(5, [5, 24, 14, 1, 11, 18, 17, 13, 2, 4], false);
  for (const [board, side, first, played] of [[cells, 1, 12, 16], [transpose(cells, 5), 2, 8, 12]]) {
    const result = chooseMove(board, 5, side, { level: 'hard', timeMs: 0, analysis: true, played });
    assert.equal(result.index, first);
    checkVariation(board, 5, side, result);
    assert.deepEqual(result.candidates.map(c => c.index), [first, played]);
    assert.deepEqual(result.played, result.candidates[1]);
    for (const c of result.candidates) {
      assert.equal(c.pv.length, 5);
      assert.equal(c.proven, side);
      assert.equal(c.proofType, 'tactic');
      // Validate either response to either intrusion, not only the PV.
      for (const first of c.pv.slice(1, 3)) for (const last of c.pv.slice(3)) {
        const copy = board.slice();
        copy[c.index] = copy[first] = copy[last] = side;
        assert.ok(rules.winningPath(copy, 5, side).length);
      }
    }
  }
});

test('a missed immediate block outside the candidate list keeps its legal reply', () => {
  const cells = new Uint8Array(49);
  for (const i of [1, 8, 15, 29, 36, 43]) cells[i] = 1;
  const a = chooseMove(cells, 7, 2, { analysis: true, played: 0, timeMs: 0 });
  assert.equal(a.index, 22);
  assert.equal(a.played.proven, 1);
  assert.equal(a.played.proofType, 'tactic');
  assert.deepEqual(a.played.pv, [0, 22]);
});

test('intersects threats to find the only defense before the deadline', () => {
  const cells = new Uint8Array(25);
  for (const i of [1, 6, 20, 21, 17, 22]) cells[i] = 1;
  for (const i of [4, 9, 13, 19, 24, 0]) cells[i] = 2;
  const options = { level: 'hard', timeMs: 0, analysis: true };
  // For every other block, red can play 11 and keep two immediate wins.
  for (let block = 0; block < cells.length; block++) {
    if (block === 11 || cells[block]) continue;
    const copy = cells.slice();
    copy[block] = 2;
    assert.equal(rules.winningPath(copy, 5, 2).length, 0);
    copy[11] = 1;
    let wins = 0;
    for (let i = 0; i < copy.length; i++) {
      if (copy[i]) continue;
      copy[i] = 1;
      if (rules.winningPath(copy, 5, 1).length) wins++;
      copy[i] = 0;
    }
    assert.ok(wins >= 2);
  }
  const defense = chooseMove(cells, 5, 2, options);
  assert.equal(defense.depth, 0);
  assert.deepEqual(defense.candidates.map(c => c.index), [11]);
  assert.equal(chooseMove(transpose(cells, 5), 5, 1, options).index, 7);
  // Opening the route through 8 adds an independent threat. There is
  // now no universal block, and the example line should exhibit the loss.
  cells[13] = 0;
  cells[14] = 2;
  const loss = chooseMove(cells, 5, 2, options);
  checkVariation(cells, 5, 2, loss);
  assert.ok(loss.score < -500000);
  loss.pv.forEach((move, i) => { cells[move] = i % 2 ? 1 : 2; });
  assert.ok(rules.winningPath(cells, 5, 1).length);
});

test('a proven long bridge outranks a losing static favorite even at depth one', t => {
  const cells = Uint8Array.from('0200100001011021000002002000020000002010000200100', Number);
  const original = cells.slice();
  // Red E4 wins. After red F4, blue F3 instead wins. Each player can
  // answer any attack on a pair by taking its mate.
  for (const [side, key, pairs] of [
    [1, 25, [[5, 6], [18, 19], [31, 32], [44, 45]]],
    [2, 19, [[28, 35], [23, 30], [18, 25], [13, 20]]]
  ]) {
    for (let mask = 0; mask < 16; mask++) {
      const copy = cells.slice();
      if (side === 2) copy[26] = 1;
      copy[key] = side;
      pairs.forEach((pair, i) => { copy[pair[(mask >> i) & 1]] = side; });
      assert.ok(rules.winningPath(copy, 7, side).length);
    }
  }
  let tick = 0;
  t.mock.method(performance, 'now', () => tick++);
  for (const analysis of [false, true]) {
    const answer = chooseMove(cells, 7, 1, { level: 'hard', timeMs: 91, analysis, played: 26 });
    assert.equal(answer.index, 25);
    assert.equal(answer.proven, 1);
    assert.equal(answer.proofType, 'virtual');
    assert.equal(answer.solved, undefined);
    assert.ok(answer.stats.mustPlay > 0 && answer.stats.mustPlay < 10);
    if (analysis) {
      assert.equal(answer.played.index, 26);
      assert.ok(answer.played.score < -500000);
      assert.ok(answer.candidates.every(c => c.index !== 26));
    }
    checkVariation(cells, 7, 1, answer);
    assert.deepEqual(cells, original);
  }
});

test('a forced loss blocks every fork if possible and scores the surviving attack', () => {
  const delayed = Uint8Array.from('1000222002000220000011111', Number);
  const immediateFork = new Uint8Array(25);
  for (const i of [3, 12, 21]) immediateFork[i] = 1;
  for (const i of [13, 15]) immediateFork[i] = 2;
  const options = { level: 'hard', timeMs: 0 };
  for (const [cells, side, length] of [[delayed, 1, 6], [immediateFork, 2, 4]]) {
    const original = cells.slice();
    const play = chooseMove(cells, 5, side, options);
    const analysis = chooseMove(cells, 5, side, { ...options, analysis: true });
    if (length === 6) assert.equal(play.index, 7); // 3 allows blue 7, threatening both 8 and 12.
    assert.equal(play.index, analysis.index);
    assert.equal(play.score, -1000000 + length);
    assert.equal(analysis.score, play.score);
    assert.equal(analysis.pv.length, length);
    checkVariation(cells, 5, side, analysis);
    assert.deepEqual(cells, original);
    analysis.pv.forEach((move, i) => { original[move] = i % 2 ? rules.other(side) : side; });
    assert.ok(rules.winningPath(original, 5, rules.other(side)).length);
  }
});

test('uniform easy-mode noise shifts scores without changing the best move', t => {
  const cells = Uint8Array.from('0000000002200011001000210', Number);
  const options = { level: 'easy', timeMs: 1500 };
  t.mock.method(Math, 'random', () => 0.99999); // Every non-decisive score gets +60.
  const reference = chooseMove(cells, 5, 2, { ...options, analysis: true });
  const noisy = chooseMove(cells, 5, 2, options);
  assert.equal(reference.depth, 1);
  assert.equal(noisy.depth, reference.depth);
  assert.equal(noisy.index, reference.index);
  assert.equal(noisy.score, reference.score + 60);
  assert.deepEqual(noisy.pv, reference.pv);
});

test('analysis returns ranked legal choices and a replayable principal variation', () => {
  const cells = new Uint8Array(49);
  const options = { analysis: true, level: 'hard', timeMs: 0 };
  for (const [side, timeMs] of [[1, 0], [2, 0], [2, 15]]) {
    if (side === 2) cells[24] = 1;
    const original = cells.slice();
    const answer = chooseMove(cells, 7, side, { ...options, timeMs });
    assert.equal(answer.candidates.length, 5);
    checkVariation(cells, 7, side, answer);
    assert.deepEqual(cells, original);
  }
  for (let i = 0; i < 7; i++) cells[i * 7 + 3] = 1;
  const finished = chooseMove(cells, 7, 2, options);
  assert.deepEqual(finished.candidates, []);
  assert.deepEqual(finished.pv, []);
});

test('a played move outside the shortlist is scored only after a complete comparison', t => {
  let tick = 0;
  t.mock.method(performance, 'now', () => tick++);
  const cells = new Uint8Array(49);
  cells[24] = 1;
  const options = { level: 'normal', analysis: true, played: 0 };
  const cold = chooseMove(cells, 7, 2, { ...options, timeMs: 0 });
  assert.equal(cold.played, undefined);
  assert.equal(cold.proven, undefined);
  const answer = chooseMove(cells, 7, 2, { ...options, timeMs: 70 });
  assert.ok(answer.depth > 0);
  assert.equal(answer.candidates.length, 5);
  assert.ok(!answer.candidates.some(c => c.index === 0));
  assert.equal(answer.played.index, 0);
  assert.equal(answer.played.pv[0], 0);
  assert.ok(answer.played.score < answer.candidates[4].score);
  const invalid = chooseMove(cells, 7, 2, { ...options, played: 24, timeMs: 70 });
  assert.equal(invalid.played, undefined);
});

test('review evaluation is deterministic, signed and reserves ±100 for victories', () => {
  for (const size of sizes) {
    const cells = new Uint8Array(size * size);
    assert.equal(evaluate(cells, size), 0);
    const m = (size - 1) / 2;
    for (let r = 0; r < size; r++) if (r !== m) cells[r * size + m] = 1;
    const original = cells.slice();
    const value = evaluate(cells, size);
    assert.ok(value > 0 && value <= 95);
    assert.equal(evaluate(cells, size), value);
    assert.equal(evaluate(transpose(cells, size), size), -value);
    assert.deepEqual(cells, original);
    cells[m * size + m] = 1;
    assert.equal(evaluate(cells, size), 100);
    assert.equal(evaluate(transpose(cells, size), size), -100);
  }
});

test('one-ply scores match fresh static evaluations for either player', () => {
  for (const size of sizes) {
    const cells = new Uint8Array(size * size), m = (size - 1) / 2;
    for (let i = 0; i < size; i++) {
      if (i !== m) cells[i * size + m] = 1;
      if (i !== m) cells[m * size + i] = 2;
    }
    const original = cells.slice();
    for (const side of [1, 2]) {
      const scores = scoreMoves(cells, size, side);
      assert.equal(scores.length, cells.length);
      assert.equal(scores[m * size + m], 100);
      for (let i = 0; i < cells.length; i++) {
        if (cells[i]) assert.equal(scores[i], 0);
        else if (size === 5 || i % 11 === 0) {
          const after = cells.slice();
          after[i] = side;
          assert.equal(scores[i], (side === 1 ? 1 : -1) * evaluate(after, size) || 0);
        }
      }
      assert.deepEqual(cells, original);
    }
  }
});

test('automatic search budgets account for phase, forced replies and competing defenses', t => {
  let tick;
  t.mock.method(performance, 'now', () => tick++ * 10000);
  const cells = new Uint8Array(25);
  for (const [level, min, base, max] of [
    ['easy', 25, 65, 90], ['normal', 120, 340, 480], ['hard', 400, 1170, 1550]
  ]) {
    assert.equal(budgetMs({ level }), base);
    assert.equal(maxBudgetMs({ level }), max);
    function check(expected, reason) {
      tick = 0;
      const answer = chooseMove(cells, 5, 2, { level });
      assert.equal(answer.budgetReason, reason);
      assert.equal(answer.budgetMs, expected);
    }
    cells.fill(0);
    check(min, 'opening');
    cells[3] = 1;
    check(Math.round(base * .7), 'opening');
    cells[21] = 1;
    check(Math.round(base * 1.2), 'contested');
    cells.fill(0);
    for (const i of [2, 7, 17, 22]) cells[i] = 1;
    check(min, 'forced');
    cells[12] = 1;
    check(min, 'terminal');
  }
});

test('explicit search times override all dynamic adjustments including a zero budget', () => {
  const cells = new Uint8Array(25);
  for (const i of [2, 7, 17, 22]) cells[i] = 1;
  for (const timeMs of [0, 17, 2500]) {
    const options = { level: 'normal', timeMs, maxTimeMs: 1 };
    assert.equal(maxBudgetMs(options), timeMs);
    const result = chooseMove(cells, 5, 1, options);
    assert.equal(result.budgetMs, timeMs);
    assert.equal(result.budgetReason, 'fixed');
    assert.equal(result.index, 12);
  }
});

test('completed iterations revise the automatic budget before starting another pass', t => {
  let time, step;
  t.mock.method(performance, 'now', () => time += step);
  const cells = new Uint8Array(49);
  // With a synthetic per-node cost, the first position changes its
  // recommendation, the second keeps the same one over three depths.
  for (const [i, cost, reason, ms] of [[24, 1, 'unstable', 480], [11, .35, 'stable', 360]]) {
    cells.fill(0);
    cells[i] = 1;
    time = 0;
    step = cost;
    const result = chooseMove(cells, 7, 2, { level: 'normal' });
    assert.ok(result.depth >= 3);
    assert.equal(result.budgetReason, reason);
    assert.equal(result.budgetMs, ms);
    assert.ok(time < ms); // The next depth would likely miss its deadline.
  }
});

test('play verifies the runner-up and extends a close race just like full analysis', t => {
  let time = 0;
  t.mock.method(performance, 'now', () => time += .8);
  const cells = new Uint8Array(49);
  cells[1] = 1;
  const options = { level: 'normal', analysis: true };
  const result = chooseMove(cells, 7, 2, options);
  assert.equal(result.depth, 2);
  assert.ok(result.score - result.candidates[1].score <= 16);
  assert.equal(result.budgetReason, 'close');
  assert.equal(result.budgetMs, Math.round(238 * 1.08));
  const fixed = chooseMove(cells, 7, 2, { ...options, timeMs: 238 });
  assert.equal(fixed.budgetMs, 238);
  assert.equal(fixed.budgetReason, 'fixed');
  const play = chooseMove(cells, 7, 2, { ...options, analysis: false });
  assert.equal(play.depth, 2);
  assert.equal(play.index, result.index);
  assert.equal(play.stats.verifiedGap, result.score - result.candidates[1].score);
  assert.equal(play.budgetReason, 'close');
  assert.equal(play.budgetMs, result.budgetMs);
  assert.equal(play.candidates.length, 1);
  assert.equal(fixed.stats.verifiedGap, null);
  const interrupted = chooseMove(cells, 7, 2, { level: 'normal', maxTimeMs: 65 });
  assert.equal(interrupted.depth, 1);
  assert.equal(interrupted.stats.verifiedGap, null);
});

test('hard play widens the root progressively and exposes only completed iterations', t => {
  let time = 0;
  t.mock.method(performance, 'now', () => time++);
  const cells = new Uint8Array(49);
  cells[1] = 1;
  const options = { level: 'hard', analysis: true };
  const early = chooseMove(cells, 7, 2, { ...options, timeMs: 40 });
  const later = chooseMove(cells, 7, 2, { ...options, timeMs: 4000 });
  assert.equal(early.stats.widenedBy, 0);
  assert.ok(later.depth >= 3);
  assert.ok(later.stats.widenedBy >= 2 && later.stats.widenedBy <= 6);
  assert.equal(later.iterations.length, later.depth);
  later.iterations.forEach((v, k) => {
    assert.equal(v.depth, k + 1);
    assert.equal(cells[v.index], 0);
    assert.ok(Number.isFinite(v.score));
  });
  const { index, score, depth } = later;
  assert.deepEqual(later.iterations.at(-1), { index, score, depth });
  const normal = chooseMove(cells, 7, 2, { ...options, level: 'normal', timeMs: 4000 });
  assert.equal(normal.stats.widenedBy, 0);
});

test('analysis preserves the proved counter to F4 and the winning E4 pairs', t => {
  t.mock.method(performance, 'now', () => 0);
  const cells = Uint8Array.from('0200100001011021000002002000020000002010000200100', Number);
  const result = chooseMove(cells, 7, 1, { level: 'hard', analysis: true, played: 26, timeMs: 350 });
  assert.equal(result.index, 25);
  assert.equal(result.proven, 1);
  assert.ok(result.mustPlay.includes(25) && !result.mustPlay.includes(26));
  assert.equal(result.played.proven, 2);
  assert.equal(result.played.proofType, 'virtual');
  assert.deepEqual(result.played.pv.slice(0, 2), [26, 19]);
  for (const [resultLine, key] of [[result, 25], [result.played, 19]]) {
    assert.ok(resultLine.pairs.length >= 2);
    const connected = cells.slice();
    for (const [k, move] of resultLine.pv.entries()) {
      assert.equal(connected[move], 0);
      connected[move] = 1 + k % 2;
      assert.equal(!!rules.winningPath(connected, 7, connected[move]).length, k + 1 === resultLine.pv.length);
    }
    assert.ok(rules.winningPath(connected, 7, resultLine.proven).length);
    assert.deepEqual([key, ...resultLine.pairs.flat()].sort((a, b) => a - b), resultLine.carrier);
  }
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
    const answer = chooseMove(cells, 5, side, { level: 'hard', analysis: true });
    checkVariation(cells, 5, side, answer);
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
