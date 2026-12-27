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
  const MAX_EXACT = 12;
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
    if (table.capacity === 0 || remaining > MAX_EXACT || remaining < 1) return null;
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
      if (entry.ranked) result.ranked = entry.ranked.map(remap);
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
      return { ...direct, candidates: [first, ...rest].slice(0, result.candidates.length), ranked: result.ranked };
    }
    return fallback;
  }

  // Solve to physical connection, with no width
  // cutoffs or static scores. Distances are relative to each cached position.
  // A move that leaves an immediate win loses in two plies at best.
  function solve(cells, side, views, table, remaining, tick, analysis, played = -1) {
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
          try {
            const forced = root && blocks.length === 1 && table.get(keyOf(cells, 3 - player));
            child = forced?.solved ? forced : visit(3 - player, left - 1, false);
          }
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
      const entry = { ...best, move: best.index, solved: true, depth: left, bound: 0,
        forced: !wins.length && blocks.length === 1 };
      if (root && analysis) {
        choices.sort((a, b) => b.score - a.score);
        entry.candidates = choices.slice(0, 5);
        // A later review may ask for a different played move on this root.
        // Keep the entire exact ranking private even when the UI shows five.
        entry.ranked = choices;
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
    const answer = { index, score, pv: pv.slice(), nodes: count, depth: pv.length, solved: true,
      forced: !!result.forced, candidates: choices.map(({ index, score, pv }) => ({ index, score, pv: pv.slice() })) };
    const actual = analysis && played >= 0 && result.ranked?.find(c => c.index === played);
    if (actual) answer.played = { ...actual, pv: actual.pv.slice(),
      proven: actual.score > 0 ? side : 3 - side, proofType: 'exact' };
    return answer;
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

  // A 5x5 position fits in two 25-bit masks. This proof pass only answers
  // who can force a win. It never writes distance scores into the main TT.
  const west = 0x108421, east = west << 4, full = (1 << 25) - 1;
  const order5 = [12, 7, 17, 8, 16, 11, 13, 6, 18, 3, 21, 14, 10, 2, 22,
    9, 15, 4, 20, 1, 23, 5, 19, 0, 24].map(i => 1 << i);
  function near5(bits) {
    return ((bits & ~east) << 1) | ((bits & ~west) >>> 1) |
      (bits << 5) | (bits >>> 5) | ((bits & ~east) >>> 4) | ((bits & ~west) << 4);
  }
  function reach5(stones, edge) {
    let group = edge & stones, next;
    while ((next = group | (stones & near5(group))) !== group) group = next;
    return edge | near5(group);
  }
  function wins5(stones, player, free) {
    const red = player === 1;
    return free & reach5(stones, red ? 31 : west) & reach5(stones, red ? 31 << 20 : east);
  }
  function prove5(cells, side, played, tick) {
    const memo = new Map(), expired = {};
    let ours = 0, theirs = 0, visits = 0;
    for (let i = 0; i < 25; i++) {
      if (cells[i] === side) ours |= 1 << i;
      else if (cells[i]) theirs |= 1 << i;
    }
    // A positive move bit wins for the current player. A negative bit
    // indicates a proved loss and records a legal defensive continuation.
    function visit(us, them, player) {
      if ((visits++ & 127) === 0 && (!tick(visits) || memo.size >= 120000)) throw expired;
      const key = us * (1 << 25) + them, hit = memo.get(key);
      if (hit !== undefined) return hit;
      const free = full ^ (us | them), other = 3 - player;
      const win = wins5(us, player, free);
      if (win) return win & -win;
      const block = wins5(them, other, free);
      if (block && block & (block - 1)) return -(block & -block);
      if (block) {
        const value = visit(them, us | block, other) < 0 ? block : -block;
        memo.set(key, value);
        return value;
      }
      // A fork settles a node immediately. Otherwise force replies first.
      let threats = 0;
      for (let bits = free; bits; bits &= bits - 1) {
        const move = bits & -bits;
        const answers = wins5(us | move, player, free ^ move);
        if (!answers) continue;
        if (answers & (answers - 1)) {
          memo.set(key, move);
          return move;
        }
        threats |= move;
      }
      let choice = 0;
      for (let pass = 0; pass <= 1; pass++) {
        const moves = pass ? free ^ threats : threats;
        if (!moves) continue;
        for (const move of order5) {
          if (!(moves & move)) continue;
          if (!choice) choice = -move;
          if (visit(them, us | move, other) < 0) {
            memo.set(key, move);
            return move;
          }
        }
      }
      memo.set(key, choice);
      return choice;
    }
    function proof(us, them, player) {
      const winner = visit(us, them, player) > 0 ? player : 3 - player, pv = [];
      while ((us | them) !== full) {
        const bit = Math.abs(visit(us, them, player));
        pv.push(31 - Math.clz32(bit));
        if (wins5(us, player, full ^ (us | them)) & bit) break;
        [us, them] = [them, us | bit];
        player = 3 - player;
      }
      return { winner, move: pv[0], pv, type: 'search' };
    }
    let result = null;
    try {
      result = proof(ours, theirs, side);
      if (played >= 0 && result.move !== played) {
        const reply = proof(theirs, ours | (1 << played), 3 - side);
        result.played = { index: played, proven: reply.winner, proofType: 'search',
          pv: [played, ...reply.pv] };
      }
    } catch (error) {
      if (error !== expired) throw error;
    }
    return result;
  }

  return { Table, keyOf, WIN, MAX_EXACT, solve, prove, prove5 };
});
