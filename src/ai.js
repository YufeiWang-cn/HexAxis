// Classic script for the page and worker, or a CommonJS module for the tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'));
  else root.HexAI = factory(root.HexRules);
})(globalThis, function (rules) {
  'use strict';

  const WIN = 1000000;
  const FAR = 255;
  const expired = {};
  const now = () => performance.now();
  const geometry = new Map();
  const settings = {
    easy:   { ms: 65,   root: 10, reply: 6,  later: 5, maxDepth: 1 },
    normal: { ms: 340,  root: 16, reply: 10, later: 7, maxDepth: 8 },
    hard:   { ms: 1170, root: 22, reply: 14, later: 9, maxDepth: 13 }
  };

  // A bridge has two anchors and two distinct cells that could connect them.
  // A virtual anchor (-1) represents an entire goal edge.
  function layout(size) {
    if (geometry.has(size)) return geometry.get(size);
    const n = size * size;
    const adj = rules.neighbors(size).map(row => Uint8Array.from(row));
    const center = new Float32Array(n);
    const edge = [null, new Uint8Array(n), new Uint8Array(n)];
    const bridges = [null, [], []];
    const mid = (size - 1) / 2;
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / size), c = i % size;
      edge[1][i] = r === 0 ? 1 : r === size - 1 ? 2 : 0;
      edge[2][i] = c === 0 ? 1 : c === size - 1 ? 2 : 0;
      center[i] = 1 - Math.hypot(r - mid, c - mid, r + c - 2 * mid) / size;
    }
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (adj[i].includes(j)) continue;
        const shared = adj[i].filter(k => adj[j].includes(k));
        if (shared.length === 2) {
          const item = [i, j, shared[0], shared[1]];
          bridges[1].push(item);
          bridges[2].push(item);
        }
      }
      for (const side of [1, 2]) {
        if (edge[side][i]) continue;
        const shared = adj[i].filter(k => edge[side][k]);
        if (shared.length === 2) bridges[side].push([i, -1, shared[0], shared[1]]);
      }
    }
    const board = { n, adj, center, edge, bridges };
    geometry.set(size, board);
    return board;
  }

  // Each color sees a graph of playable cells. Traversing an existing chain
  // costs no moves, so every pair of cells bordering that chain is adjacent.
  class Connection {
    constructor(board, cells, side) {
      this.board = board;
      this.cells = cells;
      this.side = side;
      const { n } = board;
      this.degree = new Uint8Array(n);
      this.links = new Uint8Array(n * n);
      this.linked = new Uint8Array(n * n);
      this.touch = new Uint8Array(n);
      this.queue = new Uint8Array(n);
      this.component = new Uint8Array(n);
      this.componentEdges = new Uint8Array(n + 1);
      this.boundary = new Uint8Array(n);
      this.mark = new Uint8Array(n);
      this.fromA = new Uint8Array(n);
      this.fromB = new Uint8Array(n);
      this.twoA = new Uint8Array(n);
      this.twoB = new Uint8Array(n);
      this.route = new Uint16Array(n);
      this.safeRoute = new Uint16Array(n);
      this.priority = new Float32Array(n);
    }

    connect() {
      const { cells, side, degree, links, linked, touch, queue, component,
        componentEdges, boundary, mark } = this;
      const { n, adj, edge, center } = this.board;
      degree.fill(0);
      linked.fill(0);
      component.fill(0);
      mark.fill(0);
      touch.set(edge[side]);
      let influence = 0;
      for (let i = 0; i < n; i++) {
        if (cells[i]) continue;
        const row = i * n, neighbors = adj[i];
        for (let k = 0; k < neighbors.length; k++) {
          const j = neighbors[k];
          if (!cells[j]) {
            links[row + degree[i]++] = j;
            linked[row + j] = 1;
          }
        }
      }
      for (let start = 0; start < n; start++) {
        if (cells[start] !== side || component[start]) continue;
        const id = start + 1;
        let end = 1, count = 0, flags = 0;
        queue[0] = start;
        component[start] = id;
        for (let head = 0; head < end; head++) {
          const i = queue[head], neighbors = adj[i];
          influence += center[i];
          flags |= edge[side][i];
          for (let k = 0; k < neighbors.length; k++) {
            const j = neighbors[k];
            if (!cells[j] && mark[j] !== id) {
              boundary[count++] = j;
              mark[j] = id;
            } else if (cells[j] === side && !component[j]) {
              queue[end++] = j;
              component[j] = id;
            }
          }
        }
        componentEdges[id] = flags;
        for (let a = 0; a < count; a++) {
          const i = boundary[a];
          touch[i] |= flags;
          if (flags) continue;  // already a source for the corresponding BFS
          const row = i * n;
          for (let b = 0; b < count; b++) {
            const j = boundary[b];
            if (i !== j && !linked[row + j]) {
              links[row + degree[i]++] = j;
              linked[row + j] = 1;
            }
          }
        }
      }
      return influence;
    }

    // Requiring a second distinct predecessor before advancing a wave favors
    // routes that can survive interference. This is a heuristic, not a proof.
    wave(dist, flag, required) {
      const { cells, degree, links, touch, queue, mark } = this;
      const n = cells.length;
      let end = 0;
      mark.fill(0);
      dist.fill(FAR);
      for (let i = 0; i < n; i++) {
        if (!cells[i] && (touch[i] & flag)) {
          dist[i] = 1;
          queue[end++] = i;
        }
      }
      for (let head = 0; head < end; head++) {
        const i = queue[head], row = i * n, limit = row + degree[i];
        for (let k = row; k < limit; k++) {
          const j = links[k];
          if (dist[j] === FAR && ++mark[j] === required) {
            dist[j] = dist[i] + 1;
            queue[end++] = j;
          }
        }
      }
    }

    shapes() {
      const { board, cells, side, component, componentEdges, priority } = this;
      const patterns = board.bridges[side];
      let intact = 0;
      for (let p = 0; p < patterns.length; p++) {
        const item = patterns[p], a = item[0], b = item[1], x = item[2], y = item[3];
        const u = cells[a], v = b < 0 ? side : cells[b];
        if (u && u !== side || v && v !== side || !u && !v) continue;
        if (!u || !v) {
          if (!cells[x] && !cells[y]) priority[u ? b : a] += b < 0 ? 5 : 17;
          continue;
        }
        if (b < 0 ? componentEdges[component[a]] & board.edge[side][x]
          : component[a] === component[b] || componentEdges[component[a]] & componentEdges[component[b]]) continue;
        if (cells[x] === side || cells[y] === side) continue;
        if (!cells[x] && !cells[y]) {
          intact++;
          priority[x] -= 16;
          priority[y] -= 16;
        } else if (!cells[x] || !cells[y]) {
          priority[cells[x] ? y : x] += 86;
        }
      }
      return intact;
    }

    // At distance two, placing i leaves one win for each neighbor that
    // touches the far goal. Two such replies cannot both be blocked in one move.
    forks() {
      const { cells, route, touch, degree, links, priority } = this;
      let move = -1;
      for (let i = 0; i < cells.length; i++) {
        if (cells[i] || route[i] !== 2) continue;
        const far = 3 - touch[i], row = i * cells.length, end = row + degree[i];
        let count = 0;
        for (let k = row; k < end; k++) if (touch[links[k]] & far) count++;
        if (count < 2) continue;
        move = i;
        priority[i] += 230;
        for (let k = row; k < end; k++) if (touch[links[k]] & far) priority[links[k]] += 90;
      }
      return move;
    }

    analyze() {
      const { cells, fromA, fromB, twoA, twoB, route, safeRoute, priority } = this;
      const influence = this.connect();
      this.wave(fromA, 1, 1);
      this.wave(fromB, 2, 1);
      this.wave(twoA, 1, 2);
      this.wave(twoB, 2, 2);
      let shortest = FAR, robust = FAR;
      this.wins = 0;
      this.winningMove = -1;
      for (let i = 0; i < cells.length; i++) {
        if (cells[i]) continue;
        const d = route[i] = fromA[i] + fromB[i] - 1;
        const r = safeRoute[i] = twoA[i] + twoB[i] - 1;
        if (d < shortest) shortest = d;
        if (r < robust) robust = r;
        if (d === 1) {
          this.wins++;
          this.winningMove = i;
        }
      }
      let width = 0, resilientWidth = 0;
      for (let i = 0; i < cells.length; i++) {
        if (cells[i]) continue;
        const d = route[i] - shortest, r = safeRoute[i] - robust;
        const w = d === 0 ? 1 : d === 1 ? 0.24 : d === 2 ? 0.06 : 0;
        const s = robust === FAR ? 0 : r === 0 ? 1 : r === 1 ? 0.28 : r === 2 ? 0.09 : 0;
        width += w;
        resilientWidth += s;
        priority[i] = 49 * w + 35 * s;
      }
      this.fork = shortest === 2 ? this.forks() : -1;
      const bridges = this.shapes();
      this.value = -105 * shortest - 58 * Math.min(shortest + 3, robust)
        + 38 * Math.log1p(width / shortest) + 22 * Math.log1p(resilientWidth / shortest)
        + 29 * bridges + 6 * influence;
    }
  }

  function chooseMove(input, size, side, options = {}) {
    const config = settings[options.level] || settings.normal;
    const budget = Number.isFinite(options.timeMs) ? Math.max(0, options.timeMs) : config.ms;
    const deadline = now() + budget;
    const board = layout(size);
    const cells = Uint8Array.from(input);
    const foe = rules.other(side);
    let remaining = 0;
    for (const cell of cells) if (!cell) remaining++;
    const finished = rules.winningPath(cells, size, side).length ? WIN
      : rules.winningPath(cells, size, foe).length ? -WIN : 0;
    if (finished || !remaining) return { index: -1, depth: 0, nodes: 0, score: finished };

    if (remaining === board.n) {
      // The center is valuable. With the swap rule, offer an edge opening
      // instead, where trading seats is a less obvious choice.
      const mid = Math.floor(size / 2);
      let index = mid * size + mid;
      if (options.pieRule && size >= 5) {
        index = mid + 1;
        if (side === 2) index *= size;
        if (Math.random() < 0.5) index = board.n - 1 - index;
      }
      return { index, depth: 0, nodes: 0, score: 0 };
    }

    const views = [null, new Connection(board, cells, 1), new Connection(board, cells, 2)];
    const moves = Array.from({ length: remaining }, () => new Uint8Array(board.n));
    const weights = new Float32Array(board.n);
    const table = new Map();
    let nodes = 0, rootMove = -1;
    let result = { index: -1, depth: 0, score: 0 };

    // Keep only the best few candidates in opening/middlegame. In small
    // endgames visit every move unless a tactical constraint settles the turn.
    function order(us, them, ply, preferred) {
      const list = moves[ply], left = remaining - ply;
      const limit = left <= 10 ? left : ply === 0 ? config.root : ply === 1 ? config.reply : config.later;
      let count = 0;
      for (let i = 0; i < board.n; i++) {
        if (cells[i]) continue;
        const weight = weights[i] = i === preferred ? 10000 :
          us.priority[i] * 1.05 + them.priority[i] + 9 * board.center[i];
        if (count === limit && weight <= weights[list[count - 1]]) continue;
        let j = Math.min(count, limit - 1);
        while (j > 0 && weight > weights[list[j - 1]]) {
          list[j] = list[j - 1];
          j--;
        }
        list[j] = i;
        if (count < limit) count++;
      }
      return count;
    }

    // The side and ply are fixed by the number of stones added to this root.
    // Keys contain every cell so that transpositions have exact identity.
    function search(depth, ply, player, alpha, beta) {
      if (ply && now() >= deadline) throw expired;
      ++nodes;
      const key = depth > 0 ? String.fromCharCode.apply(null, cells) : null;
      const hit = key && table.get(key);
      if (hit && hit.depth >= depth) {
        if (!hit.bound || hit.bound > 0 && hit.score >= beta || hit.bound < 0 && hit.score <= alpha) {
          return hit.score;
        }
      }
      const opponent = rules.other(player), us = views[player], them = views[opponent];
      us.analyze();
      if (us.wins) {
        if (!ply) rootMove = us.winningMove;
        return WIN - ply - 1;
      }
      them.analyze();
      if (them.wins > 1) {
        if (!ply) rootMove = them.winningMove;
        return -WIN + ply + 2;
      }
      if (!them.wins && us.fork >= 0) {
        if (!ply) rootMove = us.fork;
        return WIN - ply - 3;
      }
      if (!depth && !them.wins) return Math.round(us.value - them.value);

      // Extend forced replies past the horizon. The shared connection buffers
      // may be overwritten by children, so preserve the move list for each ply.
      const list = moves[ply];
      let count;
      if (them.wins) {
        list[0] = them.winningMove;
        count = 1;
      } else {
        count = order(us, them, ply, hit ? hit.move : -1);
      }
      if (!ply) {
        rootMove = list[0];
        if (result.index < 0) result.index = list[0];
      }
      const initialAlpha = alpha;
      let best = -Infinity, move = list[0];
      for (let k = 0; k < count; k++) {
        const i = list[k];
        cells[i] = player;
        let score = -search(Math.max(0, depth - 1), ply + 1, opponent, -beta, -alpha);
        cells[i] = 0;
        if (!ply && config === settings.easy && Math.abs(score) < WIN / 2) {
          score += Math.floor(Math.random() * 121) - 60;
        }
        if (score > best) {
          best = score;
          move = i;
          if (!ply) rootMove = move;
        }
        alpha = Math.max(alpha, best);
        if (alpha >= beta || best >= WIN - ply - 3) break;
      }
      if (key) {
        const bound = best <= initialAlpha ? -1 : best >= beta ? 1 : 0;
        table.set(key, { depth, score: best, move, bound });
      }
      return best;
    }

    // A timeout discards only the unfinished iteration and its private board.
    for (let depth = 1; depth <= Math.min(config.maxDepth, remaining); depth++) {
      try {
        const score = search(depth, 0, side, -Infinity, Infinity);
        result = { index: rootMove, depth, score };
        if (Math.abs(score) > WIN / 2 || now() >= deadline) break;
      } catch (error) {
        if (error !== expired) throw error;
        break;
      }
    }
    return { ...result, nodes };
  }

  function shouldSwap(cells, size) {
    const i = cells.indexOf(1);
    if (i < 0 || cells.length !== size * size) return false;
    for (let j = 0; j < cells.length; j++) if (i !== j && cells[j]) return false;
    const r = Math.floor(i / size), c = i % size;
    // Prefer interior stones away from the acute corners.
    return r > 0 && c > 0 && r < size - 1 && c < size - 1 && layout(size).center[i] > 0.22;
  }

  return Object.freeze({ chooseMove, shouldSwap });
});
