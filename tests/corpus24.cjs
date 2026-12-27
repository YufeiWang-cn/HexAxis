'use strict';
const assert = require('node:assert/strict');
const { geometry } = require('./corpus.cjs');
const { solve } = require('./strength21-oracle.cjs');
const { holdout } = require('./corpus23.cjs');

// Independent winning sets. [] is a forced loss, null is unknown and
// 'all' stands for every legal move. Verify with node tests/corpus24.cjs.
const labels = {
  258001: null, 258005: null, 258013: [6, 26, 27], 258016: 'all', 258018: null, 258026: [12],
  258027: null, 258028: [], 258031: null, 258034: null, 258041: null, 258048: [], 258056: null,
  258063: null,
  259002: [3, 9, 12, 18, 21, 23, 29, 30, 35], 259003: 'all', 259007: null, 259010: null,
  259012: null, 259013: 'all', 259018: null, 259019: null, 259022: null,
  259023: [27, 30, 34, 37, 39, 40, 41, 42, 45, 46, 47, 48], 259025: 'all', 259027: null,
  259028: [11, 16, 17, 25, 29, 30, 35, 36, 42], 259029: null, 259031: [20, 24, 25, 27], 259032: null,
  259037: null, 259041: null, 259046: null, 259047: null, 259048: null, 259053: null, 259054: null,
  259062: null, 259066: [12, 17, 18, 19, 24],
  260001: null, 260002: null, 260004: [29, 42, 43], 260012: null, 260013: null, 260014: 'all',
  260015: null, 260017: [], 260020: [21, 22, 28, 42, 43], 260021: [5, 6, 25, 32], 260023: null,
  260024: null, 260025: [], 260026: 'all', 260028: null, 260029: null, 260031: null, 260032: null,
  260035: [8, 19, 32, 38], 260036: null, 260039: [37], 260044: [], 260045: null, 260046: null,
  260051: [25, 30, 31, 32, 36, 37, 40, 42, 43, 47], 260054: null, 260056: null, 260059: null,
  260060: [8, 17, 22, 28, 29, 30, 44, 45], 260062: null, 260063: null, 260065: null, 260066: null,
  431000: [5, 10, 18], 431001: [1, 2, 8, 9, 10, 23], 431002: null, 431003: 'all', 431004: [],
  431005: null, 431006: [15, 23, 24, 25, 29, 31, 32, 35], 431007: null, 431008: null, 431009: null,
  431010: null, 431011: [], 431012: null, 431013: null, 431014: [], 431015: null, 431016: [],
  431017: null, 431018: [13], 431019: [], 431020: null, 431021: null, 431022: null, 431023: null,
  431024: [], 431025: [], 431026: [], 431027: null, 431028: null,
  431029: [6, 12, 13, 19, 24, 25, 30, 31, 32], 431030: [], 431031: null, 431032: null, 431033: null,
  431034: null, 431035: null, 431036: null, 431037: 'all', 431038: null, 431039: [], 431040: null,
  431041: 'all', 431042: [4, 5, 9, 11, 12, 13, 17, 18, 19, 20, 22, 23, 29], 431043: [25, 30, 37],
  431044: [], 431045: [17], 431046: [23], 431047: [18], 431048: null, 431049: 'all', 431050: [12],
  431051: null, 431052: null, 431053: null, 431054: null, 431055: [], 431056: 'all', 431057: null,
  431058: null, 431059: null, 431060: 'all', 431061: null, 431062: null, 431063: [10, 13],
};

const seven = geometry(7);
function position(seed, empty, label) {
  const board = seven.sample(seed, empty);
  assert.ok(board, 'invalid position ' + seed);
  const moves = Array.from(board.cells.keys()).filter(index => !board.cells[index]);
  const wins = label === 'all' ? moves : label;
  assert.ok(wins === null || Array.isArray(wins) && wins.every(index => moves.includes(index)) &&
    new Set(wins).size === wins.length, 'invalid labels ' + seed);
  return { ...board, seed, wins, played: moves[0] };
}

function audit() {
  return [
    position(378020, 28, [10, 36, 37, 42, 43]),
    position(381133, 31, [24, 29, 31, 32, 36, 38, 40]),
    position(381152, 31, [6, 12, 13, 18])
  ];
}

function cacheBoard() {
  return { ...position(82152, 28, [19]), played: 13 };
}

// For 28–30 vacancies take exactly the boards where the 40,000-visit
// oracle stopped in v2.3.0. For the new 31-vacancy set take the first
// 64 eligible boards starting at seed 431000. Keep every unknown entry:
// the reference cost cap biases the labeled set toward easier positions.
function extended(empty) {
  assert.ok([28, 29, 30, 31].includes(empty));
  const next = empty === 31;
  const old = new Set(next ? [] : holdout(empty).map(p => p.seed));
  const boards = [];
  for (let count = 0, seed = next ? 431000 : 230000 + empty * 1000; count < 64; seed++) {
    if (!seven.sample(seed, empty)) continue;
    count++;
    if (!old.has(seed)) boards.push(position(seed, empty, labels[seed]));
  }
  return boards;
}

module.exports = { audit, cacheBoard, extended };

// Optional slower audit. Visit limits count BigInt solver decisions,
// not the production engine's bit-board probes. No AI module is loaded.
if (require.main === module) {
  for (const empty of [28, 29, 30, 31]) {
    const limit = empty === 31 ? 40000 : 120000;
    const group = extended(empty);
    for (const board of group) {
      assert.deepEqual(solve(board, limit), board.wins, 'seed ' + board.seed);
    }
    const labeled = group.filter(board => board.wins !== null).length;
    console.log({ empty, limit, labeled, unknown: group.length - labeled, checked: empty * labeled });
  }
  for (const board of audit().concat(cacheBoard())) {
    assert.deepEqual(solve(board, 120000), board.wins, 'seed ' + board.seed);
    console.log({ seed: board.seed, checked: board.empty });
  }
}
