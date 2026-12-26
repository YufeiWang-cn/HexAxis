'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const rules = require('../src/rules.js');
const {
  neighbors, winningPath, other, coord, parseCoord, replay, encodeRecord, decodeRecord
} = rules;

// Independently identify neighbors using distance in cube coordinates.
function adjacent(a, b, size) {
  const dr = Math.floor(a / size) - Math.floor(b / size);
  const dc = a % size - b % size;
  return Math.max(Math.abs(dr), Math.abs(dc), Math.abs(dr + dc)) === 1;
}

// Independent connectivity oracle using union-find and two virtual borders.
function connected(cells, size, side) {
  const start = cells.length;
  const end = start + 1;
  const parent = Array.from({ length: end + 1 }, (_, i) => i);
  function root(i) {
    while (parent[i] !== i) i = parent[i];
    return i;
  }
  function join(a, b) {
    parent[root(a)] = root(b);
  }
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== side) continue;
    const axis = side === 1 ? Math.floor(i / size) : i % size;
    if (axis === 0) join(i, start);
    if (axis === size - 1) join(i, end);
    for (let j = 0; j < i; j++) {
      if (cells[j] === side && adjacent(i, j, size)) join(i, j);
    }
  }
  return root(start) === root(end);
}

function verifyPath(cells, size, side, path) {
  assert.ok(Array.isArray(path));
  assert.equal(path.length > 0, connected(cells, size, side));
  if (!path.length) return;
  assert.equal(new Set(path).size, path.length);
  const axis = i => side === 1 ? Math.floor(i / size) : i % size;
  assert.equal(axis(path[0]), 0);
  assert.equal(axis(path.at(-1)), size - 1);
  for (let k = 0; k < path.length; k++) {
    assert.equal(cells[path[k]], side);
    if (k) assert.ok(adjacent(path[k - 1], path[k], size));
  }
}

test('classic browser script and CommonJS expose the same API', () => {
  const sandbox = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/rules.js'), 'utf8'), sandbox);
  assert.deepEqual(Object.keys(sandbox.HexRules), Object.keys(rules));
  assert.equal(sandbox.HexRules.replay(1, [0]).winner, 1);
  assert.equal(other(1), 2);
  assert.equal(other(2), 1);
});

test('neighbor order, caching and all board boundaries', () => {
  assert.deepEqual(neighbors(1), [[]]);
  assert.deepEqual(neighbors(3)[4], [1, 2, 3, 5, 6, 7]);
  for (const size of [2, 3, 4, 5, 7, 9, 11, 13]) {
    const graph = neighbors(size);
    assert.equal(neighbors(size), graph);
    assert.equal(graph.length, size * size);
    for (let i = 0; i < graph.length; i++) {
      const expected = [];
      for (let j = 0; j < graph.length; j++) {
        if (adjacent(i, j, size)) expected.push(j);
      }
      assert.deepEqual(graph[i], expected);
    }
  }
});

test('all 19,767 board states through 3×3 match independent connectivity', () => {
  let count = 0;
  for (const size of [1, 2, 3]) {
    const cells = new Uint8Array(size * size);
    for (let code = 0; code < 3 ** cells.length; code++) {
      let n = code;
      for (let i = 0; i < cells.length; i++) {
        cells[i] = n % 3;
        n = Math.floor(n / 3);
      }
      const coral = winningPath(cells, size, 1);
      const blue = winningPath(cells, size, 2);
      verifyPath(cells, size, 1, coral);
      verifyPath(cells, size, 2, blue);
      assert.ok(!coral.length || !blue.length);
      if (!cells.includes(0)) assert.ok(coral.length || blue.length);
      count++;
    }
  }
  assert.equal(count, 19767);
});

test('a branching chain highlights only a shortest path', () => {
  const cells = Uint8Array.from([
    1, 0, 0, 1,
    1, 0, 0, 1,
    1, 1, 0, 1,
    0, 1, 0, 1
  ]);
  assert.deepEqual(winningPath(cells, 4, 1), [3, 7, 11, 15]);
});

test('row-major labels round trip, including double-digit rows', () => {
  assert.equal(coord(0, 13), 'A1');
  assert.equal(coord(12, 13), 'M1');
  assert.equal(coord(13, 13), 'A2');
  assert.equal(coord(168, 13), 'M13');
  assert.equal(parseCoord('  m13 ', 13), 168);
  for (const size of [1, 3, 5, 7, 9, 11, 13, 27]) {
    for (let i = 0; i < size * size; i++) {
      assert.equal(parseCoord(coord(i, size), size), i);
    }
  }
  for (const value of ['A', '1A', 'A0', 'A01', 'A-1', 'A1.5', 'A 1', 'F1', 'A6',
    'AA1', 'A1!', 'A1B2', '', 0, null, {}, ['A1']]) {
    assert.throws(() => parseCoord(value, 5));
  }
  for (const value of [-1, 25, 3.2, NaN, '5', null]) {
    assert.throws(() => coord(value, 5));
  }
});

