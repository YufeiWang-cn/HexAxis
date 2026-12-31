'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseMove, createSearch } = require('../src/ai.js');
const { proveFrontier, WIN } = require('../src/search.js');
const { replay, parseCoord, winningPath } = require('../src/rules.js');

function validate(cells, side, answer) {
  const size = Math.sqrt(cells.length), seen = new Set();
  for (const proof of answer.proofs) {
    assert.ok(!seen.has(proof.index));
    seen.add(proof.index);
    assert.equal(proof.index, proof.pv[0]);
    assert.equal(proof.proven, proof.score > 0 ? side : 3 - side);
    const copy = cells.slice();
    let winner = 0;
    for (const [ply, move] of proof.pv.entries()) {
      assert.equal(winner, 0);
      assert.equal(copy[move], 0);
      copy[move] = ply % 2 ? 3 - side : side;
      if (winningPath(copy, size, copy[move]).length) winner = copy[move];
    }
    if (winner || ['exact', 'dfpn'].includes(proof.proofType)) assert.equal(winner, proof.proven);
    if (proof.proofType === 'exact') assert.equal(proof.pv.length, WIN - Math.abs(proof.score));
  }
  assert.equal(answer.stats.provedMoves, seen.size);
  for (const c of [answer, answer.played]) {
    if (c?.proven && c.index >= 0) assert.equal(answer.proofs.find(p => p.index === c.index)?.proven, c.proven);
  }
}

test('the 23-vacancy frontier proves C4 and refutes C6 in the same bounded pass', t => {
  const moves = 'D7 D6 E7 F5 E5 E3 G2 G1 D5 E6 B5 B4 A4 B2 F3 G5 A6 G3 A3 A1 F6 E1 D2 F7 B1 C2'
    .split(' ').map(m => parseCoord(m, 7));
  const { cells, side } = replay(7, moves, false);
  const c4 = parseCoord('C4', 7), played = parseCoord('C6', 7);
  const answer = proveFrontier(cells, side, played, n => n <= 120000);
  assert.equal(answer.move, c4);
  assert.equal(answer.winner, side);
  assert.equal(replay(7, moves.concat(answer.pv), false).winner, side);
  assert.equal(answer.played.proven, 3 - side);
  assert.equal(replay(7, moves.concat(answer.played.pv), false).winner, 3 - side);
  let tick = 0;
  t.mock.method(performance, 'now', () => tick += .05);
  for (const timeMs of [350, 800, 2000, 5000, 10000]) {
    const scan = chooseMove(cells, 7, side, { level: 'hard', timeMs, analysis: true, played });
    assert.equal(scan.budgetMs, timeMs);
    assert.ok([7, c4, 28].includes(scan.index));
    assert.equal(scan.proven, side);
    assert.equal(scan.played.proven, 3 - side);
    assert.equal(scan.played.pv[1], c4);
    assert.ok(!scan.solved);
    validate(cells, side, scan);
  }
  assert.deepEqual(cells, replay(7, moves, false).cells);
});

test('DFPN exports every settled root child, including E2 after interrupted and complete searches', t => {
  const { cells, side } = replay(5, [13, 2, 10, 12, 11, 19, 14, 21, 22, 17], false);
  let tick = 0;
  t.mock.method(performance, 'now', () => ++tick);
  const run = timeMs => chooseMove(cells, 5, side, { level: 'hard', timeMs, analysis: true, played: 9 });
  const partial = run(10000), full = run(30000);
  assert.equal(full.proofType, 'dfpn');
  assert.equal(full.index, 8);
  assert.equal(full.proven, side);
  assert.ok(partial.stats.dfpnNodes < full.stats.dfpnNodes);
  assert.notEqual(partial.proofType, 'dfpn');
  for (const r of [partial, full]) {
    assert.equal(r.played.proven, 3 - side);
    assert.equal(r.played.proofType, 'dfpn');
    assert.deepEqual(r.played.pv.slice(0, 2), [9, 20]);
    assert.ok(r.proofs.filter(p => p.proofType === 'dfpn').length > 5);
    assert.ok(r.proofs.length > r.candidates.length);
    validate(cells, side, r);
  }
});

