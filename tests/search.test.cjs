'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseMove, createSearch } = require('../src/ai.js');
const { Table, keyOf, WIN, prove5, proveFrontier } = require('../src/search.js');
const virtual = require('../src/virtual.js');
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
  assert.equal(solved.proven, 2);
  assert.equal(solved.proofType, 'exact');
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

test('exact symmetric roots reuse all choices, legal paths and the winner at zero budget', () => {
  const positions = [
    { cells: Uint8Array.from('1012120012122010120020121', Number), side: 2 },
    replay(5, [19, 16, 13, 21, 20, 0, 12, 4, 17, 23, 22, 11, 15, 3, 14, 8, 6], false)
  ];
  for (const { cells, side } of positions) {
    // A one-entry table also verifies that a transformed query does not
    // displace its source to make room for a duplicate.
    const search = createSearch(1);
    const full = search(cells, 5, side, { level: 'hard', analysis: true, timeMs: 2000 });
    assert.ok(full.solved);
    assert.equal(full.score, oracle(cells, side));
    const original = structuredClone(full);
    full.pv.fill(-1);
    full.candidates[0].pv.fill(-1);
    full.candidates.pop();
    for (const [exchange, dest] of [
      [false, (r, c) => [4 - r, 4 - c]],
      [true, (r, c) => [c, r]],
      [true, (r, c) => [4 - c, 4 - r]]
    ]) {
      const map = i => {
        const [r, c] = dest(Math.floor(i / 5), i % 5);
        return r * 5 + c;
      };
      const board = new Uint8Array(25);
      cells.forEach((v, i) => { board[map(i)] = v && exchange ? other(v) : v; });
      const before = board.slice();
      const turn = exchange ? other(side) : side;
      const cached = search(board, 5, turn, { level: 'hard', analysis: true, timeMs: 0 });
      assert.equal(cached.solved, true);
      assert.equal(cached.proofType, 'exact');
      assert.equal(cached.proven, exchange ? other(original.proven) : original.proven);
      assert.equal(cached.nodes, 0);
      assert.equal(cached.stats.entries, 1);
      assert.ok(cached.stats.reused);
      assert.equal(cached.score, original.score);
      assert.equal(cached.index, map(original.index));
      assert.deepEqual(cached.pv, original.pv.map(map));
      assert.deepEqual(cached.candidates, original.candidates.map(c =>
        ({ index: map(c.index), score: c.score, pv: c.pv.map(map),
          proven: exchange ? other(c.proven) : c.proven, proofType: 'exact', reusedProof: true })));
      for (const { score, pv } of cached.candidates) {
        const testBoard = board.slice();
        let player = turn;
        for (const i of pv) {
          assert.equal(testBoard[i], 0);
          testBoard[i] = player;
          player = other(player);
        }
        assert.ok(winningPath(testBoard, 5, score > 0 ? turn : other(turn)).length);
      }
      assert.deepEqual(board, before);
      cached.pv[0] = -1;
      cached.candidates[0].pv[0] = -1;
      const playOnly = search(board, 5, turn, { timeMs: 0 });
      assert.equal(playOnly.candidates.length, 1);
      assert.deepEqual(playOnly.pv, original.pv.map(map));
    }
    const again = search(cells, 5, side, { timeMs: 0, analysis: true });
    assert.deepEqual(again.pv, original.pv);
    assert.deepEqual(again.candidates, original.candidates.map(c => ({ ...c, reusedProof: true })));
  }
});

