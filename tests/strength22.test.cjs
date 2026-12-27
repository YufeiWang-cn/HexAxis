'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { positions27, widePositions } = require('./corpus22.cjs');

test('27 vacancies: audit, disjoint holdout and regressions retain distinct positions and labels', () => {
  const audit = [...positions27('audit')], holdout = [...positions27('holdout')];
  const probes = [...positions27('regressions')];
  assert.equal(audit.length, 63);
  assert.equal(audit.at(-1).seed, 61363);
  assert.equal(audit.filter(p => p.wins.length > 0).length, 43);
  assert.equal(audit.filter(p => p.wins.length === 1).length, 5);
  assert.equal(holdout.length, 64);
  assert.equal(holdout.at(-1).seed, 71366);
  assert.equal(holdout.filter(p => p.wins.length > 0).length, 44);
  assert.equal(holdout.filter(p => p.wins.length === 1).length, 3);
  assert.deepEqual(probes.map(p => p.wins), [[27, 32], [22, 23, 31], [12, 16, 28], [17, 26]]);
  const boards = audit.concat(holdout, probes);
  assert.equal(new Set(boards.map(p => p.cells.join(''))).size, boards.length);
  for (const board of boards) {
    assert.equal(board.cells.filter(v => !v).length, 27);
    assert.equal(board.side, 1);
  }
});

test('large-board tactics: every alternative to the forced win has a constructive refutation', () => {
  const wide = [...widePositions()];
  assert.equal(new Set(wide.map(p => p.cells.join(''))).size, 60);
  for (const size of [9, 11, 13]) {
    const boards = wide.filter(p => p.size === size);
    assert.equal(boards.filter(p => p.group === 'attack').length, 10);
    assert.equal(boards.filter(p => p.group === 'defense').length, 10);
    assert.ok(boards.every(p => p.wins.length === 1 && !p.wins.includes(p.played)));
    assert.equal(boards.reduce((n, p) => n + p.empty, 0), { 9: 636, 11: 931, 13: 1294 }[size]);
  }
});
