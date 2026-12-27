'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Library, LIMIT } = require('../src/library.js');
const { Match } = require('../src/match.js');

class Storage {
  records = new Map();
  get length() { return this.records.size; }
  key(i) { return [...this.records.keys()][i] ?? null; }
  getItem(key) { return this.records.get(key) ?? null; }
  setItem(key, value) { this.records.set(key, value); }
  removeItem(key) { this.records.delete(key); }
}

function snapshot(moves, cursor = moves.length, turnMs = 0) {
  const match = new Match({ mode: 'local', moves, pieRule: true, times: moves.map((_, i) => i + 1) });
  return { ...JSON.parse(match.serialize()), cursor, turnMs };
}

test('v1 migration, review and unfinished turn survive reloads', () => {
  const storage = new Storage();
  const original = snapshot([1, 'swap', 2]);
  storage.setItem('hexaxis.game', new Match(original).serialize());
  const library = new Library(storage);
  assert.deepEqual(library.current.snapshot, original);
  assert.equal(storage.getItem('hexaxis.game'), null);
  const review = snapshot([1, 'swap', 2], 0, 144.5);
  const result = library.save(review);
  review.moves[0] = 100;
  assert.equal(result.ok, true);
  assert.equal(result.conflict, false);
  assert.equal(storage.length, 1);
  assert.deepEqual(new Library(storage).current.snapshot, snapshot([1, 'swap', 2], 0, 144.5));
});

test('branching a reopened game keeps its complete parent and lineage', () => {
  const library = new Library(new Storage());
  const parent = library.create(snapshot([0, 1, 2], 1));
  library.create(snapshot([3]));
  library.open(parent.id);
  library.create(snapshot([0]), { branchAt: 1 });
  const branch = library.save(snapshot([0, 4]));
  assert.equal(branch.parentId, parent.id);
  assert.equal(branch.branchAt, 1);
  assert.equal(library.list().length, 3);
  assert.deepEqual(library.open(branch.parentId).snapshot, parent.snapshot);
  assert.equal(library.open('missing'), null);
  assert.equal(library.current.id, parent.id);
});

test('a rewritten child only retains its verified prefix and cannot extend the fork again', () => {
  const store = new Storage(), lib = new Library(store);
  const parent = lib.create(snapshot([12, 'swap', 11, 13]));
  const branch = lib.create(snapshot([12, 'swap', 11, 17]), { branchAt: 3 });
  const changed = lib.save(snapshot([12, 'swap', 10, 13]));
  assert.equal(changed.id, branch.id);
  assert.equal(changed.rootId, parent.id);
  assert.equal(changed.parentId, parent.id);
  assert.equal(changed.branchAt, 2);
  assert.equal(lib.save(snapshot([12, 'swap', 11, 13])).branchAt, 2);
  assert.equal(lib.save(snapshot([])).branchAt, 0);
  const restored = new Library(store);
  assert.equal(restored.current.branchAt, 0);
  assert.deepEqual(restored.open(parent.id).snapshot, parent.snapshot);
});

test('oldest selected parent is protected when branching at capacity', () => {
  const storage = new Storage();
  const library = new Library(storage);
  const first = library.create(snapshot([0, 1]));
  for (let i = 1; i < LIMIT; i++) library.create(snapshot([i]));
  library.open(first.id);
  const branch = library.create(snapshot([]), { branchAt: 0 });
  assert.equal(library.list().length, LIMIT);
  assert.equal(storage.length, LIMIT);
  assert.equal(new Library(storage).current.id, branch.id);
  assert.ok(library.open(first.id));
});

test('root identity survives revisions, nested forks and pruning of the original', () => {
  const store = new Storage();
  const lib = new Library(store);
  const original = lib.create(snapshot([2, 1, 0]));
  assert.equal(original.rootId, original.id);
  assert.throws(() => lib.create(snapshot([1, 2]), { branchAt: 1 }), /prefix/);
  const first = lib.create(snapshot([2, 4]), { branchAt: 1 });
  const nested = lib.create(snapshot([2, 4, 3]), { branchAt: 2 });
  assert.equal(nested.rootId, original.id);
  assert.equal(lib.save(snapshot([2, 4, 3, 5])).rootId, original.id);
  for (let n = 0; n < LIMIT - 2; n++) lib.create(snapshot([n]));
  const restored = new Library(store);
  assert.equal(restored.open(original.id), null);
  assert.equal(restored.open(nested.id).rootId, original.id);
  assert.equal(restored.open(first.id).rootId, original.id);
});