test('a same-root principal line wins ties when a rotated analysis supplies extra candidates', () => {
  const { cells, side } = replay(5, [1, 4, 6, 9, 11, 14, 0, 19, 5, 24, 10, 3, 2, 8, 7, 13, 16, 18], false);
  const search = createSearch(8);
  const direct = search(cells, 5, side, { level: 'hard', timeMs: 1000 });
  assert.equal(direct.index, 20);
  const rotated = cells.slice().reverse();
  const warm = search(rotated, 5, side, { analysis: true, timeMs: 0 });
  assert.equal(warm.index, 4);
  assert.equal(warm.nodes, 0);
  assert.equal(warm.candidates.length, 1);
  const full = search(rotated, 5, side, { level: 'hard', analysis: true, timeMs: 1000 });
  assert.deepEqual(full.candidates.map(c => c.index), [3, 4]);
  const enriched = search(cells, 5, side, { analysis: true, timeMs: 0 });
  assert.equal(enriched.nodes, 0);
  assert.deepEqual(enriched.pv, direct.pv);
  assert.deepEqual(enriched.candidates.map(c => c.index), [20, 21]);
  assert.deepEqual(search(rotated, 5, side, { analysis: true, timeMs: 0 }).candidates,
    full.candidates.map(c => ({ ...c, reusedProof: true })));
});

test('a symmetric ranking preserves the local PV for the recorded move as well as the shortlist', () => {
  const { cells, side } = replay(5, [22, 14, 18, 1, 5, 0, 2, 12, 17, 3, 4, 7, 16, 9, 19, 20, 11], false);
  const search = createSearch();
  const direct = search(cells, 5, side, { timeMs: 2000 });
  assert.deepEqual(direct.pv, [6, 8, 13]);
  const opposite = search(cells.slice().reverse(), 5, side, { analysis: true, timeMs: 2000 });
  assert.deepEqual(opposite.candidates.find(c => c.index === 18).pv.map(i => 24 - i), [6, 13, 8]);
  const merged = search(cells, 5, side, { analysis: true, played: 6, timeMs: 0 });
  assert.equal(merged.nodes, 0);
  assert.deepEqual(merged.pv, direct.pv);
  assert.deepEqual(merged.candidates[0].pv, direct.pv);
  assert.deepEqual(merged.played.pv, direct.pv);
  assert.equal(merged.played.proofType, 'exact');
});

test('symmetric probes cannot import heuristic scores, different players or non-exact bounds', () => {
  const { solve } = require('../src/search.js');
  const position = Uint8Array.from('1012120012122010120020121', Number);
  const rotated = position.slice().reverse();
  const fake = { index: 0, move: 0, pv: [0], depth: 8, score: WIN - 1, solved: true, bound: 0 };
  for (const [side, change] of [[2, { solved: false }], [2, { bound: 1 }],
    [2, { depth: 7 }], [2, { score: 123 }], [1, {}]]) {
    const table = new Table(1);
    table.start();
    table.put(keyOf(rotated, side), { ...fake, ...change });
    const result = solve(position, 2, null, table, 8, () => false, true);
    assert.equal(result, null);
    assert.equal(table.entries.size, 1);
  }
  const outside = Uint8Array.from('2020210202010011020000101', Number);
  const left = outside.filter(c => !c).length;
  assert.ok(left > 12);
  const table = new Table(1);
  table.start();
  table.put(keyOf(outside.slice().reverse(), 1), { ...fake, depth: left });
  assert.equal(solve(outside, 1, null, table, left, () => false, true), null);
  assert.equal(table.hits, 0);
});

