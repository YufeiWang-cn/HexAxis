'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Library, LIMIT } = require('../src/library.js');
const { Session } = require('../src/session.js');
const { puzzle } = require('../src/match.js');

function storage() {
  const values = new Map();
  return {
    get length() { return values.size; },
    key: i => [...values.keys()][i] ?? null,
    getItem: k => values.get(k) ?? null,
    setItem: (k,v) => values.set(k, String(v)),
    removeItem: k => values.delete(k)
  };
}

test('a live AI trial creates a local variation and leaves the parent clocks and mode intact', () => {
  const lib = new Library(storage());
  const s = new Session(lib, () => 0);
  s.create({ size: 5, mode: 'ai', human: 2, moves: [12], times: [630] });
  const parent = lib.current.id;
  s.branch({ variation: true });
  s.commit(11);
  assert.equal(s.match.options.mode, 'local');
  assert.equal(lib.current.parentId, parent);
  assert.equal(lib.current.branchAt, 1);
  assert.deepEqual(s.match.times, [630, 0]);
  assert.equal(s.openParent(), true);
  assert.deepEqual(s.match.moves, [12]);
  assert.deepEqual(s.match.times, [630]);
  assert.equal(s.match.options.mode, 'ai');
  assert.equal(s.match.options.human, 2);
});

test('a first annotation creates a stable root without putting notes in snapshots or exports', () => {
  const store = storage();
  const s = new Session(new Library(store), () => 0);
  const annotation = { text: 'first thought', star: true };
  assert.equal(store.length, 0);
  assert.deepEqual(s.notes.get(s.match, 0), { text: '', star: false });
  assert.equal(store.length, 0);
  assert.ok(s.notes.set(s.match, 0, annotation));
  const root = s.library.current.id;
  assert.equal(s.match.noteScope, root);
  assert.ok(!Object.keys(s.match).includes('noteScope'));
  assert.ok(!JSON.stringify(s.snapshot()).includes(root));
  assert.ok(!s.match.serialize().includes(annotation.text));
  const restored = new Session(new Library(store), () => 0);
  assert.deepEqual(restored.notes.get(restored.match, 0), annotation);
  restored.create({});
  assert.notEqual(restored.match.noteScope, root);
  assert.deepEqual(restored.notes.get(restored.match, 0), { text: '', star: false });
});

test('repeated trials inherit only the shared prefix and preserve the original running clock', () => {
  const store = storage();
  let now = 0;
  const s = new Session(new Library(store), () => now);
  const config = { mode: 'local', size: 5, moves: [2, 'swap', 12, 3], times: [7, 11, 13, 17], pieRule: true };
  s.create(config);
  const root = s.library.current.id;
  const original = s.match;
  s.runClock(true);
  now = 4567;
  const blank = { text: '', star: false };
  const shared = { text: 'same decision', star: true };
  s.notes.set(s.match, 0, shared);
  s.notes.set(s.match, 2, shared);
  s.notes.set(s.match, 3, { text: 'original' });
  const ids = [];
  for (const move of [6, 8]) {
    s.match.seek(2);
    s.branch({ variation: true });
    s.commit(move);
    ids.push(s.library.current.id);
    assert.equal(s.match.noteScope, root);
    assert.deepEqual(s.notes.get(s.match, 0), shared);
    assert.deepEqual(s.notes.get(s.match, 2), shared);
    assert.deepEqual(s.notes.get(s.match, 3), blank);
    s.notes.set(s.match, 3, { text: 'trial ' + move });
    assert.deepEqual(s.match.times, [7, 11, 0]);
    assert.ok(s.openParent());
    assert.equal(s.elapsed(), 4567);
    assert.deepEqual(s.match.moves, config.moves);
    assert.deepEqual(s.match.times, config.times);
    assert.equal(s.notes.get(s.match, 3).text, 'original');
  }
  assert.notEqual(ids[0], ids[1]);
  assert.deepEqual(original.moves, config.moves);
  const restored = new Session(new Library(store));
  assert.ok(restored.open(ids[0]));
  assert.equal(restored.notes.get(restored.match, 3).text, 'trial 6');
  assert.deepEqual(restored.notes.get(restored.match, 2), shared);
  restored.create(config);
  for (const step of [0, 2, 3]) assert.deepEqual(restored.notes.get(restored.match, step), blank);
});