test('an interrupted reranking keeps the played exact child beside a play-only cached win', t => {
  const { cells, side } = replay(5, [4, 13, 12, 23, 18, 8, 10, 6, 14, 3, 11, 2, 17, 20, 5, 21], false);
  const search = createSearch();
  let tick = 0;
  t.mock.method(performance, 'now', () => ++tick);
  const cached = search(cells, 5, side, { level: 'hard', timeMs: 20000 });
  assert.equal(cached.solved, true);
  const scan = timeMs => search(cells, 5, side, { level: 'hard', timeMs, analysis: true, played: 0 });
  const zero = scan(0);
  assert.equal(zero.nodes, 0);
  validate(cells, side, zero);
  const rotated = search(cells.slice().reverse(), 5, side, { level: 'hard', timeMs: 0, analysis: true, played: 24 });
  assert.deepEqual(rotated.played.pv, zero.played.pv.map(i => 24 - i));
  validate(cells.slice().reverse(), side, rotated);
  const partial = scan(6);
  assert.equal(partial.index, cached.index);
  assert.equal(partial.solved, true);
  assert.equal(partial.candidates.length, 1);
  assert.deepEqual(partial.played, { index: 0, proven: 2, score: -999996, pv: [0, 22, 19, 24],
    proofType: 'exact', reusedProof: true });
  assert.deepEqual(zero.played, partial.played);
  assert.ok(partial.stats.reused > 0);
  validate(cells, side, partial);
  const full = scan(2000);
  assert.equal(full.proofs.length, 9);
  validate(cells, side, full);
  for (const proof of full.proofs) proof.pv.fill(-1);
  const replayed = scan(0);
  assert.deepEqual(replayed.played, partial.played);
  validate(cells, side, replayed);
});

test('a virtual winning key preserves the other proven candidates after a first-depth timeout', t => {
  const cells = Uint8Array.from('0201002211001122000100020201220100120201002011000', Number);
  let tick = 0;
  t.mock.method(performance, 'now', () => ++tick);
  const r = chooseMove(cells, 7, 1, { level: 'hard', timeMs: 7, analysis: true, played: 22 });
  assert.equal(r.proofType, 'virtual');
  assert.equal(r.depth, 0);
  const other = r.candidates.find(c => c.index === 26);
  assert.equal(other.proven, 1);
  assert.equal(other.score, r.score);
  assert.deepEqual(other.pv, r.proofs.find(p => p.index === 26).pv);
  validate(cells, 1, r);
});

test('hard play rechecks both fluctuating leaders on a fixed clock as well as automatically', t => {
  const { cells, side } = replay(9, [56, 54, 8, 32, 18, 72, 70, 37, 48, 75, 55, 74, 7, 58, 61,
    5, 28, 44, 53, 76, 11, 20, 57, 3, 59, 69, 43, 26, 52], false);
  let tick;
  t.mock.method(performance, 'now', () => tick += .45);
  for (const timeMs of [undefined, 5000]) {
    tick = 0;
    const r = chooseMove(cells, 9, side, { level: 'hard', timeMs });
    assert.ok(r.stats.switches >= 2 && r.stats.pairChecks >= 2);
    assert.ok(r.stats.virtualProbes >= 2 && r.stats.virtualProbes <= 4);
    assert.ok(tick <= r.budgetMs + 1);
    assert.equal(cells[r.index], 0);
  }
});

test('a disputed wide-board continuation uses only verified virtual reply restrictions', t => {
  const moves = [14, 24, 6, 8, 12, 39, 77, 51, 48, 34, 41, 7, 75, 5, 37, 45, 42,
    22, 2, 17, 59, 79, 61, 78, 38, 18, 29, 26, 43, 64, 74, 57, 49, 19, 46, 70, 67];
  const { cells, side } = replay(9, moves, false);
  let tick = 0;
  t.mock.method(performance, 'now', () => tick += .45);
  const r = chooseMove(cells, 9, side, { level: 'hard', timeMs: 450, analysis: true });
  assert.ok(r.stats.replyMasks >= 1);
  assert.ok(r.stats.virtualProbes <= 4);
  assert.ok(r.mustPlay.includes(r.index));
  validate(cells, side, r);
  assert.deepEqual(cells, replay(9, moves, false).cells);
});
