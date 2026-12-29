// Bounded Hex virtual connections. A missing proof is inconclusive.
((root, factory) => {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'));
  else root.HexVirtual = factory(root.HexRules);
  root.HexOffline?.register('virtual', factory);
})(globalThis, rules => {
  'use strict';

  const MAX_ROUNDS = 4;
  const MAX_JOINS = 12000;
  const MAX_CARRIER = 16;

  // Empty cells keep their indices. The next two vertices are the goals.
  // All stones in a real chain share one vertex, including chains that
  // meet the same goal. No empty cell is consumed by this contraction.
  function contract(cells, size, side, adj) {
    const n = cells.length, group = new Int16Array(n).fill(-1);
    const queue = new Uint16Array(n);
    let count = n + 2;
    for (let i = 0; i < n; i++) {
      if (cells[i] !== side || group[i] !== -1) continue;
      let end = 1, edges = 0;
      queue[0] = i;
      group[i] = count;
      for (let head = 0; head < end; head++) {
        const v = queue[head], axis = side === 1 ? Math.floor(v / size) : v % size;
        if (axis === 0) edges |= 1;
        if (axis === size - 1) edges |= 2;
        for (const j of adj[v]) {
          if (cells[j] === side && group[j] === -1) {
            group[j] = count;
            queue[end++] = j;
          }
        }
      }
      if (edges === 3) return null;
      if (!edges) count++;
      else for (let j = 0; j < end; j++) group[queue[j]] = n + edges - 1;
    }
    return { group, count };
  }

  // A full connection works even if the opponent moves first. A semi
  // requires its key first. Keep a few short, non-redundant carriers of
  // each kind. BigInt sets stay internal, including on 13 × 13 boards.
  function retain(list, proof, limit) {
    const { mask, length } = proof;
    if (length > MAX_CARRIER) return false;
    for (const old of list) if ((old.mask & mask) === old.mask) return false;
    for (let i = list.length - 1; i >= 0; i--) {
      if ((list[i].mask & mask) === mask) list.splice(i, 1);
    }
    let pos = list.length;
    while (pos && list[pos - 1].length > length) pos--;
    if (pos >= limit) return false;
    list.splice(pos, 0, proof);
    if (list.length > limit) list.pop();
    return true;
  }

  function analyze(cells, size, side) {
    const n = size * size;
    if (cells.length !== n || side !== 1 && side !== 2) throw new RangeError('Invalid Hex position.');
    const adj = rules.neighbors(size);
    const priority = new Float32Array(n);
    const board = contract(cells, size, side, adj);
    if (!board) return { priority, connection: [], threats: [] };
    const { group, count } = board;
    const bits = Array.from({ length: n }, (_, i) => 1n << BigInt(i));
    const indices = mask => {
      const result = [];
      for (let i = 0; i < n; i++) if (mask & bits[i]) result.push(i);
      return result;
    };
    const pairs = new Map();
    const toGroups = Array.from({ length: count }, () => []);
    const toCells = Array.from({ length: count }, () => []);
    let joins = 0, round = 0, changed = false;

    // At least one endpoint is a group or goal. Empty-to-empty adjacency
    // is handled directly below, avoiding a dense graph of speculative links.
    function pair(a, b) {
      if (a > b) [a, b] = [b, a];
      const id = a * count + b;
      let link = pairs.get(id);
      if (!link) {
        link = { a, b, full: [], semi: [] };
        pairs.set(id, link);
      }
      return link;
    }

    function connect(link, mask, length) {
      if (!retain(link.full, { mask, length, round }, 3)) return;
      changed = true;
      if (link.listed) return;
      link.listed = true;
      toGroups[link.a].push(link);
      (link.a < n ? toCells : toGroups)[link.b].push(link);
    }

    // OR: if no one cell defeats every semi, whatever the opponent plays
    // leaves one available. Two disjoint carriers suffice. Three overlapping
    // carriers also work if their common intersection is empty.
    function combineAlternatives(link, mask) {
      let length = 0;
      for (let rest = mask; rest; rest &= rest - 1n) if (++length > MAX_CARRIER) return;
      connect(link, mask, length);
    }

    function threaten(link, key, mask, length) {
      if (link.full[0]?.length === 0) return;
      const next = { key, mask, length }, alternatives = link.semi;
      if (!retain(alternatives, next, 4)) return;
      for (let i = 0; i < alternatives.length; i++) {
        const other = alternatives[i];
        if (other === next) continue;
        const shared = mask & other.mask;
        if (!shared) combineAlternatives(link, mask | other.mask);
        else for (let j = 0; j < i; j++) {
          const third = alternatives[j];
          if (!(shared & third.mask)) combineAlternatives(link, mask | other.mask | third.mask);
        }
      }
    }

    for (let i = 0; i < n; i++) {
      if (cells[i]) continue;
      const axis = side === 1 ? Math.floor(i / size) : i % size;
      if (axis === 0) connect(pair(i, n), 0n, 0);
      if (axis === size - 1) connect(pair(i, n + 1), 0n, 0);
      for (const j of adj[i]) if (group[j] >= 0) connect(pair(i, group[j]), 0n, 0);
    }

    // AND: two independent full links remain valid when joined at a
    // real group. At an empty pivot, that cell must first be claimed.
    // An empty endpoint is conditional on owning it, so it must never
    // appear in the carrier of the other half of the join.
    function join(pivot, left, right) {
      const a = left.a === pivot ? left.b : left.a;
      const b = right.a === pivot ? right.b : right.a;
      for (const x of left.full) for (const y of right.full) {
        if (joins >= MAX_JOINS) return;
        if (x.round < round - 1 && y.round < round - 1) continue;
        joins++;
        if ((x.mask & y.mask) || b < n && (x.mask & bits[b])) continue;
        const mask = x.mask | y.mask, length = x.length + y.length;
        if (pivot < n) threaten(pair(a, b), pivot, mask | bits[pivot], length + 1);
        else connect(pair(a, b), mask, length);
      }
    }

    // Prefer joins between groups before exploring extensions to empty
    // endpoints. Stop at a fixed point, a round limit or the work limit.
    for (round = 1; round <= MAX_ROUNDS && changed && joins < MAX_JOINS; round++) {
      changed = false;
      for (let i = 0; i < count && joins < MAX_JOINS; i++) {
        const links = toGroups[i];
        for (let j = 1; j < links.length; j++) {
          for (let k = 0; k < j; k++) join(i, links[j], links[k]);
        }
      }
      for (let i = n; i < count && joins < MAX_JOINS; i++) {
        for (const left of toGroups[i]) for (const right of toCells[i]) join(i, left, right);
      }
      for (let i = 0; i < n && joins < MAX_JOINS; i++) {
        for (const left of toGroups[i]) for (const x of left.full) {
          if (x.round < round - 1) continue;
          for (const j of adj[i]) {
            if (cells[j] || (x.mask & bits[j])) continue;
            if (joins >= MAX_JOINS) break;
            joins++;
            threaten(pair(j, left.b), i, x.mask | bits[i], x.length + 1);
          }
        }
      }
    }

    // Prefer proven keys, then extensions toward a distant goal. A
    // conditional link to an empty endpoint is only an ordering hint.
    const goals = pair(n, n + 1);
    for (const link of pairs.values()) {
      const { a, b, full, semi } = link;
      if (a < n) {
        if (!full.length || !full[0].length) continue;
        const axis = side === 1 ? Math.floor(a / size) : a % size;
        const reach = b === n ? axis : b === n + 1 ? size - 1 - axis : 0;
        // A bare bridge to the adjacent edge is already valued by the
        // local shape heuristic. It offers no additional board reach.
        if (reach === 1 && full[0].length === 2) continue;
        priority[a] = Math.max(priority[a], 14 + 24 * reach / size - full[0].length / 2);
      } else if (link === goals || !full.length) {
        for (const { key, length } of semi) {
          const base = link === goals ? 160 : a <= n + 1 ? 46 : 30;
          priority[key] = Math.max(priority[key], base - 2 * (length - 1));
        }
      }
    }
    const connection = goals.full.length ? indices(goals.full[0].mask) : null;
    const threats = goals.semi.map(({ key, mask }) => ({ key, carrier: indices(mask) }));
    return { priority, connection, threats };
  }

  // A move outside even one opposing semi's carrier leaves that entire
  // strategy untouched. No threats means no restriction. An empty
  // intersection, in contrast, proves that every defense fails.
  function mustPlay(threats, n) {
    if (!threats.length) return null;
    const mask = new Uint8Array(n);
    for (const i of threats[0].carrier) {
      if (threats.every(t => t.carrier.includes(i))) mask[i] = 1;
    }
    return mask;
  }

  // With the key already occupied, each possible assignment of one reply
  // per pair must connect. Generation and imported evidence share this test.
  function allRepliesConnect(board, size, side, pairs, k = 0) {
    if (k === pairs.length) return rules.winningPath(board, size, side).length > 0;
    for (const i of pairs[k]) {
      board[i] = side;
      const ok = allRepliesConnect(board, size, side, pairs, k + 1);
      board[i] = 0;
      if (!ok) return false;
    }
    return true;
  }

  // Some H-search carriers admit a simple response strategy: whenever
  // the opponent takes a cell in a pair, take its mate. Verify *every*
  // combination before displaying such a strategy. Larger/irregular
  // carriers keep their original certificate and just show the key.
  function witness(cells, size, side, threat, tick) {
    const { key, carrier } = threat;
    const free = carrier.filter(i => i !== key);
    const result = { carrier: carrier.slice(), pv: [key], pairs: [] };
    if (!free.length || free.length % 2 || free.length > 8) return result;
    const board = cells.slice(), pairs = [];
    board[key] = side;
    const connected = () => rules.winningPath(board, size, side).length > 0;
    function match(rest) {
      if (!rest.length) return allRepliesConnect(board, size, side, pairs);
      if (!tick()) return false;
      for (let k = 1; k < rest.length; k++) {
        pairs.push([rest[0], rest[k]]);
        if (match(rest.filter((_, j) => j && j !== k))) return true;
        pairs.pop();
      }
      return false;
    }
    if (match(free)) {
      result.pairs = pairs;
      for (const [cut, reply] of pairs) {
        if (connected()) break;
        result.pv.push(cut, reply);
        board[reply] = side;
      }
    }
    return result;
  }

  return Object.freeze({ analyze, mustPlay, witness, allRepliesConnect });
});
