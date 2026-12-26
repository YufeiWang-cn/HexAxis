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
  notes.set(match, 4, note);
  for (const other of [position([3, 2, 1, 4]), position([1, 'swap', 2, 3, 4]),
    position(match.moves, 7), position(match.moves, 5, false)]) {
    assert.deepEqual(notes.get(other), blank);
  }
  notes.set(position([1, 23]), 2, note);
  assert.deepEqual(notes.get(position([12, 3])), blank);
  assert.throws(() => notes.set(match, -1, note), RangeError);
  assert.throws(() => notes.get(match, 5), RangeError);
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
