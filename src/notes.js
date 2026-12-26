// Notes live outside game records and shared position links.
(() => {
  'use strict';
  const PREFIX = 'hexaxis.notes.v1.';
  const LIMIT = 500;

  function keyFor(match, step) {
    if (!Number.isInteger(step) || step < 0 || step > match.moves.length) {
      throw new RangeError('Invalid note position');
    }
    const { size, pieRule } = match.options;
    // A move is either a cell index or "swap". The order distinguishes
    // transpositions while the common prefix is shared by all variations.
    return PREFIX + size + '.' + Number(pieRule) + '.' + match.moves.slice(0, step).join(',');
  }

  function normalize(value) {
    // Match the textarea's UTF-16 limit without cutting an emoji in half.
    const text = typeof value?.text === 'string'
      ? value.text.slice(0, LIMIT).replace(/[\uD800-\uDBFF]$/, '') : '';
    return { text: text.trim() ? text : '', star: value?.star === true };
  }

  class Notes {
    constructor(storage) {
      try { this.storage = storage === undefined ? globalThis.localStorage : storage; }
      catch { this.storage = null; }
      this.available = !!this.storage;
      this.memory = new Map();
      this.unsaved = new Set();
    }

    get(match, step = match.cursor) {
      const key = keyFor(match, step);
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
      return { ...(this.memory.get(key) || { text: '', star: false }) };
    }

    set(match, step = match.cursor, value) {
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
