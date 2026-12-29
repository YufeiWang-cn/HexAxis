'use strict';
// Recompute with node tests/corpus25.cjs. Independent of the production engine.
const assert = require('node:assert/strict');
const { geometry } = require('./corpus.cjs');
const { solve } = require('./strength21-oracle.cjs');
const { positions27 } = require('./corpus22.cjs');
const { audit, extended } = require('./corpus24.cjs');

// Freeze the original set. Each empty cell becomes the requested move once.
function baseline() {
  const prior = ['audit', 'holdout', 'regressions'].flatMap(group => [...positions27(group)]);
  return [...prior, ...audit(), ...[28, 29, 30, 31].flatMap(extended).filter(p => p.wins !== null)];
}

// null records a work-limit stop, [] a forced loss. Keep both in the sample.
const labels = {
  431002: null, 431005: [11], 431007: [6, 12, 14, 16, 19, 21, 22, 23, 24, 27, 29, 30, 32, 33],
  431008: null, 431009: null, 431010: null, 431012: [13, 15, 22],
  431013: [5, 9, 10, 16, 17, 18, 19, 20, 23, 24, 25, 26, 27], 431015: null, 431017: null,
  431020: null, 431021: null, 431022: [], 431023: null, 431027: null, 431028: null, 431031: [30],
  431032: null, 431033: null, 431034: null, 431035: null, 431036: 'all', 431038: null,
  431040: [6, 11, 12, 13, 15, 18, 22], 431048: null, 431051: [], 431052: null, 431053: [37],
  431054: 'all', 431057: null, 431058: null, 431059: [8, 10], 431061: null, 431062: null,
  632000: [], 632001: null, 632002: null, 632003: null, 632004: null, 632005: null, 632006: [],
  632007: null, 632008: [22, 36, 37, 42], 632009: null, 632010: null, 632011: null, 632012: null,
  632013: null, 632014: null, 632015: null, 632016: null, 632017: null, 632018: null, 632019: null,
  632020: [], 632021: null, 632022: 'all', 632023: null, 632024: null, 632025: null, 632026: null,
  632027: null, 632028: null, 632029: 'all', 632030: [], 632031: [], 632032: [18], 632033: null,
  632034: null, 632035: null, 632036: [2, 3, 5, 10, 11, 16, 17, 18, 24, 25], 632037: null,
  632038: null, 632039: null, 632040: [], 632041: null, 632042: 'all', 632043: null, 632044: null,
  632045: null, 632046: null, 632047: null, 632048: [], 632049: [], 632050: null,
  632051: [36, 42, 43], 632052: null, 632053: null, 632054: null, 632055: null, 632056: 'all',
  632057: null, 632058: null, 632059: null, 632060: null, 632061: [], 632062: null, 632063: null,
};

function extension(empty) {
  assert.ok(empty === 31 || empty === 32);
  const boards = [];
  if (empty === 31) {
    boards.push(...extended(31).filter(p => p.wins === null));
  } else {
    const seven = geometry(7);
    for (let seed = 632000; boards.length < 64; seed++) {
      const board = seven.sample(seed, empty);
      if (board) boards.push({ ...board, seed });
    }
  }
  return boards.map(board => {
    const { seed, cells } = board;
    const legal = Array.from(cells.keys()).filter(i => !cells[i]);
    const wins = labels[seed] === 'all' ? legal : labels[seed];
    assert.ok(wins === null || Array.isArray(wins) && wins.every(i => legal.includes(i)) &&
      new Set(wins).size === wins.length, 'seed ' + seed);
    return { ...board, wins, played: legal[0] };
  });
}

module.exports = { baseline, extension };

if (require.main === module) {
  for (const empty of [31, 32]) {
    const limit = empty === 31 ? 120000 : 40000;
    const group = extension(empty);
    for (const board of group) {
      assert.deepEqual(solve(board, limit), board.wins, 'seed ' + board.seed);
    }
    const labeled = group.filter(board => board.wins !== null).length;
    console.log({ empty, limit, labeled, unknown: group.length - labeled, checked: empty * labeled });
  }
}
