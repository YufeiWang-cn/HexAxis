'use strict';
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');

// Five-by-five winning sets from an independent bit-board minimax with
// immediate wins / mandatory replies. Each legal move was checked, even
// on losing roots. Columns: opening, recorded error, all winning moves.
const small = [
  [[24, 2, 12, 18, 19], 14, [8, 21]],
  [[24, 19, 15, 2, 22], 13, [1, 3, 6, 7, 8, 10, 11, 12, 16, 17, 20]],
  [[0, 2, 9, 4, 13], 3, [5, 6, 7, 8, 12, 17, 18, 21, 23]],
  [[22, 10, 9, 4], 14, []],
  [[22, 10, 9], 3, [4, 12]],
  [[8, 0, 20], 1, []]
];

// Independent shuffles, not geometric transforms of one puzzle. Each row
// holds size, empty count, seed, one attacking plan and rival counterplans.
// A plan is its key followed by disjoint pairs, e.g. [key, a, b, c, d].
// If the opponent takes a, reply with b and vice versa. The checks below
// certify these plans using only the rules, never the engine's H-search.
const samples = [
  [7, 21, 3428, [42, 6, 9, 10, 16, 23, 24], [42, 13, 20], [42, 13, 27], [42, 20, 27]],
  [7, 22, 3358, [11, 12, 19, 14, 22, 15, 16], [11, 42, 43], [11, 42, 44], [11, 43, 44]],
  [9, 31, 3541, [26, 7, 8, 49, 58, 57, 70], [26, 20, 29], [26, 20, 31], [26, 29, 31]],
  [9, 39, 3576, [10, 1, 2, 28, 36, 64, 65], [10, 8, 17], [10, 8, 25, 26, 35], [10, 17, 25, 26, 35]],
  [9, 36, 3355, [54, 8, 17, 24, 50, 48, 49, 53, 61], [54, 20, 29], [54, 1, 2, 19, 20], [54, 1, 2, 19, 29]],
  [9, 34, 3483, [5, 8, 16, 12, 21, 17, 26], [5, 48, 49], [5, 51, 52, 68, 69]],
  [11, 43, 3660, [100, 8, 9, 20, 30, 48, 58, 67, 68], [100, 53, 86], [100, 53, 97], [100, 86, 97]],
  [11, 43, 4040, [81, 6, 17, 37, 47], [81, 41, 52, 43, 64], [81, 74, 84, 75, 86]],
  [11, 52, 3804, [79, 20, 32, 58, 59], [79, 56, 57], [79, 56, 58], [79, 57, 58]],
  [11, 44, 3981, [28, 25, 36, 34, 44], [28, 59, 60, 69, 70], [28, 57, 68, 69, 79], [28, 57, 68, 59, 60, 70, 79]],
  [13, 63, 3941, [57, 31, 32, 44, 45, 86, 96, 133, 134], [57, 35, 49], [57, 35, 63], [57, 49, 63]],
  [13, 67, 4572, [47, 59, 60, 110, 120, 144, 145, 154, 160], [47, 36, 48, 37, 50], [60, 47, 59, 74, 87]],
  [13, 86, 3488, [74, 78, 91, 80, 92, 84, 97], [74, 19, 20], [74, 19, 23], [74, 20, 23]],
  [13, 70, 3753, [156, 90, 127, 113, 126, 147, 160], [156, 20, 23], [156, 20, 36], [156, 23, 36]]
];

function verifyPlan(cells, size, player, plan) {
  assert.equal(new Set(plan).size, plan.length);
  assert.ok(plan.every(i => cells[i] === 0));
  const pairs = (plan.length - 1) / 2;
  assert.ok(Number.isInteger(pairs) && pairs > 0);
  for (let mask = 0; mask < 2 ** pairs; mask++) {
    const copy = cells.slice();
    copy[plan[0]] = player;
    for (let k = 0; k < pairs; k++) copy[plan[1 + 2 * k + ((mask >> k) & 1)]] = player;
    assert.ok(rules.winningPath(copy, size, player).length, 'Broken pairing strategy ' + plan);
  }
}

function position([size, empty, seed, plan, ...rivals]) {
  const order = Array.from({ length: size * size }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = Math.floor(seed * (i + 1) / 2 ** 32);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const { cells, side, winner } = rules.replay(size, order.slice(0, -empty), false);
  assert.equal(winner, 0);
  verifyPlan(cells, size, side, plan);
  for (const rival of rivals) verifyPlan(cells, size, 3 - side, rival);
  // Any stone outside a rival plan leaves that entire counterattack intact.
  // Thus precisely one move both stops every counterattack and forces a win.
  const key = plan[0];
  const safe = order.slice(-empty).filter(i => rivals.every(line => line.includes(i)));
  assert.deepEqual(safe, [key]);
  const played = rivals[0].find(i => !rivals[1].includes(i));
  assert.equal(cells[played], 0);
  return { size, empty, cells, side, played, wins: [key] };
}

const wide = samples.filter(([size]) => size >= 9).map(position);
const boundary = small.map(([moves, played, wins]) => {
  const { cells, side } = rules.replay(5, moves, false);
  return { size: 5, empty: 25 - moves.length, cells, side, played, wins };
}).concat(samples.filter(([size]) => size === 7).map(position));

module.exports = { wide, boundary, verifyPlan };
