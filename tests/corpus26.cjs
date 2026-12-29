'use strict';
// node tests/corpus26.cjs recomputes all labels with independent BigInt search.
// Store every stop as null. [] means all legal placements lose.
const assert = require('node:assert/strict');
const { geometry } = require('./corpus.cjs');
const { extension } = require('./corpus25.cjs');
const { solve } = require('./strength21-oracle.cjs');

const labels = {
  632001: [], 632002: [16, 17, 30, 32], 632003: null, 632004: null, 632005: null, 632007: null,
  632009: null, 632010: null, 632011: [27, 33], 632012: [5, 11, 12, 17, 19, 24, 31, 37], 632013: null,
  632014: null, 632015: [], 632016: null, 632017: null, 632018: null, 632019: null, 632021: null,
  632023: null, 632024: null, 632025: null, 632026: null, 632027: null, 632028: null, 632033: null,
  632034: null, 632035: null, 632037: null, 632038: null, 632039: null, 632041: null, 632043: null,
  632044: null, 632045: null, 632046: null, 632047: null, 632050: null, 632052: null, 632053: null,
  632054: null, 632055: null, 632057: null, 632058: [24], 632059: [], 632060: null, 632062: null,
  632063: null,
  2607000: null, 2607001: null, 2607002: null, 2607003: [17, 18, 19, 23, 24, 25, 29], 2607004: null,
  2607005: null, 2607006: null, 2607007: null, 2607008: [], 2607009: null, 2607010: null, 2607011: null,
  2607012: null, 2607013: null, 2607014: null, 2607015: null, 2607016: [], 2607017: null, 2607018: null,
  2607019: null, 2607020: null, 2607021: null, 2607022: null, 2607023: null, 2609001: 'all', 2609002: [],
  2609003: [26, 30, 34, 35, 64], 2609004: [42], 2609006: [55, 59, 64], 2609008: [13], 2609010: 'all',
  2609011: [14, 15, 22, 23, 31], 2609012: 'all', 2609013: [55, 63, 64, 66, 75], 2609014: [22, 27, 36],
  2609015: [], 2609017: [], 2609018: null, 2609019: 'all',
  2609020: [4, 5, 6, 11, 12, 13, 14, 16, 31, 56, 65], 2609021: [6, 7, 15, 49, 65], 2609022: 'all',
  2609023: null, 2609025: null, 2609026: 'all', 2609027: [55], 2609028: [12, 15, 22, 30],
  2609029: [16, 34, 72],
  2611000: [], 2611001: [], 2611002: [], 2611004: [40, 52, 68, 69, 78, 79, 80, 88, 89],
  2611009: [48, 60, 70, 94, 105], 2611010: [], 2611013: 'all', 2611016: [], 2611017: null, 2611018: [],
  2611019: [], 2611021: 'all', 2611022: [], 2611024: [39, 47, 58], 2611025: [32], 2611026: 'all',
  2611027: [46, 47, 57], 2611028: 'all', 2611030: 'all', 2611032: [26, 30, 40], 2611034: 'all',
  2611040: [25, 41, 50, 51, 52, 60, 68], 2611041: [], 2611042: [19, 38, 49], 2613001: [],
  2613003: [24, 82, 88, 90, 102], 2613006: 'all', 2613010: 'all', 2613013: 'all', 2613015: 'all',
  2613017: [], 2613019: 'all', 2613020: 'all', 2613025: [], 2613029: [2, 4, 16],
  2613030: [12, 49, 76, 90, 101, 134, 155], 2613034: [156], 2613036: [130], 2613037: [], 2613039: [162],
  2613043: 'all', 2613047: [47, 57, 59, 68, 82], 2613048: [], 2613050: 'all', 2613051: [], 2613056: [],
  2613058: 'all', 2613061: 'all',
  2727000: [2, 8, 17, 19, 20, 25, 27], 2727001: [15, 16, 17, 18, 22, 23, 24, 29, 35], 2727002: 'all',
  2727003: [19, 23, 26, 30, 32, 34, 39], 2727004: [12, 17, 18, 19, 24], 2727005: [5, 17, 20, 25, 27],
  2727006: 'all', 2727007: null, 2727008: [], 2727009: [], 2727010: [], 2727011: null, 2727012: null,
  2727013: [12, 17, 19, 28, 30], 2727014: [17, 18, 24, 31, 35, 38], 2727015: [16, 17, 19, 23, 25],
  2727016: 'all', 2727017: [24], 2727018: 'all', 2727019: [4, 6, 7, 8, 11, 13, 15], 2727020: null,
  2727021: [4, 6, 7, 8, 9, 14, 15, 16, 19, 22, 29, 42], 2727022: null, 2727024: [4, 10, 14, 16, 21],
  2727025: null, 2727026: null, 2727027: [12, 18], 2727028: [], 2727029: [31, 36, 42], 2727030: 'all',
  2727031: [], 2727032: 'all',
  2728000: [], 2728001: [], 2728002: 'all', 2728003: [3, 4, 23], 2728004: null, 2728005: [],
  2728006: [5, 6, 13, 16, 17, 18, 19, 24, 25, 31], 2728007: [], 2728008: [10, 32, 37], 2728009: 'all',
  2728010: 'all', 2728011: [23, 36], 2728012: [], 2728013: 'all',
  2728014: [9, 17, 22, 23, 29, 30, 31, 36, 42, 43], 2728015: 'all', 2728016: null,
  2728017: [1, 2, 28, 29, 35], 2728018: [], 2728019: [46], 2728020: [], 2728021: [6, 18, 23, 25, 30],
  2728022: [], 2728023: [], 2728024: [12], 2728025: [25, 31], 2728026: [25], 2728027: null, 2728028: null,
  2728029: [16, 24, 30, 39, 44], 2728031: [4, 10, 11],
  2728032: [5, 6, 12, 18, 20, 24, 25, 36, 37, 38, 42, 43, 44],
};

