// One immutable key per save. A writer may retire the exact revision it read,
// never a shared index or a slot another tab might have replaced meanwhile.
(() => {
  'use strict';
  const { Match } = typeof module === 'object' ? require('./match.js') : globalThis.HexMatch;
  const PREFIX = 'hexaxis.recent.';
  const LEGACY = 'hexaxis.game';
  const LIMIT = 20;
  const validId = id => typeof id === 'string' && /^[a-z0-9-]{1,80}$/.test(id);
  const duration = n => Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER / 200;
  const newest = (a, b) => b.updatedAt - a.updatedAt || b.revision.localeCompare(a.revision);

  function commonPrefix(a, b) {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return i;
  }

  // v1.5 records had parent links but no durable root. Follow only verified
  // links that still exist. Once stored, a root outlives history pruning.
  function withRoots(entries) {
    if (entries.every(entry => entry.rootId)) return entries;
    const records = new Map(entries.map(entry => [entry.id, entry]));
    return entries.map(entry => {
      if (entry.rootId) return entry;
      const seen = new Set([entry.id]);
      let head = entry;
      while (!head.rootId && head.parentId) {
        const parent = records.get(head.parentId);
        if (!parent || seen.has(parent.id) || head.snapshot.size !== parent.snapshot.size ||
            head.snapshot.pieRule !== parent.snapshot.pieRule ||
            commonPrefix(head.snapshot.moves, parent.snapshot.moves) < head.branchAt) break;
        seen.add(parent.id);
        head = parent;
      }
      return Object.freeze({ ...entry, rootId: head.rootId || head.id });
    });
  }

  // Review position and the unfinished turn are separate from played history.
  function isPrefix(a, b) {
    return a.size === b.size && a.mode === b.mode && a.human === b.human &&
      a.level === b.level && a.pieRule === b.pieRule && a.moves.length <= b.moves.length &&
      a.moves.every((move, i) => move === b.moves[i] && a.times[i] === b.times[i]);
  }
  const sameRecord = (a, b) => a.moves.length === b.moves.length && isPrefix(a, b);

  function preserveClock(previous, snapshot) {
    if (!previous.turnMs || !isPrefix(previous, snapshot)) return snapshot;
    const turn = previous.moves.length;
    if (snapshot.moves.length === turn && previous.turnMs > snapshot.turnMs) {
      return Object.freeze({ ...snapshot, turnMs: previous.turnMs });
    }
    // Completing a turn transfers the clock to that move, never to the next turn.
    if (snapshot.moves.length === turn + 1 && previous.turnMs > snapshot.times[turn]) {
      const times = snapshot.times.slice();
      times[turn] = previous.turnMs;
      return Object.freeze({ ...snapshot, times: Object.freeze(times) });
    }
    return snapshot;
  }

  function snapshotOf(data) {
    const { moves, times, cursor = moves?.length, turnMs = 0 } = data;
    if (!Array.isArray(moves) || !Array.isArray(times) || times.length !== moves.length ||
        times.length > 170 || !times.every(duration) || !duration(turnMs) ||
        !Number.isInteger(cursor) || cursor < 0 || cursor > moves.length) {
      throw new Error('Invalid snapshot');
    }
    // Validate the entire record, including the moves beyond a review cursor.
    const match = new Match(data);
    return Object.freeze({ ...match.options, moves: Object.freeze(match.moves),
      times: Object.freeze(match.times), cursor, turnMs });
  }

  function decode(raw, key) {
    if (!raw || raw.length > 16384) throw new Error('Invalid entry');
    const { id, revision, previous, updatedAt, parentId, branchAt, rootId, snapshot } = JSON.parse(raw);
    if (!validId(id) || !validId(revision) || PREFIX + revision !== key ||
        !(rootId === undefined || validId(rootId) && (parentId !== null || rootId === id)) ||
        !(previous === null || validId(previous) && previous !== revision) ||
        !Number.isSafeInteger(updatedAt) || updatedAt < 0 || updatedAt > 8640000000000000 ||
        !(parentId === null && branchAt === null || validId(parentId) && parentId !== id &&
          Number.isInteger(branchAt) && branchAt >= 0 && branchAt <= 170)) {
      throw new Error('Invalid entry metadata');
    }
    return Object.freeze({ id, revision, previous, updatedAt, parentId, branchAt, rootId,
      snapshot: snapshotOf(snapshot) });
  }

  class Library {
    constructor(storage) {
      this.writer = globalThis.crypto?.randomUUID?.() ||
        Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
      this.sequence = 0;
      this.cache = new Map();
      this.superseded = [];
      this.entries = [];
      this.current = null;
      this.damaged = false;
      try { this.storage = storage === undefined ? globalThis.localStorage : storage; }
      catch { this.storage = null; }
      this.available = !!this.storage;
      this.current = this.list()[0] || null;
      if (!this.current && this.available) {
        let legacy;
        try { legacy = this.storage.getItem(LEGACY); }
        catch { this.available = false; }
        if (legacy !== null && legacy !== undefined) {
          let snapshot;
          try { snapshot = snapshotOf(JSON.parse(legacy)); }
          catch { this.damaged = true; return; }
          if (this.create(snapshot).ok) {
            try { this.remove(LEGACY); }
            catch { this.available = false; }
          }
        }
      }
    }

    refresh() {
      if (!this.available) return;
      try {
        const store = this.storage;
        const records = new Map();
        const cache = new Map();
        for (let i = 0, n = store.length; i < n; i++) {
          const key = store.key(i);
          if (!key?.startsWith(PREFIX)) continue;
          const raw = store.getItem(key);
          if (raw === null) continue;
          try {
            const cached = this.cache.get(key);
            const item = cached?.raw === raw ? cached.item : decode(raw, key);
            cache.set(key, { raw, item });
            records.set(item.revision, item);
          } catch { this.damaged = true; }
        }
        // If a write was interrupted before cleanup, hide its superseded copy.
        const superseded = [];
        for (const item of [...records.values()]) {
          const previous = records.get(item.previous);
          if (previous?.id === item.id && previous.updatedAt < item.updatedAt) {
            superseded.push(previous);
            records.delete(item.previous);
          }
        }
        this.superseded = superseded.sort(newest).reverse();
        this.cache = cache;
        const ids = new Map();
        this.entries = [...records.values()].sort(newest).reverse().map(item => {
          // Two tabs may both have read the same base before either wrote.
          // Keep both heads addressable even if a tab closed during the race.
          if (ids.has(item.id)) return Object.freeze({ ...item, id: item.revision,
            parentId: item.id, branchAt: commonPrefix(item.snapshot.moves, ids.get(item.id)) });
          ids.set(item.id, item.snapshot.moves);
          return item;
        }).reverse();
        this.entries = withRoots(this.entries);
      } catch {
        // Keep the last complete view. Never prune on a partial storage read.
        this.available = false;
      }
    }

    list() {
      this.refresh();
      return this.entries.slice(0, LIMIT);
    }

    open(id, accept) {
      const found = this.list().find(entry => entry.id === id);
      if (found && accept && !accept(found.snapshot, found)) return null;
      if (found) this.current = found;
      return found || null;
    }

    create(snapshot, { branchAt = null, keepId = null } = {}) {
      if (branchAt !== null && (!this.current || !Number.isInteger(branchAt) ||
          branchAt < 0 || branchAt > this.current.snapshot.moves.length)) {
        throw new RangeError('Invalid branch point');
      }
      return this.write(snapshot, true, branchAt, keepId);
    }

    save(snapshot, { keepId = null } = {}) {
      return this.write(snapshot, !this.current, null, keepId);
    }

    remove(key) {
      this.storage.removeItem(key);
      if (this.storage.getItem(key) !== null) throw new Error('Cleanup failed');
    }

    persist(entry, retire) {
      const key = PREFIX + entry.revision;
      const raw = JSON.stringify(entry);
      this.storage.setItem(key, raw);
      if (this.storage.getItem(key) !== raw) throw new Error('Write failed');
      // Remove interrupted saves oldest first, before retiring their successor.
      for (const old of this.superseded) this.remove(PREFIX + old.revision);
      for (const old of retire) this.remove(PREFIX + old.revision);
      this.refresh();
    }

    write(data, fresh, branchAt, keepId = null) {
      let snapshot = snapshotOf(data);
      let base = this.current;
      if (fresh && branchAt !== null && (base.snapshot.size !== snapshot.size ||
          base.snapshot.pieRule !== snapshot.pieRule ||
          commonPrefix(base.snapshot.moves, snapshot.moves) < branchAt)) {
        throw new RangeError('Invalid branch prefix');
      }
      this.refresh();
      const revision = this.writer + '-' + (++this.sequence);
      const head = !fresh && this.entries.find(item => item.id === base.id);
      if (head && head.revision !== base.revision) {
        if (sameRecord(head.snapshot, base.snapshot) || sameRecord(head.snapshot, snapshot)) {
          base = head;
        } else if (sameRecord(snapshot, base.snapshot) && isPrefix(snapshot, head.snapshot)) {
          // A different tab has moved on. A passive checkpoint cannot rewind it.
          // Keep the old base so a later move from this tab will still fork.
          return { ...base, ok: this.available, conflict: false, skipped: true };
        }
      }
      let conflict = !fresh && head?.revision !== base.revision;
      const replacing = !fresh && !conflict;
      if (replacing) snapshot = preserveClock(base.snapshot, snapshot);
      if (conflict) branchAt = commonPrefix(snapshot.moves, (head || base).snapshot.moves);
      if (replacing && base.parentId) {
        // Undo is allowed to cross the fork. Only the part of the old
        // prefix that this child still contains can belong to the parent.
        // Never infer a new fork from an edited parent in another tab.
        branchAt = Math.min(base.branchAt, commonPrefix(base.snapshot.moves, snapshot.moves));
      }
      const updatedAt = Math.max(Date.now(), (this.entries[0]?.updatedAt || 0) + 1);
      let entry = Object.freeze({ id: replacing ? base.id : revision, revision,
        rootId: fresh && branchAt === null ? revision : base.rootId,
        previous: replacing ? base.revision : null, updatedAt, snapshot,
        parentId: replacing ? base.parentId : branchAt === null ? null : base.id,
        branchAt });
      if (replacing) this.entries = this.entries.filter(item => item.revision !== base.revision);
      this.entries.unshift(entry);
      const retire = replacing ? [base] : [];
      while (this.entries.length > LIMIT) {
        let i = this.entries.length - 1;
        // A temporary position and its branch can consume two slots at once.
        while (this.entries[i].id === base?.id || this.entries[i].id === keepId) i--;
        retire.push(this.entries.splice(i, 1)[0]);
      }
      if (this.available) {
        try {
          this.persist(entry, retire);
          const sibling = replacing && this.entries.find(item => item.revision !== revision &&
            this.cache.get(PREFIX + item.revision)?.item.id === entry.id);
          // A second tab committed between our read and write. Give our line
          // a permanent identity before either player continues from it.
          if (this.available && sibling) {
            conflict = true;
            snapshot = preserveClock(sibling.snapshot, snapshot);
            const id = this.writer + '-' + (++this.sequence);
            const fork = Object.freeze({ id, revision: id, rootId: base.rootId, previous: null, snapshot,
              updatedAt: this.entries[0].updatedAt + 1, parentId: base.id,
              branchAt: commonPrefix(snapshot.moves, sibling.snapshot.moves) });
            this.persist(fork, [entry]);
            entry = fork;
          }
          if (!this.entries.some(item => item.revision === entry.revision)) {
            this.available = false;
            this.entries = [entry, ...this.entries].slice(0, LIMIT);
          }
        } catch { this.available = false; }
      }
      this.current = entry;
      return { ...entry, ok: this.available, conflict };
    }
  }

  const api = { Library, LIMIT };
  if (typeof module === 'object') module.exports = api;
  else globalThis.HexLibrary = api;
})();
