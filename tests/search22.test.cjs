'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseMove, createSearch } = require('../src/ai.js');
const { validAnalysis } = require('../src/engine.js');
const { validate } = require('../src/archive.js');
const { parseCoord, replay, winningPath } = require('../src/rules.js');
const { WIN, proveFrontier } = require('../src/search.js');
const { geometry } = require('./corpus.cjs');

function clock(t) {
  const descriptor = Object.getOwnPropertyDescriptor(performance, 'now');
  const simulated = { time: 0, step: .1 };
  Object.defineProperty(performance, 'now', {
    configurable: true, value: () => simulated.time += simulated.step
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(performance, 'now', descriptor);
    else delete performance.now;
  });
  return simulated;
}

test('two exact children survive an interrupted parent in either cache order', t => {
  const timer = clock(t);
  const opening = 'D2.E5.D3.E2.B3.A4.A2.B4.A3.B1.C1.E1.E4.B2.E3.D1'
    .split('.').map(c => parseCoord(c, 5));
  const { cells } = replay(5, opening, false);
  const a1 = 0, c2 = 7;
  const opts = { level: 'hard', analysis: true };
  for (const order of [[a1, c2], [c2, a1]]) {
    const search = createSearch();
    for (const index of order) {
      const after = cells.slice();
      after[index] = 1;
      const child = search(after, 5, 2, { ...opts, timeMs: 2000 });
      assert.equal(child.solved, true);
    }
    for (const swap of [false, true]) for (const rotate of [false, true]) {
      const map = i => {
        const j = swap ? i % 5 * 5 + Math.floor(i / 5) : i;
        return rotate ? 24 - j : j;
      };
      const side = swap ? 2 : 1, before = cells.slice();
      cells.forEach((v, i) => { before[map(i)] = v && swap ? 3 - v : v; });
      for (const [timeMs, step] of [[0, .1], [350, 50]]) {
        timer.step = step;
        const played = map(a1);
        const r = search(before, 5, side, { ...opts, timeMs, played });
        assert.ok(validAnalysis(r, before, side, played));
        assert.equal(r.index, map(c2));
        assert.equal(r.proven, side);
        assert.equal(r.proofType, 'search');
        assert.equal(r.solved, undefined);
        assert.equal(r.stats.recovered, true);
        for (const [index, distance] of [[a1, 7], [c2, 5]]) {
          const proof = r.proofs.find(p => p.index === map(index));
          assert.equal(proof.proofType, 'exact');
          assert.equal(proof.score, WIN - distance);
          assert.equal(proof.pv.length, distance);
          if (index === a1) assert.deepEqual(r.played, proof);
        }
        if (!swap) {
          const moves = opening.map(map).concat(played);
          const restore = answer => validate({ moves, size: 5, pieRule: false }, {
            results: Array(moves.length + 1).fill(null).with(opening.length, { ...answer, ms: answer.budgetMs }),
            checks: null, checked: [], status: 'paused', checkPlan: null, budgetMs: 350, auto: false
          });
          // A zero-budget cache lookup cannot masquerade as a 350 ms
          // measurement. Interrupt a real 350 ms request on the first tick.
          if (!timeMs) assert.equal(restore(r), null);
          timer.step = 350;
          const saved = restore(timeMs ? r : search(before, 5, side, { ...opts, timeMs: 350, played }));
          assert.ok(saved);
          assert.deepEqual(saved.results[opening.length].played, r.played);
        }
      }
    }
    timer.step = .1;
    const complete = search(cells, 5, 1, { ...opts, timeMs: 800, played: a1 });
    assert.ok(validAnalysis(complete, cells, 1, a1));
    assert.equal(complete.solved, true);
    assert.equal(complete.proofType, 'exact');
  }
});

const seven = geometry(7);
test('27 vacancies use child proofs only, preserving the 26-bit boundary and a shared work cap', t => {
  const timer = clock(t);
  const { cells, side } = seven.sample(61215, 27);
  const before = cells.slice();
  assert.equal(proveFrontier(cells, side, -1, () => assert.fail('27-bit graph')), null);
  const played = parseCoord('F5', 7);
  for (const frontierNodeLimit of [0, 127, 1057, 40000, 71168, 160000]) {
    const start = timer.time;
    const r = chooseMove(cells, 7, side,
      { level: 'hard', analysis: true, played, timeMs: 350, frontierNodeLimit });
    assert.ok(validAnalysis(r, cells, side, played));
    assert.ok(r.stats.bitNodes <= Math.floor(frontierNodeLimit / 128) * 128);
    assert.ok(r.nodes >= r.stats.bitNodes);
    assert.ok(timer.time - start <= 350.2);
    assert.deepEqual(cells, before);
    if (frontierNodeLimit < 128) assert.equal(r.stats.childProbes, 0);
    if (frontierNodeLimit <= 1057) {
      assert.equal(r.played?.proven, undefined);
      assert.equal(r.proven, undefined);
    } else {
      assert.ok(r.stats.childProbes > 1);
      assert.equal(r.played.proven, 3 - side);
      assert.notEqual(r.index, played);
      if (frontierNodeLimit === 160000) {
        assert.equal(r.proven, side);
        assert.equal(r.index, parseCoord('E5', 7));
        assert.equal(r.proofType, 'search');
        assert.equal(r.solved, undefined);
      }
    }
    for (const proof of r.proofs) {
      const after = before.slice();
      for (const [j, move] of proof.pv.entries()) {
        const player = j % 2 ? 3 - side : side;
        assert.equal(after[move], 0);
        after[move] = player;
        if (j === proof.pv.length - 1) assert.equal(player, proof.proven);
        assert.equal(!!winningPath(after, 7, player).length, j === proof.pv.length - 1);
      }
    }
  }
});
