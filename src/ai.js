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

  function budgetMs(options = {}) {
    const config = settings[options.level] || settings.normal;
    return Number.isFinite(options.timeMs) ? Math.max(0, options.timeMs) : config.ms;
  }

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
    // Enumerate length-two walks, not all pairs on the board. A second
    // distinct walk to the same non-neighbor completes a bridge template.
    const first = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      for (const x of adj[i]) {
        for (const j of adj[x]) {
          if (j <= i || adj[i].includes(j)) continue;
          if (first[j]) {
            const item = [i, j, first[j] - 1, x];
            bridges[1].push(item);
            bridges[2].push(item);
          } else first[j] = x + 1;
        }
      }
      for (const x of adj[i]) for (const j of adj[x]) first[j] = 0;
      for (const side of [1, 2]) {
        const flags = edge[side];
        if (flags[i]) continue;
        const shared = adj[i].filter(k => flags[k]);
        if (shared.length === 2 && flags[shared[0]] === flags[shared[1]]) {
          bridges[side].push([i, -1, shared[0], shared[1]]);
        }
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
      this.touch = board.edge[side].slice();
      this.changes = new Uint16Array(2 * n);
      this.cursor = 0;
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
      this.tactical = new Uint8Array(n);
      this.mustPlay = new Uint8Array(n);
      this.proof = new Uint8Array(n);
      for (let i = 0; i < n; i++) if (cells[i] === side) this.extend(i);
      this.cursor = 0;
    }

    // A bit in touch[i] means an edge already reaches i or its neighbor
    // through this color. Only a stone on that frontier can extend it.
    // Each bit changes at most once along a branch, even on a long chain.
    extend(start) {
      const { touch, queue, cells, side, changes, board: { adj, n } } = this;
      const checkpoint = this.cursor;
      if (!touch[start]) return checkpoint;
      for (let bit = 1; bit <= 2; bit++) {
        if (!(touch[start] & bit)) continue;
        let end = 1;
        queue[0] = start;
        for (let head = 0; head < end; head++) {
          const row = adj[queue[head]];
          for (let k = 0; k < row.length; k++) {
            const j = row[k];
            if (touch[j] & bit) continue;
            changes[this.cursor++] = bit === 1 ? j : n + j;
            touch[j] |= bit;
            if (cells[j] === side) queue[end++] = j;
          }
        }
      }
      return checkpoint;
    }

    restore(checkpoint) {
      const { n } = this.board;
      while (this.cursor > checkpoint) {
        const change = this.changes[--this.cursor];
        if (change < n) this.touch[change] ^= 1;
        else this.touch[change - n] ^= 2;
      }
    }

    connect() {
      const { cells, side, degree, links, linked, queue, component,
        componentEdges, boundary, mark } = this;
      const { n, adj, edge, center } = this.board;
      degree.fill(0);
      linked.fill(0);
      component.fill(0);
      mark.fill(0);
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
      const { board, cells, side, component, componentEdges, priority, tactical } = this;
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
          const repair = cells[x] ? y : x;
          priority[repair] += 86;
          tactical[repair] = 1;
        }
      }
      return intact;
    }

    // After playing i, each goal must either touch i or have two distinct
    // empty connectors to it. These neighbors can be far apart on the board:
    // links includes paths through stones. No connector may serve both arms.
    // Answer an intrusion in a pair by taking its mate, otherwise complete
    // either arm. A three-cell fork and a five-cell bridge chain both follow.
    threats() {
      const { cells, route, touch, degree, links, priority, mustPlay, proof } = this;
      this.line = null;
      proof.fill(0);
      for (let i = 0; i < cells.length; i++) {
        if (cells[i] || route[i] > 3 || touch[i] === 3) continue;
        const row = i * cells.length, end = row + degree[i];
        let a = 0, b = 0, x, y, u, v;
        for (let k = row; k < end; k++) {
          const j = links[k];
          if (touch[j] === 1) {
            if (++a === 1) x = j;
            else if (a === 2) y = j;
          } else if (touch[j] === 2) {
            if (++b === 1) u = j;
            else if (b === 2) v = j;
          }
        }
        const needA = !(touch[i] & 1), needB = !(touch[i] & 2);
        if (needA && a < 2 || needB && b < 2) continue;
        const span = proof[i] = touch[i] ? 3 : 5;
        priority[i] += span === 3 ? 230 : 180;

        // A defense must intersect EVERY winning carrier. With three or
        // more alternatives, taking only one connector never stops that arm.
        const pairA = needA && a === 2, pairB = needB && b === 2;
        if (!this.line) mustPlay.fill(1);
        for (let j = 0; j < cells.length; j++) {
          if (j === i || pairA && (j === x || j === y) || pairB && (j === u || j === v)) continue;
          mustPlay[j] = 0;
        }
        if (!this.line || span < this.line.length) {
          this.line = [i];
          if (needA) this.line.push(x, y);
          if (needB) this.line.push(u, v);
        }
      }
    }

    analyze(findThreats = true) {
      const { cells, fromA, fromB, twoA, twoB, route, safeRoute, priority } = this;
      const influence = this.connect();
      this.wave(fromA, 1, 1);
      this.wave(fromB, 2, 1);
      this.wave(twoA, 1, 2);
      this.wave(twoB, 2, 2);
      let shortest = FAR, robust = FAR;
      this.tactical.fill(0);
      for (let i = 0; i < cells.length; i++) {
        if (cells[i]) continue;
        const d = route[i] = fromA[i] + fromB[i] - 1;
        const r = safeRoute[i] = twoA[i] + twoB[i] - 1;
        if (d < shortest) shortest = d;
        if (r < robust) robust = r;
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
      this.line = null;
      if (findThreats && (shortest === 2 || shortest === 3)) this.threats();
      const bridges = this.shapes();
      this.value = -105 * shortest - 58 * Math.min(shortest + 3, robust)
        + 38 * Math.log1p(width / shortest) + 22 * Math.log1p(resilientWidth / shortest)
        + 29 * bridges + 6 * influence;
    }
  }

  // Scale a static comparison for the review chart. Only a physical
  // connection reaches an endpoint. This is not a win probability.
  function evaluate(input, size) {
    if (rules.winningPath(input, size, 1).length) return 100;
    if (rules.winningPath(input, size, 2).length) return -100;
    const board = layout(size);
    const red = new Connection(board, input, 1), blue = new Connection(board, input, 2);
    red.analyze(false);
    blue.analyze(false);
    const diff = red.value - blue.value;
    const value = Math.round(95 * Math.tanh(Math.abs(diff) / 440));
    return value && diff < 0 ? -value : value;
  }

  function chooseMove(input, size, side, options = {}) {
    const config = settings[options.level] || settings.normal;
    const deadline = now() + budgetMs(options);
    const board = layout(size);
    const cells = Uint8Array.from(input);
    const foe = rules.other(side);
    const analysis = !!options.analysis;
    const maxChoices = analysis ? 5 : 1;
    let remaining = 0, nodes = 0;
    for (const cell of cells) if (!cell) remaining++;
    const finished = rules.winningPath(cells, size, side).length ? WIN
      : rules.winningPath(cells, size, foe).length ? -WIN : 0;
    if (finished || !remaining) {
      return { index: -1, depth: 0, nodes, score: finished, pv: [], candidates: [] };
    }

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
      const candidates = [{ index, score: 0 }];
      if (analysis) {
        // Rank alternatives by distance to the policy opening or its rotation.
        const partner = board.n - 1 - index;
        for (let i = 0; i < board.n; i++) {
          if (i === index) continue;
          const distance = j => {
            const dr = Math.floor(i / size) - Math.floor(j / size), dc = i % size - j % size;
            return Math.max(Math.abs(dr), Math.abs(dc), Math.abs(dr + dc));
          };
          const d = Math.min(distance(index), distance(partner));
          candidates.push({ index: i, score: d ? -d : 0 });
        }
        candidates.sort((a, b) => b.score - a.score);
        candidates.length = Math.min(maxChoices, candidates.length);
      }
      return { index, depth: 0, nodes, score: 0, pv: [index], candidates };
    }

    const views = [null, new Connection(board, cells, 1), new Connection(board, cells, 2)];
    const moves = Array.from({ length: remaining }, () => new Uint8Array(board.n));
    const lines = Array.from({ length: remaining + 1 }, () => []);
    const killers = new Int16Array(remaining).fill(-1);
    const weights = new Float32Array(board.n);
    const table = new Map();
    let result, candidates;

    // Widen for open positions and narrow as the board fills. Exact tactical
    // defenses and bridge repairs survive both filters, including at depth.
    function order(us, them, ply, preferred) {
      const list = moves[ply], left = remaining - ply;
      const width = ply === 0 ? config.root : ply === 1 ? config.reply : config.later;
      const limit = left <= 10 ? left : Math.ceil(width * (0.65 + 0.35 * left / board.n));
      let count = 0, protectedCount = 0;
      for (let i = 0; i < board.n; i++) {
        if (cells[i] || them.line && !them.mustPlay[i]) continue;
        const keep = them.line || us.tactical[i] || them.tactical[i] || i === preferred;
        const weight = weights[i] = us.priority[i] * 1.05 + them.priority[i] + 9 * board.center[i]
          + (i === preferred ? 10000 : i === killers[ply] ? 40 : 0);
        // Keep all tactical moves plus the best ordinary moves. Remove the
        // weakest ordinary choice if a better one arrives at a full list.
        let end = count;
        if (!keep && count - protectedCount >= limit) {
          do { end--; } while (us.tactical[list[end]] || them.tactical[list[end]] || list[end] === preferred);
          if (weight <= weights[list[end]]) continue;
        } else {
          count++;
          if (keep) protectedCount++;
        }
        while (end > 0 && weight > weights[list[end - 1]]) {
          list[end] = list[end - 1];
          end--;
        }
        list[end] = i;
      }
      return count;
    }

    // Only the side and ply associated with this root can reach a given
    // board. Never interpret a transposition bound as an exact variation.
    function search(depth, ply, player, alpha, beta) {
      if (ply && now() >= deadline) throw expired;
      ++nodes;
      const line = lines[ply];
      line.length = 0;
      const key = depth > 0 ? String.fromCharCode.apply(null, cells) : null;
      const hit = key && table.get(key);
      if (hit && hit.depth >= depth) {
        if (!hit.bound || hit.bound > 0 && hit.score >= beta || hit.bound < 0 && hit.score <= alpha) {
          line.push(hit.move);
          return hit.score;
        }
      }
      const opponent = rules.other(player), us = views[player], them = views[opponent];
      const list = moves[ply], left = remaining - ply;
      let first = -1, second = -1;
      // Most forced moves need no graph construction or distance waves.
      for (let i = 0; i < board.n; i++) {
        if (cells[i]) continue;
        if (us.touch[i] === 3) {
          if (!line.length) line.push(i);
          if (ply || !analysis) return WIN - ply - 1;
          if (candidates.length < maxChoices) candidates.push({ index: i, score: WIN - 1 });
        }
        if (them.touch[i] === 3) {
          if (first < 0) first = i;
          else second = i;
        }
      }
      if (line.length) return WIN - ply - 1;
      if (second >= 0) {
        line.push(first, second);
        return -WIN + ply + 2;
      }

      let count, selective = false;
      if (first >= 0) {
        list[0] = first;
        count = 1;
      } else {
        us.analyze();
        if (us.line) {
          line.push(...us.line);
          if (!ply && analysis) {
            for (const length of [3, 5]) {
              for (let i = 0; i < board.n && candidates.length < maxChoices; i++) {
                if (us.proof[i] === length) candidates.push({ index: i, score: WIN - length });
              }
            }
          }
          return WIN - ply - line.length;
        }
        them.analyze();
        if (!depth && !them.line) return Math.round(us.value - them.value);
        count = order(us, them, ply, hit ? hit.move : -1);
        if (!count) {
          // No move intersects all opposing threats. At least one survives.
          const block = them.line[0];
          line.push(block);
          if (!ply && analysis) {
            // Show one surviving reply. Occupying an empty cell cannot
            // change which existing enemy stones reach the edges.
            cells[block] = player;
            them.analyze();
            cells[block] = 0;
            if (them.line) line.push(...them.line);
          }
          return -WIN + ply + 6;
        }
        selective = !them.line && count < left;
      }
      if (!ply && !result) {
        // Anchor a depth-zero ranking to the static position estimate.
        // A high priority can mean an urgent defense, not a winning move.
        const fallback = [];
        const baseline = first >= 0 ? 0 : us.value - them.value - weights[list[0]];
        for (let k = 0; k < Math.min(maxChoices, count); k++) {
          const index = list[k];
          fallback.push({ index, score: first >= 0 ? 0 : Math.round(baseline + weights[index]) });
        }
        result = { ...fallback[0], depth: 0, pv: [list[0]], candidates: fallback };
      }

      const initialAlpha = alpha;
      let best = -Infinity, move = list[0];
      // Full windows at the analysis root give each displayed option a
      // comparable score. Normal play retains alpha-beta pruning here too.
      const compare = !ply && analysis;
      for (let k = 0; k < count; k++) {
        const i = list[k];
        cells[i] = player;
        const checkpoint = us.extend(i);
        let score = -search(Math.max(0, depth - 1), ply + 1, opponent, -beta, compare ? Infinity : -alpha);
        us.restore(checkpoint);
        cells[i] = 0;
        if (!ply && config === settings.easy && !analysis && Math.abs(score) < WIN / 2) {
          score += Math.floor(Math.random() * 121) - 60;
        }
        if (compare) candidates.push({ index: i, score });
        if (score > best) {
          best = score;
          move = i;
          line.length = 0;
          line.push(i, ...lines[ply + 1]);
        }
        alpha = Math.max(alpha, best);
        if (alpha >= beta) {
          killers[ply] = i;
          break;
        }
      }
      // A filtered list can prove a win, but cannot prove a loss: an omitted
      // defense might work. Keep such scores out of the solved range.
      if (selective && best < -WIN / 2) best = -WIN / 4;
      if (key) {
        const bound = best <= initialAlpha ? -1 : best >= beta ? 1 : 0;
        table.set(key, { depth, score: best, move, bound });
      }
      return best;
    }

    // A timeout discards only the unfinished iteration and its private board.
    for (let depth = 1; depth <= Math.min(config.maxDepth, remaining); depth++) {
      try {
        candidates = [];
        const score = search(depth, 0, side, -Infinity, Infinity);
        const pv = lines[0].slice(), index = pv[0];
        if (!candidates.length) candidates.push({ index, score });
        candidates.sort((a, b) => b.score - a.score);
        candidates.length = Math.min(maxChoices, candidates.length);
        if (score === -WIN / 4) {
          for (const choice of candidates) choice.score = Math.max(score, choice.score);
        }
        result = { index, depth, score, pv, candidates };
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

  return Object.freeze({ chooseMove, shouldSwap, budgetMs, evaluate });
});
