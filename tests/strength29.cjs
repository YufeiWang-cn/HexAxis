'use strict';
// A placement must keep both its original outcome and its before/after
// pair. Never exchange a difficult previously solved move for an easy one.
const assert = require('node:assert/strict');
const { wide } = require('./strength28.cjs');
const { corpus } = require('./corpus29.cjs');
const { scripts } = require('./strength24.cjs');
const revision = '1918a736572489faa5037e792e203e03bc6b5743';
const floors = {
  original35: {
    boards: 96, calls: 2135, winnable: 1400, roots: 1997, both: 1971,
    winning: 732, winsProven: 727, lossesProven: 1381, childLimit: 64000,
    missing: {
      5451132: [35],
      5451322: [0, 10, 14, 36, 39, 52, 57, 59, 60, 64, 68, 70, 76, 81, 91, 92, 94, 97, 102, 109, 114, 121, 130, 140, 153, 166]
    }, missingRootOnly: {
      5450719: [0, 2, 3, 6, 7, 8, 9, 10, 11, 13, 15, 16, 18, 19, 20, 21, 24, 25, 26, 28, 29, 30, 31, 32, 33, 34, 35, 38, 40, 41, 42, 44, 46, 47],
      5450920: [0, 2, 4, 6, 8, 10, 15, 16, 19, 23, 26, 27, 28, 30, 31, 34, 35, 40, 49, 54, 56, 60, 61, 62, 63, 65, 66, 68, 69, 71, 72, 73, 77, 79],
      5451132: [0, 2, 11, 18, 21, 22, 27, 29, 38, 41, 45, 47, 51, 56, 57, 59, 61, 73, 78, 82, 90, 93, 96, 101, 108, 110, 112, 113, 114, 115, 116, 117, 118, 120],
      5451335: [6, 11, 19, 28, 30, 35, 36, 42, 44, 45, 46, 48, 53, 56, 69, 72, 73, 88, 90, 94, 95, 96, 98, 101, 105, 111, 143, 147, 149, 154, 157, 158, 159, 165, 166]
    }
  },
  second35: {
    boards: 96, calls: 2065, winnable: 1540, roots: 1999, both: 1996,
    winning: 822, winsProven: 816, lossesProven: 1243, childLimit: 30000,
    missing: {
      8451124: [32, 43, 70],
      8451311: [50, 58, 62]
    }, missingRootOnly: {
      8450914: [3, 9, 11, 12, 14, 16, 17, 19, 21, 22, 25, 31, 33, 34, 38, 39, 40, 41, 42, 48, 51, 52, 53, 55, 58, 59, 61, 63, 65, 70, 75, 77, 78, 79],
      8451124: [3, 5, 6, 7, 9, 16, 20, 33, 39, 41, 54, 55, 56, 59, 60, 66, 68, 69, 78, 81, 83, 86, 97, 99, 103, 108, 113, 117, 119]
    }
  },
  tiny35: {
    boards: 240, calls: 280, winnable: 140, roots: 280, both: 280,
    winning: 72, winsProven: 72, lossesProven: 208, childLimit: 650,
    missing: {}, missingRootOnly: {}
  },
  audit35: {
    boards: 96, calls: 2170, winnable: 1505, roots: 2066, both: 2032,
    winning: 769, winsProven: 754, lossesProven: 1374, childLimit: 76000,
    missing: {
      9450908: [17, 21, 23, 29, 35],
      9451118: [70, 102, 103, 112],
      9451316: [43, 88, 127],
      9451319: [86, 99],
      9451337: [0, 4, 16, 22, 34, 51, 52, 53, 55, 58, 62, 76, 82, 85, 94, 96, 97, 104, 106, 107, 109, 119, 135, 143, 151, 155, 166, 168]
    }, missingRootOnly: {
      9450908: [0, 2, 3, 4, 5, 6, 11, 18, 19, 20, 30, 31, 38, 39, 42, 44, 45, 48, 50, 51, 53, 55, 68, 70, 72, 73, 76, 77, 80],
      9450913: [0, 8, 9, 10, 12, 15, 20, 21, 22, 23, 29, 30, 33, 37, 39, 41, 42, 50, 52, 53, 54, 58, 61, 62, 64, 67, 68, 69, 71, 73, 74, 76, 77, 79, 80],
      9451316: [1, 5, 6, 9, 11, 19, 27, 37, 39, 49, 51, 53, 63, 66, 71, 72, 78, 86, 93, 97, 108, 111, 115, 117, 135, 137, 141, 148, 150, 159, 162, 168]
    }
  },
  audit36: {
    boards: 96, calls: 2268, winnable: 1404, roots: 2268, both: 2264,
    winning: 571, winsProven: 567, lossesProven: 1697, childLimit: 27000,
    missing: {
      9460900: [6, 14],
      9461302: [20, 21]
    }, missingRootOnly: {}
  },
  holdout36: {
    boards: 96, calls: 2088, winnable: 1296, roots: 2088, both: 2035,
    winning: 545, winsProven: 515, lossesProven: 1520, childLimit: 80000,
    missing: {
      9760901: [41],
      9760920: [65, 73, 74],
      9761112: [19],
      9761132: [5, 8, 11, 13, 17, 19, 22, 30, 32, 33, 35, 36, 39, 55, 57, 58, 77, 79, 81, 86, 91, 92, 101, 114, 120],
      9761143: [1, 6, 10, 11, 14, 19, 21, 23, 28, 30, 36, 40, 44, 52, 54, 60, 64, 71, 72, 83, 106, 108, 111]
    }, missingRootOnly: {}
  },
  small36: {
    boards: 140, calls: 108, winnable: 36, roots: 72, both: 72,
    winning: 1, winsProven: 1, lossesProven: 107, childLimit: 850,
    missing: {}, missingRootOnly: {
      8960763: [0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 16, 17, 19, 20, 21, 22, 23, 24, 25, 27, 28, 31, 32, 35, 36, 37, 40, 41, 42, 44, 45, 46, 47, 48]
    }
  },
};

