'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Match, puzzle } = require('../src/match.js');
const { winningPath, coord, replay } = require('../src/rules.js');
const { chooseMove } = require('../src/ai.js');

test('both sides have exactly one winning move in the example', () => {
  const match = new Match(puzzle());
  const { cells } = match.state;
  const { size } = match.options;
  for (const side of [1, 2]) {
    const wins = [];
    cells.forEach((value, i) => {
      if (value) return;
      cells[i] = side;
      if (winningPath(cells, size, side).length) wins.push(coord(i, size));
      cells[i] = 0;
    });
    assert.deepEqual(wins, ['E5']);
    assert.equal(chooseMove(cells, size, side, { timeMs: 0 }).index, 40);
  }
  match.commit(40);
  assert.equal(match.state.winner, 1);
  assert.throws(() => match.commit(0));
  match.undo();
  assert.equal(match.state.winner, 0);
});

test('swapping exchanges seats and preserves their clocks across undo', () => {
  const m = new Match({ mode: 'local', pieRule: true });
  m.commit(0, 100);
  m.commit('swap', 300);
  assert.equal(m.seat(1), 2);
  assert.equal(m.state.side, 2);
  m.commit(5, 120);
  assert.deepEqual(m.elapsed(), [0, 220, 300]);
  m.undo();
  m.undo();
  assert.deepEqual(m.elapsed(), [0, 100, 0]);
  assert.equal(m.seat(1), 1);
  assert.equal(m.state.canSwap, true);
});

test('AI undo returns to a human decision before or after a reply', () => {
  const m = new Match({ human: 2, pieRule: true });
  m.commit(0);
  assert.equal(m.canUndo, false);
  m.commit('swap');
  assert.equal(m.computer, true);
  m.commit(10);
  assert.equal(m.computer, false);
  m.undo();
  assert.deepEqual(m.moves, [0]);
  m.commit(1);
  m.undo();
  assert.deepEqual(m.moves, [0]);
  assert.equal(m.computer, false);
});

test('reviewing is read-only until truncated and can be saved and restored', () => {
  const m = new Match({ mode: 'local', moves: [0, 1, 2], times: [10, 4, 8] });
  m.seek(1);
  assert.equal(m.live, false);
  assert.throws(() => m.commit(3));
  assert.equal(m.state.cells[2], 0);
  assert.equal(new Match(JSON.parse(m.serialize())).cursor, 3);
  m.truncate();
  m.commit(6, 20);
  assert.deepEqual(m.moves, [0, 6]);
  assert.deepEqual(m.times, [10, 20]);
  assert.throws(() => m.commit(0));
  assert.throws(() => m.seek(-1));
  assert.throws(() => m.seek(3));
  assert.equal(m.cursor, 2);
  assert.throws(() => new Match({ mode: 'other' }));
  assert.throws(() => new Match({ moves: [0, 0] }));
});

test('cached seeks match replay in either direction and isolate returned arrays', () => {
  // Leave the bottom and right edges empty so neither side can connect.
  const moves = Array.from({ length: 144 }, (_, i) => i + Math.floor(i / 12));
  const m = new Match({ mode: 'local', size: 13, moves });
  for (const turn of [144, 0, 90, 143, 4, 90, 144]) {
    const previous = m.state;
    m.seek(turn);
    assert.notEqual(m.state.cells, previous.cells);
    assert.notEqual(m.state.path, previous.path);
    assert.deepEqual(m.state, replay(13, moves.slice(0, turn), false));
    m.state.cells.fill(0);
    m.state.path.push(1);
  }
});

test('cached positions discard the old suffix on undo and branching across a swap', () => {
  const moves = [0, 'swap', 1, 5, 6, 10, 11, 15, 16, 20];
  const config = { mode: 'local', size: 5, pieRule: true, moves };
  const m = new Match(config);
  assert.equal(m.state.winner, 1);
  m.state.path.length = 0;
  m.seek(1);
  assert.equal(m.state.canSwap, true);
  m.seek(moves.length);
  assert.deepEqual(m.state.path, [0, 5, 10, 15, 20]);
  m.undo();
  assert.throws(() => m.seek(moves.length), RangeError);
  assert.deepEqual(m.state, replay(5, moves.slice(0, -1)));
  m.seek(1);
  m.truncate();
  assert.throws(() => m.seek(2), RangeError);
  assert.throws(() => m.commit(0), /occupied/);
  m.commit(4, 7);
  m.commit(5, 8);
  for (const turn of [1, 2, 3]) {
    m.seek(turn);
    assert.deepEqual(m.state, replay(5, [0, 4, 5].slice(0, turn)));
  }
  assert.deepEqual(m.times, [0, 7, 8]);
  assert.throws(() => new Match({ ...config, moves: [...moves, 3] }), /already over/);
  assert.throws(() => new Match({ ...config, pieRule: false }), /Swapping/);
});
