'use strict';
const assert = require('node:assert/strict');

// A separate bit board for each colour. The fringe of a side contains its
// edge and all neighbours of its edge-connected stones. The intersection
// of the two fringes gives exactly the cells that win in a single move.
function geometry(size) {
  const n = BigInt(size), d = n - 1n, full = (1n << (n * n)) - 1n;
  const top = (1n << n) - 1n, left = full / top;
  const edges = [null, [top, top << (n * d)], [left, left << d]];
  const bits = Array.from({ length: size * size }, (_, i) => 1n << BigInt(i));
  function fringe(stones, edge) {
    let area = edge, group = edge & stones;
    while (group) {
      const rightward = group & ~(left << d), leftward = group & ~left;
      area |= (group << n) | (group >> n) | (rightward << 1n) | (leftward >> 1n) |
        (rightward >> d) | (leftward << d);
      const more = area & stones;
      if (more === group) break;
      group = more;
    }
    return area;
  }
  function threats(stones, side, free) {
    return free & fringe(stones, edges[side][0]) & fringe(stones, edges[side][1]);
  }

  function sample(seed, empty) {
    const order = bits.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const j = Math.floor(seed * (i + 1) / 2 ** 32);
      [order[i], order[j]] = [order[j], order[i]];
    }
    const cells = new Uint8Array(order.length), stones = [0n, 0n, 0n];
    const side = 1 + (order.length - empty) % 2;
    order.slice(0, -empty).forEach((i, k) => {
      cells[i] = 1 + k % 2;
      stones[cells[i]] |= bits[i];
    });
    const free = full ^ stones[1] ^ stones[2];
    for (const player of [1, 2]) {
      const [a, b] = edges[player];
      if ((fringe(stones[player], a) & stones[player] & b) || threats(stones[player], player, free)) return;
    }
    return { size, empty, side, cells, free, mine: stones[side], rival: stones[3 - side] };
  }
  return { threats, bits, sample };
}

const seven = geometry(7);
const multiple = mask => !!(mask & (mask - 1n));

// Evaluate every first move without using engine scores, search order,
// virtual connections or tables. The only tactical cuts are exact
// one-move wins, must-blocks and simultaneous one-move threats.
function solve({ side, free, mine, rival }, order = seven.bits) {
  const { bits } = seven;
  const caches = [null, new Map(), new Map()];
  function threats(stones, player, space) {
    const cache = caches[player];
    if (!cache.has(stones)) cache.set(stones, seven.threats(stones, player, free));
    return cache.get(stones) & space;
  }
  const memo = new Map();
  let visits = 0;
  function wins(us, them, player, space) {
    visits++;
    if (threats(us, player, space)) return true;
    const block = threats(them, 3 - player, space);
    if (multiple(block)) return false;
    const key = (us << 49n) | them;
    if (memo.has(key)) return memo.get(key);
    let first = block, quiet = 0n;
    if (!block) {
      for (let rest = space; rest; rest &= rest - 1n) {
        const bit = rest & -rest;
        const attack = threats(us | bit, player, space ^ bit);
        if (multiple(attack)) return true;
        if (attack) first |= bit;
        else quiet |= bit;
      }
    }
    const winsAfter = bit => !wins(them, us | bit, 3 - player, space ^ bit);
    const result = order.some(bit => (bit & first) && winsAfter(bit)) ||
      order.some(bit => (bit & quiet) && winsAfter(bit));
    memo.set(key, result);
    return result;
  }
  const winning = [];
  bits.forEach((bit, index) => {
    if ((free & bit) && !wins(rival, mine | bit, 3 - side, free ^ bit)) winning.push(index);
  });
  return { winning, visits };
}

const counterexample = (() => {
  // Synthetic 7x7 regression. The reference set was evaluated separately
  // with an independent minimax. A2, C4 and A5 win. C6 loses to C4.
  const cells = new Uint8Array(49);
  const position = 'D7.D6.E7.F5.E5.E3.G2.G1.D5.E6.B5.B4.A4.B2.F3.G5.A6.G3.A3.A1.F6.E1.D2.F7.B1.C2';
  position.split('.').forEach((c, i) => { cells[7 * (Number(c[1]) - 1) + c.charCodeAt(0) - 65] = 1 + i % 2; });
  return { size: 7, cells, empty: 23, side: 1, played: 37, wins: [7, 23, 28] };
})();

