'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { build } = require('../src/lines.js');

const options = { size: 5, pieRule: true };
const entry = (id, moves, parentId = null, branchAt = null) =>
  ({ id, parentId, branchAt, snapshot: { ...options, moves } });
const match = moves => ({ options, moves });

test('a variation tree merges verified prefixes with the active game first', () => {
  const entries = [
    entry('a', [0, 'swap', 1, 2]),
    entry('b', [0, 'swap', 1, 4], 'a', 3),
    entry('c', [0, 'swap', 5], 'a', 2),
    entry('d', [0, 'swap', 1, 4, 6], 'b', 4),
    entry('copy', [0, 'swap', 1, 2]),
    entry('unrelated', [0, 3], 'copy', 1)
  ];
  const active = match([0, 'swap', 1, 4, 6, 8]);
  const { root, lines } = build(entries, 'd', active);
  assert.deepEqual(lines.map(line => line.id), ['d', 'b', 'a', 'c']);
  const swap = root.children[0].children[0];
  assert.equal(swap.move, 'swap');
  assert.equal(swap.step, 2);
  assert.deepEqual(swap.children.map(n => [n.move, n.id, n.current]), [[1, 'd', true], [5, 'c', false]]);
  assert.deepEqual(swap.children[0].children.map(n => n.id), ['d', 'a']);
  assert.deepEqual(lines[0].moves, active.moves);
  assert.notEqual(lines[0].moves, active.moves);
  assert.deepEqual(entries[3].snapshot.moves, [0, 'swap', 1, 4, 6]);
});

test('missing parents, rewritten prefixes and incompatible rules do not link records', () => {
  const entries = [
    entry('parent', [0, 1, 2]),
    entry('current', [0, 4], 'parent', 2),
    entry('short', [0], 'current', 2),
    entry('replaced', [0, 3], 'current', 2),
    entry('other-size', [0, 4], 'current', 2),
    entry('other-rule', [0, 4], 'current', 2),
    entry('child', [0, 4, 5], 'current', 2)
  ];
  entries[4].snapshot.size = 7;
  entries[5].snapshot.pieRule = false;
  const { lines } = build(entries, 'current', match([0, 4]));
  assert.deepEqual(lines.map(line => line.id), ['current', 'child']);
  assert.equal(lines[0].parentId, null);
  assert.equal(lines[0].branchAt, null);
  const missing = build(entries.slice(1), 'current', match([0, 4]));
  assert.deepEqual(missing.lines, lines);
  const changed = build(entries, 'current', match([0, 6]));
  assert.equal(changed.lines.length, 1);
});

test('temporary positions never join the library, even when the moves match', () => {
  const entries = [entry('a', [0]), entry('b', [4], 'a', 0)];
  const temporary = build(entries, null, match([0]));
  assert.equal(temporary.lines.length, 1);
  assert.equal(temporary.root.children[0].id, null);
  const saved = build(entries, 'a', match([0]));
  assert.deepEqual(saved.root.children.map(node => node.move), [0, 4]);
  const evicted = build([], 'gone', match([]));
  assert.deepEqual(evicted.root, { step: 0, move: null, id: 'gone', current: true, children: [] });
});

test('matching prefixes cannot bridge conflicting family identities', () => {
  const entries = [
    { ...entry('parent', [0, 2]), rootId: 'parent' },
    { ...entry('child', [0, 1], 'parent', 1), rootId: 'other' }
  ];
  assert.deepEqual(build(entries, 'parent', match([0, 2])).lines.map(line => line.id), ['parent']);
  const child = build(entries, 'child', match([0, 1]));
  assert.equal(child.lines.length, 1);
  assert.equal(child.lines[0].parentId, null);
});
