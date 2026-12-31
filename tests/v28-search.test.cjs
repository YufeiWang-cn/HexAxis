'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { search } = require('./strength23.cjs');
const { baseline } = require('./corpus25.cjs');
const { audit } = require('./corpus23.cjs');

const pool = [...baseline(), ...audit()];
const board = seed => pool.find(p => p.seed === seed);
const dynamic = { chooseMove(cells, size, side, { timeMs, ...options }) {
  return ai.chooseMove(cells, size, side, options);
} };

function verifyBudget(result, cap = Infinity) {
  const { bitNodes, probeLog } = result.stats;
  assert.equal(probeLog.reduce((n, log) => n + log.visits, 0), bitNodes);
  assert.ok(bitNodes <= Math.floor(cap / 128) * 128);
  return probeLog;
}

test('27 vacancies retain the opening ranks for the second-pass block in play', () => {
  const p = board(52206);
  for (const step of [.5, .7, 1, 1.3]) {
    const r = search(dynamic, p, false, { timeMs: 1170, step });
    assert.equal(r.proven, p.side);
    assert.equal(r.index, 23);
    assert.ok(r.depth >= 2 && r.stats.playedProbes === 0);
    assert.ok(verifyBudget(r).some(l => l.index === r.index && l.stop === 'proved'));
  }
  const short = search(ai, p, false, { timeMs: 800, step: 1 });
  assert.equal(short.proven, p.side);
});

test('a promoted counter has to prove itself and can resume after the local deadline', () => {
  const p = { ...board(82255), played: 0 };
  const r = search(ai, p, true, { timeMs: 350, step: 1.1 });
  assert.equal(r.played.proven, 3 - p.side);
  assert.equal(r.played.pv[1], r.index);
  assert.equal(r.proven, p.side);
  const counters = verifyBudget(r).filter(l => l.index === r.index);
  assert.equal(counters.at(-2).stop, 'time');
  const last = counters.at(-1);
  assert.ok(last.resumed && last.stop === 'proved' && !last.supplement);
  assert.ok(last.entries >= counters.at(-2).entries);

  const cap = 16385;
  const limited = search(ai, p, true, { timeMs: 800, step: 1.3, cap });
  verifyBudget(limited, cap);
  assert.equal(limited.played.proven, 3 - p.side);
  assert.equal(limited.proven, undefined);
});

test('all played moves leave time for the single winning counter in a wide defense set', () => {
  const p = board(82255);
  for (const [timeMs, step] of [[800, 1.3], [1600, 1]]) {
    for (const [played, cell] of p.cells.entries()) {
      if (cell) continue;
      const r = search(ai, { ...p, played }, true, { timeMs, step });
      assert.deepEqual(p.wins, [r.index]);
      assert.equal(r.proven, p.side);
      const log = verifyBudget(r);
      if (timeMs === 1600) assert.ok(r.played?.proven);
      if (played === 44 && timeMs === 1600) {
        const first = log.findIndex(l => l.index === played);
        const win = log.findIndex(l => l.index === r.index && l.stop === 'proved');
        const next = log.findIndex(l => l.index === played && l.resumed);
        assert.ok(first >= 0 && first < win && win < next);
      }
    }
  }
});

test('a requested move inside the narrow defense set cannot starve the static runner-up', () => {
  const p = board(61215);
  const defenses = [23, 27, 32, 33, 34, 39, 42];
  for (const played of defenses) {
    for (const timeMs of [350, 1170]) {
      const r = search(ai, { ...p, played }, true, { timeMs, step: 1 });
      assert.deepEqual(r.mustPlay, defenses);
      assert.ok(p.wins.includes(r.index));
      verifyBudget(r);
      if (timeMs === 1170) {
        assert.equal(r.proven, p.side);
        assert.ok(r.played?.proven);
      }
    }
  }
});
