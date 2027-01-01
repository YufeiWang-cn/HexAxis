'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { search } = require('./strength23.cjs');
const { audit } = require('./corpus23.cjs');
const { baseline } = require('./corpus25.cjs');
const { corpus } = require('./middle29.cjs');
const { solve } = require('./strength21-oracle.cjs');

const pool = [...baseline(), ...audit()];
const board = seed => pool.find(p => p.seed === seed);

function check(p, played, step, timeMs, cap) {
  const r = search(ai, { ...p, played }, played != null, { timeMs, step, cap });
  assert.equal(r.stats.probeLog.reduce((n, log) => n + log.visits, 0), r.stats.bitNodes);
  if (cap != null) assert.ok(r.stats.bitNodes <= Math.floor(cap / 128) * 128);
  if (r.stats.tactical !== undefined && !r.proven && !r.depth) {
    assert.equal(r.index, r.stats.tactical);
    assert.ok(!r.candidates[0].proven && !r.proofType);
    assert.ok(!r.proofs?.some(c => c.index === r.index));
  }
  return r;
}

test('27 cells: displacing the quiet leader leaves time to consider the block', () => {
  for (const seed of [52206, 61359, 52274]) {
    const p = board(seed);
    for (const step of [.5, .7, 1]) for (const timeMs of [350, 800]) {
      const r = check(p, null, step, timeMs);
      assert.ok(p.wins.includes(r.index));
      if (seed === 52206) {
        assert.equal(r.index, 23);
        const first = r.stats.probeLog[0];
        assert.equal(first.phase, 'static');
        assert.ok(first.visits <= 4096);
        if (timeMs === 350 && step >= .7) {
          assert.equal(r.stats.tactical, r.index);
          assert.equal(r.proven, undefined);
        }
      }
    }
  }
});

test('27 cells: requesting B1 cannot suppress a provable root choice', () => {
  const p = board(52206);
  for (const timeMs of [800, 1170, 1600]) {
    const play = check(p, null, 1, timeMs);
    const review = check(p, 1, 1, timeMs);
    assert.equal(review.index, play.index);
    assert.equal(review.index, 23);
    assert.equal(review.proven, p.side);
    assert.ok(review.stats.probeLog.some(x => x.index === 1));
  }
});

test('28 cells: distinct threat keys survive an interrupted second ranking', () => {
  const p = board(82152);
  for (const played of [null, 1]) for (const step of [.7, 1, 1.3]) {
    for (const timeMs of [350, 500, 700, 800, 1000, 1170, 1600, 2000]) {
      const r = check(p, played, step, timeMs);
      assert.deepEqual(p.wins, [r.index]);
      if (r.proven) assert.ok(r.stats.probeLog.some(l => l.index === r.index && l.stop === 'proved'));
      else assert.equal(r.stats.tactical, r.index);
    }
  }
});

test('the promoted counter can resume a local work stop, never exceed the global cap', () => {
  const p = board(82255);
  const mid = check(p, 0, 1.5, 500);
  const log = mid.stats.probeLog.filter(l => l.index === mid.index);
  assert.equal(log.at(-2).stop, 'limit');
  assert.equal(log.at(-1).resumed, true);
  assert.equal(log.at(-1).stop, 'proved');
  for (const cap of [0, 127, 4097, 16385, 24577]) check(p, 0, 1.5, 500, cap);
  let hits = 0, proved = 0;
  for (const step of [1.1, 1.3, 1.5, 2]) {
    let won = false, verified = false;
    for (let timeMs = 350; timeMs <= 800; timeMs += 25) {
      const r = check(p, 0, step, timeMs);
      const hit = p.wins.includes(r.index);
      assert.equal(r.played.proven, 3 - p.side);
      if (won) assert.ok(hit, [step, timeMs].join('/'));
      if (verified) assert.equal(r.proven, p.side);
      won = hit;
      verified = !!r.proven;
      hits += Number(hit);
      proved += Number(verified);
    }
  }
  assert.ok(hits >= 67 && proved >= 61);
});

test('29 cells: short opening probes cover the sole winning defense inside the shared budget', () => {
  const p = corpus().find(p => p.seed === 8490719);
  assert.deepEqual(solve(p, 25000), [10]);
  assert.deepEqual(p.wins, [10]);
  for (const played of [null, p.played]) for (const step of [1, 1.3]) {
    for (const timeMs of [350, 800]) {
      const r = check(p, played, step, timeMs);
      assert.equal(r.index, 10);
      assert.equal(r.proven, p.side);
      if (played != null) assert.equal(r.played.proven, 3 - p.side);
      const opening = r.stats.probeLog.filter(l => l.phase === 'stage');
      assert.ok(opening.every(l => l.visits <= 1024));
      if (timeMs === 350) assert.ok(opening.some(l => l.index === r.index));
    }
  }
});

test('a quickly refuted narrow leader gives the next defense a continuous proof pass', () => {
  const p = require('./corpus24.cjs').audit().find(p => p.seed === 378020);
  for (const played of [null, p.played]) {
    const r = check(p, played, .5, 350);
    assert.equal(r.proven, p.side);
    assert.equal(r.stats.probeLog[0].stop, 'proved');
    assert.ok(r.stats.probeLog.some(l => l.index === r.index && l.stop === 'proved'));
  }
});

test('quiet blocks and two-key counters also work after a color transpose and half-turn', () => {
  for (const seed of [52206, 82152]) for (const swap of [false, true]) for (const rotate of [false, true]) {
    const p = board(seed), { size } = p;
    const cells = new Uint8Array(size * size);
    function map(i) {
      const index = swap ? i % size * size + Math.floor(i / size) : i;
      return rotate ? cells.length - index - 1 : index;
    }
    for (const [i, value] of p.cells.entries()) {
      if (value) cells[map(i)] = swap ? 3 - value : value;
    }
    const position = { ...p, cells, side: swap ? 3 - p.side : p.side, wins: p.wins.map(map) };
    for (const played of [null, map(p.cells.indexOf(0))]) {
      const r = check(position, played, 1, 350);
      assert.ok(position.wins.includes(r.index));
    }
  }
});
