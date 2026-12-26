// Temporary positions never borrow the identity or clock of a saved game.
((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./match.js'), require('./notes.js'));
  else root.HexSession = factory(root.HexMatch);
})(globalThis, (model, annotations) => {
  'use strict';
  const { Match } = model;
  const activeKey = 'hexaxis.active';
  function bindNotes(match, scope) {
    // Keep local identity out of serialized options, snapshots and shared URLs.
    Object.defineProperty(match, 'noteScope', { value: scope, configurable: true });
  }

  class Session {
    constructor(library, now = () => performance.now(), notify = () => {}) {
      this.library = library;
      this.now = now;
      this.notify = notify;
      const { Notes } = annotations || globalThis.HexNotes;
      this.notes = new Notes(library.storage, match => {
        // A first note on the initial empty board needs a recoverable identity.
        if (match === this.match && !this.kind && !this.library.current) this.persist();
      });
      this.restore(library.current?.snapshot || {});
    }

    restore(snapshot) {
      this.match = new Match(snapshot);
      bindNotes(this.match, this.library.current?.rootId);
      if (Number.isInteger(snapshot.cursor)) this.match.seek(snapshot.cursor);
      this.turnMs = snapshot.turnMs || 0;
      this.start = null;
      this.kind = null;
      this.saved = null;
      this.tabView = null;
    }

    // Tab storage selects a view. Only the library supplies playable history
    // and clocks, even if another tab has since changed the saved game.
    saveTab(storage) {
      const id = this.library.current?.id;
      if (!id) return false;
      const m = this.saved?.match || this.match;
      const { size, pieRule } = m.options;
      const marker = JSON.stringify({ id, size, pieRule, cursor: m.cursor,
        prefix: m.moves.slice(0, m.cursor), live: m.live });
      try {
        const tab = storage === undefined ? globalThis.sessionStorage : storage;
        tab.setItem(activeKey, marker);
        return tab.getItem(activeKey) === marker;
      } catch { return false; }
    }

    restoreTab(storage) {
      if (this.kind) return false;
      let marker;
      try {
        const tab = storage === undefined ? globalThis.sessionStorage : storage;
        const raw = tab.getItem(activeKey);
        if (!raw || raw.length > 4096) return false;
        // v1.4 stored only the active game ID.
        marker = raw.startsWith('{') ? JSON.parse(raw) : { id: raw };
      } catch { return false; }
      const entry = this.library.open(marker.id);
      if (!entry) return false;
      const { snapshot } = entry;
      this.restore(snapshot);
      const { prefix, cursor } = marker;
      if (marker.size === snapshot.size && marker.pieRule === snapshot.pieRule &&
          Array.isArray(prefix) && prefix.length === cursor && cursor <= snapshot.moves.length &&
          prefix.every((move, i) => move === snapshot.moves[i])) {
        this.match.seek(marker.live === true ? snapshot.moves.length : cursor);
        this.tabView = { snapshot, cursor: this.match.cursor };
      }
      return true;
    }

    elapsed() {
      return Math.round(this.turnMs + (this.start === null ? 0 : this.now() - this.start));
    }

    runClock(run) {
      if (run && this.match.running) {
        if (this.start === null) this.start = this.now();
      } else if (this.start !== null) {
        this.turnMs = this.elapsed();
        this.start = null;
      }
    }

    snapshot() {
      const m = this.match;
      return { ...m.options, moves: m.moves.slice(), times: m.times.slice(),
        cursor: m.cursor, turnMs: this.elapsed() };
    }

    persist(keepId = null) {
      if (this.kind) return;
      const saved = this.library.save(this.snapshot(), { keepId });
      bindNotes(this.match, saved.rootId);
      const last = this.match.times.length - 1;
      if (!saved.skipped && last >= 0) this.match.times[last] = saved.snapshot.times[last];
      if (!saved.skipped && saved.snapshot.turnMs > this.elapsed()) {
        this.turnMs = saved.snapshot.turnMs;
        if (this.start !== null) this.start = this.now();
      }
      this.notify(saved);
    }

    checkpoint(keepId = null) {
      if (this.kind) return;
      const previous = this.library.current?.snapshot;
      const elapsed = this.elapsed();
      if (!previous && !this.match.moves.length && !elapsed) return;
      const cursor = this.tabView && this.tabView.snapshot === previous ? this.tabView.cursor : previous?.cursor;
      if (cursor !== this.match.cursor || previous?.turnMs !== elapsed) {
        this.persist(keepId);
      }
    }

    commit(move) {
      this.match.commit(move, this.elapsed());
      this.turnMs = 0;
      this.start = null;
      this.persist();
    }

    undo() {
      if (!this.match.canUndo) return;
      this.match.undo();
      this.turnMs = 0;
      this.start = null;
      this.persist();
    }

    visit(config, kind) {
      const next = new Match(config);
      // Reopening the exact same temporary link recovers its own notes.
      // Continuing or undoing moves does not change its original identity.
      bindNotes(next, [kind, next.options.size, +next.options.pieRule, next.moves.join(',')].join(':'));
      if (!this.kind) {
        this.runClock(false);
        this.checkpoint();
        this.saved = { match: this.match, turnMs: this.turnMs };
      }
      this.match = next;
      this.kind = kind;
      this.turnMs = 0;
      this.start = null;
    }

    leave() {
      if (!this.saved) return;
      this.match = this.saved.match;
      this.turnMs = this.saved.turnMs;
      this.start = null;
      this.kind = this.saved = null;
    }

    create(config) {
      const next = new Match(config);
      this.checkpoint();
      this.match = next;
      this.kind = this.saved = null;
      this.tabView = null;
      this.turnMs = 0;
      this.start = null;
      const entry = this.library.create(this.snapshot());
      bindNotes(this.match, entry.rootId);
      this.notify(entry);
    }

    open(id, accepts) {
      this.checkpoint(id);
      const current = this.library.current;
      const entry = this.library.open(id, accepts);
      if (!entry) return false;
      if (!this.kind && current?.revision === entry.revision) return true;
      this.restore(entry.snapshot);
      return true;
    }

    openParent() {
      const source = this.library.current;
      if (this.kind || !source?.parentId) return false;
      const { parentId, branchAt } = source;
      this.checkpoint(parentId);
      const { moves, options } = this.match;
      const parent = this.library.open(parentId, (data, entry) =>
        entry.rootId === source.rootId && data.size === options.size && data.pieRule === options.pieRule &&
        moves.length >= branchAt && data.moves.length >= branchAt &&
        moves.slice(0, branchAt).every((move, i) => move === data.moves[i]));
      if (!parent) return false;
      this.restore({ ...parent.snapshot, cursor: branchAt });
      return true;
    }

    branch({ variation = false } = {}) {
      const branchAt = this.match.cursor;
      if (this.match.live && !variation) return;
      this.runClock(false);
      // A shared position may have no entry in the local library yet.
      const keepId = this.kind ? this.library.current?.id : null;
      if (this.kind) {
        const parent = this.library.create(this.snapshot());
        this.notes.copyToRoot(this.match, parent.rootId);
        this.notify(parent);
      } else this.persist();
      const { options, moves, times } = this.match;
      this.match = new Match({ ...options, mode: variation ? 'local' : options.mode,
        moves: moves.slice(0, branchAt), times: times.slice(0, branchAt) });
      this.kind = this.saved = this.tabView = null;
      this.turnMs = 0;
      const child = this.library.create(this.snapshot(), { branchAt, keepId });
      bindNotes(this.match, child.rootId);
      this.notify(child);
    }
  }
  return { Session };
});
