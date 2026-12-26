// A search instance lives in a single worker. Store full position keys, not
// truncated hashes. Never reuse a selective score under another root's budget.
((root, factory) => {
  const api = factory();
  if (typeof module === 'object') module.exports = api;
  else root.HexSearch = api;
  root.HexOffline?.register('search', factory);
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

  // Only probe symmetric keys at the root of an exact endgame. Each mapping
  // is its own inverse. A transpose exchanges both colors AND the player to
  // move, so the score from the mover's perspective does not change sign.
  function exactRoot(cells, side, table, remaining, analysis, key) {
    if (table.capacity === 0 || remaining > 8 || remaining < 1) return null;
    const exact = entry => entry?.solved === true && entry.bound === 0 && entry.depth === remaining &&
      entry.pv?.length > 0 && entry.pv.length <= remaining &&
      entry.pv.length === WIN - Math.abs(entry.score) && entry.index === entry.pv[0];
    const cached = table.get(key);
    const direct = exact(cached) ? cached : null;
    if (direct && (!analysis || direct.candidates)) return direct;
    const size = Math.sqrt(cells.length), last = cells.length - 1;
    const transposed = i => (i % size) * size + Math.floor(i / size);
    const transformed = new Uint8Array(cells.length);
    let fallback = direct;
    for (const [map, swap] of [[i => last - i, false], [transposed, true],
      [i => last - transposed(i), true]]) {
      for (let i = 0; i < cells.length; i++) {
        transformed[map(i)] = swap && cells[i] ? 3 - cells[i] : cells[i];
      }
      const other = keyOf(transformed, swap ? 3 - side : side);
      if (other === key) continue;
      const entry = table.get(other);
      if (!exact(entry)) continue;
      const remap = choice => ({ index: map(choice.index), score: choice.score, pv: choice.pv.map(map) });
      const result = { ...entry, ...remap(entry), move: map(entry.move) };
      if (entry.candidates) result.candidates = entry.candidates.map(remap);
      if (!analysis) return result;
      if (!result.candidates) {
        fallback ??= result;
        continue;
      }
      if (!direct) return result;
      // Different orientations can break equally good ties differently.
      // Preserve the local principal line when borrowing a full shortlist.
      if (result.score !== direct.score) continue;
      const first = { index: direct.index, score: direct.score, pv: direct.pv };
      const rest = result.candidates.filter(c => c.index !== first.index);
      return { ...direct, candidates: [first, ...rest].slice(0, result.candidates.length) };
    }
    return fallback;
  }

  // At most eight free cells. Solve to physical connection, with no width
  // cutoffs or static scores. Distances are relative to each cached position.
  // A move that leaves an immediate win loses in two plies at best.
  function solve(cells, side, views, table, remaining, tick, analysis) {
    let count = 0;
    const rootKey = keyOf(cells, side);
    const prior = exactRoot(cells, side, table, remaining, analysis, rootKey);
    function visit(player, left, root) {
      // Only a completed root analysis has a ranked shortlist. A solved
      // child or a prior play request may have only the exact main line.
      if (root && prior?.solved && (!analysis || prior.candidates)) return prior;
      if (tick() === false) return null;
      count++;
      const key = root ? rootKey : keyOf(cells, player);
      const cached = !root && table.get(key);
      if (cached?.solved) return cached;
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
          if (!child) return null; // Never publish an unfinished node.
          const score = -child.score + Math.sign(child.score);
          consider(i, score, [i, ...child.pv]);
          if (score === WIN - 3 && !root) break;
        }
      }
      const entry = { ...best, move: best.index, solved: true, depth: left, bound: 0 };
      if (root && analysis) {
        choices.sort((a, b) => b.score - a.score);
        entry.candidates = choices.slice(0, 5);
      }
      table.put(key, entry);
      return entry;
    }

    // Keep an exact line even when filling in its alternatives times out.
    // Never expose mutable arrays owned by the transposition table.
    const result = visit(side, remaining, true) || prior;
    if (!result?.solved) return null;
    const { index, score, pv } = result;
    const choices = analysis && result.candidates || [result];
    return { index, score, pv: pv.slice(), nodes: count, depth: pv.length, solved: true,
      candidates: choices.map(({ index, score, pv }) => ({ index, score, pv: pv.slice() })) };
  }

  // Depth-first proof-number search. Each node asks whether the player
  // to move wins. It needs one disproved child to win, or *every* child
  // proved to lose. Unknown leaves start at (1, 1). The table is private
  // to this proof attempt and never imports heuristic search bounds.
  function prove(cells, side, views, preferred, tick) {
    const graph = new Map();
    function state(player) {
      const key = keyOf(cells, player);
      let node = graph.get(key);
      if (!node) {
        node = { pn: 1, dn: 1 };
        graph.set(key, node);
      }
      return node;
    }

    function settle(node, win, pv) {
      node.pn = win ? 0 : Infinity;
      node.dn = win ? Infinity : 0;
      node.pv = pv;
      return true;
    }

    function visit(node, player, phi, delta) {
      if (!tick() || graph.size >= 20000) return false;
      const us = views[player], them = views[3 - player];
      if (!node.edges) {
        const free = [];
        let block = -1, second = -1;
        for (let i = 0; i < cells.length; i++) {
          if (cells[i]) continue;
          if (us.touch[i] === 3) return settle(node, true, [i]);
          if (them.touch[i] === 3) {
            if (block === -1) block = i;
            else second = i;
          }
          free.push(i);
        }
        if (second !== -1) return settle(node, false, [block, second]);
        if (!free.length) return false;
        // Only a direct one-move loss can remove a legal alternative.
        // Selective root ordering is just a hint, never a frontier.
        if (node === root && block === -1) {
          const rank = new Uint16Array(cells.length).fill(cells.length);
          preferred.forEach((move, i) => { rank[move] = i; });
          free.sort((a, b) => rank[a] - rank[b]);
        }
        const moves = block === -1 ? free : [block];
        node.edges = moves.map(move => {
          cells[move] = player;
          const child = state(3 - player);
          cells[move] = 0;
          return { move, child };
        });
      }

      for (;;) {
        let best, first = Infinity, second = Infinity, sum = 0;
        for (const edge of node.edges) {
          const { move, child } = edge;
          if (child.dn === 0) return settle(node, true, [move, ...child.pv]);
          sum += child.pn;
          if (child.dn < first) {
            second = first;
            first = child.dn;
            best = edge;
          } else second = Math.min(second, child.dn);
        }
        if (sum === 0) {
          // Prefer the longest known resistance, without claiming an
          // optimal mate distance. Only solve() computes exact distances.
          const delay = node.edges.reduce((a, b) => a.child.pv.length >= b.child.pv.length ? a : b);
          return settle(node, false, [delay.move, ...delay.child.pv]);
        }
        node.pn = first;
        node.dn = sum;
        if (first >= phi || sum >= delta) return true;

        // Alternate thresholds at the child. Stop when the second most
        // promising reply takes over, then recompute all sibling numbers.
        const { move, child } = best;
        cells[move] = player;
        const mark = us.extend(move);
        try {
          if (!visit(child, 3 - player, delta - sum + child.pn, Math.min(phi, second + 1))) return false;
        } finally {
          us.restore(mark);
          cells[move] = 0;
        }
      }
    }

    const root = state(side);
    if (!visit(root, side, Infinity, Infinity) || !root.pv) return null;
    return { winner: root.pn === 0 ? side : 3 - side, move: root.pv[0], pv: root.pv, type: 'dfpn' };
  }

  return { Table, keyOf, WIN, solve, prove };
});