test('nine-empty outcome proofs agree with exhaustive play for both winners', t => {
  let tick = 0;
  t.mock.method(performance, 'now', () => tick++);
  for (const [raw, method] of [
    ['2220212101121011200102000', 'dfpn'],
    ['1222200020012110011201201', 'dfpn'],
    ['2010022020102120121120110', 'virtual'],
    ['2001102120212210012012010', 'tactic'],
    ['1200020212010212200111201', 'tactic']
  ]) {
    const cells = Uint8Array.from(raw, Number), before = cells.slice();
    assert.equal(cells.filter(c => !c).length, 9);
    const memo = new Map(), expected = oracle(cells, 1, memo);
    // Every excluded defense must actually lose, even with an otherwise
    // unrestricted defender. The oracle contains no carrier logic.
    const defense = virtual.analyze(cells, 5, 2);
    const mask = virtual.mustPlay(defense.threats, cells.length);
    if (defense.connection) assert.ok(expected < 0);
    if (mask) for (let i = 0; i < cells.length; i++) {
      if (cells[i] || mask[i]) continue;
      const copy = cells.slice();
      copy[i] = 1;
      assert.ok(oracle(copy, 2, memo, 1) > 0);
    }
    const result = chooseMove(cells, 5, 1, { level: 'hard', analysis: true, timeMs: 2000 });
    assert.deepEqual(cells, before);
    if (result.solved) {
      assert.equal(result.proofType, 'exact');
      assert.equal(result.score, expected);
      assert.equal(result.pv.length, WIN - Math.abs(expected));
    } else assert.equal(result.proofType, method);
    assert.equal(result.proven, expected > 0 ? 1 : 2);
    assert.equal(Math.sign(result.score), Math.sign(expected));
    const after = cells.slice();
    after[result.index] = 1;
    assert.equal(Math.sign(-oracle(after, 2, memo, 1)), Math.sign(expected));
    if (result.proofType === 'dfpn') {
      assert.ok(result.stats.dfpnNodes > 0);
      for (const [i, move] of result.pv.entries()) {
        assert.equal(cells[move], 0);
        const player = i % 2 + 1;
        cells[move] = player;
        assert.equal(!!winningPath(cells, 5, player).length, i === result.pv.length - 1);
      }
      assert.ok(winningPath(cells, 5, result.proven).length);
    }
  }
});

test('an unfinished proof tree is discarded without polluting later analysis', t => {
  const cells = Uint8Array.from('2020210202010011020000101', Number), original = cells.slice();
  const search = createSearch();
  let tick = 0;
  t.mock.method(performance, 'now', () => tick++);
  const options = { level: 'hard', analysis: true };
  const short = search(cells, 5, 1, { ...options, timeMs: 25 });
  assert.ok(short.stats.dfpnNodes > 0);
  assert.equal(short.proven, undefined);
  assert.equal(short.solved, undefined);
  assert.deepEqual(cells, original);
  const complete = search(cells, 5, 1, { ...options, timeMs: 2500 });
  assert.equal(complete.proofType, 'dfpn');
  assert.equal(complete.proven, 2);
  assert.ok(complete.stats.dfpnNodes > short.stats.dfpnNodes);
  assert.deepEqual(cells, original);
});

test('nineteen-empty proofs include the recorded losing reply and survive interruption safely', t => {
  let time = 0;
  t.mock.method(performance, 'now', () => time += .01);
  for (const [moves, played, winning] of [
    [[21, 0, 9, 13, 24, 23], 4, [6, 7, 8, 12, 14, 15, 16]],
    [[10, 4, 13, 14, 23, 21], 15, [7, 8, 16]]
  ]) {
    const { cells } = replay(5, moves, false);
    const before = cells.slice();
    assert.equal(prove5(cells, 1, played, visits => visits < 128), null);
    let mainCost = 0;
    const principal = prove5(cells, 1, -1, visits => { mainCost = visits; return true; });
    assert.equal(principal.winner, 1);
    assert.ok(winning.includes(principal.move));
    const interrupted = prove5(cells, 1, played, visits => visits <= mainCost);
    assert.deepEqual(interrupted, principal);
    const proof = prove5(cells, 1, played, () => true);
    assert.equal(proof.move, principal.move);
    assert.equal(proof.played.index, played);
    assert.equal(proof.played.proven, 2);
    for (const [pv, winner] of [[proof.pv, 1], [proof.played.pv, 2]]) {
      assert.equal(replay(5, moves.concat(pv), false).winner, winner);
    }
    const scan = chooseMove(cells, 5, 1, { level: 'hard', analysis: true, played, timeMs: 350 });
    assert.ok(scan.stats.bitNodes > 0);
    assert.equal(scan.proven, 1);
    assert.ok(winning.includes(scan.index));
    assert.equal(scan.played.proven, 2);
    assert.deepEqual(scan.played.pv, proof.played.pv);
    assert.ok(!scan.solved);
    assert.deepEqual(cells, before);
  }
});

