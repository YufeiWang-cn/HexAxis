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

  // An outcome is independent of the window, iteration and move requested
  // for review. Whitelist its fields and detach every published array.
  function copyLine({ pv, carrier, pairs }) {
    const line = { pv: pv.slice() };
    if (carrier) line.carrier = carrier.slice();
    if (pairs) line.pairs = pairs.map(pair => pair.slice());
    return line;
  }
  function copyOutcome(proof) {
    const { index, proven, proofType, virtualWitness } = proof;
    const copy = { index, proven, proofType, ...copyLine(proof) };
    if (virtualWitness) copy.virtualWitness = copyLine(virtualWitness);
    return copy;
  }

  class Table {
    constructor(capacity = 16384) {
      this.capacity = capacity;
      this.entries = new Map();
      this.outcomes = new Map();
      this.generation = 0;
    }
    start() {
      this.generation++;
      this.hits = this.reused = 0;
    }
    recall(key) {
      const entry = this.outcomes.get(key);
      if (!entry) return null;
      return { proofs: entry.proofs.map(copyOutcome), loss: entry.loss };
    }
    remember(key, proofs, loss) {
      if (!this.capacity || !proofs.size) return;
      // Only local, completed child verdicts enter this small worker cache.
      // Exact distances stay in the separately validated endgame table.
      const saved = [];
      for (const proof of proofs.values()) {
        if (proof.proven && ['search', 'tactic', 'virtual', 'dfpn'].includes(proof.proofType)) {
          saved.push(copyOutcome(proof));
        }
      }
      if (!saved.length) return;
      this.outcomes.delete(key);
      if (this.outcomes.size >= Math.min(this.capacity, 128)) {
        this.outcomes.delete(this.outcomes.keys().next().value);
      }
      // Only a completed losing root authorizes this marker. A list of
      // losing children, even a long one, cannot establish it by itself.
      this.outcomes.set(key, { proofs: saved, loss });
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
      const ranked = [first, ...(result.ranked || rest).filter(c => c.index !== first.index)];
      return { ...direct, candidates: [first, ...rest].slice(0, result.candidates.length), ranked };
    }
    return fallback;
  }

  // A parent just beyond the solver's range can still have solved children.
  // Probe each legal move before a clock or width cutoff. Use the same
  // full keys, side/rotation mapping and exact-entry checks as solve().
  function cachedChildren(cells, side, table, remaining, onChild) {
    if (remaining < 2 || remaining > MAX_EXACT + 1 || !table.entries.size) return;
    const after = cells.slice(), next = 3 - side;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i]) continue;
      after[i] = side;
      const child = exactRoot(after, next, table, remaining - 1, false, keyOf(after, next));
      after[i] = 0;
      if (!child) continue;
      const score = -child.score + Math.sign(child.score);
      onChild(i, score > 0 ? side : next, child.pv, score);
    }
  }

  // Solve to physical connection, with no width
  // cutoffs or static scores. Distances are relative to each cached position.
  // A move that leaves an immediate win loses in two plies at best.
  function solve(cells, side, views, table, remaining, tick, analysis, played = -1, onChild) {
    let count = 0, playedChild;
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
        if (root && analysis) {
          choices.push(option);
          if (index === played) playedChild = option;
        }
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
          if (root && onChild) onChild(i, score > 0 ? player : 3 - player, child.pv, score);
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
    // A cached root owns its ranking, not a sibling just finished while
    // reranking a play-only entry. Never mark the table entry itself.
    const cachedRoot = result === prior;
    const exactChoice = choice => ({ index: choice.index, score: choice.score, pv: choice.pv.slice(),
      proven: choice.score > 0 ? side : 3 - side, proofType: 'exact',
      ...(cachedRoot && choice !== playedChild ? { reusedProof: true } : {}) });
    const answer = { index, score, pv: pv.slice(), nodes: count, depth: pv.length, solved: true,
      forced: !!result.forced, candidates: choices.map(exactChoice) };
    if (cachedRoot) answer.reusedProof = true;
    // A cached play-only root may have no ranking. Keep independently
    // completed children from this attempt even if another child timed out.
    let actual = analysis && played >= 0 && (played === index ? result :
      result.ranked?.find(c => c.index === played) || playedChild);
    // At zero budget even the first child may not be visited. A play-only
    // cache can still contain the requested exact continuation, in any of
    // the same four orientations accepted for the root.
    if (analysis && prior && !actual && cells[played] === 0 && remaining > 1) {
      const after = cells.slice();
      after[played] = side;
      const next = 3 - side;
      const child = exactRoot(after, next, table, remaining - 1, false, keyOf(after, next));
      if (child) actual = { index: played, score: -child.score + Math.sign(child.score), pv: [played, ...child.pv] };
    }
    if (actual) answer.played = exactChoice(actual);
    if (analysis && result.ranked) answer.proofs = result.ranked.map(exactChoice);
    return answer;
  }

  // Depth-first proof-number search. Each node asks whether the player
  // to move wins. It needs one disproved child to win, or *every* child
  // proved to lose. Unknown leaves start at (1, 1). The table is private
  // to this proof attempt and never imports heuristic search bounds.
  function prove(cells, side, views, preferred, tick, onProof) {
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
    const finished = visit(root, side, Infinity, Infinity);
    // A child is a game with the opponent to move. Only settle() assigns
    // its line, so even an interrupted root can export definitive answers.
    if (onProof) for (const { move, child } of root.edges || []) {
      if (child.pv) onProof({ index: move, proven: child.dn === 0 ? side : 3 - side,
        pv: [move, ...child.pv], proofType: 'dfpn' });
    }
    if (!finished || !root.pv) return null;
    return { winner: root.pn === 0 ? side : 3 - side, move: root.pv[0], pv: root.pv, type: 'dfpn' };
  }

  // Contract the stones of each color separately. Every bit is a vacant
  // intersection. A link can cross existing stones of this color, never
  // another vacant intersection or an enemy stone.
  function frontier(cells, order, side) {
    const size = Math.sqrt(cells.length), bit = new Int32Array(cells.length);
    order.forEach((i, k) => { bit[i] = 1 << k; });
    const first = [], last = [];
    for (let i = 0; i < size; i++) {
      first.push(side === 1 ? i : i * size);
      last.push(cells.length - 1 - first[i]);
    }
    function boundary(seed, source) {
      const seen = new Set(seed);
      let mask = 0;
      for (const i of seen) {
        if (bit[i] && source !== i) {
          mask |= bit[i];
          continue;
        }
        if (cells[i] === 3 - side) continue;
        const col = i % size;
        if (col) seen.add(i - 1);
        if (col + 1 < size) seen.add(i + 1);
        if (i >= size) {
          seen.add(i - size);
          if (col + 1 < size) seen.add(i - size + 1);
        }
        if (i + size < cells.length) {
          seen.add(i + size);
          if (col) seen.add(i + size - 1);
        }
      }
      return mask;
    }
    const a = boundary(first), b = boundary(last);
    const links = Int32Array.from(order, i => boundary([i], i));
    function reach(edge, stones) {
      let pending = edge & stones;
      while (pending) {
        const next = links[31 - Math.clz32(pending & -pending)] & ~edge;
        edge |= next;
        pending = (pending & (pending - 1)) | (next & stones);
      }
      return edge;
    }
    // Opponent placements only restrict which connections are still free.
    // At 26 empties a slot needs 26 result bits AND eight key bits.
    // Split out the high byte instead of truncating it in a bitwise OR.
    // A zero value marks an unused slot, including for the all-zero key.
    const bits = Math.min(18, order.length);
    // At 31 vacancies the full mask plus the occupancy marker is 2^31.
    const cache = new Uint32Array(1 << bits), mask = cache.length - 1;
    const tags = order.length > 26 ? new Uint16Array(cache.length) :
      order.length > bits ? new Uint8Array(cache.length) : null;
    function wins(stones) {
      const slot = stones & mask, tag = stones >>> bits;
      const hit = cache[slot];
      if (hit && (!tags || tags[slot] === tag)) return hit - 1;
      const result = reach(a, stones) & reach(b, stones);
      if (tags) tags[slot] = tag;
      cache[slot] = 1 + result;
      return result;
    }

    // A vacant pivot borders both goals through free connectors, with
    // at least two alternatives on one arm. The other arm can be cut.
    // This is an ordering hint only, including when a link is overlooked
    // because it runs through a newly placed stone.
    function pivots(stones, free) {
      const x = reach(a, stones) & free, y = reach(b, stones) & free;
      if (!x || !y) return 0;
      let found = 0;
      for (let bits = free & ~(x | y); bits; bits &= bits - 1) {
        const bit = bits & -bits, neighbors = links[31 - Math.clz32(bit)];
        const p = neighbors & x, q = neighbors & y;
        if (p && q && ((p & (p - 1)) || (q & (q - 1)))) found |= bit;
      }
      return found;
    }
    return { wins, pivots };
  }

  // Two 27-bit masks would exceed the integer precision of a Number.
  // Encode the disjoint masks as trits (empty / us / them) in two chunks.
  // The low 15 and high 16 cells fit in 50 bits. This table is shared
  // by all child probes. The remaining-cell mask stays below the sign bit.
  let trits;
  function ternary(mask) {
    return trits[mask & 32767] + trits[mask >>> 15] * (3 ** 15);
  }

  // Keep the one-shot entry point within its original work envelope.
  function proveFrontier(cells, side, played, tick, onProof, preferred, child = false) {
    const order = Array.from(cells.keys()).filter(i => !cells[i]);
    if (!order.length || order.length > (child ? 30 : 26) || !tick(1)) return null;
    return solveFrontier(cells, order, side, played, tick, onProof, preferred, child);
  }

  // A continuation owns one immutable child and its solved subtrees. No
  // partial outcome escapes a pause. A new allowance counts only new work,
  // and a different board always starts a different solver.
  function createChildProbe(input, side) {
    const cells = Uint8Array.from(input);
    const order = Array.from(cells.keys()).filter(i => !cells[i]);
    let resume;
    function probe(tick) {
      if (probe.saturated || !order.length || order.length > 31 || !tick(1)) return null;
      resume ??= solveFrontier(cells, order, side, -1, null, null, null, true);
      const result = resume(tick);
      probe.entries = resume.entries;
      probe.saturated = !result && resume.saturated;
      return result;
    }
    return probe;
  }

  // Solve outcomes, not distances. Search root moves in independent slices
  // with a shared table of completed subtrees. A refutation survives a later
  // timeout, but only a winning child or a full set of losses settles root.
  function solveFrontier(cells, order, side, played, tick, onProof, preferred, child) {
    const extended = order.length > 26;
    if (extended && !trits) {
      trits = new Uint32Array(1 << 16);
      for (let i = 1; i < trits.length; i++) trits[i] = trits[i >>> 1] * 3 + (i & 1);
    }
    const size = Math.sqrt(cells.length), mid = (size - 1) / 2;
    const center = i => Math.abs(i % size - mid) + Math.abs(Math.floor(i / size) - mid);
    const transpose = i => side === 1 ? i : i % size * size + Math.floor(i / size);
    // Orient the mover north-south and use a canonical half-turn to
    // break ties. Equivalent positions then visit the same moves first.
    const color = i => cells[transpose(i)] === side ? 1 : cells[transpose(i)] ? 2 : 0;
    let direction = 1;
    for (let i = 0; i < cells.length; i++) {
      const diff = color(i) - color(cells.length - 1 - i);
      if (diff) {
        direction = diff > 0 ? 1 : -1;
        break;
      }
    }
    order.sort((a, b) => center(a) - center(b) || direction * (transpose(a) - transpose(b)));
    const graph = [null, frontier(cells, order, 1), frontier(cells, order, 2)];
    const wins = [null, graph[1].wins, graph[2].wins];
    const wide = order.length >= 24;
    const base = 2 ** order.length, full = base - 1;
    const memo = new Map(), evidence = new Map(), expired = {}, pause = {};
    // Reserve the last slots for branching decisions. A compulsory block
    // is reproducible from the two masks alone, even during PV tracing.
    // Never evict a branch referenced by an already settled strategy.
    const regular = 160000, capacity = child ? 262144 : regular;
    let visits = 1, limit, defenses = full;
    // A positive move bit wins for the current player. A negative bit
    // records one continuation of a proven loss. A position's side to move
    // follows from the number of placements since this fixed root.
    // The low bits store the complete set of cells the eventual winner
    // may use, over all replies. Encode the move by its one-based slot
    // above the carrier, so a high move bit never rounds off a low bit.
    const position = extended ? (us, them) => ternary(us) + 2 * ternary(them)
      : (us, them) => us * base + them;
    const unpack = value => Math.sign(value) * (1 << (Math.floor(Math.abs(value) / base) - 1));
    let carrier;
    // Inside a candidate probe, order quiet alternatives by the number
    // of successful continuations in this same contracted graph.
    const history = child ? [null, new Uint32Array(32), new Uint32Array(32)] : null;
    function frequent(bits, player) {
      let move = 0, score = 0;
      for (; bits; bits &= bits - 1) {
        const bit = bits & -bits, rank = history[player][Math.clz32(bit)];
        if (rank > score) { move = bit; score = rank; }
      }
      return move;
    }
    function remember(key, move, mask) {
      if (child && memo.size >= capacity) throw pause;
      carrier = mask;
      memo.set(key, Math.sign(move) * ((32 - Math.clz32(Math.abs(move))) * base + mask));
      return move;
    }
    function visit(us, them, player) {
      if ((++visits & 127) === 0) {
        if (!tick(visits) || visits >= 800000) throw expired;
        if (visits >= limit || memo.size >= capacity) throw pause;
      }
      const key = position(us, them), hit = memo.get(key);
      if (hit !== undefined) {
        carrier = Math.abs(hit) & full;
        return unpack(hit);
      }
      const free = full ^ (us | them), other = 3 - player;
      const win = wins[player](us) & free;
      if (win) {
        carrier = win & -win;
        return carrier;
      }
      const block = wins[other](them) & free;
      if (block && block & (block - 1)) {
        const first = block & -block, rest = block ^ first;
        carrier = first | (rest & -rest);
        return -first;
      }
      if (block) {
        const value = visit(them, us | block, other) < 0 ? block : -block;
        if (child && memo.size >= regular) {
          carrier |= block;
          return value;
        }
        return remember(key, value, carrier | block);
      }
      let forcing = 0, defense = free;
      for (let bits = free; bits; bits &= bits - 1) {
        const move = bits & -bits, left = free ^ move;
        const answers = wins[player](us | move) & left;
        if (answers & (answers - 1)) {
          const first = answers & -answers, rest = answers ^ first;
          return remember(key, move, move | first | (rest & -rest));
        }
        if (answers) forcing |= move;
      }
      const active = wide ? graph[player].pivots(us, free) | graph[other].pivots(them, free) : 0;
      let choice = 0, reply = 0, union = 0;
      for (let pass = 0; pass <= 1; pass++) {
        let bits = pass ? defense & ~forcing : forcing;
        while (bits) {
          const pivots = bits & active;
          const move = bits & reply || history && frequent(bits, player) ||
            pivots & -pivots || bits & -bits;
          bits ^= move;
          if (!choice) choice = -move;
          reply = visit(them, us | move, other);
          if (reply < 0) {
            if (history) history[player][Math.clz32(move)]++;
            return remember(key, move, carrier | move);
          }
          // If this move loses, replacing it by any move outside the
          // winning strategy also loses. The opponent can follow the same
          // strategy: treat the two cells as exchanged on future replies.
          // Neither is needed by the winner. Intersect refutations to find
          // remaining defenses; the union covers all losing alternatives.
          union |= carrier;
          defense &= carrier;
          bits &= carrier;
        }
      }
      return remember(key, choice, union);
    }

    // Trace an already settled line without another search. Missing entries
    // are direct wins, double threats or recomputable compulsory blocks.
    function trace(pv, us, them, player) {
      while ((us | them) !== full) {
        const entry = memo.get(position(us, them));
        const free = full ^ (us | them);
        const replies = entry === undefined
          ? (wins[player](us) & free) || (wins[3 - player](them) & free)
          : Math.abs(unpack(entry));
        const next = replies & -replies;
        if (!next) break;
        pv.push(order[31 - Math.clz32(next)]);
        if (wins[player](us) & next) break;
        [us, them] = [them, us | next];
        player = 3 - player;
      }
      return pv;
    }

    // The caller has already placed one candidate on a 27–32 vacancy board.
    // We need just this child's outcome. Start the complete recursive
    // solver here so the carrier intersection also applies at its root.
    // A paused or expired visit supplies no evidence about this candidate.
    function runChild(allow) {
      tick = allow;
      visits = 1;
      try {
        limit = Infinity;
        const winner = visit(0, 0, side) > 0 ? side : 3 - side;
        return { winner, pv: trace([], 0, 0, side) };
      } catch (error) {
        if (error !== expired && error !== pause) throw error;
        return null;
      } finally {
        runChild.entries = memo.size;
        runChild.saturated = memo.size >= capacity;
        tick(visits);
        tick = null;
      }
    }
    if (child) return tick ? runChild(tick) : runChild;

    function probe(k) {
      const index = order[k], bit = 1 << k, pv = [index];
      let proven = side;
      if (!(wins[side](0) & bit)) {
        proven = visit(0, bit, 3 - side) > 0 ? 3 - side : side;
        if (proven !== side) defenses &= carrier;
        trace(pv, 0, bit, 3 - side);
      }
      const proof = { index, proven, pv, proofType: 'search' };
      evidence.set(index, proof);
      if (onProof) onProof(proof);
      return proof;
    }
    let best;
    const recorded = order.indexOf(played);
    // For a wider root, probe likely moves and the recorded move early,
    // sharing the contracted graph and solved children across candidates.
    // Never use preferred moves to exclude another possible defense.
    const queue = Array.from(order.keys());
    if (preferred?.length || order.length > 19) {
      const priority = [...new Set([...(preferred || []).slice(0, 3), played, ...(preferred || [])])];
      const rank = k => {
        const i = priority.indexOf(order[k]);
        return i < 0 ? priority.length : i;
      };
      queue.sort((a, b) => rank(a) - rank(b));
    }
    function* stages() {
      if (wide) {
        const attack = graph[side].pivots(0, full), defend = graph[3 - side].pivots(0, full);
        const priority = k => (attack & (1 << k) ? 2 : 0) + (defend & (1 << k) ? 1 : 0);
        queue.sort((a, b) => priority(b) - priority(a));
        const withPlayed = list => recorded >= 0 && !list.includes(recorded) ? [...list, recorded] : list;
        // Share completed subtrees from short probes before committing to
        // either leader. A refutation favors moves inside its carrier, but
        // even moves outside it need their own proof before declaring loss.
        yield [2048, withPlayed(queue.slice(0, 6))];
        const relevant = k => defenses & (1 << k) ? 1 : 0;
        queue.sort((a, b) => relevant(b) - relevant(a));
        yield [24576, withPlayed(queue.filter(k => !evidence.has(order[k])).slice(0, 2))];
        yield [8192, queue];
      }
      for (const slice of [order.length > 19 ? 32768 : 8192, 131072, 262144]) yield [slice, queue];
    }
    try {
      for (const [slice, list] of stages()) {
        for (const k of list) {
          if (evidence.has(order[k]) || best?.proven === side && k !== recorded) continue;
          if (!tick(visits)) throw expired;
          if (memo.size >= 150000) memo.clear();
          limit = visits + slice;
          try {
            const proof = probe(k);
            if (!best || best.proven !== side && (proof.proven === side || proof.pv.length > best.pv.length)) {
              best = proof;
            }
          } catch (error) {
            if (error !== pause) throw error;
          }
        }
        if (best?.proven === side && (recorded === -1 || evidence.has(played)) || evidence.size === order.length) break;
      }
    } catch (error) {
      if (error !== expired) throw error;
    }
    tick(visits);
    if (!best || best.proven !== side && evidence.size !== order.length) return null;
    const result = { winner: best.proven, move: best.index, pv: best.pv, type: 'search' };
    if (evidence.has(played)) result.played = evidence.get(played);
    return result;
  }

  // Retain the original direct proof entry point for callers on 5x5.
  const prove5 = proveFrontier;

  return { Table, keyOf, WIN, MAX_EXACT, cachedChildren, solve, prove, proveFrontier, prove5, createChildProbe };
});