test('temporary links and examples keep separate notes and copy them once into each saved family', () => {
  const store = storage();
  const s = new Session(new Library(store), () => 0);
  const data = { mode: 'local', size: 5, moves: [4, 8, 12] };
  const note = { text: 'temporary', star: true };
  const blank = { text: '', star: false };
  s.create(data);
  const original = s.library.current.id;
  s.visit(data, 'shared');
  s.notes.set(s.match, 1, note);
  s.visit(data, 'demo');
  assert.deepEqual(s.notes.get(s.match, 1), blank);
  s.visit({ ...data, moves: [4, 8] }, 'shared');
  assert.deepEqual(s.notes.get(s.match, 1), blank);
  const families = [];
  for (const move of [5, 6]) {
    s.visit(data, 'shared');
    s.match.seek(1);
    assert.deepEqual(s.notes.get(s.match), note);
    s.branch({ variation: true });
    s.commit(move);
    families.push(s.match.noteScope);
    assert.deepEqual(s.notes.get(s.match, 1), note);
    s.notes.set(s.match, 1, { text: 'family ' + move });
    assert.ok(s.openParent());
    assert.equal(s.notes.get(s.match).text, 'family ' + move);
  }
  assert.notEqual(families[0], families[1]);
  assert.ok(s.open(original));
  assert.deepEqual(s.notes.get(s.match, 1), blank);
});

test('rejecting a stale variation leaves the active match unchanged', () => {
  const lib = new Library(storage());
  const s = new Session(lib, () => 0);
  s.create({ size: 5, mode: 'local', moves: [12, 8, 22] });
  const parent = lib.current.id;
  s.match.seek(1);
  s.branch({ variation: true });
  s.commit(10);
  const child = lib.current.id;
  assert.equal(s.open(parent, data => data.moves[1] === 11), false);
  assert.equal(lib.current.id, child);
  assert.deepEqual(s.match.moves, [12, 10]);
});

test('demo and retries restore the same game and current clock without storage', () => {
  let now = 0;
  const store = storage();
  store.setItem = () => { throw Error('full'); };
  const notices = [];
  const s = new Session(new Library(store), () => now, r => notices.push(r));
  s.create({mode:'local', moves:[0,1]});
  s.runClock(true);
  now = 45000;
  s.visit(puzzle(), 'demo');
  s.commit(40);
  s.visit(puzzle(), 'demo');
  now = 70000;
  s.leave();
  assert.equal(s.elapsed(), 45000);
  assert.deepEqual(s.match.moves, [0,1]);
  s.runClock(true);
  now += 500;
  s.commit(3);
  assert.equal(s.match.times[2], 45500);
  assert.ok(notices.some(n => !n.ok));
});

test('reviewing, switching to a shared position and refreshing preserve cursor and active turn', () => {
  const store = storage();
  let now = 0;
  const s = new Session(new Library(store), () => now);
  s.create({mode:'local', moves:[0,1,2]});
  s.runClock(true);
  now = 3050;
  s.match.seek(1);
  s.runClock(false);
  s.visit(puzzle(), 'shared');
  s.leave();
  assert.equal(s.match.cursor, 1);
  const reopened = new Session(new Library(store));
  assert.equal(reopened.match.cursor, 1);
  assert.equal(reopened.elapsed(), 3050);
});