// Disjoint seeds per occupancy. These are tractable synthetic puzzles
// selected for full independent enumeration, not a random win-rate sample.
// Include losing roots and unique wins, with no one-move wins on either side.
const seeds = [
  [23, 23001, 23034, 23040, 23050, 23060, 23066, 23090, 23177, 26098, 26140, 26274, 26349],
  [24, 24004, 24006, 24033, 24062, 24108, 24119, 24138, 24174, 24382, 26277, 26453, 26380],
  [25, 25015, 25017, 25019, 25112, 25121, 25155, 25175, 25182, 25187, 25240, 25251, 25295],
  [26, 26037, 26233, 26296, 26331, 26338, 26350, 26364, 26408, 26437, 26459, 26478, 26601, 26638]
];

function labeled(empty, seed) {
  const board = seven.sample(seed, empty);
  const { winning: wins } = solve(board);
  const played = board.cells.findIndex((v, i) => !v && !wins.includes(i));
  assert.ok(played >= 0);
  return { ...board, seed, wins, played };
}

function* frontierPositions() {
  yield counterexample;
  for (const [empty, ...group] of seeds) for (const seed of group) yield labeled(empty, seed);
}

// Run both distance and proof-only searches under interrupted clocks.
function* timeoutPositions() {
  const cases = [[9, 9398], [10, 10276], [11, 11042], [12, 12079],
    [13, 13052], [14, 14090], [15, 15020], [16, 16010], [26, 26478]];
  for (const [empty, seed] of cases) yield labeled(empty, seed);
  yield counterexample;
}

// For larger boards only make claims with a short constructive witness.
// A fork has two winning replies, only one of which can be blocked.
// A move is refuted if the opponent can still play a fork and this
// attack also leaves no immediate connection for the original mover.
function* largePositions() {
  for (const size of [9, 11, 13]) {
    const { sample, threats, bits } = geometry(size);
    const count = size === 13 ? 50 : 100;
    const quota = { attack: Math.floor(count / 4), defense: Math.ceil(count / 4), quiet: count / 2 };
    for (let i = 0, picked = 0; i < 20000 && picked < count; i++) {
      const empty = Math.round(size ** 2 * (.36 + (i % 27) / 100));
      const seed = size * 100000 + i;
      const board = sample(seed, empty);
      if (!board) continue;
      const { free, mine, rival, side } = board;
      const moves = bits.map((_, i) => i).filter(i => free & bits[i]);
      const attacks = moves.map(i => threats(mine | bits[i], side, free ^ bits[i]));
      const forks = moves.filter((_, j) => multiple(attacks[j]));
      const counters = moves.map(i => [bits[i], threats(rival | bits[i], 3 - side, free ^ bits[i])])
        .filter(([, wins]) => multiple(wins));
      const group = forks.length ? 'attack' : counters.length ? 'defense' : 'quiet';
      if (!quota[group]) continue;
      const refuted = moves.filter((i, j) => counters.some(([key, wins]) =>
        bits[i] !== key && !(attacks[j] & ~key) && multiple(wins & ~bits[i])));
      if (group === 'defense' && (!refuted.length || refuted.length === empty)) continue;
      quota[group]--;
      picked++;
      yield { ...board, seed, group, forks, refuted, played: refuted[0] ?? moves[0] };
    }
    assert.ok(Object.values(quota).every(n => n === 0));
  }
}

module.exports = { counterexample, frontierPositions, largePositions, timeoutPositions };

// Optional slow audit: node tests/corpus.cjs. Visit the middle cells
// first to keep the independent C6 reference search within memory.
if (require.main === module) {
  const { cells, side, wins } = counterexample;
  const { bits } = seven;
  const stones = [0n, 0n, 0n];
  cells.forEach((v, i) => { stones[v] |= bits[i]; });
  const center = i => Math.abs(i % 7 - 3) + Math.abs(Math.floor(i / 7) - 3);
  const order = Array.from(cells.keys()).filter(i => !cells[i])
    .sort((a, b) => center(a) - center(b)).map(i => bits[i]);
  const result = solve({ free: stones[0], mine: stones[side], rival: stones[3 - side], side }, order);
  assert.deepEqual(result.winning, wins);
  const c6 = bits[counterexample.played], c4 = bits[23];
  const reply = solve({ free: stones[0] ^ c6 ^ c4, mine: stones[side] | c6,
    rival: stones[3 - side] | c4, side }, order);
  assert.deepEqual(reply.winning, [], 'C6 followed by C4 must leave no red win');
  console.log({ root: result, afterC6C4: reply });
}
