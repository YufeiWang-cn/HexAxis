'use strict';
// node tests/strength26.cjs [--compare] [--full]
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { search } = require('./strength23.cjs');
const { scripts, pressure } = require('./strength24.cjs');
const { sweep } = require('./strength25.cjs');
const { audit } = require('./corpus23.cjs');
const { baseline, extension } = require('./corpus25.cjs');
const { retried, boundary, holdout } = require('./corpus26.cjs');

const revision = '400b48c613a77333b007489e92fe4af4c0ff6334';
const known = p => p.wins !== null;

function decisions(engine, boards, schedules) {
  const count = { calls: 0, winnable: 0, wins: 0, unique: 0, only: 0, proven: 0, bits: 0 };
  const misses = [];
  for (const [seed, step, timeMs, analysis] of schedules) {
    const p = boards.find(p => p.seed === seed);
    const r = search(engine, { ...p, played: p.cells.indexOf(0) }, analysis, { timeMs, step });
    count.calls++;
    count.bits += r.stats.bitNodes;
    if (r.proven) count.proven++;
    if (!p.wins.length) continue;
    count.winnable++;
    const hit = p.wins.includes(r.index);
    if (hit) count.wins++;
    else misses.push({ seed, timeMs, analysis, step, index: r.index });
    if (p.wins.length === 1) {
      count.unique++;
      if (hit) count.only++;
    }
  }
  return { count, misses };
}

function challenges(engine) {
  return decisions(engine, [...baseline(), ...audit()], [
    [52206, .5, 800, true], [52206, 1.3, 2000, true],
    [82255, .5, 350, true], [82255, 1, 800, true], [82255, 1, 2000, true]
  ]);
}

// Check all 33 requests per labelled position. The five-point sample is a
// subset for comparison with the audit. Never count its cases a second time.
function checkBoundary(engine, boards) {
  const count = { boards: boards.length, calls: 0, winnable: 0, wins: 0, roots: 0, played: 0,
    both: 0, sample: 0, sampleProven: 0, attempts: 0, additions: 0, childNodes: 0, bits: 0 };
  for (const p of boards) {
    const legal = Array.from(p.cells.keys()).filter(i => !p.cells[i]);
    assert.equal(legal.length, 33);
    for (const [i, played] of legal.entries()) {
      const r = search(engine, { ...p, played }, true, { timeMs: 350 });
      count.calls++;
      if (p.wins.length) count.winnable++;
      if (p.wins.includes(r.index)) count.wins++;
      if (r.proven) count.roots++;
      if (r.played?.proven) count.played++;
      if (r.played?.proven && r.proven) count.both++;
      if (i % 8 === 0) {
        count.sample++;
        if (r.played?.proven) count.sampleProven++;
      }
      count.bits += r.stats.bitNodes;
      const child = r.stats.childReview;
      if (!child) continue;
      assert.equal(child.index, played);
      assert.equal(child.remaining, 32);
      assert.equal(r.stats.playedProbes, 1);
      // v2.6 only checked the child on exit and did not publish the phase.
      const legacy = child.phase === undefined;
      if (legacy || child.phase === 'finish') {
        assert.ok(r.proven && played !== r.index);
        assert.equal(child.proven || 0, r.played?.proven || 0);
      } else {
        assert.equal(child.phase, 'iteration');
        assert.ok(r.iterations.some(i => i.depth === 2));
        if (child.proven) assert.equal(child.proven, r.played?.proven);
      }
      assert.ok(child.budgetMs > 0 && child.budgetMs <= (legacy ? 50 : 90));
      if (!legacy) {
        assert.equal(child.limit, 32768);
        assert.equal(child.stop === 'proved', !!child.proven);
      }
      assert.ok(child.bitNodes <= (legacy ? 8192 : child.limit) && child.bitNodes <= r.stats.bitNodes);
      count.attempts++;
      if (child.proven) count.additions++;
      count.childNodes += child.nodes;
    }
  }
  return count;
}

function measure(engine = ai) {
  const extra = retried(), wide = boundary(), fresh = holdout();
  const boards = fresh.filter(known);
  const schedules = boards.flatMap(p => [false, true].flatMap(analysis =>
    [350, 800, 2000].map(ms => [p.seed, .7, ms, analysis])));
  return {
    challenges: challenges(engine),
    holdout: decisions(engine, boards, schedules),
    retried: sweep(engine, extra.filter(known)),
    boundary: [7, 9, 11, 13].map(size => ({ size, ...checkBoundary(engine, wide.filter(p => p.size === size && known(p))) })),
    pressure: pressure(engine, [...extra, ...wide, ...fresh].filter(p => !known(p)))
  };
}

module.exports = { challenges, checkBoundary, measure };

if (require.main === module) {
  function run(name, engine) {
    const result = measure(engine);
    if (process.argv.includes('--full')) {
      result.prior = sweep(engine, baseline().concat(...[31, 32].map(n => extension(n).filter(known))));
    }
    console.log(name, JSON.stringify(result));
  }
  if (process.argv.includes('--compare')) run('v2.5.0', scripts(revision));
  run('current', ai);
}