test('branching before the first move of an example cannot overwrite the original', () => {
  const lib = new Library(storage());
  const s = new Session(lib);
  s.create({mode:'local',moves:[0,1,2]});
  const original = lib.current.id;
  s.visit(puzzle(), 'demo');
  s.match.seek(0);
  s.branch();
  const parent = lib.current.parentId;
  assert.ok(parent && parent !== original);
  assert.equal(lib.current.branchAt, 0);
  s.commit(7);
  assert.ok(s.open(original));
  assert.deepEqual(s.match.moves, [0,1,2]);
  assert.ok(s.open(parent));
  assert.deepEqual(s.match.moves, puzzle().moves);
});

test('two continuations from a shared parent retain all three lines and swap clocks', () => {
  const lib = new Library(storage());
  const s = new Session(lib);
  s.create({mode:'local',size:5,moves:[2,'swap',12,3],pieRule:true,times:[10,25,30,45]});
  const root = lib.current.id;
  const variations = [];
  for (const move of [5,6]) {
    s.open(root);
    s.match.seek(2);
    s.branch();
    s.commit(move);
    assert.deepEqual(s.match.elapsed(), [0,10,25]);
    assert.equal(lib.current.parentId, root);
    variations.push(lib.current.id);
  }
  assert.notEqual(...variations);
  assert.equal(lib.list().length, 3);
  s.open(root);
  assert.equal(s.match.moves.length, 4);
  s.open(variations[0]);
  assert.deepEqual(s.match.moves, [2,'swap',5]);
});

test('opening the same game picks up the latest revision from another tab', () => {
  const store = storage();
  const a = new Session(new Library(store));
  a.create({ mode: 'local', moves: [0] });
  const id = a.library.current.id;
  const b = new Session(new Library(store));
  b.commit(1);
  assert.ok(a.open(id));
  assert.deepEqual(a.match.moves, [0, 1]);
  assert.equal(a.library.current.revision, b.library.current.revision);
  assert.equal(a.library.list().length, 1);
});

test('a temporary branch at capacity preserves the original, its new parent and the branch', () => {
  const store = storage();
  const s = new Session(new Library(store));
  s.create({ mode: 'local', moves: [0, 1] });
  s.match.seek(1);
  s.checkpoint();
  const original = s.library.current.id;
  for (let i = 1; i < LIMIT; i++) s.create({ mode: 'local', moves: [i] });
  assert.ok(s.open(original));
  s.visit({ mode: 'local', moves: [4, 5, 6] }, 'shared');
  s.match.seek(2);
  s.branch();
  const branch = s.library.current;
  const restored = new Session(new Library(store));
  assert.equal(store.length, LIMIT);
  assert.equal(restored.library.current.id, branch.id);
  assert.deepEqual(restored.match.moves, [4, 5]);
  assert.ok(restored.open(branch.parentId));
  assert.deepEqual(restored.match.moves, [4, 5, 6]);
  assert.ok(restored.open(original));
  assert.deepEqual(restored.match.moves, [0, 1]);
  assert.equal(restored.match.cursor, 1);
});

test('the first running clock survives refresh but a direct demo visit creates no empty game', () => {
  const store = storage();
  let now = 0;
  const s = new Session(new Library(store), () => now);
  s.visit({ mode: 'local', moves: [2, 1] }, 'demo');
  s.checkpoint();
  assert.equal(store.length, 0);
  s.leave();
  s.runClock(true);
  now += 45000;
  s.runClock(false);
  s.checkpoint();
  assert.equal(new Session(new Library(store)).elapsed(), 45000);
  assert.equal(store.length, 1);
});

test('each branch opens at its own origin while normal open keeps the saved cursor', () => {
  const s = new Session(new Library(storage()));
  s.create({ mode: 'local', moves: [0, 'swap', 1], pieRule: true });
  const root = s.library.current.id;
  s.match.seek(2);
  s.branch();
  const first = s.library.current.id;
  s.open(root);
  s.match.seek(0);
  s.branch();
  const second = s.library.current.id;
  assert.ok(s.open(root));
  assert.equal(s.match.cursor, 0);
  assert.ok(s.open(first));
  assert.ok(s.openParent());
  assert.equal(s.match.cursor, 2);
  assert.equal(s.match.state.swapped, true);
  assert.ok(s.open(second));
  assert.ok(s.openParent());
  assert.equal(s.match.cursor, 0);
  assert.equal(s.openParent(), false);
});