test('old records inherit a root through verified parent links only', () => {
  const store = new Storage();
  const lib = new Library(store);
  const parent = lib.create(snapshot([0, 1]));
  const child = lib.create(snapshot([0, 2]), { branchAt: 1 });
  const nested = lib.create(snapshot([0, 2, 4]), { branchAt: 2 });
  for (const [key, raw] of store.records) {
    const data = JSON.parse(raw);
    delete data.rootId;
    store.setItem(key, JSON.stringify(data));
  }
  const legacy = new Library(store);
  assert.equal(legacy.open(nested.id).rootId, parent.id);
  assert.equal(legacy.open(child.id).rootId, parent.id);
  legacy.open(parent.id);
  legacy.save(snapshot([3, 1]));
  const reopened = new Library(store);
  assert.equal(reopened.open(child.id).rootId, child.id);
  assert.equal(reopened.open(nested.id).rootId, child.id);
});

test('a stale tab forks once, then updates its own game', () => {
  const storage = new Storage();
  const a = new Library(storage);
  const base = a.save(snapshot([0]));
  const b = new Library(storage);
  a.save(snapshot([0, 1]));
  b.list();
  const fork = b.save(snapshot([0, 2]));
  assert.equal(fork.conflict, true);
  assert.equal(fork.rootId, base.id);
  assert.equal(fork.parentId, base.id);
  assert.equal(fork.branchAt, 1);
  assert.equal(b.save(snapshot([0, 2, 3])).conflict, false);
  assert.deepEqual(a.list().map(item => item.snapshot.moves), [[0, 2, 3], [0, 1]]);
});

test('clock and cursor changes keep a single record and the longer elapsed time', () => {
  const store = new Storage();
  const a = new Library(store);
  const original = a.save(snapshot([0, 1], 2, 500));
  const b = new Library(store);
  a.save(snapshot([0, 1], 2, 2000));
  const reviewed = b.save(snapshot([0, 1], 0, 700));
  assert.equal(reviewed.conflict, false);
  assert.equal(reviewed.id, original.id);
  assert.equal(reviewed.snapshot.cursor, 0);
  assert.equal(reviewed.snapshot.turnMs, 2000);
  assert.equal(a.save(snapshot([0, 1, 2])).conflict, false);
  assert.equal(store.length, 1);
});

test('the first appended turn keeps the larger of local and persisted clocks', () => {
  for (const local of [2000, 62000]) {
    const store = new Storage();
    const a = new Library(store);
    const base = a.create(snapshot([0]));
    const b = new Library(store);
    a.save(snapshot([0], 0, 45000));
    const next = { ...snapshot([0, 'swap']), times: [1, local] };
    const result = b.save(next);
    assert.equal(result.conflict, false);
    assert.equal(result.id, base.id);
    assert.deepEqual(result.snapshot.times, [1, Math.max(45000, local)]);
    assert.equal(result.snapshot.turnMs, 0);
    assert.equal(next.times[1], local);
    assert.deepEqual(new Library(store).current.snapshot, result.snapshot);
    assert.equal(store.length, 1);
  }
});

test('a concurrent clock checkpoint cannot shorten a turn or change another line', () => {
  const store = new Storage();
  const a = new Library(store);
  a.create(snapshot([0]));
  const b = new Library(store);
  store.setItem = function(key, value) {
    delete this.setItem;
    b.save(snapshot([0], 1, 45000));
    this.setItem(key, value);
  };
  const line = a.save(snapshot([0, 1]));
  assert.equal(line.snapshot.times[1], 45000);
  const other = b.save(snapshot([0, 2], 2, 60000));
  assert.equal(other.snapshot.times[1], 45000);
  const next = { ...snapshot([0, 1, 3]), times: [1, 45000, 3] };
  assert.deepEqual(a.save(next).snapshot.times, [1, 45000, 3]);
});

test('a passive stale view cannot roll back a continuation or absorb a later divergence', () => {
  const store = new Storage();
  const a = new Library(store);
  a.save(snapshot([0]));
  const b = new Library(store);
  a.save(snapshot([0, 1]));
  assert.equal(b.save(snapshot([0], 0, 700)).conflict, false);
  assert.equal(store.length, 1);
  assert.deepEqual(new Library(store).current.snapshot.moves, [0, 1]);
  assert.equal(b.save(snapshot([0, 2])).conflict, true);
  assert.deepEqual(a.list().map(item => item.snapshot.moves), [[0, 2], [0, 1]]);
});

