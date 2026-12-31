'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { search } = require('./strength23.cjs');
const { baseline } = require('./corpus25.cjs');
const { audit } = require('./corpus23.cjs');
const { geometry } = require('./corpus.cjs');
const { solve } = require('./strength21-oracle.cjs');

const pool = [...baseline(), ...audit()];
const board = (seed, played) => ({ ...pool.find(p => p.seed === seed), played });

test('a staged static leader resumes before a second opening slice under a slower clock', () => {
  const p = board(61359, 0);
  for (const analysis of [false, true]) {
    for (const [timeMs, step] of [[350, 1], [700, 1], [800, 1.5], [2000, 1]]) {
      const r = search(ai, p, analysis, { timeMs, step });
      assert.ok(p.wins.includes(r.index));
      if (timeMs === 350) continue;
      assert.equal(r.proven, p.side);
      if (timeMs > 800) continue;
      const [first, second] = r.stats.probeLog;
      assert.equal(first.phase, 'static');
      assert.ok(second.resumed && second.index === first.index && second.stop === 'proved');
    }
  }
});

test('a full second pass exposes the only winning reply in dynamic play and fixed analysis', () => {
  const p = board(82152, 1);
  // Keep the simulated clock and label checks but let the engine choose
  // its play budget. The review run still uses the caller's fixed budget.
  const dynamic = { chooseMove(cells, size, side, { timeMs, ...options }) {
    return ai.chooseMove(cells, size, side, options);
  } };
  for (const [engine, analysis, timeMs] of [[dynamic, false, 1170], [ai, true, 1600]]) {
    const r = search(engine, p, analysis, { step: 1, timeMs });
    assert.deepEqual(p.wins, [r.index]);
    assert.equal(r.proven, p.side);
    assert.ok(r.depth >= 2);
    assert.ok(r.stats.probeLog.some(log => log.index === r.index && log.stop === 'proved'));
    if (analysis) assert.equal(r.played.proven, 3 - p.side);
  }
});

test('a virtual refutation outside the mandatory set leaves time to find the winning defense', () => {
  for (const played of [0, 47]) for (const timeMs of [350, 800]) {
    const p = board(61215, played);
    const r = search(ai, p, true, { step: 1, timeMs });
    assert.ok(p.wins.includes(r.index));
    assert.ok(!r.mustPlay.includes(played));
    assert.ok(!r.stats.probeLog.some(log => log.index === played));
    assert.equal(r.played.proven, 3 - p.side);
    assert.equal(r.played.proofType, 'virtual');
    assert.deepEqual(r.played.pv.slice(0, 2), [played, 33]);
    assert.ok(r.played.carrier.includes(33) && r.played.pairs.length);
    if (timeMs === 800) assert.equal(r.proven, p.side);
  }
});

function wide(size, empty, seed, played) {
  const p = geometry(size).sample(seed, empty);
  const wins = solve(p, 25000);
  assert.ok(wins, 'unlabelled seed ' + seed);
  return { ...p, seed, played, wins };
}

function checked(r, p, phase) {
  const c = r.stats.childReview;
  assert.equal(c.phase, phase);
  assert.equal(c.index, p.played);
  assert.equal(c.remaining, p.empty - 1);
  assert.equal(r.stats.playedProbes, 1);
  assert.equal(c.bitNodes, r.stats.bitNodes);
  assert.ok(c.nodes <= r.nodes && c.nodes >= c.bitNodes);
  const { timeMs, cap } = ai.reviewLimits(r.budgetMs);
  assert.ok(c.bitNodes <= c.limit && c.limit <= cap);
  assert.ok(c.budgetMs > 0 && c.budgetMs <= Math.min(timeMs, r.budgetMs / 2));
  assert.equal(c.stop, 'proved');
  assert.equal(c.proven, r.played.proven);
  assert.equal(r.played.pv[0], p.played);
  assert.equal(r.solved, undefined);
  return c;
}