test('undo past a trial origin keeps its tree, notes and return point after a reload', () => {
  const store = storage();
  const s = new Session(new Library(store), () => 0);
  const moves = [12, 'swap', 11, 13, 7], times = [120, 25, 50, 15, 70];
  s.create({ size: 5, mode: 'local', moves, times, pieRule: true });
  const root = s.library.current.id;
  s.notes.set(s.match, 2, { text: 'shared' });
  s.notes.set(s.match, 3, { text: 'original' });
  s.match.seek(3);
  s.branch({ variation: true });
  s.commit(17);
  s.undo();
  s.undo();
  assert.equal(s.library.current.branchAt, 2);
  s.commit(10);
  const reopened = new Session(new Library(store));
  const db = reopened.library;
  const { lines } = require('../src/lines.js').build(db.list(), db.current.id, reopened.match);
  assert.deepEqual(lines.map(line => line.moves), [[12, 'swap', 10], moves]);
  assert.equal(reopened.notes.get(reopened.match, 2).text, 'shared');
  assert.equal(reopened.notes.get(reopened.match, 3).text, '');
  assert.ok(reopened.openParent());
  assert.equal(db.current.id, root);
  assert.equal(reopened.match.cursor, 2);
  assert.ok(reopened.match.state.swapped);
  assert.deepEqual(reopened.match.times, times);
  assert.equal(reopened.notes.get(reopened.match, 3).text, 'original');
});

test('a replaced or shortened parent cannot switch the current game to a different position', () => {
  for (const moves of [[0, 3, 2], [0]]) {
    const store = storage();
    const s = new Session(new Library(store));
    s.create({ mode: 'local', moves: [0, 1, 2] });
    s.match.seek(2);
    s.branch();
    const branch = s.library.current;
    const other = new Library(store);
    other.open(branch.parentId);
    other.save({ mode: 'local', moves, times: moves.map(() => 0) });
    assert.equal(s.openParent(), false);
    assert.equal(s.library.current.id, branch.id);
    assert.deepEqual(s.match.moves, [0, 1]);
  }
});

test('a conflict at capacity cannot retire the parent being opened', () => {
  for (const openParent of [false, true]) {
    const store = storage();
    const db = new Library(store);
    const parent = db.create({ mode: 'local', moves: [0, 1], times: [1, 2] });
    const line = db.create({ mode: 'local', moves: [0, 3], times: [1, 2] }, { branchAt: 1 });
    for (let i = 2; i < LIMIT; i++) db.create({ moves: [], times: [] });
    db.open(line.id);
    const s = new Session(db);
    const other = new Library(store);
    other.open(line.id);
    other.save({ ...line.snapshot, moves: [0, 4] });
    s.match.seek(1);
    assert.ok(openParent ? s.openParent() : s.open(parent.id));
    assert.equal(db.current.id, parent.id);
    assert.equal(s.match.cursor, openParent ? 1 : 2);
    const saved = new Library(store).list();
    assert.equal(saved.length, LIMIT);
    for (const last of [1, 3, 4]) assert.ok(saved.some(item => item.snapshot.moves[1] === last));
  }
});

test('a stale tab keeps the longer turn in the active match as well as storage', () => {
  const store = storage();
  const a = new Library(store);
  const initial = a.create({ mode: 'local', moves: [0, 1], times: [100, 200] });
  let now = 0;
  const b = new Session(new Library(store), () => now);
  b.runClock(true);
  a.save({ ...initial.snapshot, turnMs: 45000 });
  now = 2000;
  b.commit(2);
  assert.deepEqual(b.match.times, [100, 200, 45000]);
  assert.deepEqual(b.match.elapsed(), [0, 45100, 200]);
  assert.equal(b.elapsed(), 0);
  assert.deepEqual(new Session(new Library(store)).match.times, b.match.times);
  b.runClock(true);
  now += 80;
  b.checkpoint();
  assert.equal(b.library.current.snapshot.turnMs, 80);
  assert.equal(store.length, 1);
});

