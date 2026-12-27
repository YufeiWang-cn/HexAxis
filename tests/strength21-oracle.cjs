'use strict';
// node tests/strength21-oracle.cjs
// Recompute the slower, unfiltered 26-vacancy reference sets. The ordinary
// benchmark reads only the resulting labels. No engine modules participate.
const assert = require('node:assert/strict');
const { geometry, holdoutPositions } = require('./corpus.cjs');

const seven = geometry(7);
const several = mask => !!(mask & (mask - 1n));
function two(mask) {
  const first = mask & -mask, rest = mask ^ first;
  return first | (rest & -rest);
}

// Use the same independent BigInt flood fill as the plain minimax in
// corpus.cjs. For this wider sample we also use the strategy-set lemma,
// shared with frontier search: a losing stone played outside every cell
// required by the opponent's strategy cannot stop that strategy.
// A signed set represents a win (+) or a loss (-) for the side to move.
// Optional work bound counts every decide() entry, including memo hits.
// null denotes an unfinished computation. [] is reserved for a proved loss.
function solve({ free, mine, rival, side, size = 7 }, limit = Infinity) {
  const board = size === 7 ? seven : geometry(size);
  const { bits } = board;
  const shift = BigInt(size * size), middle = (size - 1) / 2;
  let visits = 0;
  const memo = new Map(), cache = [null, new Map(), new Map()];
  function threats(stones, player, space) {
    const t = cache[player];
    if (!t.has(stones)) t.set(stones, board.threats(stones, player, free));
    return t.get(stones) & space;
  }
  const center = i => Math.abs(i % size - middle) + Math.abs(Math.floor(i / size) - middle);
  const order = Array.from(bits.keys()).filter(i => free & bits[i])
    .sort((a, b) => center(a) - center(b) || b % size - a % size || b - a).map(i => bits[i]);
  const history = [null, new Map(order.map(b => [b, 0])), new Map(order.map(b => [b, 0]))];
  function decide(red, blue, turn, space) {
    if (++visits > limit) return null;
    const key = (red << shift) | blue;
    if (memo.has(key)) return memo.get(key);
    const own = turn === 1 ? red : blue, other = turn === 1 ? blue : red;
    const direct = threats(own, turn, space);
    if (direct) return { set: direct & -direct, move: direct & -direct };
    const compulsory = threats(other, 3 - turn, space);
    if (several(compulsory)) return { set: -two(compulsory) };
    const hot = [], cold = [];
    if (compulsory) hot.push(compulsory);
    else for (const bit of order) {
      if (!(space & bit)) continue;
      const fork = threats(own | bit, turn, space ^ bit);
      if (several(fork)) return { set: bit | two(fork), move: bit };
      (fork ? hot : cold).push(bit);
    }
    // Successful moves for the same player help order later branches.
    const counts = history[turn], priority = (a, b) => counts.get(b) - counts.get(a);
    let relevant = space, union = 0n, preferred;
    const pending = hot.sort(priority).concat(cold.sort(priority));
    while (pending.length) {
      // After a refutation, try occupying the refuting move first.
      const k = pending.indexOf(preferred);
      const [bit] = pending.splice(Math.max(0, k), 1);
      if (!(bit & relevant)) continue;
      const reply = turn === 1 ? decide(red | bit, blue, 2, space ^ bit)
        : decide(red, blue | bit, 1, space ^ bit);
      if (!reply) return null;
      if (reply.set < 0n) {
        const win = { set: bit | -reply.set, move: bit };
        if (!compulsory) counts.set(bit, counts.get(bit) + 1);
        memo.set(key, win);
        return win;
      }
      preferred = reply.move;
      relevant &= reply.set;
      union |= reply.set;
      if (!relevant) break;
    }
    // Include the immediate reply to every ignored non-blocking move.
    const loss = { set: -(union | compulsory) };
    memo.set(key, loss);
    return loss;
  }
  const wins = [];
  let relevant = free;
  for (const bit of order) {
    if (!(relevant & bit)) continue;
    const reply = side === 1 ? decide(mine | bit, rival, 2, free ^ bit)
      : decide(rival, mine | bit, 1, free ^ bit);
    if (!reply) return null;
    if (reply.set < 0n) wins.push(bits.indexOf(bit));
    else relevant &= reply.set;
  }
  return wins.sort((a, b) => a - b);
}

// All winning first moves, indexed by shuffle seed. "all" means the side
// to move wins after every legal placement, [] means a forced loss.
const labels = {
  41000: [], 41001: 'all', 41002: [], 41004: [25], 41005: 'all', 41006: [], 41007: 'all', 41008: [],
  41009: [24, 36, 43], 41010: [], 41011: 'all', 41012: [], 41013: [], 41014: [24],
  41015: [6, 11, 18, 23, 24], 41016: [], 41017: [], 41018: [], 41019: [],
  41020: [4, 6, 11, 17, 19, 20, 24, 25, 26, 30, 31], 41021: 'all', 41022: [6, 12], 41023: [29],
  41025: 'all', 41026: 'all', 41027: [19], 41028: 'all', 41029: [23, 35, 36, 42], 41030: [6, 12, 13],
  41031: [], 41032: [], 41033: [5, 6, 18, 19, 22, 24, 25, 29, 33, 35, 36], 41034: [],
  41035: [12, 24, 25], 41036: [5, 6, 13, 19, 34], 41037: [26], 41038: [], 41039: [35, 36, 42],
  41040: [], 41041: [7, 22, 35, 36], 41042: 'all', 41043: [], 41044: [],
  41045: [9, 10, 16, 22, 23, 29, 30], 41046: [11], 41047: 'all', 41048: 'all', 41050: [],
  41051: [26, 27, 33, 39, 40, 47], 41052: [26, 32, 33], 41053: 'all', 41054: [], 41055: [],
  41056: 'all', 41057: [16, 23], 41058: [30], 41059: [24], 41060: [], 41061: [], 41063: 'all',
  41064: [], 41065: 'all', 41066: [], 41067: [], 41068: [12, 13, 19], 41069: [22], 41071: [],
  41072: [], 41073: [18], 41075: 'all', 41076: [17], 41077: 'all', 41078: 'all', 41079: [],
  41080: 'all', 41081: [6, 19, 20], 41083: [], 41084: [], 41085: [11, 35, 36], 41086: [12, 26, 27],
  41087: [], 41088: 'all', 41089: [], 41090: 'all', 41091: [28, 29], 41092: [32], 41093: 'all',
  41094: [2], 41095: 'all', 41096: [], 41097: [6, 12, 20], 41098: [], 41099: [40], 41100: [],
  41101: 'all', 41102: [44]
};

function reference({ seed, cells }) {
  const moves = Array.from(cells.keys()).filter(i => !cells[i]);
  const wins = labels[seed] === 'all' ? moves : labels[seed];
  assert.ok(wins && wins.every(i => !cells[i] && moves.includes(i)), 'seed ' + seed);
  return wins;
}

module.exports = { reference, solve };

if (require.main === module) {
  let checked = 0;
  for (const board of holdoutPositions()) {
    assert.deepEqual(solve(board), reference(board), 'seed ' + board.seed);
    checked += board.empty;
  }
  assert.equal(checked, 2496);
  console.log({ checked });
}