test('the 33-cell iteration can prove the leader, but a single refutation cannot prove a root loss', () => {
  const p = wide(9, 33, 3130918, 21);
  assert.deepEqual(p.wins, [p.played]);
  const r = search(ai, p, true, {});
  assert.equal(checked(r, p, 'iteration').proven, p.side);
  assert.equal(r.index, p.played);
  assert.equal(r.proven, p.side);

  const q = wide(13, 33, 3131320, 118);
  const s = search(ai, q, true, {});
  assert.equal(checked(s, q, 'iteration').proven, 3 - q.side);
  assert.notEqual(s.index, q.played);
  assert.equal(s.proven, undefined);
});

test('the 33-cell finish distinguishes work and time stops, and can prove both colors beyond 8192', () => {
  const p = wide(9, 33, 3130900);
  for (const played of [30, 43, 69]) {
    const request = { ...p, played };
    const small = search(ai, request, true, { cap: 8192 });
    const child = small.stats.childReview;
    assert.equal(child.stop, child.bitNodes === 8192 ? 'limit' : 'time');
    assert.equal(child.limit, 8192);
    assert.ok(!child.proven && !small.played?.proven);
    const r = search(ai, request, true, {});
    assert.equal(r.index, small.index);
    const c = checked(r, request, 'finish');
    assert.ok(c.bitNodes > 8192);
    assert.equal(c.proven, played === 43 ? p.side : 3 - p.side);
  }
});

test('a slower clock can finish a missing child on the long preset without exceeding either allowance', () => {
  const p = wide(9, 33, 3130900, 43);
  let visits = 0;
  for (const [timeMs, expected, limit] of [[350, 90, 32768], [800, 114, 41600], [2000, 180, 65536]]) {
    const r = search(ai, p, true, { timeMs, step: .7 });
    const child = r.stats.childReview;
    assert.equal(r.proven, p.side);
    assert.equal(child.budgetMs, expected);
    assert.equal(child.limit, limit);
    assert.ok(child.bitNodes > visits && child.bitNodes <= limit);
    visits = child.bitNodes;
    if (timeMs < 2000) {
      assert.equal(child.stop, 'time');
      assert.ok(!r.played?.proven);
    } else assert.equal(checked(r, p, 'finish').proven, p.side);
  }
  assert.deepEqual(ai.reviewLimits(5000), { timeMs: 180, cap: 65536 });
  const limited = search(ai, p, true, { timeMs: 2000, cap: 8193 });
  assert.equal(limited.stats.childReview.limit, 8192);
  assert.equal(limited.stats.childReview.budgetMs, 50);
  assert.ok(!limited.played?.proven);
});

test('34 vacancies use one ordinary 33-cell child, honor the shared cap and isolate independent reviews', () => {
  for (const [seed, played] of [[3140901, 7], [3140902, 1]]) {
    const p = wide(9, 34, seed, played);
    assert.equal(search(ai, p, false, {}).stats.childReview, undefined);
    for (const opt of [{ cap: 0 }, { cap: 127 }, { timeMs: 0 }]) {
      assert.equal(search(ai, p, true, opt).stats.childReview, undefined);
    }
    const shared = { chooseMove: ai.createSearch() };
    const cold = search(shared, p, true, { cap: 1000 });
    const c = checked(cold, p, 'finish');
    assert.equal(c.limit, 896);
    assert.equal(c.proven, seed === 3140901 ? 3 - p.side : p.side);
    const warm = search(shared, p, true, { timeMs: 0 });
    assert.ok(warm.played.reusedProof);
    assert.equal(warm.played.proven, c.proven);
    assert.equal(warm.stats.childReview, undefined);
    const fresh = shared.chooseMove(p.cells, p.size, p.side,
      { level: 'hard', analysis: true, played, independentReview: true, timeMs: 0 });
    assert.equal(fresh.stats.reusedProofs, 0);
    assert.ok(!fresh.played?.proven);
  }
});
