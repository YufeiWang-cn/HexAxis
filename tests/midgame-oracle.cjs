'use strict';
// Optional, slower cross-check: node tests/midgame-oracle.cjs
// Recompute every 5x5 boundary label on the original lattice. No AI,
// graph contraction, carrier pruning, clock cutoff or game files.
const assert = require('node:assert/strict');
const { boundary } = require('./midgame.cjs');
const full = (1 << 25) - 1;
const left = 1 | (1 << 5) | (1 << 10) | (1 << 15) | (1 << 20), right = left << 4;

// Extend the edge flood by one layer beyond connected stones. A vacant
// cell reached from both edges is an immediate winning move.
function fringe(border, stones) {
  let reached = border;
  while (true) {
    const group = reached & stones;
    const next = reached | ((group & ~right) << 1) | ((group & ~left) >>> 1) |
      (group << 5) | (group >>> 5) | ((group & ~right) >>> 4) | ((group & ~left) << 4);
    if (reached === next) return reached;
    reached = next;
  }
}

function solve(cells, side) {
  const edges = [null, [31, 31 << 20], [left, right]];
  const cache = [null, new Map(), new Map()], memo = new Map();
  function threats(stones, player) {
    const table = cache[player];
    if (!table.has(stones)) {
      const [a, b] = edges[player];
      table.set(stones, fringe(a, stones) & fringe(b, stones));
    }
    return table.get(stones);
  }
  const holes = Array.from(cells.keys()).filter(i => !cells[i]);
  const distance = i => Math.abs(i % 5 - 2) + Math.abs(Math.floor(i / 5) - 2);
  const order = holes.slice().sort((a, b) => distance(a) - distance(b)).map(i => 1 << i);
  let visits = 0;
  function wins(us, them, player) {
    // At a fixed root, the number of placements determines the mover.
    const key = us * (1 << 25) + them;
    if (memo.has(key)) return memo.get(key);
    visits++;
    const free = full & ~(us | them);
    if (threats(us, player) & free) return true;
    const block = threats(them, 3 - player) & free;
    if (block & (block - 1)) return false;
    let won = false;
    if (block) {
      won = !wins(them, us | block, 3 - player);
    } else {
      // Search forcing moves first. A fork wins because the opponent
      // currently has no immediate finish. Search all other moves if needed.
      let quiet = 0;
      for (const bit of order) {
        if (!(bit & free)) continue;
        const answers = threats(us | bit, player) & (free ^ bit);
        if (!answers) quiet |= bit;
        else if ((answers & (answers - 1)) || !wins(them, us | bit, 3 - player)) {
          won = true;
          break;
        }
      }
      if (!won) won = order.some(bit => (bit & quiet) && !wins(them, us | bit, 3 - player));
    }
    memo.set(key, won);
    return won;
  }
  const masks = [0, 0, 0];
  cells.forEach((v, i) => { if (v) masks[v] |= 1 << i; });
  const a = masks[side], b = masks[3 - side];
  assert.equal((threats(a, side) | threats(b, 3 - side)) & full & ~(a | b), 0);
  const winning = holes.filter(i => !wins(b, a | (1 << i), 3 - side));
  return { winning, visits };
}

let positions = 0, placements = 0, visits = 0;
for (const fixture of boundary) {
  if (fixture.size !== 5) continue;
  const result = solve(fixture.cells, fixture.side);
  assert.deepEqual(result.winning, fixture.wins);
  positions++;
  placements += fixture.empty;
  visits += result.visits;
}
assert.equal(positions, 6);
assert.equal(placements, 125);
console.log({ positions, placements, visits });
