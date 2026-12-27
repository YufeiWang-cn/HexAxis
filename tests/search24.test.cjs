'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseMove, createSearch } = require('../src/ai.js');
const { proveFrontier } = require('../src/search.js');
const { validAnalysis } = require('../src/engine.js');
const { winningPath } = require('../src/rules.js');
const { geometry } = require('./corpus.cjs');
const seven = geometry(7);

function clock(t, step = .1) {
  const descriptor = Object.getOwnPropertyDescriptor(performance, 'now');
  let time = 0;
  Object.defineProperty(performance, 'now', {
    configurable: true, value: () => time += step
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(performance, 'now', descriptor);
    else delete performance.now;
  });
  return () => time;
}

function terminal({ cells, side }, proof) {
  const after = cells.slice();
  for (const [j, move] of proof.pv.entries()) {
    const player = j % 2 ? 3 - side : side;
    assert.equal(after[move], 0);
    after[move] = player;
    if (j === proof.pv.length - 1) assert.equal(player, proof.proven);
    assert.equal(!!winningPath(after, 7, player).length, j === proof.pv.length - 1);
  }
}

test('a shorter search reuses completed outcomes but isolates the board, side and swap rule', t => {
  clock(t, .5);
  const p = seven.sample(82152, 28);
  const search = createSearch();
  const options = { level: 'hard', analysis: true, played: 13 };
  const full = search(p.cells, 7, p.side, { ...options, timeMs: 2000 });
  assert.equal(full.index, 19);
  assert.equal(full.proven, p.side);
  assert.equal(full.played.proven, 3 - p.side);
  assert.equal(full.stats.reusedProofs, 0);
  // Published arrays must not alias the proof store.
  full.pv.fill(-1);
  full.played.pv.fill(-1);
  full.proofs.forEach(proof => proof.pv.fill(-1));
  for (const timeMs of [350, 0]) {
    const a = search(p.cells, 7, p.side, { ...options, timeMs });
    assert.ok(validAnalysis(a, p.cells, p.side, 13));
    assert.equal(a.index, 19);
    assert.equal(a.proven, p.side);
    assert.equal(a.solved, undefined);
    assert.equal(a.reusedProof, true);
    assert.equal(a.played.proven, 3 - p.side);
    assert.equal(a.played.reusedProof, true);
    assert.ok(a.stats.reusedProofs >= 2);
    for (const i of [19, 13]) {
      const proof = a.proofs.find(c => c.index === i);
      assert.equal(proof.reusedProof, true);
      terminal(p, proof);
    }
    assert.equal(a.candidates[0].reusedProof, true);
  }
  const play = search(p.cells, 7, p.side, { level: 'hard', timeMs: 0 });
  assert.equal(play.index, 19);
  assert.equal(play.played, undefined);
  const cold = { ...options, timeMs: 0 };
  const other = p.cells.slice();
  other[other.indexOf(0)] = p.side;
  for (const answer of [chooseMove(p.cells, 7, p.side, cold), search(other, 7, p.side, cold),
    search(p.cells, 7, 3 - p.side, cold), search(p.cells, 7, p.side, { ...cold, pieRule: true })]) {
    assert.equal(answer.stats.reusedProofs, 0);
    assert.equal(answer.reusedProof, undefined);
  }
});

test('early continuation probes protect both directions of a leader change', t => {
  const elapsed = clock(t, .5);
  for (const [seed, empty, wins] of [
    [378020, 28, [10, 36, 37, 42, 43]],
    [381133, 31, [24, 29, 31, 32, 36, 38, 40]],
    [381152, 31, [6, 12, 13, 18]]
  ]) {
    const p = seven.sample(seed, empty), played = p.cells.indexOf(0);
    for (const timeMs of [350, 800, 2000]) for (const analysis of [false, true]) {
      const start = elapsed();
      const a = chooseMove(p.cells, 7, p.side, { level: 'hard', timeMs, analysis, played });
      assert.ok(elapsed() - start <= timeMs + 1.5);
      assert.ok(a.stats.childProbes > 0, 'no probe at ' + [seed, timeMs, analysis]);
      assert.ok(wins.includes(a.index), 'wrong pick at ' + [seed, timeMs, analysis, a.index]);
      assert.equal(a.proven, p.side);
      if (analysis) assert.ok(validAnalysis(a, p.cells, p.side, played));
      terminal(p, a);
    }
  }
});

