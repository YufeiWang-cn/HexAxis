'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { createChildProbe } = require('../src/search.js');
const { winningPath } = require('../src/rules.js');
const { geometry } = require('./corpus.cjs');
const { solve } = require('./strength21-oracle.cjs');
const { positions27 } = require('./corpus22.cjs');
const { audit } = require('./corpus23.cjs');
const { extended } = require('./corpus24.cjs');
const { search } = require('./strength23.cjs');

const pool = [...positions27('regressions'), ...positions27('audit'), ...positions27('holdout'), ...audit(), ...extended(28)];
const position = (seed, played) => ({ ...pool.find(p => p.seed === seed), played });

test('a static probe leaves room to reverse a losing 27-cell ranking', () => {
  const p = position(52206, 1);
  for (const [timeMs, step] of [[800, .5], [2000, 1.3]]) {
    const r = search(ai, p, true, { timeMs, step });
    const first = r.stats.probeLog[0];
    assert.equal(first.phase, 'static');
    assert.ok(first.visits <= 4096);
    assert.ok(!p.wins.includes(first.index));
    assert.equal(r.proven, p.side);
    assert.equal(r.index, 23);
    assert.ok(r.depth >= 2);
    assert.ok(r.stats.probeLog.some(log => log.index === r.index && log.stop === 'proved'));
  }
});

test('a counter inside a wide defense set needs a separate winning probe', () => {
  const p = position(82255, 0);
  for (const [timeMs, step] of [[350, .5], [800, 1], [2000, 1]]) {
    const r = search(ai, p, true, { timeMs, step });
    assert.equal(r.mustPlay.length, 12);
    assert.equal(r.played.proven, 3 - p.side);
    assert.equal(r.played.pv[1], 23);
    assert.deepEqual(p.wins, [r.index]);
    assert.equal(r.proven, p.side);
    assert.ok(r.stats.probeLog.some(log => log.index === 23 && log.stop === 'proved'));
  }
  const short = search(ai, p, true, { timeMs: 350, step: .5, cap: 16384 });
  assert.equal(short.played.proven, 3 - p.side);
  assert.equal(short.proven, undefined);
});

function child(p) {
  const after = p.cells.slice();
  after[p.played] = p.side;
  const run = createChildProbe(after, 3 - p.side);
  return limit => {
    let visits = 0;
    const result = run(n => (visits = n) < limit);
    assert.ok(visits <= limit && run.entries <= 262144);
    return { result, visits, entries: run.entries, saturated: run.saturated };
  };
}

function checkLine(p, pv, winner) {
  const cells = p.cells.slice();
  for (const [k, move] of pv.entries()) {
    const color = k % 2 ? 3 - p.side : p.side;
    assert.equal(cells[move], 0);
    cells[move] = color;
    const last = k === pv.length - 1;
    assert.equal(!!winningPath(cells, p.size, color).length, last);
    if (last) assert.equal(color, winner);
  }
}

test('the continuation keeps a trace across the soft limit and stops at saturation', () => {
  const p = position(52206, 1), resume = child(p);
  assert.equal(resume(98304).result, null);
  const mid = resume(262144);
  assert.equal(mid.result, null);
  assert.ok(mid.entries > 160000 && !mid.saturated);
  const final = resume(262144);
  assert.ok(final.visits > 128);
  assert.equal(final.result.winner, 3 - p.side);
  checkLine(p, [p.played, ...final.result.pv], final.result.winner);

  const full = child(position(71320, 5));
  const stop = full(700000);
  assert.ok(stop.saturated && !stop.result);
  const retry = full(262144);
  assert.equal(retry.visits, 0);
  assert.equal(retry.result, null);
});

test('a 27-cell played win can now finish even after more than 160k entries', () => {
  const p = position(52206, 22);
  const r = search(ai, p, true, { timeMs: 2000 });
  assert.equal(r.played.proven, p.side);
  assert.equal(r.proven, p.side);
  assert.ok(r.stats.probeLog.some(l => l.index === 22 && l.entries > 160000 && l.stop === 'proved'));
  checkLine(p, r.played.pv, r.played.proven);
});

test('before deepening an unresolved root, resume only the recorded move within its shared cap', () => {
  const p = position(258048, 3);
  const bounded = search(ai, p, true, { cap: 300000 });
  assert.equal(bounded.proven, undefined);
  assert.equal(bounded.played?.proven, undefined);
  const r = search(ai, p, true, {});
  assert.equal(r.proven, undefined);
  assert.equal(r.played.proven, 3 - p.side);
  assert.ok(r.stats.probeLog.some(l => l.index === 3 && l.phase === 'resume' && l.resumed));
  assert.equal(r.stats.probeLog.reduce((n, l) => n + l.visits, 0), r.stats.bitNodes);
  checkLine(p, r.played.pv, r.played.proven);
});

function wide(seed, played) {
  const p = geometry(9).sample(seed, 33);
  return { ...p, seed, played, wins: solve(p, 25000) };
}

test('33-cell analysis shares the node budget and never repeats the placement in play mode', () => {
  const p = wide(2609014, 34);
  assert.deepEqual(p.wins, [22, 27, 36]);
  for (const cap of [0, 127, 128, 1000, 8192]) {
    const r = search(ai, p, true, { cap });
    const review = r.stats.childReview;
    if (cap < 128) {
      assert.equal(review, undefined);
      assert.equal(r.played?.proven, undefined);
      continue;
    }
    assert.equal(review.index, p.played);
    assert.equal(review.remaining, 32);
    assert.ok(review.budgetMs > 0 && review.budgetMs <= 50);
    assert.ok(review.nodes <= r.nodes && review.nodes >= review.bitNodes);
    assert.equal(review.bitNodes, r.stats.bitNodes);
    assert.ok(review.bitNodes <= Math.floor(cap / 128) * 128);
    assert.equal(review.proven, 3 - p.side);
    assert.equal(r.played.proven, review.proven);
    assert.equal(r.played.proofType, review.proofType);
    assert.equal(r.played.pv[0], p.played);
    assert.equal(r.solved, undefined);
  }
  assert.equal(search(ai, p, false, {}).stats.childReview, undefined);
  assert.equal(search(ai, p, true, { timeMs: 0 }).stats.childReview, undefined);
});

test('a 33-cell virtual reply survives caching while an independent review bypasses it', () => {
  const p = wide(2609004, 20), shared = { chooseMove: ai.createSearch() };
  const cold = search(shared, p, true, {});
  assert.equal(cold.stats.childReview.proofType, 'virtual');
  assert.equal(cold.played.proven, 3 - p.side);
  assert.ok(cold.played.pairs.length && cold.played.carrier.includes(cold.played.pv[1]));
  const independent = { chooseMove: (cells, size, side, o) =>
    shared.chooseMove(cells, size, side, { ...o, independentReview: true }) };
  const fresh = search(independent, p, true, { timeMs: 0 });
  assert.equal(fresh.stats.reusedProofs, 0);
  assert.equal(fresh.played?.proven, undefined);
  const verified = search(independent, p, true, {});
  assert.equal(verified.stats.reusedProofs, 0);
  assert.deepEqual(verified.played, cold.played);
  cold.played.pairs[0].fill(-1);
  const warm = search(shared, p, true, { timeMs: 0 });
  assert.ok(warm.played.reusedProof);
  assert.equal(warm.stats.childReview, undefined);
  assert.deepEqual(warm.played.pairs, verified.played.pairs);
  assert.deepEqual(warm.played.carrier, verified.played.carrier);
});
