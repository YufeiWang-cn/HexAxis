'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { validAnalysis } = require('../src/engine.js');
const { counterexample, frontierPositions, extendedPositions, largePositions, timeoutPositions } = require('./corpus.cjs');

// Simulate the deadline checks, not processor speed. In particular these
// results say nothing about real-time throughput on a different device.
function clock(t, step) {
  let tick = 0;
  // Avoid retaining a mock call record for each visited search node.
  const original = Object.getOwnPropertyDescriptor(performance, 'now');
  Object.defineProperty(performance, 'now', { configurable: true, value: () => (tick += step) });
  t.after(() => {
    if (original) Object.defineProperty(performance, 'now', original);
    else delete performance.now;
  });
  return value => { step = value; };
}

function analyze(p, search = ai.chooseMove) {
  const { cells, side, size, played, seed, wins, forks, refuted } = p;
  const before = cells.slice();
  const a = search(cells, size, side, { level: 'hard', timeMs: 350, analysis: true, played });
  assert.deepEqual(cells, before);
  const label = 'seed ' + (seed ?? 'C6');
  assert.equal(cells[a.index], 0, label);
  assert.ok(validAnalysis(a, cells, side, played), label);
  if (wins && a.proven) assert.equal(a.proven, wins.length ? side : 3 - side, label);
  if (forks?.length && a.proven) assert.equal(a.proven, side, label);
  for (const move of [a, a.played, ...a.candidates, ...a.proofs]) {
    if (!move?.proven) continue;
    if (wins) assert.equal(move.proven, wins.includes(move.index) ? side : 3 - side, label);
    if (forks?.includes(move.index)) assert.equal(move.proven, side, label);
    if (refuted?.includes(move.index)) assert.equal(move.proven, 3 - side, label);
  }
  return a;
}

test('7x7 frontier analysis selects winning moves and refutes C6 with C4', t => {
  clock(t, .1);
  let positions = 0, winningPicks = 0, proved = 0, refutations = 0;
  for (const p of frontierPositions()) {
    const a = analyze(p);
    positions++;
    if (p.wins.includes(a.index)) winningPicks++;
    if (a.proven) proved++;
    if (a.played?.proven) refutations++;
    if (p === counterexample) {
      assert.equal(a.proven, p.side);
      assert.equal(a.played.proven, 3 - p.side);
      assert.deepEqual(a.played.pv.slice(0, 2), [37, 23]);
      const move = ai.chooseMove(p.cells, p.size, p.side, { level: 'hard', timeMs: 350 });
      assert.ok(p.wins.includes(move.index));
    }
  }
  t.diagnostic(JSON.stringify({ positions, winningPicks, proved, refutations }));
  assert.equal(positions, 50);
  assert.equal(winningPicks, 34);
  assert.equal(proved, 50);
  assert.ok(refutations >= 30);
});

test('500 additional labeled 7x7 middlegames check all returned decisions against independent minimax', t => {
  clock(t, .1);
  let positions = 0, winningPicks = 0, proved = 0, refutations = 0, children = 0;
  for (const p of extendedPositions()) {
    const a = analyze(p);
    positions++;
    if (p.wins.includes(a.index)) winningPicks++;
    if (a.proven) proved++;
    if (a.played?.proven) refutations++;
    children += a.proofs.length;
  }
  t.diagnostic(JSON.stringify({ positions, winningPicks, proved, refutations, children }));
  assert.equal(positions, 500);
  assert.equal(winningPicks, 198);
  assert.equal(proved, 500);
  assert.ok(refutations >= 350, 'Lost independently labeled refutations');
  assert.ok(children >= 1100, 'Lost completed child proofs');
});

test('520 distinct 9/11/13 middlegames separate attacks, defenses and quiet positions', t => {
  clock(t, 4);
  const boards = new Set(), sizes = { 9: 0, 11: 0, 13: 0 };
  let attacks = 0, defenses = 0, quiet = 0, refutedMoves = 0;
  for (const p of [...largePositions(), ...largePositions(true)]) {
    const a = analyze(p);
    boards.add(p.cells.join(''));
    sizes[p.size]++;
    refutedMoves += p.refuted.length;
    if (p.group === 'attack') {
      attacks++;
      assert.ok(p.forks.includes(a.index), 'Missed fork on ' + p.seed);
      assert.equal(a.proven, p.side);
    } else if (p.group === 'defense') {
      defenses++;
      assert.ok(!p.refuted.includes(a.index), 'Allowed a forced fork on ' + p.seed);
    } else {
      // No complete reference solution for quiet boards. Legality and
      // proof consistency are checked above without assigning a win rate.
      quiet++;
    }
    if (boards.size === 250) {
      assert.deepEqual(sizes, { 9: 100, 11: 100, 13: 50 });
      assert.deepEqual([attacks, defenses, quiet], [62, 63, 125]);
      assert.equal(refutedMoves, 3058);
    }
  }
  t.diagnostic(JSON.stringify({ sizes, attacks, defenses, quiet, refutedMoves }));
  assert.equal(boards.size, 520);
  assert.deepEqual(sizes, { 9: 200, 11: 200, 13: 120 });
  assert.deepEqual([attacks, defenses, quiet], [129, 131, 260]);
  assert.equal(refutedMoves, 6475);
});

function checkTimeouts(t, extra, cases) {
  const step = clock(t, .05);
  const deadlines = [2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 64, 80, 96, 128, 160, 224, 320, 512];
  let attempts = 0, reused = 0, incomplete = 0, children = 0, partial = 0;
  for (const p of timeoutPositions(extra)) {
    const warm = ai.createSearch();
    step(.05);
    analyze(p, warm);
    for (const ticks of deadlines) {
      step(350 / ticks);
      for (const search of [ai.chooseMove, warm]) {
        const a = analyze(p, search);
        attempts++;
        if (search === ai.chooseMove) assert.equal(a.stats.reused, 0);
        if (a.stats.reused) reused++;
        if (!a.proven) {
          incomplete++;
          partial += a.proofs.length;
        }
        children += a.proofs.length;
      }
    }
  }
  t.diagnostic(JSON.stringify({ attempts, reused, incomplete, children, partial }));
  assert.equal(attempts, cases);
  assert.ok(reused >= 100, 'Missing cross-search table reuse');
  assert.ok(incomplete > 0 && partial > 0, 'No interrupted roots retained child proofs');
  assert.ok(children >= 1000, 'Completed children disappeared from the evidence');
}

test('500 short-clock and cache combinations preserve the meaning of completed proofs',
  t => checkTimeouts(t, false, 500));
test('600 additional cold and warm runs preserve proofs at interrupted deadlines',
  t => checkTimeouts(t, true, 600));
