'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { createChildProbe } = require('../src/search.js');
const { winningPath } = require('../src/rules.js');
const { geometry } = require('./corpus.cjs');
const { positions27 } = require('./corpus22.cjs');
const { search } = require('./strength23.cjs');
const { holdout } = require('./corpus23.cjs');
const { extended } = require('./corpus24.cjs');

const seven = geometry(7);
const pool = [
  ...['audit', 'holdout', 'regressions'].flatMap(group => [...positions27(group)]),
  ...holdout(28), ...[29, 30].flatMap(extended)
];
const board = (seed, played) => ({ ...pool.find(p => p.seed === seed), played });

test('27- and 29-vacancy leader changes retain a proved win under slower clocks', () => {
  for (const [seed, step, analysis, index] of [
    [71335, 1, true, 43], [259002, .7, true, 21], [259002, 1.3, false, 21]
  ]) {
    const p = board(seed, 0), shared = { chooseMove: ai.createSearch() };
    for (const timeMs of [350, 800, 2000, 5000]) {
      const cold = search(ai, p, analysis, { timeMs, step });
      assert.equal(cold.index, index);
      assert.equal(cold.proven, p.side);
      assert.ok(cold.stats.childProbes > 0);
      assert.equal(cold.stats.probeLog.reduce((n, item) => n + item.visits, 0), cold.stats.bitNodes);
      const warm = search(shared, p, analysis, { timeMs, step });
      assert.equal(warm.proven, p.side);
      assert.ok(p.wins.includes(warm.index));
      if (timeMs > 350) assert.ok(warm.stats.reusedProofs);
    }
  }
});

test('the previous leader pair can recover a unique forced defense within 4096 visits', () => {
  const p = board(258040, 1);
  assert.deepEqual(p.wins, [24]);
  for (const analysis of [false, true]) {
    const r = search(ai, p, analysis, { timeMs: 350, cap: 4096 });
    assert.equal(r.proven, p.side);
    assert.equal(r.index, 24);
    assert.ok(r.mustPlay?.includes(24) || !analysis);
  }
});

test('played probes expand with spare time, respect the global limit and resume unfinished work', () => {
  const near = board(71320, 42);
  const clipped = search(ai, near, true, { cap: 32769 });
  assert.equal(clipped.stats.bitNodes, 32768);
  assert.equal(clipped.played?.proven, undefined);
  const result = search(ai, near, true, { timeMs: 350 });
  assert.equal(result.played.proven, near.side);
  assert.ok(result.stats.bitNodes > clipped.stats.bitNodes);
  assert.equal(result.index, clipped.index);
  assert.equal(result.stats.playedProbes, 1);
  assert.equal(search(ai, near, false, {}).stats.playedProbes, 0);

  const hard = board(71320, 2);
  const short = search(ai, hard, true, { timeMs: 350 });
  const long = search(ai, hard, true, { timeMs: 800 });
  assert.equal(short.played?.proven, undefined);
  assert.equal(long.played.proven, hard.side);
  assert.ok(long.stats.bitNodes > short.stats.bitNodes);

  const interrupted = board(52274, 12);
  const resumed = search(ai, interrupted, true, { timeMs: 350 });
  assert.equal(resumed.played.proven, interrupted.side);
  assert.equal(resumed.stats.playedResumes, 1);
  const passes = resumed.stats.probeLog.filter(p => p.index === 12);
  assert.deepEqual(passes.map(p => p.stop), ['limit', 'proved']);
  assert.ok(passes[1].resumed && passes[1].supplement);
  assert.ok(passes[1].visits < passes[0].visits);
  const capped = search(ai, interrupted, true, { timeMs: 350, cap: 131073 });
  assert.equal(capped.played?.proven, undefined);
  assert.ok(capped.stats.bitNodes <= 131072);
});

test('a richer virtual proof survives both play to review and long to short cache transitions', () => {
  for (const [seed, index, step, first, next, length] of [
    [61306, 35, .1, 350, 800, 5], [260014, 18, 1, 2000, 350, 9]
  ]) {
    const p = board(seed, index), shared = { chooseMove: ai.createSearch() };
    const initial = search(shared, p, seed !== 61306, { timeMs: first, step });
    assert.equal(initial.index, index);
    if (seed === 61306) assert.deepEqual(initial.pv, [index]);
    else assert.equal(initial.pv.length, length);
    for (const timeMs of [next, 0]) {
      const r = search(shared, p, true, { timeMs, step });
      assert.equal(r.index, index);
      assert.equal(r.pv.length, length);
      assert.equal(r.pairs.length, (length - 1) / 2);
      assert.ok(r.reusedProof);
      if (seed === 61306 && timeMs) assert.ok(r.stats.upgradedProofs > 0);
      for (const line of [r.candidates[0], r.played, r.proofs.find(c => c.index === index)]) {
        assert.deepEqual(line.pv, r.pv);
        assert.deepEqual(line.pairs, r.pairs);
        assert.deepEqual(line.carrier, r.carrier);
      }
      r.pairs[0].fill(-1);
      r.carrier.fill(-1);
      r.pv.fill(-1);
    }
  }
});

// Seed 632032 is independently solved by the BigInt reference solver.
// The only winning placement is E3. Test the 31-bit mask in four
// orientations, including a pause before the line has been resolved.
test('a bounded 31-cell continuation proves both outcomes without crossing the sign bit', () => {
  const p = { ...seven.sample(632032, 32), size: 7, seed: 632032, wins: [18], played: 18 };
  const full = search(ai, p, true, { timeMs: 350, cap: 8192 });
  assert.equal(full.index, 18);
  assert.equal(full.proven, p.side);
  assert.equal(full.played.proven, p.side);
  assert.ok(full.stats.childProbes > 0);
  assert.equal(search(ai, p, true, { cap: 128 }).proven, undefined);
  assert.equal(createChildProbe(p.cells, p.side)(() => assert.fail('32-bit mask')), null);
  for (const swap of [false, true]) for (const rotate of [false, true]) {
    const map = i => {
      const j = swap ? i % 7 * 7 + Math.floor(i / 7) : i;
      return rotate ? 48 - j : j;
    };
    const colour = c => swap && c ? 3 - c : c;
    for (const first of [18, 0]) {
      const cells = new Uint8Array(49);
      p.cells.forEach((v, i) => { cells[map(i)] = colour(v); });
      cells[map(first)] = colour(p.side);
      const side = colour(3 - p.side);
      const run = createChildProbe(cells, side);
      const before = cells.slice();
      if (first === 18) {
        let spent = 0;
        assert.equal(run(n => (spent = n) < 2048), null);
        assert.equal(spent, 2048);
      }
      const result = run(n => n < 8192);
      assert.deepEqual(cells, before);
      assert.equal(result.winner, first === 18 ? 3 - side : side);
      for (const [k, move] of result.pv.entries()) {
        const player = k % 2 ? 3 - side : side;
        assert.equal(cells[move], 0);
        cells[move] = player;
        const end = k === result.pv.length - 1;
        assert.equal(!!winningPath(cells, 7, player).length, end);
        if (end) assert.equal(player, result.winner);
      }
    }
  }
});