test('frontier proofs find the only winning B3 with changed orientation and longer goal chains', t => {
  t.mock.method(performance, 'now', () => 0);
  const small = replay(5, [24, 2, 12, 18, 19, 14], false).cells;
  for (const n of [5, 7]) for (const rotate of [false, true]) for (const swap of [false, true]) {
    const board = new Uint8Array(n * n);
    const map = i => {
      const local = rotate ? 24 - i : i;
      const r = Math.floor(local / 5), c = local % 5, offset = (n - 5) / 2;
      return (offset + (swap ? c : r)) * n + offset + (swap ? r : c);
    };
    if (n === 7) {
      for (let i = 0; i < board.length; i++) {
        const r = Math.floor(i / n), c = i % n;
        if (r === 0 || r === 6) board[i] = 1;
        else if (c === 0 || c === 6) board[i] = 2;
      }
      board[6] = board[42] = 2;
    }
    small.forEach((value, i) => { board[map(i)] = swap && value ? other(value) : value; });
    const before = board.slice(), side = swap ? 2 : 1;
    const expected = map(11), played = map(5);
    const result = chooseMove(board, n, side, { level: 'hard', analysis: true, timeMs: 350, played });
    assert.ok(result.stats.bitNodes > 0 && result.stats.bitNodes < 64000);
    assert.equal(result.index, expected);
    assert.equal(result.played.index, played);
    assert.equal(result.proven, side);
    assert.equal(result.played.proven, other(side));
    assert.equal(result.solved, undefined);
    for (const choice of [result, result.played]) {
      assert.equal(choice.proofType, 'search');
      const copy = board.slice();
      for (const [k, move] of choice.pv.entries()) {
        assert.equal(copy[move], 0);
        copy[move] = k % 2 ? other(side) : side;
        assert.equal(!!winningPath(copy, n, copy[move]).length, k + 1 === choice.pv.length);
      }
      assert.ok(winningPath(copy, n, choice.proven).length);
    }
    assert.deepEqual(board, before);
  }
});

test('interruption keeps fully proved replies without inferring a loss from an incomplete root', () => {
  const cells = replay(5, [24, 2, 12, 18, 19, 14], false).cells;
  const known = [];
  const interrupted = proveFrontier(cells, 1, 5, () => !known.length, proof => known.push(proof));
  assert.equal(interrupted, null);
  assert.equal(known.length, 1);
  assert.equal(known[0].proven, 2);
  assert.notEqual(known[0].index, 11);
  const complete = proveFrontier(cells, 1, 11, visits => visits < 64000);
  assert.equal(complete.move, 11);
  assert.equal(complete.played.proven, 1);
  assert.deepEqual(complete.played.pv, complete.pv);
  assert.equal(proveFrontier(new Uint8Array(49), 1, -1, () => true), null);
});

test('nine empty cells use optimal defense and retain exact distance in the warm cache', t => {
  t.mock.method(performance, 'now', () => 0);
  const { cells } = replay(5, [11, 12, 17, 2, 14, 19, 20, 4, 23, 5, 6, 16, 9, 21, 0, 10], false);
  const search = createSearch();
  const exact = search(cells, 5, 1, { level: 'hard', analysis: true, timeMs: 350 });
  assert.equal(exact.score, oracle(cells, 1));
  assert.equal(exact.index, 15); // A4 defends for eight plies, versus six for D2.
  assert.equal(exact.score, -WIN + 8);
  assert.equal(exact.solved, true);
  assert.equal(exact.pv.length, 8);
  const cached = search(cells, 5, 1, { level: 'hard', analysis: true, timeMs: 0 });
  assert.equal(cached.solved, true);
  assert.equal(cached.nodes, 0);
  assert.deepEqual(cached.pv, exact.pv);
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
    assert.deepEqual(cached.candidates, expected.map(c => ({ ...c, reusedProof: true })));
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
