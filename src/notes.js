// Notes live outside game records and shared position links.
(() => {
  'use strict';
  const PREFIX = 'hexaxis.notes.v2.';
  const LEGACY = 'hexaxis.notes.v1.';
  const LIMIT = 500;
  const drafts = new WeakMap();

  function position(match, step) {
    if (!Number.isInteger(step) || step < 0 || step > match.moves.length) {
      throw new RangeError('Invalid note position');
    }
    const { size, pieRule } = match.options;
    // A move is either a cell index or "swap". The order distinguishes
    // transpositions while the common prefix is shared by all variations.
    return size + '.' + Number(pieRule) + '.' + match.moves.slice(0, step).join(',');
  }

  function keyFor(match, step) {
    // A standalone, unsaved Match has no ancestry. Don't treat all drafts as
    // the same game, even at turn zero.
    if (!match.noteScope && !drafts.has(match)) {
      drafts.set(match, 'draft:' + (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)));
    }
    return PREFIX + (match.noteScope || drafts.get(match)) + '.' + position(match, step);
  }

  function normalize(value) {
    // Match the textarea's UTF-16 limit without cutting an emoji in half.
    const text = typeof value?.text === 'string'
      ? value.text.slice(0, LIMIT).replace(/[\uD800-\uDBFF]$/, '') : '';
    return { text: text.trim() ? text : '', star: value?.star === true };
  }

  class Notes {
    constructor(storage, beforeEdit) {
      try { this.storage = storage === undefined ? globalThis.localStorage : storage; }
      catch { this.storage = null; }
      this.available = !!this.storage;
      this.beforeEdit = beforeEdit;
      this.memory = new Map();
      this.unsaved = new Set();
    }

    read(key) {
      if (this.storage && !this.unsaved.has(key)) {
        let raw;
        try { raw = this.storage.getItem(key); }
        catch { this.available = false; }
        if (raw !== undefined) {
          let note;
          try { note = raw && raw.length <= 4096 ? normalize(JSON.parse(raw)) : null; }
          catch { note = null; }
          if (note?.text || note?.star) this.memory.set(key, note);
          else this.memory.delete(key);
        }
      }
      return this.memory.has(key) ? { ...this.memory.get(key) } : null;
    }

    get(match, step = match.cursor) {
      return this.read(keyFor(match, step)) || { text: '', star: false };
    }

    // v1.5 stored no game ID. Expose a preview for explicit recovery only.
    legacy(match, step = match.cursor) {
      return this.read(LEGACY + position(match, step));
    }

    copyToRoot(match, rootId) {
      const target = { options: match.options, moves: match.moves, noteScope: rootId };
      for (let step = 0; step <= match.moves.length; step++) {
        const note = this.get(match, step);
        if (note.text || note.star) this.set(target, step, note);
      }
    }

    set(match, step = match.cursor, value) {
      this.beforeEdit?.(match);
      const key = keyFor(match, step);
      const note = normalize(value);
      const raw = note.text || note.star ? JSON.stringify(note) : null;
      if (raw) this.memory.set(key, note);
      else this.memory.delete(key);
      if (!this.storage) return false;
      try {
        if (raw) this.storage.setItem(key, raw);
        else this.storage.removeItem(key);
        if (this.storage.getItem(key) !== raw) throw new Error('Note write failed');
        this.unsaved.delete(key);
        this.available = this.unsaved.size === 0;
        return true;
      } catch {
        // A failed edit or deletion must not be hidden by an older disk copy.
        // Other notes remain readable even when the storage quota is exhausted.
        this.unsaved.add(key);
        this.available = false;
        return false;
      }
    }
  }

  const api = { Notes, LIMIT };
  if (typeof module === 'object') module.exports = api;
  else globalThis.HexNotes = api;
})();