test('only a completed losing root survives a zero-time request for another move', t => {
  clock(t);
  for (const [seed, empty] of [[71357, 27], [258051, 28]]) {
    const p = seven.sample(seed, empty), search = createSearch();
    const run = (timeMs, played) => search(p.cells, 7, p.side,
      { level: 'hard', timeMs, analysis: true, played });
    const first = run(350, 1);
    assert.equal(first.proven, 3 - p.side);
    assert.ok(first.proofs.length < empty);
    const warm = run(0, 2);
    assert.ok(validAnalysis(warm, p.cells, p.side, 2));
    assert.equal(warm.proven, first.proven);
    assert.equal(warm.reusedProof, true);
    assert.equal(warm.solved, undefined);
    assert.notEqual(warm.played?.index, 1);
  }
  const p = seven.sample(82152, 28), search = createSearch();
  const unresolved = search(p.cells, 7, p.side,
    { level: 'hard', timeMs: 350, analysis: true, frontierNodeLimit: 1024 });
  assert.equal(unresolved.proven, undefined);
  const cold = search(p.cells, 7, p.side, { level: 'hard', timeMs: 0, analysis: true });
  assert.equal(cold.proven, undefined);
  assert.equal(cold.reusedProof, undefined);
});

test('a 30-cell child has an exact mask key, a hard visit cap and a replayable line', () => {
  const p = seven.sample(381133, 31);
  for (const [index, winner] of [[24, 1], [23, 2]]) {
    const after = p.cells.slice();
    after[index] = p.side;
    let work = 0;
    const run = cap => proveFrontier(after, 3 - p.side, -1,
      visits => (work = visits) < cap, null, null, true);
    assert.equal(run(128), null);
    assert.equal(work, 128);
    const solved = run(65536);
    assert.equal(solved.winner, winner);
    terminal(p, { pv: [index, ...solved.pv], proven: winner });
  }
  assert.equal(proveFrontier(p.cells, p.side, -1, () => assert.fail('31-bit mask'),
    null, null, true), null);
});

test('a slow first pass at 29 vacancies still admits a bounded probe', t => {
  clock(t);
  const p = seven.sample(259002, 29);
  const a = chooseMove(p.cells, 7, p.side, { level: 'hard', timeMs: 350, analysis: true, played: 0 });
  assert.ok(a.stats.childProbes > 0);
  assert.ok([3, 9, 12, 18, 21, 23, 29, 30, 35].includes(a.index));
  assert.equal(a.proven, p.side);
  assert.ok(validAnalysis(a, p.cells, p.side, 0));
});

test('a quick root proof leaves time to verify the recorded move within the same cap', t => {
  clock(t);
  for (const [seed, winner] of [[61301, 1], [61353, 2]]) {
    const p = seven.sample(seed, 27), played = p.cells.indexOf(0);
    const run = (analysis, frontierNodeLimit) => chooseMove(p.cells, 7, p.side,
      { level: 'hard', timeMs: 350, analysis, played, frontierNodeLimit });
    const answer = run(true, 8192);
    assert.equal(answer.stats.playedProbes, 1);
    assert.ok(answer.stats.bitNodes <= 8192);
    assert.equal(answer.played.proven, winner);
    assert.ok(validAnalysis(answer, p.cells, p.side, played));
    terminal(p, answer.played);
    assert.equal(run(false, 8192).stats.playedProbes, 0);
    assert.equal(run(true, 127).stats.bitNodes, 0);
  }
});

test('the terminal line and virtual refutation survive together on the same move', t => {
  clock(t);
  const p = seven.sample(258048, 28);
  const a = chooseMove(p.cells, 7, p.side, { level: 'hard', timeMs: 350, analysis: true, played: 2 });
  assert.ok(validAnalysis(a, p.cells, p.side, 2));
  for (const proof of [a.played, a.proofs.find(c => c.index === 2)]) {
    assert.equal(proof.proofType, 'search');
    assert.equal(proof.proven, 1);
    assert.deepEqual(proof.pv, [2, 17, 23, 25, 15, 27, 19, 13, 40, 48, 5, 6]);
    assert.deepEqual(proof.virtualWitness.pv, [2, 15]);
    assert.ok(proof.virtualWitness.carrier.includes(15));
    terminal(p, proof);
  }
});
