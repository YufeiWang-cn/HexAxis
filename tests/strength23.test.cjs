'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { solve } = require('./strength21-oracle.cjs');
const { audit, interruptions, holdout, widePositions } = require('./corpus23.cjs');
const { search } = require('./strength23.cjs');

test('28–30 vacancies: keep work exclusions distinct from losses and audit boards', () => {
  const heldOut = [];
  for (const [empty, accepted, winnable, unique, allWin] of [
    [28, 50, 28, 5, 12], [29, 39, 21, 2, 9], [30, 31, 18, 4, 5]
  ]) {
    const boards = holdout(empty);
    assert.equal(boards.length, accepted);
    assert.equal(boards.filter(p => p.wins.length).length, winnable);
    assert.equal(boards.filter(p => p.wins.length === 1).length, unique);
    assert.equal(boards.filter(p => p.wins.length === empty).length, allWin);
    for (const board of boards) {
      assert.equal(board.played, board.cells.indexOf(0));
      assert.equal(board.cells.filter(v => !v).length, empty);
    }
    heldOut.push(...boards);
  }
  const all = heldOut.concat(audit(), interruptions());
  assert.equal(new Set(all.map(p => p.cells.join(''))).size, all.length);
  assert.equal(heldOut.reduce((n, p) => n + p.empty, 0), 3461);
});

test('a stopped BigInt decision is unknown even on an independently lost root', () => {
  for (const board of interruptions()) {
    assert.equal(solve(board, 1), null);
    assert.deepEqual(solve(board, 40000), []);
    assert.deepEqual(solve(board), board.wins);
  }
});

test('all 350 large-board labels are recomputed, with no forced win within five plies', () => {
  const boards = widePositions();
  assert.equal(new Set(boards.map(p => p.cells.join(''))).size, 12);
  for (const size of [9, 11, 13]) {
    const group = boards.filter(p => p.size === size);
    assert.equal(group.length, 4);
    assert.equal(group.filter(p => p.wins.length === 1).length, 1);
    assert.ok(group.every(p => !p.wins.includes(p.played)));
  }
  assert.equal(boards.reduce((n, p) => n + p.empty, 0), 350);
});

test('a partial 128-node block cannot leak past a shared frontier limit', () => {
  for (const board of audit()) {
    for (const cap of [0, 127, 255, 4095]) {
      const result = search(ai, board, true, { cap });
      assert.ok(result.stats.bitNodes <= Math.floor(cap / 128) * 128);
      assert.ok(result.nodes >= result.stats.bitNodes);
      if (cap < 128) assert.equal(result.stats.bitNodes, 0);
    }
  }
});
