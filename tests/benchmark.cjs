'use strict';
// A reproducible check of the boundary from nine empty cells to eight.
// All positions are generated locally. No game files or matches are needed.
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const ai = require('../src/ai.js');
const review = require('../src/review.js');
const report = require('../src/report.js');
const N = 5, cells = Array.from({ length: N * N }, (_, i) => i);
const seed = 20260504;
let state = seed;

function sample() {
  const shuffled = cells.slice();
  for (let i = 0; i < 16; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = i + Math.floor(state / 4294967296 * (25 - i));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, 16);
}

// Independent bit-board flood fill. Red connects the first and last
// row, blue the first and last column. Do not wrap at the left/right edge.
const full = (1 << 25) - 1;
const left = 1 | (1 << 5) | (1 << 10) | (1 << 15) | (1 << 20), right = left << 4;
function win(mask, side) {
  let group = mask & (side === 1 ? 31 : left);
  const end = side === 1 ? 31 << 20 : right;
  while (group) {
    if (group & end) return true;
    const near = ((group & ~right) << 1) | ((group & ~left) >>> 1) |
      (group << 5) | (group >>> 5) | ((group & ~right) >>> 4) | ((group & ~left) << 4);
    const more = group | (near & mask);
    if (more === group) break;
    group = more;
  }
  return false;
}

function oracle(moves) {
  const memo = new Map(), stones = [0, 0, 0];
  moves.forEach((v, k) => { stones[1 + k % 2] |= 1 << v; });

  function force(red, blue, side) {
    const key = red * (1 << 25) + blue;
    if (memo.has(key)) return memo.get(key);
    const us = side === 1 ? red : blue, them = side === 1 ? blue : red;
    const empty = full & ~(us | them);
    let block = 0;
    for (let p = empty; p; p &= p - 1) {
      const cell = p & -p;
      if (win(us | cell, side)) return true;
      if (win(them | cell, 3 - side)) block |= cell;
    }
    if (block && (block & (block - 1))) return false;
    for (let p = block || empty; p; p &= p - 1) {
      const cell = p & -p;
      if (!force(side === 1 ? red | cell : red, side === 2 ? blue | cell : blue, 3 - side)) {
        memo.set(key, true);
        return true;
      }
    }
    memo.set(key, false);
    return false;
  }
  const free = cells.filter(i => !((stones[1] | stones[2]) & (1 << i)));
  return free.filter(i => {
    const red = stones[1] | (1 << i);
    return win(red, 1) || !force(red, stones[2], 2);
  });
}

const seen = new Set();
const counts = { seed, positions: 0, mixed: 0, uniqueWin: 0, wrongMove: 0,
  wrongBest: 0, noWinningBest: 0, wrongChart: 0, wrongProof: 0 };
for (let trials = 0; seen.size < 1000 && trials < 12000; trials++) {
  const moves = sample();
  let board;
  try { board = rules.replay(N, moves, false); } catch { continue; }
  const key = board.cells.join('');
  if (board.winner || seen.has(key) || [1, 2].some(s => review.route(board.cells, N, s).wins.length)) continue;
  seen.add(key);
  counts.positions++;
  const wins = oracle(moves);
  if (!wins.length || wins.length === 9) continue;
  counts.mixed++;
  if (wins.length === 1) counts.uniqueWin++;
  const play = ai.chooseMove(board.cells, N, 1, { level: 'hard' });
  if (!wins.includes(play.index)) counts.wrongMove++;
  const scan = ai.chooseMove(board.cells, N, 1, { level: 'hard', analysis: true, timeMs: 800 });
  if (review.timeline()(N, moves, 16, scan)[16].score < 0) counts.wrongChart++;
  const timeline = review.timeline(ai.evaluate, 500);
  let top = 0, correct = 0;
  for (const cell of cells) {
    if (board.cells[cell]) continue;
    const line = [...moves, cell], points = timeline(N, line);
    const row = report.grade(points, N, line, 16, false);
    if (points[17].winner !== (wins.includes(cell) ? 1 : 2)) counts.wrongProof++;
    if (row.grade === 0) {
      top++;
      if (wins.includes(cell)) correct++;
    }
  }
  if (top !== correct) counts.wrongBest++;
  if (!correct) counts.noWinningBest++;
}
console.log(counts);
assert.equal(counts.positions, 1000);
assert.equal(counts.mixed, 497);
assert.equal(counts.uniqueWin, 92);
for (const name of ['wrongMove','wrongBest','noWinningBest','wrongChart','wrongProof']) {
  assert.equal(counts[name], 0, name);
}
