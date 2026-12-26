'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Notes, LIMIT } = require('../src/notes.js');

class Storage {
  data = new Map();
  getItem(key) { return this.data.get(key) ?? null; }
  setItem(key, value) { this.data.set(key, value); }
  removeItem(key) { this.data.delete(key); }
}

function position(moves, size = 5, pieRule = true) {
  return { options: { size, pieRule }, moves, cursor: moves.length };
}
const blank = { text: '', star: false };
const note = { text: '左边\n第二行', star: true };

test('a shared branch point retains notes across reloads without changing the match', () => {
  const store = new Storage();
  const notes = new Notes(store);
  const original = position([0, 'swap', 7]);
  const branch = position([0, 'swap', 8]);
  original.noteScope = branch.noteScope = 'shared-root';
  const before = JSON.stringify(original);
  assert.ok(notes.set(original, 2, note));
  assert.ok(notes.set(original, 3, { text: 'private line', star: false }));
  assert.equal(JSON.stringify(original), before);
  const reopened = new Notes(store);
  assert.deepEqual(reopened.get(branch, 2), note);
  assert.deepEqual(reopened.get(branch), blank);
  assert.deepEqual(reopened.get(original), { text: 'private line', star: false });
  branch.cursor = 2;
  assert.deepEqual(reopened.get(branch), note);
});

test('ordered moves, swap history, board size and pie rule are part of the key', () => {
  const notes = new Notes(new Storage());
  const match = position([1, 2, 3, 4]);
  match.noteScope = 'same-root';
  notes.set(match, 4, note);
  for (const other of [position([3, 2, 1, 4]), position([1, 'swap', 2, 3, 4]),
    position(match.moves, 7), position(match.moves, 5, false)]) {
    assert.deepEqual(notes.get({ ...other, noteScope: match.noteScope }), blank);
  }
  notes.set({ ...position([1, 23]), noteScope: match.noteScope }, 2, note);
  assert.deepEqual(notes.get({ ...position([12, 3]), noteScope: match.noteScope }), blank);
  assert.throws(() => notes.set(match, -1, note), RangeError);
  assert.throws(() => notes.get(match, 5), RangeError);
});

test('independent games and drafts isolate identical prefixes including turn zero', () => {
  const store = new Storage();
  const notes = new Notes(store);
  const a = position([3, 7]), b = position([3, 8]);
  for (const step of [0, 1]) {
    notes.set(a, step, note);
    assert.deepEqual(notes.get(b, step), blank);
    assert.deepEqual(new Notes(store).get(a, step), note);
  }
  a.noteScope = 'root-a';
  b.noteScope = 'root-b';
  for (const step of [0, 1]) {
    notes.set(a, step, note);
    notes.set(b, step, { text: 'B' });
    assert.deepEqual(notes.get(a, step), note);
    assert.deepEqual(notes.get(b, step), { text: 'B', star: false });
  }
});

test('unscoped v1.5 annotations require explicit recovery and stay intact', () => {
  const store = new Storage();
  const key = 'hexaxis.notes.v1.5.1.0,swap';
  store.setItem(key, JSON.stringify(note));
  store.setItem('hexaxis.notes.v1.5.1.', JSON.stringify({ star: true }));
  const a = { ...position([0, 'swap', 4]), noteScope: 'a' };
  const b = { ...a, noteScope: 'b' };
  const notes = new Notes(store);
  assert.deepEqual(notes.get(a, 2), blank);
  assert.deepEqual(notes.legacy(a, 2), note);
  assert.deepEqual(notes.legacy(a, 0), { text: '', star: true });
  assert.equal(notes.legacy(a, 1), null);
  assert.ok(notes.set(a, 2, notes.legacy(a, 2)));
  assert.deepEqual(new Notes(store).get(a, 2), note);
  assert.deepEqual(notes.get(b, 2), blank);
  assert.deepEqual(notes.legacy(b, 2), note);
  assert.equal(store.getItem(key), JSON.stringify(note));
  store.setItem(key, '{');
  assert.equal(notes.legacy(a, 2), null);
});

test('zero-step favorites persist, clearing a note releases only its own storage', () => {
  const store = new Storage();
  store.setItem('hexaxis.game', 'unchanged');
  const notes = new Notes(store);
  const other = new Notes(store);
  const match = position([]);
  assert.ok(notes.set(match, 0, { text: '', star: true }));
  assert.equal(store.data.size, 2);
  assert.equal(other.get(match).star, true);
  assert.ok(other.set(match, 0, { text: '   ', star: false }));
  assert.deepEqual(notes.get(match), blank);
  assert.equal(store.data.size, 1);
  assert.equal(store.getItem('hexaxis.game'), 'unchanged');
});

test('text is bounded, remains plain text and cannot end in half of a surrogate pair', () => {
  const store = new Storage();
  const notes = new Notes(store);
  const match = position([1]);
  assert.equal(LIMIT, 500);
  notes.set(match, 1, { text: '棋'.repeat(499) + '😀', star: true });
  assert.equal(notes.get(match).text, '棋'.repeat(499));
  notes.set(match, 1, { text: '<b>' + 'a'.repeat(700), star: false });
  assert.equal(notes.get(match).text, '<b>' + 'a'.repeat(497));
  store.setItem([...store.data.keys()][0], '{');
  assert.deepEqual(notes.get(match), blank);
  assert.equal(notes.available, true);
});

test('memory-only editing survives blocked storage and returned values are independent', () => {
  const match = position([1]);
  for (const store of [null, { getItem() { throw Error('blocked'); } }]) {
    const notes = new Notes(store);
    assert.equal(notes.set(match, 1, note), false);
    assert.equal(notes.available, false);
    notes.get(match).text = 'mutated';
    assert.deepEqual(notes.get(match), note);
    assert.equal(notes.set(match, 1, blank), false);
    assert.deepEqual(notes.get(match), blank);
  }
});

test('quota and failed deletions preserve local edits without hiding other saved notes', () => {
  const store = new Storage();
  const notes = new Notes(store);
  const match = position([0, 1]);
  notes.set(match, 1, note);
  notes.set(match, 2, note);
  store.setItem = () => { throw Error('quota'); };
  store.removeItem = () => {};
  const edit = { text: 'edited', star: false };
  assert.equal(notes.set(match, 1, edit), false);
  assert.equal(notes.available, false);
  assert.deepEqual(notes.get(match, 1), edit);
  assert.deepEqual(notes.get(match, 2), note);
  assert.equal(notes.set(match, 1, blank), false);
  assert.deepEqual(notes.get(match, 1), blank);
  delete store.removeItem;
  assert.ok(notes.set(match, 1, blank));
  assert.equal(notes.available, true);
  assert.deepEqual(new Notes(store).get(match, 1), blank);
});
