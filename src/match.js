// The record is the source of truth. Player clocks follow seats, not colors.
(() => {
  'use strict';
  const rules = typeof module === 'object' ? require('./rules.js') : globalThis.HexRules;
  const defaults = { size: 11, mode: 'ai', human: 1, level: 'normal', pieRule: false };
  function puzzle() {
    const coords = 'E4 F5 D6 D5 F2 C6 C8 G4 F3 H4 D7 B6 G2 E7 C5 B7 H5 G3 F6 B8 C9 A6 F1 I3 D4 E8';
    return { ...defaults, mode: 'local', size: 9,
      moves: coords.split(' ').map(c => rules.parseCoord(c, 9)) };
  }

  class Match {
    constructor(config = {}) {
      const { mode, human, level, size, pieRule, moves = [], times = [] } = { ...defaults, ...config };
      if (!['local', 'ai'].includes(mode) || ![1, 2].includes(human) ||
          !['easy', 'normal', 'hard'].includes(level)) throw new Error('Invalid match options');
      rules.encodeRecord(size, moves, pieRule);
      this.options = { mode, human, level, size, pieRule };
      this.moves = moves.slice();
      this.times = moves.map((_, i) => Number.isFinite(times[i]) && times[i] >= 0 ? times[i] : 0);
      this.seek(moves.length);
    }

    get live() { return this.cursor === this.moves.length; }
    seat(side) { return this.state.swapped ? rules.other(side) : side; }
    get computer() {
      return this.options.mode === 'ai' && this.seat(this.state.side) !== this.options.human;
    }
    get running() { return this.live && !this.state.winner; }
    get canUndo() {
      return this.live && this.cursor > 0 &&
        !(this.cursor === 1 && this.options.mode === 'ai' && this.options.human === 2);
    }
    seek(n) {
      if (!Number.isInteger(n) || n < 0 || n > this.moves.length) throw new RangeError('Invalid turn');
      this.cursor = n;
      this.state = rules.replay(this.options.size, this.moves.slice(0, n), this.options.pieRule);
    }
    commit(move, ms = 0) {
      if (!this.running) throw new Error('Inactive position');
      const next = [...this.moves, move];
      const position = rules.replay(this.options.size, next, this.options.pieRule);
      this.moves = next;
      this.times.push(ms);
      this.cursor++;
      this.state = position;
    }
    truncate() {
      this.moves.length = this.cursor;
      this.times.length = this.cursor;
    }
    undo() {
      if (!this.canUndo) return;
      do { this.seek(this.cursor - 1); } while (this.cursor && this.computer);
      this.truncate();
    }
    elapsed() {
      const clocks = [0, 0, 0];
      for (let i = 0; i < this.cursor; i++) clocks[1 + i % 2] += this.times[i];
      return clocks;
    }
    serialize() { return JSON.stringify({ ...this.options, moves: this.moves, times: this.times }); }
  }
  const api = { Match, puzzle };
  if (typeof module === 'object') module.exports = api;
  else globalThis.HexMatch = api;
})();
