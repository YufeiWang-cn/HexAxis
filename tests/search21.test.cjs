'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseMove, createSearch } = require('../src/ai.js');
const { validAnalysis } = require('../src/engine.js');
const { replay, parseCoord, winningPath } = require('../src/rules.js');
const { WIN } = require('../src/search.js');
const { largePositions } = require('./corpus.cjs');

function clock(t, step) {
  // Avoid retaining a mock invocation for every node of the distance solver.
  const old = Object.getOwnPropertyDescriptor(performance, 'now');
  let time = 0;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => time += step });
  t.after(() => {
    if (old) Object.defineProperty(performance, 'now', old);
    else delete performance.now;
  });
  return () => time;
}

const opening = 'A4.F4.B7.E2.G1.A5.D4.F2.F1.G7.C3.B5.A7.B6.G3.E6.E3.D1.A3.F3.F6.F7.E5'
  .split('.').map(c => parseCoord(c, 7));

test('26 vacancies give D3 a proof in play and review before 71,168 visits', t => {
  const elapsed = clock(t, .1);
  const { cells, side } = replay(7, opening, false);
  const d3 = parseCoord('D3', 7), g2 = parseCoord('G2', 7);
  const options = { level: 'hard', timeMs: 350, frontierNodeLimit: 71168 };
  for (const [analysis, played] of [[false], [true], [true, d3], [true, g2]]) {
    const start = elapsed();
    const a = chooseMove(cells, 7, side, { ...options, analysis, played });
    assert.ok(elapsed() - start <= options.timeMs + .2);
    assert.ok(a.stats.bitNodes > 0 && a.stats.bitNodes <= options.frontierNodeLimit);
    assert.equal(a.index, d3);
    assert.equal(a.proven, side);
    assert.equal(a.solved, undefined);
    assert.equal(replay(7, opening.concat(a.pv), false).winner, side);
    if (analysis) assert.ok(validAnalysis(a, cells, side, played));
    if (played !== undefined) {
      const expected = played === d3 ? side : 3 - side;
      assert.equal(a.played.proven, expected);
      assert.equal(replay(7, opening.concat(a.played.pv), false).winner, expected);
    }
  }
  assert.deepEqual(cells, replay(7, opening, false).cells);
});

test('a frontier work cap never rounds up, bypasses the clock or invents a child proof', t => {
  clock(t, .1);
  const { cells, side } = replay(7, opening, false);
  const played = parseCoord('G2', 7);
  for (const [timeMs, frontierNodeLimit, expected] of [[350, 0, 0], [350, 26000, 25984], [0, 71168, 0]]) {
    const a = chooseMove(cells, 7, side, { level: 'hard', timeMs, analysis: true, played, frontierNodeLimit });
    assert.equal(a.stats.bitNodes, expected);
    assert.ok(validAnalysis(a, cells, side, played));
    if (expected) assert.equal(a.proven, side);
    assert.equal(a.played?.proven, undefined);
  }
});

const parent = Uint8Array.from(
  '111111122111111122222100022222002022220012122221001122220202022221111111221111111', Number);

function cacheChild(search, index) {
  const board = parent.slice();
  board[index] = 1;
  const a = search(board, 9, 2, { level: 'hard', timeMs: 20000 });
  assert.equal(a.solved, true);
  return [index, ...a.pv];
}

test('a cached E4 win proves the 13-vacancy outcome without claiming an optimal distance', t => {
  clock(t, .001);
  const search = createSearch(), e4 = parseCoord('E4', 9);
  const pv = cacheChild(search, e4);
  for (const [rotate, swap] of [[false, false], [true, false], [false, true], [true, true]]) {
    const map = i => {
      const j = swap ? i % 9 * 9 + Math.floor(i / 9) : i;
      return rotate ? 80 - j : j;
    };
    const before = parent.slice(), side = swap ? 2 : 1, played = map(e4);
    parent.forEach((value, i) => { before[map(i)] = swap && value ? 3 - value : value; });
    const cells = before.slice();
    for (const [level, analysis, timeMs] of [['hard', false, 0], ['hard', true, 0], ['easy', true, 65]]) {
      const a = search(cells, 9, side, { level, analysis, timeMs, played });
      assert.ok(a.stats.reused);
      assert.equal(a.index, played);
      assert.equal(a.proven, side);
      assert.notEqual(a.proofType, 'exact');
      assert.equal(a.solved, undefined);
      assert.deepEqual(cells, before);
      if (!analysis) continue;
      assert.ok(validAnalysis(a, cells, side, played));
      const proof = a.proofs.find(p => p.index === played);
      assert.deepEqual(proof, { index: played, proven: side, pv: pv.map(map),
        score: WIN - pv.length, proofType: 'exact', reusedProof: true });
      assert.deepEqual(a.played, proof);
      a.played.pv.fill(-1);
      proof.pv.fill(-1);
    }
  }
});

test('a cached G7 loss rules out just that move at zero time', t => {
  clock(t, .001);
  const search = createSearch(), played = parseCoord('G7', 9);
  const pv = cacheChild(search, played);
  const a = search(parent, 9, 1, { level: 'hard', timeMs: 0, analysis: true, played });
  assert.ok(validAnalysis(a, parent, 1, played));
  assert.notEqual(a.index, played);
  assert.equal(a.proven, undefined);
  assert.equal(a.solved, undefined);
  assert.deepEqual(a.played, { index: played, proven: 2, pv, score: -WIN + pv.length,
    proofType: 'exact', reusedProof: true });
  assert.deepEqual(a.proofs, [a.played]);
  const copy = parent.slice();
  for (const [i, move] of pv.entries()) {
    copy[move] = i % 2 + 1;
    assert.equal(!!winningPath(copy, 9, copy[move]).length, i === pv.length - 1);
  }
});

test('wide-board shortlists match a full window at equal depth, including ties and the recorded move', t => {
  clock(t, .45);
  const wanted = new Set([900018, 900025, 1100014, 1300018]);
  for (const { cells, side, size, played, seed } of largePositions()) {
    if (!wanted.delete(seed)) continue;
    const run = fullWindow => chooseMove(cells, size, side,
      { level: 'hard', timeMs: 350, analysis: true, played, fullWindow });
    const full = run(true), scan = run(false);
    assert.equal(full.depth, 2);
    assert.equal(scan.depth, full.depth);
    assert.equal(full.stats.shortlistChecks, 0);
    assert.ok(scan.stats.shortlistChecks > 0);
    assert.ok(validAnalysis(scan, cells, side, played));
    assert.equal(scan.index, full.index);
    assert.equal(scan.score, full.score);
    assert.deepEqual(scan.candidates, full.candidates);
    assert.equal(scan.candidates.length, 5);
    assert.equal(scan.played.index, played);
    assert.ok(scan.played.score < scan.candidates.at(-1).score);
    assert.deepEqual(scan.played, full.played);
    if (!wanted.size) break;
  }
  assert.equal(wanted.size, 0);
});