test('tab cursors survive clock-only updates without rolling back or rewriting the shared record', () => {
  const store = storage(), tabA = storage(), tabB = storage();
  const a = new Session(new Library(store));
  a.create({ mode: 'local', moves: [0, 1] });
  let now = 0;
  const b = new Session(new Library(store), () => now);
  a.match.seek(1);
  a.checkpoint();
  assert.ok(a.saveTab(tabA));
  b.runClock(true);
  now += 1000;
  b.runClock(false);
  b.checkpoint();
  assert.ok(b.saveTab(tabB));
  const revision = b.library.current.revision;
  for (const [tab, cursor] of [[tabA, 1], [tabB, 2]]) {
    const restored = new Session(new Library(store));
    assert.ok(restored.restoreTab(tab));
    assert.equal(restored.match.cursor, cursor);
    assert.equal(restored.elapsed(), 1000);
    restored.checkpoint();
    assert.equal(restored.library.current.revision, revision);
  }
  assert.equal(store.length, 1);
});

test('restoring a review checks its prefix and never replaces new history or clocks', () => {
  const tab = storage(), store = storage();
  const s = new Session(new Library(store));
  s.create({ mode: 'local', moves: [0, 1, 2] });
  s.match.seek(2);
  assert.ok(s.saveTab(tab));
  for (const [moves, cursor] of [[[0, 1, 2, 3], 2], [[0, 4, 2], 3], [[0], 1]]) {
    const db = new Library(store);
    db.save({ mode: 'local', moves, times: moves.map(() => 10), turnMs: 200 });
    const restored = new Session(new Library(store));
    assert.ok(restored.restoreTab(tab));
    assert.equal(restored.match.cursor, cursor);
    assert.deepEqual(restored.match.moves, moves);
    assert.equal(restored.elapsed(), 200);
  }
});

test('temporary visits retain the underlying local view, including turn zero and old active IDs', () => {
  const store = storage(), tab = storage();
  const s = new Session(new Library(store));
  s.create({ mode: 'local', moves: [0, 1] });
  const id = s.library.current.id;
  s.match.seek(0);
  s.visit({ mode: 'local', moves: [7, 8, 9] }, 'shared');
  s.visit({ mode: 'local', moves: [2, 3] }, 'demo');
  assert.ok(s.saveTab(tab));
  const db = new Library(store);
  db.save({ ...db.current.snapshot, cursor: 2 });
  db.create({ moves: [], times: [] });
  const restored = new Session(new Library(store));
  assert.ok(restored.restoreTab(tab));
  assert.equal(restored.library.current.id, id);
  assert.equal(restored.match.cursor, 0);
  assert.deepEqual(restored.match.moves, [0, 1]);
  tab.setItem('hexaxis.active', id);
  assert.ok(restored.restoreTab(tab));
  assert.equal(restored.match.cursor, 2);
});

test('missing, corrupt and unavailable tab storage do not disturb the current game', () => {
  const s = new Session(new Library(null));
  const tab = storage();
  assert.equal(s.saveTab(tab), false);
  s.create({ mode: 'local', moves: [4, 5] });
  const current = s.library.current.id;
  for (const invalid of ['{', 'null', 'missing', '[]']) {
    tab.setItem('hexaxis.active', invalid);
    assert.equal(s.restoreTab(tab), false);
  }
  tab.setItem = tab.getItem = () => { throw Error('unavailable'); };
  assert.equal(s.saveTab(tab), false);
  assert.equal(s.restoreTab(tab), false);
  assert.equal(s.library.current.id, current);
  assert.deepEqual(s.match.moves, [4, 5]);
});