test('empty board, opening move, swap, next placement and undo by replay', () => {
  assert.deepEqual(replay(3, []), {
    cells: new Uint8Array(9), side: 1, winner: 0, path: [],
    swapped: false, canSwap: false, last: -1
  });
  const moves = Object.freeze([4, 'swap', 6]);
  const first = replay(3, moves.slice(0, 1));
  assert.equal(first.side, 2);
  assert.equal(first.canSwap, true);
  assert.equal(first.cells[4], 1);
  assert.equal(replay(3, [4], false).canSwap, false);
  const swapped = replay(3, moves.slice(0, 2));
  assert.deepEqual(swapped, { ...first, swapped: true, canSwap: false });
  const next = replay(3, moves);
  assert.equal(next.cells[6], 2);
  assert.equal(next.side, 1);
  assert.equal(next.last, 6);
  assert.equal(next.swapped, true);
  assert.equal(next.canSwap, false);
  assert.equal(first.cells[6], 0);
  assert.deepEqual(replay(3, [4]), first);
});

test('all legal histories through 2×2 agree with independent board state', () => {
  function visit(size, pieRule, moves, cells, side) {
    const state = replay(size, moves, pieRule);
    const winner = connected(cells, size, 1) ? 1 : connected(cells, size, 2) ? 2 : 0;
    assert.deepEqual(state.cells, cells);
    assert.equal(state.winner, winner);
    assert.equal(state.side, side);
    assert.equal(state.swapped, moves.includes('swap'));
    assert.equal(state.last, moves.filter(Number.isInteger).at(-1) ?? -1);
    assert.equal(state.canSwap, pieRule && moves.length === 1 && !winner);
    if (winner) {
      verifyPath(cells, size, winner, state.path);
      return;
    }
    assert.deepEqual(state.path, []);
    if (state.canSwap) visit(size, pieRule, [...moves, 'swap'], cells, side);
    for (let i = 0; i < cells.length; i++) {
      if (cells[i]) continue;
      const copy = cells.slice();
      copy[i] = side;
      visit(size, pieRule, [...moves, i], copy, side === 1 ? 2 : 1);
    }
  }
  for (const size of [1, 2]) {
    for (const pieRule of [true, false]) {
      visit(size, pieRule, [], new Uint8Array(size * size), 1);
    }
  }
});

test('both colors win with or without a seat swap and end the game', () => {
  for (const opening of [[0], [0, 'swap']]) {
    for (const [side, moves, path] of [
      [1, [...opening, 1, 3, 2, 6], [0, 3, 6]],
      [2, [...opening, 3, 1, 4, 7, 5], [3, 4, 5]]
    ]) {
      const state = replay(3, moves);
      assert.equal(state.winner, side);
      assert.deepEqual(state.path, path);
      assert.equal(state.side, other(side));
      assert.throws(() => replay(3, [...moves, 8]));
      assert.throws(() => replay(3, [...moves, 'swap']));
    }
  }
});

test('rejects invalid boards, placements and mistimed swaps', () => {
  for (const size of [0, -3, 2.5, '5', NaN, Infinity, null]) {
    assert.throws(() => replay(size, []));
    assert.throws(() => neighbors(size));
  }
  assert.throws(() => winningPath(new Uint8Array(8), 3, 1));
  assert.throws(() => winningPath(new Uint8Array(9), 3, 0));
  for (const moves of [[0, 0], [2, 'swap', 2], [-1], [9], [NaN], [1.5], ['0'],
    ['A1'], [true], [null], ['swap'], [0, 'swap', 'swap'], [0, 1, 'swap'], {}, null]) {
    assert.throws(() => replay(3, moves));
  }
  assert.throws(() => replay(3, [0, 'swap'], false));
  assert.throws(() => replay(3, [], 'false'));
  assert.throws(() => replay(1, [0, 'swap']));
});

test('versioned readable records round trip for every supported size', () => {
  const sample = { format: 'hexaxis/1', size: 5, pieRule: true, moves: ['A1', 'swap', 'E5'] };
  assert.equal(encodeRecord(5, [0, 'swap', 24], true), JSON.stringify(sample, null, 2));
  for (const size of [5, 7, 9, 11, 13]) {
    for (const pieRule of [true, false]) {
      const moves = pieRule ? [0, 'swap'] : [0];
      for (let row = 1; row < size; row++) moves.push(row * size - 1, row * size);
      for (const sequence of [[], moves.slice(0, 2), moves]) {
        const record = decodeRecord(encodeRecord(size, sequence, pieRule));
        assert.deepEqual(record, { size, moves: sequence, pieRule });
      }
      assert.equal(replay(size, moves, pieRule).winner, 1);
    }
  }
});

test('both record directions validate structure, coordinates and game legality', () => {
  const base = { format: 'hexaxis/1', size: 5, pieRule: true, moves: [] };
  for (const raw of [null, {}, 'null', '[]', '{}', '{']) {
    assert.throws(() => decodeRecord(raw));
  }
  for (const patch of [
    { format: 'hexaxis/2' }, { size: 3 }, { size: '5' }, { size: 99 },
    { pieRule: undefined }, { pieRule: 0 }, { moves: null }, { moves: 'A1' },
    { moves: [0] }, { moves: ['F1'] }, { moves: ['A1', 'a1'] }, { moves: ['swap'] },
    { moves: ['A1', 'swap'], pieRule: false }, { moves: Array(27).fill('A1') },
    { moves: ['A1', 'B1', 'A2', 'B2', 'A3', 'B3', 'A4', 'B4', 'A5', 'B5'] }
  ]) {
    assert.throws(() => decodeRecord(JSON.stringify({ ...base, ...patch })));
  }
  assert.throws(() => encodeRecord(6, []));
  assert.throws(() => encodeRecord(5, [1, 1]));
  assert.throws(() => encodeRecord(5, [0, 'swap'], false));
  assert.throws(() => encodeRecord(5, [0, 1, 5, 6, 10, 11, 15, 16, 20, 21]));
});