function verify(name, group, row) {
  const floor = floors[name], { coverage: c } = row;
  assert.equal(group.length, floor.boards, name);
  assert.equal(row.calls, (group.length - row.unknown) * group[0].empty, name);
  assert.equal(row.calls, floor.calls, name);
  assert.equal(row.winnable, floor.winnable, name);
  assert.equal(row.hits, floor.winnable, name);
  assert.equal(c.winning, floor.winning, name);
  assert.equal(c.winsProven + c.lossesProven, row.played, name);
  assert.ok(c.winsProven >= floor.winsProven && c.lossesProven >= floor.lossesProven, name);
  assert.deepEqual(c.zeroWins, [], name + ': no winning move verified');
  assert.ok(row.roots >= floor.roots && row.both >= floor.both, name);
  assert.ok(row.childNodes > 0 && row.childNodes <= floor.childLimit, name);
  for (const [seed, missing] of Object.entries(row.misses)) {
    for (const i of missing) assert.ok(floor.missing[seed]?.includes(i), [name, seed, i].join('/'));
  }
  for (const [seed, unpaired] of Object.entries(c.unpaired)) {
    for (const i of unpaired) assert.ok(floor.missing[seed]?.includes(i) ||
      floor.missingRootOnly[seed]?.includes(i), [name, 'pair', seed, i].join('/'));
  }
  for (const split of [row.sizes, row.kinds]) {
    assert.equal(Object.values(split).reduce((n, s) => n + s.calls, 0), row.calls);
    for (const s of Object.values(split)) assert.equal(s.hits, s.winnable);
  }
}

function measure(engine, reused, enforce = true) {
  const old = require('./corpus28.cjs').corpus();
  const groups = { original35: old.audit35, second35: old.holdout35, tiny35: old.small35, ...corpus() };
  const existing = { original35: reused?.audit35, second35: reused?.holdout35, tiny35: reused?.small35 };
  const output = {};
  for (const [name, group] of Object.entries(groups)) {
    const row = existing[name] || wide(engine, group);
    if (enforce) verify(name, group, row);
    const { sizes, kinds, coverage, incomplete, misses, ...counts } = row;
    const { unpaired, ...strata } = coverage;
    output[name] = { ...counts, ...strata };
  }
  return output;
}

function check(engine, reused) {
  console.log('v' + require('../package.json').version + ' played moves', JSON.stringify(measure(engine, reused)));
}
module.exports = { check };
if (require.main === module) {
  // Comparing requires local Git history. Normal CI uses only the checkout.
  if (process.argv.includes('--compare')) console.table(measure(scripts(revision), null, false));
  console.table(measure(require('../src/ai.js')));
}
