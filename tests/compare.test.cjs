'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Match } = require('../src/match.js');
const { sandbox, explain } = require('../src/compare.js');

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
