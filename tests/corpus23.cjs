'use strict';
const assert = require('node:assert/strict');
const { geometry } = require('./corpus.cjs');
const { solve } = require('./strength21-oracle.cjs');

const seven = geometry(7);
const limit = 40000;
const fork = mask => !!(mask & (mask - 1n));

// For each winning first move require a reply that prevents a win within
// five plies. After that reply the mover must lack an immediate win and
// cannot make an unanswerable fork on ply three. The BigInt solver supplies
// the actual winner, this check only bounds how early a win can be forced.
function needsSeven({ side, mine, rival, free }, wins, { threats, bits }) {
  const moves = bits.filter(bit => free & bit);
  return wins.every(index => {
    const own = mine | bits[index], remaining = free ^ bits[index];
    return moves.some(reply => {
      if (!(remaining & reply)) return false;
      const after = remaining ^ reply;
      if (threats(own, side, after)) return false;
      const danger = threats(rival | reply, 3 - side, after);
      return !moves.some(next => (after & next) && !(danger & ~next) &&
        fork(threats(own | next, side, after ^ next)));
    });
  });
}

// For each occupancy start at 230000 + 1000 * empty and keep the first
// 64 non-terminal boards without immediate wins. No engine score is used
// in this selection. The reference work cap favors tractable boards, so
// record all exclusions (null), forced losses ([]) and positions where
// every move wins ('all').
const labels = {
  258000: [], 258001: null, 258002: [], 258003: [6], 258004: [17, 23, 32], 258005: null, 258006: [],
  258007: [], 258008: 'all', 258009: [], 258010: [], 258011: [5, 11, 12, 24, 32], 258012: [11],
  258013: null, 258014: [], 258015: [], 258016: null, 258017: [3, 5, 10, 11, 44], 258018: null,
  258019: 'all', 258020: [], 258021: 'all', 258022: 'all', 258023: 'all', 258024: 'all', 258025: [],
  258026: null, 258027: null, 258028: null, 258029: [], 258030: [], 258031: null,
  258032: [10, 11, 17, 31, 32, 33, 38], 258033: [], 258034: null, 258035: [], 258036: 'all',
  258037: [24, 31], 258038: [], 258039: [12], 258040: [24], 258041: null, 258042: [13], 258043: [],
  258045: [12, 13, 19, 33, 34], 258046: 'all', 258047: [], 258048: null, 258049: 'all',
  258050: [24, 36, 37, 42], 258051: [], 258052: [], 258053: [25, 38, 39, 46], 258054: 'all',
  258055: [40, 47], 258056: null, 258057: [], 258058: [24, 37, 38], 258059: 'all', 258060: [],
  258061: [], 258062: [5, 11, 12, 18, 19], 258063: null, 258064: 'all',
  259000: [], 259001: [], 259002: null, 259003: null, 259004: [], 259006: [], 259007: null,
  259008: [], 259009: [], 259010: null, 259011: [], 259012: null, 259013: null, 259015: 'all',
  259016: 'all', 259017: [8, 14, 15, 17, 20, 21, 24, 27], 259018: null, 259019: null, 259020: [],
  259021: [37, 42, 44], 259022: null, 259023: null, 259024: 'all', 259025: null,
  259026: [27, 33, 34, 36, 38, 39, 40, 43, 45], 259027: null, 259028: null, 259029: null,
  259030: [13, 18, 20], 259031: null, 259032: null, 259034: [],
  259035: [19, 23, 24, 25, 26, 29, 30, 31, 39, 40, 47], 259036: [11], 259037: null, 259038: 'all',
  259039: [], 259040: [19, 25, 32, 36, 37], 259041: null, 259042: [26, 34, 37], 259043: 'all',
  259044: [12, 18, 19, 26, 27, 33, 34, 40, 41, 47], 259045: [], 259046: null, 259047: null,
  259048: null, 259049: [9, 10, 16], 259050: [], 259051: [], 259052: [], 259053: null, 259054: null,
  259055: 'all', 259056: [], 259057: [6, 19, 22], 259058: [10], 259059: [], 259060: 'all',
  259061: [], 259062: null, 259063: 'all', 259064: [], 259065: 'all', 259066: null,
  260000: [17], 260001: null, 260002: null, 260003: [], 260004: null, 260005: 'all',
  260006: [2, 3, 10, 16, 24, 30, 42], 260007: [15, 23, 29], 260008: [44], 260009: [], 260010: [],
  260011: [], 260012: null, 260013: null, 260014: null, 260015: null, 260016: [], 260017: null,
  260018: [], 260019: 'all', 260020: null, 260021: null, 260022: 'all', 260023: null, 260024: null,
  260025: null, 260026: null, 260027: [], 260028: null, 260029: null, 260030: [], 260031: null,
  260032: null, 260033: [22, 35, 36], 260034: [16, 23, 24, 29], 260035: null, 260036: null,
  260037: [], 260038: [9, 10, 14, 15, 19, 21, 22, 24, 28, 29, 31, 35, 36, 37, 42, 43, 44],
  260039: null, 260040: [15, 16, 31, 32, 36, 38, 39, 42, 45], 260041: [33, 39, 40, 47], 260042: [],
  260043: [], 260044: null, 260045: null, 260046: null, 260047: 'all', 260048: [18], 260050: 'all',
  260051: null, 260053: [], 260054: null, 260055: [9], 260056: null, 260057: [], 260058: [6, 19],
  260059: null, 260060: null, 260061: [13, 19], 260062: null, 260063: null, 260065: null,
  260066: null
};