test('simultaneous writes from the same revision retain both continuations', () => {
  const storage = new Storage();
  const a = new Library(storage);
  a.create(snapshot([0]));
  const b = new Library(storage);
  storage.setItem = function(key, value) {
    delete this.setItem;
    b.save(snapshot([0, 2]));
    this.setItem(key, value);
  };
  const fork = a.save(snapshot([0, 1]));
  assert.equal(fork.conflict, true);
  assert.equal(fork.parentId, b.current.id);
  assert.equal(fork.branchAt, 1);
  assert.equal(b.save(snapshot([0, 2, 4])).conflict, false);
  assert.equal(a.save(snapshot([0, 1, 3])).conflict, false);
  const restored = new Library(storage);
  assert.equal(restored.list().length, 2);
  assert.deepEqual(restored.open(fork.id).snapshot.moves, [0, 1, 3]);
  assert.deepEqual(restored.open(fork.parentId).snapshot.moves, [0, 2, 4]);
});

test('a tab whose game was evicted can recover without replacing a newer game', () => {
  const storage = new Storage();
  const a = new Library(storage);
  const original = a.save(snapshot([0]));
  const b = new Library(storage);
  for (let i = 1; i <= LIMIT; i++) b.create(snapshot([i]));
  assert.equal(a.open(original.id), null);
  const result = a.save(snapshot([0, 8]));
  assert.equal(result.conflict, true);
  assert.equal(result.parentId, original.id);
  assert.deepEqual(a.open(b.current.id).snapshot.moves, [LIMIT]);
  assert.equal(storage.length, LIMIT);
});

test('unavailable storage and rejected migration preserve in-memory play', () => {
  const memory = new Library(null);
  assert.equal(memory.save(snapshot([0])).ok, false);
  assert.deepEqual(memory.list()[0].snapshot.moves, [0]);
  const storage = new Storage();
  storage.setItem('hexaxis.game', new Match(snapshot([1])).serialize());
  storage.setItem = () => { throw new Error('quota'); };
  const library = new Library(storage);
  assert.equal(library.available, false);
  assert.ok(storage.getItem('hexaxis.game'));
  assert.deepEqual(library.current.snapshot.moves, [1]);
  assert.equal(library.save(snapshot([1, 2])).ok, false);
  assert.deepEqual(library.list()[0].snapshot.moves, [1, 2]);
});

test('partial write failures are signalled and never erase the old revision first', () => {
  for (const fail of ['read', 'write', 'cleanup']) {
    const storage = new Storage();
    const library = new Library(storage);
    library.save(snapshot([0]));
    if (fail === 'write') storage.setItem = () => {};
    if (fail === 'read') storage.getItem = () => { throw new Error('denied'); };
    if (fail === 'cleanup') storage.removeItem = () => {};
    assert.equal(library.save(snapshot([0, 1])).ok, false);
    assert.deepEqual(library.list()[0].snapshot.moves, [0, 1]);
    delete storage.getItem;
    delete storage.setItem;
    delete storage.removeItem;
    const restored = new Library(storage);
    assert.equal(restored.list().length, 1);
    assert.deepEqual(restored.current.snapshot.moves, fail === 'cleanup' ? [0, 1] : [0]);
    assert.equal(restored.save(snapshot([0, 1, 2])).ok, true);
    assert.equal(storage.length, 1);
  }
});

test('malformed saves are isolated, including illegal moves past a review cursor', () => {
  const storage = new Storage();
  storage.setItem('hexaxis.game', 'null');
  assert.equal(new Library(storage).damaged, true);
  const library = new Library(storage);
  const valid = library.create(snapshot([3]));
  storage.setItem('hexaxis.recent.bad', '{');
  const broken = { ...valid, revision: 'broken', snapshot: { ...snapshot([0, 1], 0), moves: [0, 0] } };
  storage.setItem('hexaxis.recent.broken', JSON.stringify(broken));
  const restored = new Library(storage);
  assert.equal(restored.damaged, true);
  assert.equal(restored.available, true);
  assert.equal(restored.list().length, 1);
  assert.deepEqual(restored.current.snapshot, valid.snapshot);
  for (const data of [broken.snapshot, snapshot([], 1), snapshot([], 0, -1), { moves: [] }]) {
    assert.throws(() => restored.save(data));
  }
  assert.equal(restored.current.id, valid.id);
});
