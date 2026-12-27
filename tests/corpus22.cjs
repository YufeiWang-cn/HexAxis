'use strict';
const assert = require('node:assert/strict');
const { geometry } = require('./corpus.cjs');

// All winning placements, zero based. [] = forced loss, 'all' = any
// legal move wins. Recompute with node tests/corpus22.cjs. The reference
// solver runs independently of the engine. Four known regressions are
// kept separate from the audit and the first 64 eligible holdout boards.
const labels = {
  61215: [27, 32], 52206: [22, 23, 31], 52274: [12, 16, 28], 52375: [17, 26],
  61300: [], 61301: 'all', 61302: [29, 33, 36], 61303: [], 61304: [],
  61305: [3, 4, 5, 10, 11, 16, 17, 18, 20, 37], 61306: [35], 61307: [24],
  61308: [27, 33, 34, 36, 40, 41, 46, 47, 48], 61309: [], 61310: 'all', 61311: [28, 35, 36],
  61312: [11], 61313: [22, 23, 24, 29, 30, 36, 43], 61314: [], 61315: [29],
  61316: [18, 19, 25, 26, 30, 31, 36], 61317: [4, 6, 10, 11, 12, 16, 17, 18, 19, 30],
  61318: 'all', 61319: 'all', 61320: 'all', 61321: [17, 21, 28], 61322: 'all', 61323: [],
  61324: 'all', 61325: [21, 23, 29, 30, 42], 61326: [13, 20, 26, 32, 33, 37, 38, 39, 46],
  61327: [35, 38, 42, 44, 46], 61328: [], 61329: 'all', 61330: [], 61331: [36, 38, 45],
  61332: [9, 10, 17, 18, 20, 24, 25, 31], 61333: 'all', 61334: [], 61335: 'all', 61336: 'all',
  61337: 'all', 61338: [], 61339: [], 61340: 'all', 61341: [], 61342: [30], 61343: [],
  61344: 'all', 61345: [7, 11, 19, 20, 22, 23, 24, 29, 30, 35], 61346: 'all', 61347: [],
  61348: [6, 9, 12], 61349: [], 61350: [2, 4, 9], 61351: [], 61352: [13, 19],
  61353: [5, 10, 11, 15, 17, 18, 27, 28, 33, 34, 40], 61354: 'all', 61356: [], 61357: [],
  61358: 'all', 61359: [8, 14, 16, 27, 31, 37, 38, 39, 40, 45], 61360: [], 61361: 'all',
  61362: 'all', 61363: [],
  71300: 'all', 71301: [6, 13, 17, 22, 28, 29], 71302: 'all', 71303: [19, 25, 31, 32, 33],
  71304: [12, 19], 71305: [], 71306: 'all', 71309: [], 71310: [], 71311: [9, 14, 15, 16, 21],
  71312: [14, 15, 16, 17, 22, 23], 71313: [], 71314: [], 71315: 'all', 71316: 'all',
  71317: [6, 20, 25, 26, 34, 36, 38, 40, 41, 42, 43, 45, 47], 71318: [], 71319: [1, 2, 4, 8, 14],
  71320: 'all', 71321: 'all', 71322: 'all', 71323: 'all', 71324: 'all', 71325: [24, 36], 71326: 'all',
  71327: [15, 23, 29, 30, 36, 37, 42], 71328: [], 71329: [], 71330: [33, 36, 38, 39, 43, 46],
  71331: 'all', 71332: 'all', 71333: [], 71334: [],
  71335: [20, 22, 24, 25, 26, 27, 30, 31, 32, 38, 40, 43, 44], 71336: [3, 12, 18], 71337: [],
  71339: [24], 71340: [24, 25, 31, 35, 39], 71341: [], 71342: 'all', 71343: [24, 28, 35],
  71344: [15], 71345: [16], 71346: [], 71347: [], 71348: [17, 18, 25],
  71349: [26, 31, 32, 33, 36, 38, 43], 71350: 'all', 71351: [], 71352: [],
  71353: [5, 12, 17, 21, 28], 71354: [], 71355: [19, 23, 25, 28, 29, 30, 32, 35], 71356: [], 71357: [],
  71358: [0, 3, 4, 6, 7, 10, 12, 16, 17, 21, 23, 24, 29, 30, 31, 32, 35, 36, 39], 71359: [23, 25, 29, 30, 31],
  71360: 'all', 71361: 'all', 71362: [10, 11, 14, 17, 18, 22, 36, 42, 43], 71363: [],
  71364: 'all', 71365: 'all', 71366: [14, 21, 23, 26, 29, 31, 33, 35]
};

