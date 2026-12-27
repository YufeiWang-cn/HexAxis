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

test('only explicit proof overrides the curve, without implying a solved distance', () => {
  const update = timeline(() => 23);
  const moves = [0, 1, 2];
  const points = update(5, moves, 1, { index: 4, score: -999999, depth: 8, pv: [4] });
  assert.equal(points[1].score, 23);
  assert.equal(points[1].winner, undefined);
  const proof = { index: 4, proven: 2, proofType: 'virtual', pv: [4], score: -1 };
  update(5, moves, 1, proof);
  assert.equal(points[1].winner, 2);
  assert.equal(points[1].score, -98);
  assert.equal(points[1].distance, undefined);
  assert.equal(points[1].solved, false);
  assert.equal(points[1].proofType, 'virtual');
  proof.pv.length = 0;
  assert.deepEqual(points[1].pv, [4]);
  update(5, moves, 2, { proven: 1, index: 5, proofType: 'dfpn' });
  assert.equal(points[2].flag, 'lostWin');
  assert.equal(points[2].score, 98);
  const changed = update(5, [0, 4]);
  assert.equal(changed[1].score, -98);
  assert.equal(changed[2].winner, undefined);
  assert.equal(changed[2].score, 23);
});

test('a later certificate cannot replace a physical win or a stronger exact solution', () => {
  const update = timeline(undefined, 500);
  const moves = [0, 4, 5, 9, 10, 14, 1, 19, 2, 24, 6, 3, 7, 8, 11, 13, 15, 18, 20];
  const points = update(5, moves);
  assert.equal(points[18].solved, true);
  assert.equal(points[18].distance, 1);
  update(5, moves, 18, { proven: 1, proofType: 'virtual', index: 17 });
  assert.equal(points[18].best, 20);
  assert.equal(points[18].proofType, 'exact');
  update(5, moves, 19, { proven: 1, proofType: 'terminal', index: -1 });
  assert.equal(points[19].score, 100);
  assert.equal(points[19].distance, 0);
});

test('one direct threat can be blocked, but two distinct threats or a winning cell prove a result', () => {
  const update = timeline();
  const single = [0, 24, 5, 23, 10, 22, 15];
  const defense = update(5, single).at(-1);
  assert.deepEqual(defense.blocks, [20]);
  assert.equal(defense.winner, undefined);
  const next = update(5, [...single, 12]).at(-1);
  assert.equal(next.winner, 1);
  assert.equal(next.score, 98);
  assert.equal(next.best, 20);
  assert.equal(next.proofType, 'tactic');
  assert.equal(next.solved, false);
  assert.equal(next.flag, 'missedBlock');
  update(5, [...single, 12], 8, { solved: true, score: -999998, index: 4, pv: [4, 20] });
  assert.equal(next.score, 98);
  assert.equal(next.best, 20);
  const fork = update(5, [1, 24, 6, 23, 11, 22, 16]).at(-1);
  assert.deepEqual(fork.blocks, [20, 21]);
  assert.equal(fork.winner, 1);
  assert.equal(fork.score, 98);
  assert.equal(fork.proofType, 'tactic');
  assert.equal(fork.distance, undefined);
});

test('bad links cannot bypass legality checks or append moves after a win', () => {
  for (const hash of ['#pos=5.1.A1.A1', '#pos=5.0.A1.s', '#pos=6.0', '#pos=7.2',
    '#pos=9.0.J1', '#pos=5.0.A1.B1.A2.B2.A3.B3.A4.B4.A5.B5', '#pos=5.1' + '.A1'.repeat(301)]) {
    assert.throws(() => parse(hash));
  }
});

test('a played proof belongs only to its matching branch and never supplies a fake distance', () => {
  const update = timeline();
  const proof = { index: 11, proven: 1, proofType: 'search', pv: [11],
    played: { index: 4, pv: [4, 8], proven: 2, proofType: 'virtual' } };
  const moves = [21, 0, 9, 13, 24, 23];
  const series = update(5, [...moves, 4], 6, proof);
  assert.equal(series[7].winner, 2);
  assert.equal(series[7].distance, undefined);
  assert.equal(series[7].flag, 'lostWin');
  assert.deepEqual(series[7].pv, [8]);
  const other = update(5, [...moves, 12], 6, proof);
  assert.equal(other[7].winner, undefined);
  assert.notEqual(other[7].flag, 'lostWin');
});

test('search scores exclude mate-like bounds, missing data and depth-zero move ordering', () => {
  const { searchScore } = require('../src/review.js');
  const point = { side: 2, score: 12 };
  for (const trial of [undefined, { score: 90, depth: 0 }, { score: 750000, depth: 3 },
    { score: -250000, depth: 3 }, { score: NaN, depth: 3 }]) {
    assert.equal(searchScore(point, trial), null);
  }
  assert.equal(searchScore(point, { score: 440, depth: 3 }), -72);
  const known = { ...point, score: -98, winner: 2 };
  assert.equal(searchScore(known), null);
  assert.equal(searchScore(known, { depth: 2, score: -440 }), 72);
  assert.equal(searchScore(known, { proven: 2, proofType: 'virtual' }), -98);
});

test('only an exact, legal played line with the matching score proves child distance', () => {
  const moves = [2, 5, 1, 15, 17, 0, 14, 10, 3, 24, 9, 23, 7, 18, 4];
  const played = { index: 4, score: 999995, proven: 1, proofType: 'exact', pv: [4, 6, 12, 21, 22] };
  const inspect = change => timeline()(5, moves, 14, { played: { ...played, ...change } })[15];
  const child = inspect({});
  assert.equal(child.solved, true);
  assert.equal(child.distance, 4);
  assert.equal(child.winner, 1);
  assert.deepEqual(child.pv, [6, 12, 21, 22]);
  for (const change of [{ score: -999995 }, { score: 999994 }, { proven: 2 },
    { pv: [4, 6, 12], score: 999997 }, { pv: [4, 6, 12, 6, 22] },
    { pv: [4, 6, 12, 21, 22, 8, 11], score: 999993 }, { pv: [4, 6, 12, 21, 17] }]) {
    assert.equal(inspect(change).winner, undefined);
  }
  const partial = inspect({ proofType: 'search' });
  assert.equal(partial.winner, 1);
  assert.equal(partial.distance, undefined);
});
