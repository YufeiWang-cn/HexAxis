// Temporary positions never borrow the identity or clock of a saved game.
((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./match.js'));
  else root.HexSession = factory(root.HexMatch);
})(globalThis, (model) => {
  'use strict';
  const { Match } = model;
  class Session {
    constructor(library, now = () => performance.now(), notify = () => {}) {
      this.library = library;
      this.now = now;
      this.notify = notify;
      this.restore(library.current?.snapshot || {});
    }

    restore(snapshot) {
      this.match = new Match(snapshot);
      if (Number.isInteger(snapshot.cursor)) this.match.seek(snapshot.cursor);
      this.turnMs = snapshot.turnMs || 0;
      this.start = null;
      this.kind = null;
      this.saved = null;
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
      if (previous?.cursor !== this.match.cursor || previous?.turnMs !== elapsed) {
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
      this.turnMs = 0;
      this.start = null;
      this.notify(this.library.create(this.snapshot()));
    }

    open(id) {
      this.checkpoint(id);
      const current = this.library.current;
      const entry = this.library.open(id);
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
      const parent = this.library.open(parentId, data =>
        data.size === options.size && data.pieRule === options.pieRule &&
        moves.length >= branchAt && data.moves.length >= branchAt &&
        moves.slice(0, branchAt).every((move, i) => move === data.moves[i]));
      if (!parent) return false;
      this.restore({ ...parent.snapshot, cursor: branchAt });
      return true;
    }

    branch() {
      const branchAt = this.match.cursor;
      if (this.match.live) return;
      this.runClock(false);
      // A shared position may have no entry in the local library yet.
      const keepId = this.kind ? this.library.current?.id : null;
      if (this.kind) this.notify(this.library.create(this.snapshot()));
      else this.persist();
      this.kind = this.saved = null;
      this.match.truncate();
      this.turnMs = 0;
      this.notify(this.library.create(this.snapshot(), { branchAt, keepId }));
    }
  }
  return { Session };
});