function* positions27(group) {
  const { sample } = geometry(7);
  const first = group === 'audit' ? 61300 : 71300;
  const extra = [61215, 52206, 52274, 52375];
  const count = { audit: 63, holdout: 64, regressions: extra.length }[group];
  assert.ok(count);
  for (let i = 0, kept = 0; kept < count; i++) {
    const seed = group === 'regressions' ? extra[i] : first + i;
    const board = sample(seed, 27);
    if (!board) continue;
    const moves = Array.from(board.cells.keys()).filter(index => !board.cells[index]);
    const wins = labels[seed] === 'all' ? moves : labels[seed];
    assert.ok(wins && wins.every(index => moves.includes(index)), 'seed ' + seed);
    assert.equal(new Set(wins).size, wins.length);
    kept++;
    yield { ...board, seed, wins, played: group === 'holdout' ? moves[0] : undefined };
  }
}

const fork = mask => !!(mask & (mask - 1n));

// Prove a short forced win without calling the engine. With no immediate
// win for either side, a fork suffices. A single threat can also force a
// reply, after which we check for a fork (win within five plies).
function widePuzzle(size, seed, board) {
  const { sample, threats, bits } = board;
  const empty = Math.round(size ** 2 * (.36 + (seed % 19) / 100));
  const position = sample(seed, empty);
  if (!position) return;
  const { mine, rival, side, free } = position;
  const moves = bits.filter(bit => bit & free);
  const answers = moves.map(bit => [bit, threats(rival | bit, 3 - side, free ^ bit)])
    .filter(([, wins]) => fork(wins));
  if (!answers.length) return;
  const wins = [], losses = [];
  let attack = false;
  for (const bit of moves) {
    const remaining = free ^ bit;
    const forcing = threats(mine | bit, side, remaining);
    if (fork(forcing)) {
      attack = true;
      wins.push(bits.indexOf(bit));
      continue;
    }
    // The enemy can reply with a fork if our move neither blocks that
    // tactic nor creates a threat outside the fork's first square.
    if (answers.some(([key, replies]) => key !== bit && !(forcing & ~key) && fork(replies & ~bit))) {
      losses.push(bits.indexOf(bit));
      continue;
    }
    // The only surviving defense must itself force a block. Its next
    // attack must stop all newly created threats while making a fork.
    if (!forcing) return;
    const space = remaining ^ forcing, danger = threats(rival | forcing, 3 - side, space);
    if (!moves.some(next => (space & next) && !(danger & ~next) &&
      fork(threats(mine | bit | next, side, space ^ next)))) return;
    wins.push(bits.indexOf(bit));
  }
  if (wins.length !== 1 || !losses.length) return;
  return { ...position, seed, group: attack ? 'attack' : 'defense', wins, played: losses[0] };
}

// First ten of each kind per size starting at 22000000 + 100000 * size.
// Store only the seeds. Rebuild and verify every legal move in CI.
const large = [
  [9, 'attack', 22900613, 22900890, 22901347, 22901747, 22901788, 22902002, 22902071, 22902718, 22905735, 22906192],
  [9, 'defense', 22903935, 22906994, 22907084, 22908566, 22911325, 22921734, 22923272, 22927236, 22927756, 22929928],
  [11, 'attack', 23100548, 23101568, 23102291, 23102652, 23102981, 23106263, 23107193, 23108655, 23108829, 23109022],
  [11, 'defense', 23100869, 23105105, 23108541, 23109112, 23118345, 23120322, 23123647, 23126670, 23127030, 23136590],
  [13, 'attack', 23302265, 23303539, 23317713, 23323148, 23324723, 23328925, 23352428, 23353628, 23362213, 23364681],
  [13, 'defense', 23312907, 23314371, 23333083, 23334432, 23384440, 23392117, 23400842, 23427000, 23433165, 23484688]
];
function* widePositions() {
  for (const [size, group, ...seeds] of large) {
    const board = geometry(size);
    for (const seed of seeds) {
      const puzzle = widePuzzle(size, seed, board);
      assert.equal(puzzle?.group, group, 'seed ' + seed);
      yield puzzle;
    }
  }
}

module.exports = { positions27, widePositions };

if (require.main === module) {
  const { solve } = require('./strength21-oracle.cjs');
  for (const group of ['audit', 'holdout', 'regressions']) {
    let checked = 0;
    for (const board of positions27(group)) {
      assert.deepEqual(solve(board), board.wins, 'seed ' + board.seed);
      checked += board.empty;
    }
    console.log({ group, checked });
  }
}