function audit() {
  return [
    [82152, [19]],
    [82255, [23]],
    [82336, [3, 8, 16, 18, 24, 29], 36],
    [82457, [7, 8, 9, 14, 15, 16, 21, 23, 24, 25, 29, 36, 37, 42, 43], 47]
  ].map(([seed, wins, played]) => ({ ...seven.sample(seed, 28), seed, wins, played }));
}

function interruptions() {
  return [
    { ...seven.sample(608, 25), seed: 608, wins: [], played: 22, must: [27, 33, 34], profile: { step: 3 } },
    { ...seven.sample(713, 27), seed: 713, wins: [], played: 23, must: [19], profile: { cap: 4096 } }
  ];
}

function holdout(empty, verify = false) {
  const boards = [];
  for (let seed = 230000 + 1000 * empty, count = 0; count < 64; seed++) {
    const board = seven.sample(seed, empty);
    if (!board) continue;
    count++;
    const moves = Array.from(board.cells.keys()).filter(i => !board.cells[i]);
    const wins = labels[seed] === 'all' ? moves : labels[seed];
    assert.notEqual(wins, undefined, 'seed ' + seed);
    if (verify) assert.deepEqual(solve(board, limit), wins, 'seed ' + seed);
    if (!wins) continue;
    assert.equal(new Set(wins).size, wins.length);
    assert.ok(wins.every(i => moves.includes(i)));
    boards.push({ ...board, seed, wins, played: moves[0] });
  }
  return boards;
}

// First four mixed boards per size from seed 2300000 + 10000 * size,
// cycling through 28–30 vacancies. Solve every move anew in CI. The
// restriction to seven-ply or longer wins is a separate tactical test.
function widePositions() {
  const groups = [
    [9, 2390012, 2390013, 2390014, 2390019],
    [11, 2410005, 2410034, 2410053, 2410062],
    [13, 2430009, 2430013, 2430058, 2430112]
  ];
  const positions = [];
  for (const [size, ...seeds] of groups) {
    const first = 2300000 + 10000 * size;
    const board = geometry(size);
    for (const seed of seeds) {
      const position = board.sample(seed, 28 + (seed - first) % 3);
      const wins = solve(position, 10000);
      assert.ok(wins?.length && wins.length < position.empty, 'seed ' + seed);
      assert.ok(needsSeven(position, wins, board), 'seed ' + seed);
      const played = position.cells.findIndex((v, i) => !v && !wins.includes(i));
      positions.push({ ...position, seed, wins, played });
    }
  }
  return positions;
}

module.exports = { audit, interruptions, holdout, widePositions };

// Optional slower verification of all accepted labels and work exclusions.
if (require.main === module) {
  for (const empty of [28, 29, 30]) {
    const accepted = holdout(empty, true).length;
    console.log({ empty, accepted, excluded: 64 - accepted, checked: empty * accepted });
  }
  for (const board of audit().concat(interruptions())) {
    assert.deepEqual(solve(board), board.wins, 'seed ' + board.seed);
    console.log({ seed: board.seed, checked: board.empty });
  }
  console.log({ wide: widePositions().length });
}
