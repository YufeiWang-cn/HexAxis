// Classic script for the page and worker, or a CommonJS module for the tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports =
    factory(require('./rules.js'), require('./search.js'), require('./resistance.js'), require('./virtual.js'));
  else root.HexAI = factory(root.HexRules, root.HexSearch, root.HexResistance, root.HexVirtual);
})(globalThis, function (rules, searchTools, resistance, virtual) {
  'use strict';

  const { WIN, Table, keyOf, solve } = searchTools;
  const FAR = 255;
  const expired = {};
  const now = () => performance.now();
  const geometry = new Map();
  const settings = {
    easy:   { ms: 65,   min: 25,  max: 90,   root: 10, reply: 6,  later: 5, maxDepth: 1 },
    normal: { ms: 340,  min: 120, max: 480,  root: 16, reply: 10, later: 7, maxDepth: 8 },
    hard:   { ms: 1170, min: 400, max: 1550, root: 22, reply: 14, later: 9, maxDepth: 13 }
  };

  // The worker watchdog only needs this upper bound, never a board scan.
  function maxBudgetMs(options = {}) {
    if (Number.isFinite(options.timeMs)) return Math.max(0, options.timeMs);
    const config = settings[options.level] || settings.normal;
    return Number.isFinite(options.maxTimeMs) ? Math.min(config.max, Math.max(0, options.maxTimeMs)) : config.max;
  }

  function budgetMs(options = {}) {
    const config = settings[options.level] || settings.normal;
    const cap = maxBudgetMs(options);
    return Number.isFinite(options.timeMs) ? cap : Math.min(config.ms, cap);
  }

  class SearchBudget {
    constructor(start, options, config, total, remaining) {
      this.start = this.last = start;
      this.config = config;
      this.cap = maxBudgetMs(options);
      this.fixed = Number.isFinite(options.timeMs);
      this.ms = budgetMs(options);
      this.deadline = start + this.ms;
      this.reason = this.fixed ? 'fixed' : 'regular';
      if (remaining === total) this.set(config.min, 'opening');
      else if (remaining <= Math.max(8, total / 4)) this.set(config.ms * 1.1, 'endgame');
      else if (total - remaining <= Math.sqrt(total)) this.set(config.ms * .7, 'opening');
    }

    set(ms, reason) {
      if (this.fixed) return;
      this.ms = Math.min(this.cap, Math.max(this.config.min, Math.round(ms)));
      this.deadline = this.start + this.ms;
      this.reason = reason;
    }

    root(count, contested) {
      if (count === 1) this.set(this.config.min, 'forced');
      else if (contested) this.set(this.config.ms * 1.2, 'contested');
      else if (count <= 5) this.set(this.config.ms * .75, 'narrow');
    }

    // Decide only after saving a complete iteration. An explicit timeMs
    // keeps the original fixed deadline, including for analysis requests.
    another(index, end) {
      if (end >= this.deadline) return false;
      if (this.fixed) return true;
      if (this.reason === 'forced') return false;
      const elapsed = end - this.start, cost = end - this.last;
      const previous = this.cost;
      this.last = end;
      this.cost = cost;
      this.streak = index === this.index ? this.streak + 1 : 1;
      this.index = index;
      if (previous === undefined) return true;
      if (this.streak === 1) this.set(this.cap, 'unstable');
      if (this.streak === 3) {
        this.set(Math.max(Math.ceil(elapsed), this.ms * .75), 'stable');
      }
      // The next depth usually costs more. Bound the observed growth
      // factor so that one unusually cheap iteration cannot dominate.
      const growth = Math.min(3, Math.max(1.1, cost / Math.max(1, previous)));
      return elapsed < this.ms * .35 || end + cost * growth < this.deadline;
    }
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
      this.threatAfter = new Uint8Array(n);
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
    threats(variations) {
      const { cells, route, touch, degree, links, priority, threatAfter, proof } = this;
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
        // Record the shortest attack left after each possible block.
        // A zero marks a defense that hits all threats found so far.
        if (!this.line) threatAfter.fill(0);
        for (let j = 0; j < cells.length; j++) {
          if (cells[j] || j === i || pairA && (j === x || j === y) || pairB && (j === u || j === v)) continue;
          if (!threatAfter[j] || span < threatAfter[j]) threatAfter[j] = span;
        }
        if (variations || !this.line || span < this.line.length) {
          const pv = [i];
          if (needA) pv.push(x, y);
          if (needB) pv.push(u, v);
          if (variations) variations[i] = pv;
          if (!this.line || span < this.line.length) this.line = pv;
        }
      }
    }

    analyze(findThreats = true, variations) {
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
      if (findThreats && (shortest === 2 || shortest === 3)) this.threats(variations);
      const bridges = this.shapes();
      this.value = -105 * shortest - 58 * Math.min(shortest + 3, robust)
        + 38 * Math.log1p(width / shortest) + 22 * Math.log1p(resilientWidth / shortest)
        + 29 * bridges + 6 * influence;
    }
  }

  // Scale a static comparison for the review chart. Only a physical
  // connection reaches an endpoint. This is not a win probability.
  function staticScore(us, them) {
    us.analyze(false);
    them.analyze(false);
    const diff = us.value - them.value;
    const value = Math.round(95 * Math.tanh(Math.abs(diff) / 440));
    return value && diff < 0 ? -value : value;
  }

  function evaluate(input, size) {
    if (rules.winningPath(input, size, 1).length) return 100;
    if (rules.winningPath(input, size, 2).length) return -100;
    const board = layout(size);
    return staticScore(new Connection(board, input, 1), new Connection(board, input, 2));
  }

  // One-ply review from the mover's perspective. Reuse both graph buffers
  // and undo only the new frontier bits before testing the next cell.
  function scoreMoves(input, size, side) {
    const cells = Uint8Array.from(input), foe = rules.other(side);
    const finished = rules.winningPath(cells, size, side).length ? 100
      : rules.winningPath(cells, size, foe).length ? -100 : 0;
    const board = layout(size), scores = new Int8Array(board.n);
    const us = new Connection(board, cells, side), them = new Connection(board, cells, foe);
    for (let i = 0; i < board.n; i++) {
      if (cells[i]) continue;
      if (finished || us.touch[i] === 3) {
        scores[i] = finished || 100;
        continue;
      }
      cells[i] = side;
      const mark = us.extend(i);
      scores[i] = staticScore(us, them);
      us.restore(mark);
      cells[i] = 0;
    }
    return scores;
  }

  function createSearch(capacity = 16384) {
    const table = new Table(capacity);
    return (input, size, side, options) => chooseMove(input, size, side, options, table);
  }

  function chooseMove(input, size, side, options = {}, table = new Table()) {
    table.start();
    const config = settings[options.level] || settings.normal;
    const start = now();
    const board = layout(size);
    const cells = Uint8Array.from(input);
    const foe = rules.other(side);
    const analysis = !!options.analysis;
    const maxChoices = analysis ? 5 : 1;
    let remaining = 0, nodes = 0;
    for (const cell of cells) if (!cell) remaining++;
    const budget = new SearchBudget(start, options, config, board.n, remaining);
    const diagnostics = { scouts: 0, researches: 0, retries: 0, network: false, virtual: false };
    function complete(answer) {
      return { ...answer, nodes, budgetMs: budget.ms, budgetReason: budget.reason,
        stats: { ...diagnostics, hits: table.hits, reused: table.reused, entries: table.entries.size } };
    }
    const finished = rules.winningPath(cells, size, side).length ? WIN
      : rules.winningPath(cells, size, foe).length ? -WIN : 0;
    if (finished || !remaining) {
      budget.set(config.min, 'terminal');
      return complete({ index: -1, depth: 0, score: finished, pv: [], candidates: [] });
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
      const candidates = [{ index, score: 0, pv: [index] }];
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
          candidates.push({ index: i, score: d ? -d : 0, pv: [i] });
        }
        candidates.sort((a, b) => b.score - a.score);
        candidates.length = Math.min(maxChoices, candidates.length);
      }
      return complete({ index, depth: 0, score: 0, pv: [index], candidates });
    }

    const views = [null, new Connection(board, cells, 1), new Connection(board, cells, 2)];
    const enhanced = config !== settings.easy;
    if (remaining <= 8) {
      // A solved root is available even when no new nodes can be searched.
      const exact = solve(cells, side, views, table, remaining, () => {
        if (!enhanced || now() >= budget.deadline) return false;
        nodes++;
        return true;
      }, analysis);
      if (exact) return complete(exact);
    }
    const moves = Array.from({ length: remaining }, () => new Uint8Array(board.n));
    const lines = Array.from({ length: remaining + 1 }, () => []);
    const killers = new Int16Array(remaining).fill(-1);
    const history = [null, new Uint16Array(board.n), new Uint16Array(board.n)];
    const weights = new Float32Array(board.n);
    let result, candidates, solvedBlock = false;

    // Both expensive models run once per root. Current through a vacant
    // cell estimates the cost of losing it, even beyond the shortest path.
    let strategy;
    function plan() {
      const bonus = new Float32Array(board.n);
      if (!enhanced || now() >= budget.deadline) return bonus;
      const ours = resistance.analyze(cells, size, side);
      if (now() >= budget.deadline) return bonus;
      const theirs = resistance.analyze(cells, size, foe);
      diagnostics.network = true;
      for (let i = 0; i < board.n; i++) {
        bonus[i] = 38 * ours.priority[i] + 35 * theirs.priority[i];
      }
      if (config === settings.hard && now() < budget.deadline) {
        const attack = virtual.analyze(cells, size, side);
        if (now() >= budget.deadline) return bonus;
        const defense = virtual.analyze(cells, size, foe);
        diagnostics.virtual = true;
        for (let i = 0; i < board.n; i++) bonus[i] += attack.priority[i] + .9 * defense.priority[i];
      }
      return bonus;
    }

    // Widen for open positions and narrow as the board fills. Exact tactical
    // defenses and bridge repairs survive both filters, including at depth.
    function order(us, them, ply, preferred) {
      const list = moves[ply], left = remaining - ply;
      const width = ply === 0 ? config.root : ply === 1 ? config.reply : config.later;
      const limit = left <= 10 ? left : Math.ceil(width * (0.65 + 0.35 * left / board.n));
      if (!ply && !strategy) strategy = plan();
      const staticRoot = !ply && !result;
      let count = 0, protectedCount = 0;
      for (let i = 0; i < board.n; i++) {
        if (cells[i] || them.line && them.threatAfter[i]) continue;
        const keep = them.line || us.tactical[i] || them.tactical[i] || i === preferred;
        const weight = weights[i] = us.priority[i] * 1.05 + them.priority[i] + 9 * board.center[i]
          + (ply ? Math.min(28, history[us.side][i] / 3) : strategy[i])
          + (staticRoot ? 0 : i === preferred ? 10000 : i === killers[ply] ? 40 : 0);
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

    // Across roots, selective entries only order moves. Solved distances
    // are relative to the stored position and must be adjusted for ply.
    function search(depth, ply, player, alpha, beta) {
      if (ply && now() >= budget.deadline) throw expired;
      ++nodes;
      const line = lines[ply];
      line.length = 0;
      const key = depth > 0 ? keyOf(cells, player) : null;
      const hit = key && table.get(key);
      if (ply && hit?.solved) {
        line.push(...hit.pv);
        return hit.score - Math.sign(hit.score) * ply;
      }
      if (ply && hit && hit.generation === table.generation && hit.depth >= depth) {
        if (!hit.bound || hit.bound > 0 && hit.score >= beta || hit.bound < 0 && hit.score <= alpha) {
          if (hit.pv) line.push(...hit.pv);
          else line.push(hit.move);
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
          if (candidates.length < maxChoices) candidates.push({ index: i, score: WIN - 1, pv: [i] });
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
        // We cannot win now and every other move loses on their next turn.
        // Only this immediate block can inherit the exact child result.
        // Probe before descending: depth one and zero time skip child keys.
        if (!ply && left <= 9) {
          cells[first] = player;
          const reply = table.get(keyOf(cells, opponent));
          cells[first] = 0;
          if (reply?.solved && reply.bound === 0 && reply.depth === left - 1 &&
              reply.pv.length === WIN - Math.abs(reply.score)) {
            solvedBlock = true;
            line.push(first, ...reply.pv);
            return -reply.score + Math.sign(reply.score);
          }
        }
        list[0] = first;
        count = 1;
      } else {
        const variations = !ply && analysis ? [] : null;
        us.analyze(true, variations);
        if (us.line) {
          line.push(...us.line);
          if (!ply && analysis) {
            for (const length of [3, 5]) {
              for (let i = 0; i < board.n && candidates.length < maxChoices; i++) {
                if (us.proof[i] === length) candidates.push({ index: i, score: WIN - length, pv: variations[i] });
              }
            }
          }
          return WIN - ply - line.length;
        }
        them.analyze();
        if (!depth && !them.line) {
          let score = us.value - them.value;
          // Use full conductance on the shallow pass only. Deeper leaves
          // use the cheaper connection evaluator to preserve depth.
          if (enhanced && ply === 1) {
            const a = resistance.analyze(cells, size, player).conductance;
            if (now() >= budget.deadline) throw expired;
            const b = resistance.analyze(cells, size, opponent).conductance;
            score += 135 * (a - b) / (a + b + 1e-6);
          }
          return Math.round(score);
        }
        count = order(us, them, ply, hit ? hit.move : -1);
        if (!count) {
          // All moves lose. Stop every three-ply fork if we can leave
          // only a five-ply bridge attack. Count the block itself too.
          const delay = them.threatAfter.indexOf(5);
          const block = delay >= 0 ? delay : them.line[0];
          const lossPly = ply + 1 + them.threatAfter[block];
          line.push(block);
          if (analysis) {
            // Show one surviving reply. Occupying an empty cell cannot
            // change which existing enemy stones reach the edges.
            cells[block] = player;
            them.analyze();
            cells[block] = 0;
            if (them.line) line.push(...them.line);
          }
          return -WIN + lossPly;
        }
        selective = !them.line && count < left;
      }
      if (!ply && !result) {
        // The root already has threat proofs and ordered candidates.
        // A broad, closely matched field merits time beyond the baseline.
        const close = count >= 10 && budget.reason !== 'opening' && weights[list[0]] - weights[list[2]] <= 12;
        budget.root(count, first < 0 && (them.line || close));
        // Anchor a depth-zero ranking to the static position estimate.
        // A high priority can mean an urgent defense, not a winning move.
        const fallback = [];
        const baseline = first >= 0 ? 0 : us.value - them.value - weights[list[0]];
        for (let k = 0; k < Math.min(maxChoices, count); k++) {
          const index = list[k];
          fallback.push({ index, score: first >= 0 ? 0 : Math.round(baseline + weights[index]), pv: [index] });
        }
        result = { ...fallback[0], depth: 0, pv: [list[0]], candidates: fallback };
        // Only promote the cached move after saving the static ranking.
        // Search order bonuses must never appear in the displayed scores.
        if (hit) {
          const pos = list.indexOf(hit.move);
          if (pos > 0 && pos < count) {
            list.copyWithin(1, 0, pos);
            list[0] = hit.move;
          }
        }
      }

      const initialAlpha = alpha;
      let best = -Infinity, move = list[0];
      // Ranking and randomization both need comparable scores. A bound
      // from a pruned reply could otherwise win after the noise is added.
      const compare = !ply && analysis;
      const noisy = !ply && !analysis && config === settings.easy;
      const fullWindow = compare || noisy;
      for (let k = 0; k < count; k++) {
        const i = list[k];
        cells[i] = player;
        const checkpoint = us.extend(i);
        const childDepth = Math.max(0, depth - 1);
        let score;
        if (k && !fullWindow && alpha + 1 < beta && Number.isFinite(alpha)) {
          // Principal variation search: only pay for the full window
          // when a challenger improves the bound without cutting off.
          diagnostics.scouts++;
          score = -search(childDepth, ply + 1, opponent, -alpha - 1, -alpha);
          if (score > alpha && score < beta) {
            diagnostics.researches++;
            score = -search(childDepth, ply + 1, opponent, -beta, -alpha);
          }
        } else {
          score = -search(childDepth, ply + 1, opponent, -beta, fullWindow ? Infinity : -alpha);
        }
        us.restore(checkpoint);
        cells[i] = 0;
        if (noisy && Math.abs(score) < WIN / 2) {
          score += Math.floor(Math.random() * 121) - 60;
        }
        if (compare) candidates.push({ index: i, score, pv: [i, ...lines[ply + 1]] });
        if (score > best) {
          best = score;
          move = i;
          line.length = 0;
          line.push(i, ...lines[ply + 1]);
        }
        alpha = Math.max(alpha, best);
        if (alpha >= beta) {
          killers[ply] = i;
          const row = history[player];
          row[i] = Math.min(1024, row[i] + depth * depth);
          break;
        }
      }
      // A filtered list can prove a win, but cannot prove a loss: an omitted
      // defense might work. Keep such scores out of the solved range.
      if (selective && best < -WIN / 2) best = -WIN / 4;
      if (key) {
        const bound = best <= initialAlpha ? -1 : best >= beta ? 1 : 0;
        table.put(key, { depth, score: best, move, bound, pv: bound ? null : line.slice() });
      }
      return best;
    }

    // A timeout discards only the unfinished iteration and its private board.
    for (let depth = 1; depth <= Math.min(config.maxDepth, remaining); depth++) {
      try {
        candidates = [];
        let score;
        if (!analysis && depth > 1 && Math.abs(result.score) < WIN / 4) {
          const lower = result.score - 96, upper = result.score + 96;
          score = search(depth, 0, side, lower, upper);
          if (score <= lower || score >= upper) {
            diagnostics.retries++;
            score = search(depth, 0, side, -Infinity, Infinity);
          }
        } else {
          score = search(depth, 0, side, -Infinity, Infinity);
        }
        const pv = lines[0].slice(), index = pv[0];
        if (solvedBlock) {
          budget.set(config.min, 'forced');
          return complete({ index, depth: pv.length, score, pv, solved: true,
            candidates: [{ index, score, pv: pv.slice() }] });
        }
        if (!candidates.length) candidates.push({ index, score, pv });
        candidates.sort((a, b) => b.score - a.score);
        candidates.length = Math.min(maxChoices, candidates.length);
        if (score === -WIN / 4) {
          for (const choice of candidates) choice.score = Math.max(score, choice.score);
        }
        result = { index, depth, score, pv, candidates };
        if (Math.abs(score) > WIN / 2) {
          if (nodes === 1) budget.set(config.min, 'forced');
          break;
        }
        if (!budget.another(index, now())) break;
      } catch (error) {
        if (error !== expired) throw error;
        break;
      }
    }
    return complete(result);
  }

  function shouldSwap(cells, size) {
    const i = cells.indexOf(1);
    if (i < 0 || cells.length !== size * size) return false;
    for (let j = 0; j < cells.length; j++) if (i !== j && cells[j]) return false;
    const r = Math.floor(i / size), c = i % size;
    // Prefer interior stones away from the acute corners.
    return r > 0 && c > 0 && r < size - 1 && c < size - 1 && layout(size).center[i] > 0.22;
  }

  return Object.freeze({ chooseMove, createSearch, shouldSwap, budgetMs, maxBudgetMs, evaluate, scoreMoves });
});