function sampled(size, empty, start, count) {
  const g = geometry(size), boards = [];
  for (let seed = start; boards.length < count; seed++) {
    const p = g.sample(seed, empty);
    if (p) boards.push({ ...p, seed });
  }
  return boards;
}

function labeled(p) {
  const legal = Array.from(p.cells.keys()).filter(i => !p.cells[i]);
  const result = labels[p.seed];
  const wins = result === 'all' ? legal : result;
  assert.ok(wins === null || Array.isArray(wins) && wins.every((i, k) =>
    legal.includes(i) && (k === 0 || wins[k - 1] < i)), 'seed ' + p.seed);
  return { ...p, wins, played: legal[0] };
}

// No overlap with the original 6,205 labelled placements. Give only the
// unresolved 32-cell positions from the previous release a larger allowance.
const retried = () => extension(32).filter(p => p.wins === null).map(labeled);
const boundary = () => [7, 9, 11, 13].flatMap(size =>
  sampled(size, 33, 2600000 + size * 1000, 24)).map(labeled);
const holdout = () => [27, 28].flatMap(empty =>
  sampled(7, empty, 2700000 + empty * 1000, 32)).map(labeled);

module.exports = { retried, boundary, holdout };

if (require.main === module) {
  const seeds = new Set();
  for (const [group, limit] of [[retried, 120000], [boundary, 25000], [holdout, 40000]]) {
    const boards = group();
    for (const p of boards) {
      assert.ok(!seeds.has(p.seed));
      seeds.add(p.seed);
      assert.deepEqual(solve(p, limit), p.wins, 'seed ' + p.seed);
    }
    const known = boards.filter(p => p.wins !== null);
    console.log({ group: group.name, limit, known: known.length, unknown: boards.length - known.length });
  }
  assert.equal(seeds.size, Object.keys(labels).length);
}
