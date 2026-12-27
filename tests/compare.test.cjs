'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Match } = require('../src/match.js');
const { sandbox, explain, assessment } = require('../src/compare.js');

test('comparison boards have independent histories and an edit replaces only the draft tail', () => {
  const match = new Match({ size: 5, moves: [1, 'swap', 12, 14], pieRule: true });
  match.seek(2);
  const a = sandbox(match), b = sandbox(match);
  a.load([12, 14, 16]);
  b.load([3, 5]);
  a.seek(1);
  assert.deepEqual(a.play(8).moves, [12, 8]);
  assert.equal(a.current().board.cells[12], 2);
  assert.equal(a.current().board.cells[8], 1);
  assert.equal(a.current().total, 2);
  assert.deepEqual(a.play(12).moves, [12, 8]);
  assert.deepEqual(b.current().moves, [3, 5]);
  assert.deepEqual(match.moves, [1, 'swap', 12, 14]);
  assert.equal(match.cursor, 2);
});

test('a recorded swap can be replayed and saved from before or after the first stone', () => {
  const moves = [12, 'swap', 11, 13, 7];
  const match = new Match({ size: 5, pieRule: true, moves });
  for (const cursor of [0, 1]) {
    match.seek(cursor);
    const trial = sandbox(match);
    const result = trial.load(moves.slice(cursor));
    assert.deepEqual(result.moves, moves.slice(cursor));
    assert.equal(result.total, moves.length - cursor);
    assert.equal(result.board.cells[12], 1);
    assert.equal(result.board.cells[11], 2);
    assert.ok(result.board.swapped);
    assert.ok(trial.seek(1 - cursor).board.canSwap);
    assert.deepEqual(explain(trial.current().board, 5, 'swap'), [['swapContinue', []]]);
    const swapped = trial.play('swap');
    assert.equal(swapped.board.side, 2);
    assert.equal(swapped.total, 2 - cursor);
    assert.deepEqual(trial.play('swap'), swapped);
    assert.deepEqual(trial.play(10).moves, [...moves.slice(cursor, 2), 10]);
    assert.deepEqual(match.moves, moves);
  }
});

test('a trial stops at an illegal swap and never treats other strings as board cells', () => {
  const trial = sandbox(new Match({ size: 5 }));
  assert.deepEqual(trial.load([12, 'swap', 11]).moves, [12]);
  assert.deepEqual(trial.play('swap').moves, [12]);
  assert.deepEqual(trial.load(['12']).moves, []);
});

test('comparison distinguishes exact alternatives, witnessed wins and a forced loss', () => {
  const result = { index: 4, score: 750000, proven: 1, proofType: 'virtual', depth: 1,
    candidates: [{ index: 4, score: 750000 }, { index: 7, score: -888888 }] };
  assert.deepEqual(assessment(result, 1, 4), { winner: 1, type: 'virtual' });
  assert.deepEqual(assessment(result, 1, 7), {});
  const solved = { ...result, solved: true, proofType: 'exact', candidates: [
    { index: 4, score: 999997, proven: 1, proofType: 'exact' },
    { index: 7, score: -999996, proven: 2, proofType: 'exact' }] };
  assert.deepEqual(assessment(solved, 1, 7), { winner: 2, type: 'exact' });
  assert.deepEqual(assessment({ ...result, solved: true }, 1, 7), {});
  assert.deepEqual(assessment({ ...solved, played: { index: 10, score: 12 } }, 1, 10), {});
  assert.deepEqual(assessment({ ...result, proven: 2 }, 1, 3), { winner: 2, type: 'virtual' });
  assert.equal(assessment(result, 1, 'swap'), null);
  assert.equal(assessment(result, 1, undefined), null);
});

test('first-move comparison keeps comparable scores for custom drafts and the recorded move', () => {
  const result = { index: 7, score: 38, depth: 3, played: { index: 12, score: -1 },
    candidates: [{ index: 7, score: 38 }, { index: 5, score: 22 }],
    iterations: [{ depth: 1, index: 5 }, { depth: 2, index: 7 }, { depth: 3, index: 7 }] };
  assert.deepEqual(assessment(result, 1, 7), { score: 38, gap: 0, leads: 2, total: 3 });
  assert.deepEqual(assessment(result, 1, 12), { score: -1, gap: 39, leads: 0, total: 3 });
  assert.deepEqual(assessment(result, 1, 5), { score: 22, gap: 16, leads: 1, total: 3 });
  assert.deepEqual(assessment(result, 1, 8), {});
  assert.equal(assessment({ ...result, depth: 0 }, 1, 7).gap, undefined);
  assert.equal(assessment({ ...result, played: { index: 12, score: -250000 } }, 1, 12).gap, undefined);
});

test('comparison retains a proved refutation of the played move, inside and outside the shortlist', () => {
  const result = { index: 25, proven: 1, proofType: 'virtual', depth: 1,
    candidates: [{ index: 25, score: 750000 }],
    played: { index: 26, proven: 2, proofType: 'virtual', score: -750000, pv: [26, 19] } };
  assert.deepEqual(assessment(result, 1, 26), { winner: 2, type: 'virtual' });
  result.candidates.push({ index: 26, score: 2 }, { index: 28, proven: 1, proofType: 'tactic' });
  assert.deepEqual(assessment(result, 1, 26), { winner: 2, type: 'virtual' });
  assert.deepEqual(assessment(result, 1, 28), { winner: 1, type: 'tactic' });
  assert.deepEqual(assessment(result, 1, 27), {});
});

test('a continuation stops immediately on a connection or illegal cell', () => {
  const match = new Match({ size: 5, moves: [0, 24, 5, 23, 10, 22, 15, 16] });
  const a = sandbox(match);
  assert.deepEqual(a.load([20, 6]).moves, [20]);
  assert.equal(a.current().board.winner, 1);
  assert.deepEqual(a.play(8).moves, [20]);
  assert.deepEqual(a.load([1, 1, 2]).moves, [1]);
  assert.deepEqual(explain(match.state, 5, 20), [['forced', [20]]]);
});

test('tactical explanations distinguish a missed block and the only defense', () => {
  const match = new Match({ size: 5, moves: [0, 24, 5, 23, 10, 22, 15] });
  assert.deepEqual(explain(match.state, 5, 3), [['leavesWin', [20]]]);
  assert.deepEqual(explain(match.state, 5, 20)[0], ['stoppedWin', [20]]);
  assert.equal(match.state.cells[20], 0);
});
