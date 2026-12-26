'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Match, puzzle } = require('../src/match.js');
const { replay, winningPath, neighbors } = require('../src/rules.js');
const { timeline, route, share, parse } = require('../src/review.js');

test('routes connect opposite edges, avoid enemy stones and find every winning cell', () => {
  const { size, moves } = puzzle();
  for (let k = 0; k <= moves.length; k++) {
    const { cells } = replay(size, moves.slice(0, k));
    for (const side of [1, 2]) {
      const { path, missing, wins } = route(cells, size, side);
      const axis = i => side === 1 ? Math.floor(i / size) : i % size;
      assert.equal(axis(path[0]), 0);
      assert.equal(axis(path.at(-1)), size - 1);
      assert.equal(new Set(path).size, path.length);
      assert.equal(path.filter(i => !cells[i]).length, missing);
      if (!k) assert.equal(missing, size);
      for (const [j, i] of path.entries()) {
        assert.notEqual(cells[i], 3 - side);
        if (j) assert.ok(neighbors(size)[i].includes(path[j - 1]));
      }
      const expected = [];
      for (let i = 0; i < cells.length; i++) {
        if (cells[i]) continue;
        const copy = cells.slice();
        copy[i] = side;
        if (winningPath(copy, size, side).length) expected.push(i);
      }
      assert.deepEqual(wins, expected);
      if (k === moves.length) assert.deepEqual(wins, [40]);
    }
  }
  const won = replay(size, [...moves, 40]).cells;
  assert.equal(route(won, size, 1).missing, 0);
  assert.equal(route(won, size, 2).missing, null);
});

test('timeline identifies missed wins and the earliest possible missed block', () => {
  const { size, moves } = puzzle();
  const update = timeline();
  const loss = update(size, [...moves, 0, 40]);
  assert.equal(loss[27].flag, 'missedWin');
  assert.equal(loss[28].score, -100);
  const win = update(size, [...moves, 40]);
  assert.equal(win.length, 28);
  assert.equal(win[27].score, 100);
  assert.equal(win[27].flag, null);
  const threat = [0, 1, 5, 2, 10, 3, 15];
  assert.equal(update(5, [...threat, 4])[8].flag, 'missedBlock');
  assert.notEqual(update(5, [...threat, 20])[8].flag, 'missedBlock');
});

test('review reuses a common prefix and keeps the color to move after a swap', () => {
  let calls = 0;
  const update = timeline(() => ++calls % 2 ? 35 : -20);
  const points = update(5, [12, 'swap', 8]);
  assert.equal(points[1].flag, null);
  assert.equal(points[2].flag, null);
  assert.equal(points[2].side, 2);
  assert.equal(points[3].flag, 'swing');
  assert.equal(points[3].cells[8], 2);
  update(5, [12, 'swap', 8]);
  assert.equal(calls, 2);
  const branch = update(5, [12, 'swap', 9]);
  assert.equal(calls, 3);
  assert.equal(branch[3].cells[8], 0);
});

test('shared positions contain only the visible prefix, board size and swap rule', () => {
  const game = new Match({ size: 13, pieRule: true, moves: [168, 'swap', 0, 123], times: [999] });
  game.seek(3);
  assert.equal(share(game), '#pos=13.1.M13.s.A1');
  const shared = parse(share(game));
  assert.deepEqual(shared, { mode: 'local', moves: [168, 'swap', 0], size: 13, pieRule: true });
  assert.equal(share(new Match(shared)), share(game));
  game.seek(0);
  assert.deepEqual(parse(share(game)).moves, []);
});

test('solved outcomes override static scores and flag an unranked losing move', () => {
  const { moves } = parse('#pos=5.0.A3.C3.C1.A2.E1.E2.A1.B3.E3.D1.E5.D5.B4.A5.C5.C4.D2');
  const update = timeline(undefined, 500);
  const loss = update(5, [...moves, 15]);
  assert.equal(loss[17].winner, 2);
  assert.equal(loss[17].score, -98);
  assert.equal(loss[18].winner, 1);
  assert.equal(loss[18].score, 98);
  assert.equal(loss[18].flag, 'lostWin');
  const win = update(5, [...moves, 13]);
  assert.equal(win[18].winner, 2);
  assert.notEqual(win[18].flag, 'lostWin');
});

test('bad links cannot bypass legality checks or append moves after a win', () => {
  for (const hash of ['#pos=5.1.A1.A1', '#pos=5.0.A1.s', '#pos=6.0', '#pos=7.2',
    '#pos=9.0.J1', '#pos=5.0.A1.B1.A2.B2.A3.B3.A4.B4.A5.B5', '#pos=5.1' + '.A1'.repeat(301)]) {
    assert.throws(() => parse(hash));
  }
});
