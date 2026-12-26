// A search instance lives in a single worker. Store full position keys, not
// truncated hashes. Never reuse a selective score under another root's budget.
((root, factory) => {
  const api = factory();
  if (typeof module === 'object') module.exports = api;
  else root.HexSearch = api;
})(globalThis, () => {
  'use strict';
  const WIN = 1000000;
  const keyOf = (cells, side) => String.fromCharCode(side) + String.fromCharCode.apply(null, cells);

  class Table {
    constructor(capacity = 16384) {
      this.capacity = capacity;
      this.entries = new Map();
      this.generation = 0;
    }
    start() {
      this.generation++;
      this.hits = this.reused = 0;
    }
    get(key) {
      const entry = this.entries.get(key);
      if (entry) {
        this.hits++;
        if (entry.generation !== this.generation) this.reused++;
      }
      return entry;
    }
    put(key, entry) {
      if (!this.capacity) return;
      const previous = this.entries.get(key);
      if (previous?.solved && !entry.solved) return;
      if (previous) this.entries.delete(key);
      if (this.entries.size >= this.capacity) {
        const oldest = this.entries.keys();
        for (let n = 0; n < Math.ceil(this.capacity / 4); n++) this.entries.delete(oldest.next().value);
      }
      entry.generation = this.generation;
      this.entries.set(key, entry);
    }
  }

  // At most eight free cells. Solve to physical connection, with no width
  // cutoffs or static scores. Distances are relative to each cached position.
  // A move that leaves an immediate win loses in two plies at best.
  function solve(cells, side, views, table, remaining, tick, analysis) {
    let count = 0;
    function visit(player, left, root) {
      tick();
      count++;
      const key = keyOf(cells, player);
      const cached = table.get(key);
      if (cached?.solved && (!root || !analysis)) return cached;
      const us = views[player], them = views[3 - player];
      const choices = [], wins = [], blocks = [], free = [];
      for (let i = 0; i < cells.length; i++) {
        if (cells[i]) continue;
        free.push(i);
        if (us.touch[i] === 3) wins.push(i);
        if (them.touch[i] === 3) blocks.push(i);
      }
      let best;
      function consider(index, score, pv) {
        const option = { index, score, pv };
        if (root && analysis) choices.push(option);
        if (!best || score > best.score) best = option;
      }
      if (wins.length) {
        for (const i of wins) consider(i, WIN - 1, [i]);
      } else if (blocks.length >= 2) {
        consider(blocks[0], -WIN + 2, [blocks[0], blocks[1]]);
      } else {
        for (const i of blocks.length ? blocks : free) {
          cells[i] = player;
          const mark = us.extend(i);
          let child;
          try { child = visit(3 - player, left - 1, false); }
          finally {
            us.restore(mark);
            cells[i] = 0;
          }
          const score = -child.score + Math.sign(child.score);
          consider(i, score, [i, ...child.pv]);
          if (score === WIN - 3 && !root) break;
        }
      }
      const entry = { ...best, move: best.index, solved: true, depth: left, bound: 0 };
      table.put(key, entry);
      if (root && analysis) {
        choices.sort((a, b) => b.score - a.score);
        return { ...entry, candidates: choices.slice(0, 5) };
      }
      return entry;
    }

    const { index, score, pv, candidates } = visit(side, remaining, true);
    return { index, score, pv, nodes: count, depth: pv.length, solved: true,
      candidates: candidates || [{ index, score, pv }] };
  }

  return { Table, keyOf, WIN, solve };
});
