// Classic script for the page and worker, or a CommonJS module for the tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports =
    factory(require('./rules.js'), require('./search.js'), require('./resistance.js'), require('./virtual.js'));
  else root.HexAI = factory(root.HexRules, root.HexSearch, root.HexResistance, root.HexVirtual);
  root.HexOffline?.register('ai', factory);
})(globalThis, function (rules, searchTools, resistance, virtual) {
  'use strict';

  const { WIN, Table, keyOf, MAX_EXACT, cachedChildren, solve, prove, proveFrontier, createChildProbe } = searchTools;
  // An outcome certificate is not a distance-to-win score.
  const PROVEN = 750000;
  const MAX_REVIEW = 36;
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

  // Interpolate between the short and deep review presets, rounding work
  // down to the frontier's clock interval. Reports verify the same limits.
  function reviewLimits(ms) {
    const growth = Math.max(0, Math.min(1, (ms - 350) / (2000 - 350)));
    return { timeMs: 90 + Math.floor(90 * growth), cap: 32768 + 128 * Math.floor(256 * growth) };
  }

  // The frontier debits work in blocks of 128. Keep a small base slice
  // and grow it gradually, even across adjacent review time presets.
  function replyLimit(ms, remaining, cap) {
    const base = remaining === 33 ? 768 : 1536;
    // Reserve the first 100 ms for ranking and ordinary continuations.
    // Allow two more clock blocks per additional whole millisecond,
    // keeping one millisecond for dispatch and recovery.
    const blocks = Math.max(0, Math.floor(ms - 100) - 1);
    return Math.min(cap, 4096, base + 256 * blocks);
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
    another(index, end, onlySurvivor, gap) {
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
      // Require a repeated leader and an exact comparison of the top two.
      if (this.streak === 2) {
        if (onlySurvivor || gap !== null && gap >= 160) {
          this.set(Math.max(Math.ceil(elapsed), this.ms * .9), 'clear');
        } else if (gap !== null && gap <= 16) this.set(this.ms * 1.08, 'close');
      }
      if (this.streak === 3) {
        this.set(Math.max(Math.ceil(elapsed), this.ms * .75), 'stable');
      }
      // The next depth usually costs more. Bound the observed growth
      // factor so that one unusually cheap iteration cannot dominate.
      const growth = Math.min(3, Math.max(1.1, cost / Math.max(1, previous)));
      // When the leader flips in hard play, use the remaining budget to
      // recheck both leaders even if a whole wider iteration may not fit.
      // A partial iteration can still supply an independent refutation.
      const disputed = this.config === settings.hard && this.streak === 1;
      return elapsed < this.ms * .35 || end + cost * (disputed ? 1 : growth) < this.deadline;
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

  // Calibrate the swap decision to this board's connection scale. Use
  // rotational pairs so that the orientation cannot change the decision.
  const openings = new Map();
  function opening(size) {
    if (openings.has(size)) return openings.get(size);
    const n = size * size, scores = scoreMoves(new Uint8Array(n), size, 1);
    const value = i => (scores[i] + scores[n - 1 - i]) / 2;
    const threshold = (value(0) + value(Math.floor(n / 2))) / 2;
    const distance = i => Math.abs(threshold - value(i));
    const offers = Array.from({ length: n }, (_, i) => i)
      .sort((a, b) => distance(a) - distance(b) || a - b);
    const policy = { value, threshold, offers, distance };
    openings.set(size, policy);
    return policy;
  }

  function createSearch(capacity = 16384) {
    const table = new Table(capacity);
    return (input, size, side, options) => chooseMove(input, size, side, options, table);
  }

  function chooseMove(input, size, side, options = {}, table = new Table(), reviewReply = false) {
    // Rechecks must not confirm a verdict by reading it back. Isolate
    // both exact and selective entries, leaving the live game cache intact.
    if (options.analysis && options.independentReview) table = new Table(table.capacity);
    table.start();
    const config = settings[options.level] || settings.normal;
    const start = now();
    const board = layout(size);
    const cells = Uint8Array.from(input);
    const foe = rules.other(side);
    const analysis = !!options.analysis;
    const played = analysis && Number.isInteger(options.played) && cells[options.played] === 0
      ? options.played : -1;
    const maxChoices = analysis ? 5 : 1;
    let remaining = 0, nodes = 0;
    for (const cell of cells) if (!cell) remaining++;
    const budget = new SearchBudget(start, options, config, board.n, remaining);
    const enhanced = config !== settings.easy;
    const frontierCap = Number.isFinite(options.frontierNodeLimit)
      ? Math.floor(options.frontierNodeLimit / 128) * 128 : Infinity;
    const continuation = enhanced && remaining >= 27 && remaining <= 32 && frontierCap > 0;
    const extended = continuation && remaining > 27;
    const wideReview = enhanced && remaining >= 33 && remaining <= MAX_REVIEW && played >= 0 && frontierCap > 0;
    const outcomeKey = table.capacity && remaining > MAX_EXACT + 1 && remaining <= MAX_REVIEW
      ? size + ':' + Number(!!options.pieRule) + ':' + keyOf(cells, side) : null;
    const iterations = [];
    const proofs = new Map();
    const tried = new Set();
    const paused = new Map();
    const saturated = new Set();
    let rankedProbes = false;
    let carrier = [], pairs = [], mustPlay = [], counter, immediate;
    const diagnostics = { scouts: 0, researches: 0, retries: 0, shortlistChecks: 0, network: false, virtual: false,
      mustPlay: null, dfpnNodes: 0, bitNodes: 0, childProbes: 0, continuationProbes: 0,
      reusedProofs: 0, upgradedProofs: 0, playedProbes: 0, playedResumes: 0, probeLog: [],
      deadCells: 0, verifiedGap: null, widenedBy: 0,
      provedMoves: 0, recovered: false, switches: 0, pairChecks: 0, virtualProbes: 0, replyMasks: 0 };
    // A completed child proves the outcome of that move even when the
    // parent iteration (and its ranking or optimal distance) never finishes.
    const detail = p => p.virtualWitness ? 3 : p.pairs?.length ? 2 : p.carrier?.length ? 1 : 0;
    function register(proof) {
      const old = proofs.get(proof.index);
      if (old?.proofType === 'exact') return;
      if (old?.reusedProof && old.proven === proof.proven) {
        // A reused outcome can acquire a complete plan during this search.
        // Replace the whole witness, never splice two different variations.
        if (detail(old) > detail(proof) ||
            detail(old) === detail(proof) && old.pv.length >= proof.pv.length) return;
        proof = { ...proof, reusedProof: true };
        diagnostics.upgradedProofs++;
      }
      proofs.set(proof.index, { ...proof, score: proof.score ?? (proof.proven === side ? PROVEN : -PROVEN) });
    }
    function retain(index, proven, reply, score, cached = false) {
      if (!proven || proofs.has(index)) return;
      register({ index, proven, pv: [index, ...reply], proofType: score === undefined ? 'search' : 'exact', score,
        ...(cached ? { reusedProof: true } : {}) });
    }
    // At 33–36 vacancies place the requested stone on a private board.
    // The child has no requested move, so this never recurses to another
    // review. Both phases share one attempt and the parent's work ceiling.
    function reviewChild(phase) {
      if (!wideReview || diagnostics.childReview || proofs.has(played) || immediate || counter) return;
      const begin = now(), spare = budget.deadline - begin;
      if (spare <= 8) return;
      // Even long requests share the parent's work cap and may spend
      // at most half its unconsumed time.
      const limits = reviewLimits(budget.ms);
      const cap = Math.min(limits.cap, frontierCap - diagnostics.bitNodes);
      if (cap < 128) return;
      const time = cap <= 8192 ? 50 : limits.timeMs;
      // Protect the next root iteration in a close race among mandatory
      // defenses. Only shorten a check for an undecided candidate within
      // one aspiration window of neutral. Clear outliers need their own
      // refutation. These scores allocate time only, never decide outcomes.
      const ranked = result.candidates;
      const close = remaining >= 35 && phase === 'iteration' && !result.proven &&
        restriction && mustPlay.length <= maxChoices && ranked.length >= 2 &&
        ranked[0].score - ranked[1].score <= 32 &&
        ranked.some(c => c.index === played && Math.abs(c.score) <= 96);
      const after = Uint8Array.from(input);
      after[played] = side;
      const child = chooseMove(after, size, foe, { level: options.level, analysis: true,
        timeMs: Math.min(time, spare * (close ? .1 : .5)), frontierNodeLimit: cap }, undefined, remaining > 33);
      nodes += child.nodes;
      diagnostics.bitNodes += child.stats.bitNodes;
      diagnostics.playedProbes++;
      const proven = child.index >= 0 && child.proven || 0;
      const stop = proven ? 'proved' : child.stats.bitNodes >= cap ? 'limit' :
        now() - begin >= child.budgetMs ? 'time' : 'incomplete';
      diagnostics.childReview = { index: played, remaining: remaining - 1, phase, limit: cap, stop,
        budgetMs: child.budgetMs, nodes: child.nodes, bitNodes: child.stats.bitNodes,
        proven, proofType: proven ? child.proofType : null };
      if (child.stats.replies) diagnostics.childReview.replies = child.stats.replies;
      if (!proven) return;
      const pv = [played, ...child.pv];
      const plan = proven === foe && child.carrier?.length
        ? { carrier: child.carrier, pairs: child.pairs || [] } : {};
      register({ index: played, proven, proofType: child.proofType, pv, ...plan });
    }
    function complete(answer) {
      if (!analysis) answer.candidates.length = Math.min(1, answer.candidates.length);
      diagnostics.provedMoves = proofs.size;
      if (answer.solved) {
        answer.proven = answer.score > 0 ? side : foe;
        answer.proofType = 'exact';
      }
      if (answer.proven && answer.index >= 0) {
        const first = answer.candidates.find(c => c.index === answer.index);
        if (first) Object.assign(first, { proven: answer.proven, proofType: answer.proofType });
      }
      if (analysis) {
        // The ranked five are a presentation limit. Publish all settled
        // children independently, including cached moves and an interrupted
        // solver's siblings. Never attach a parent distance to a child.
        for (const proof of [...(answer.proofs || []), ...answer.candidates, answer.played]) {
          if (proof?.proven && (!proofs.has(proof.index) || proof.carrier?.length)) register(proof);
        }
        if (immediate && !proofs.has(played)) register(immediate);
        // A fast tactical or virtual win often ends the root search before
        // any continuation probes. Spend only unused review time on the
        // missing played move. Never borrow time from play or the next job.
        if (wideReview && answer.proven && answer.index >= 0) reviewChild('finish');
        if (continuation && frontierCap > diagnostics.bitNodes && answer.proven &&
            played >= 0 && played !== answer.index && !proofs.has(played)) {
          const begin = now();
          const spare = budget.deadline - begin;
          // Widen only after the root is secure. A short review can finish
          // proofs just beyond 32K; longer reviews can resume a hard child.
          const until = begin + Math.min(256, spare * .55);
          const allowance = Math.min(262144, Math.max(32768, Math.floor(spare * 3) * 128));
          if (until > begin) probe(played, until, allowance, 'supplement');
        }
        if (answer.proven && answer.index >= 0) {
          const { index, score, proven, proofType, pv } = answer;
          const known = proofs.get(index);
          const witness = carrier.length ? { carrier, pairs } : {};
          // A recovered child can already own a full virtual plan even
          // when this root has no separate virtual threat to reconstruct.
          if (!known?.virtualWitness && !(known?.carrier?.length && !carrier.length)) {
            register({ index, score, proven, proofType, pv, ...witness });
          }
          const best = proofs.get(index);
          if (best?.proven === proven && best.proofType === 'virtual') {
            answer.pv = best.pv.slice();
            carrier = best.carrier || [];
            pairs = best.pairs || [];
            answer.candidates[0].pv = answer.pv.slice();
          }
        }
        answer.proofs = Array.from(proofs.values(), proof => ({ ...proof, pv: proof.pv.slice() }));
        diagnostics.provedMoves = proofs.size;
        answer.carrier = carrier;
        answer.pairs = pairs;
        answer.mustPlay = mustPlay;
        answer.iterations = iterations;
        const recorded = proofs.get(played);
        // A move's distance can be known even when the best possible
        // distance from the parent is not. Keep that distinction on replay.
        if (recorded?.proofType === 'exact' || recorded?.virtualWitness || recorded?.reusedProof) {
          answer.played = { ...recorded, pv: recorded.pv.slice() };
        } else if (played >= 0 && answer.proven && answer.index === played) {
          answer.played = { index: played, score: answer.score, pv: answer.pv.slice(),
            proven: answer.proven, proofType: answer.proofType, carrier, pairs };
        } else if (played >= 0 && !answer.played?.proven) {
          if (recorded) answer.played = { ...recorded, pv: recorded.pv.slice() };
        }
        // The extra proof pass may refute a highly ranked static move.
        // Don't show two different evaluations of that move in one review.
        if (answer.played?.proven && played !== answer.index && !answer.solved &&
            answer.played.score <= answer.score) {
          answer.candidates = answer.candidates.map(c => c.index === played ? answer.played : c)
            .sort((a, b) => b.score - a.score);
        }
        if (!diagnostics.recovered && iterations.length && iterations.at(-1).depth === answer.depth) {
          // A virtual or endgame proof can supersede the heuristic leader.
          Object.assign(iterations.at(-1), { index: answer.index, score: answer.score });
        }
      }
      // Exact children may come from an earlier position, even when the
      // root itself was solved afresh. Count distinct cached moves only.
      if (remaining <= MAX_EXACT + 1) {
        for (const line of [answer, ...answer.candidates, answer.played]) {
          if (line?.proven && proofs.get(line.index)?.reusedProof) line.reusedProof = true;
        }
        diagnostics.reusedProofs = [...proofs.values()].filter(p => p.reusedProof).length;
      }
      if (outcomeKey) {
        if (answer.proven && answer.index >= 0 && !proofs.has(answer.index)) register(answer);
        // Distinguish an independently cached verdict from the current
        // measurement. The score history remains local to this invocation.
        for (const line of [answer, ...answer.candidates, answer.played]) {
          if (!line?.proven) continue;
          const known = proofs.get(line.index);
          if (known?.proven !== line.proven) continue;
          if (known.reusedProof) {
            line.reusedProof = true;
            line.pv = known.pv.slice();
            line.proofType = known.proofType;
            if (known.carrier) line.carrier = known.carrier;
            if (known.pairs) line.pairs = known.pairs;
          }
          if (known.virtualWitness) line.virtualWitness = known.virtualWitness;
        }
        table.remember(outcomeKey, proofs, answer.proven === foe ? answer.index : undefined);
      }
      return { ...answer, nodes, budgetMs: budget.ms, budgetReason: budget.reason,
        stats: { ...diagnostics, hits: table.hits, reused: table.reused, entries: table.entries.size } };
    }
    const finished = rules.winningPath(cells, size, side).length ? WIN
      : rules.winningPath(cells, size, foe).length ? -WIN : 0;
    if (finished || !remaining) {
      budget.set(config.min, 'terminal');
      return complete({ index: -1, depth: 0, score: finished, pv: [], candidates: [],
        proven: finished > 0 ? side : foe, proofType: 'terminal' });
    }

    if (remaining === board.n) {
      // Offer a move close to the swap threshold. Keep analysis reproducible.
      if (options.pieRule && size >= 5) {
        const { offers, distance } = opening(size);
        const first = offers[0], best = distance(first);
        const pick = !analysis && Math.random() < .5 ? board.n - 1 - first : first;
        const candidates = (analysis ? offers.slice(0, maxChoices) : [pick]).map(i => {
          const index = side === 1 ? i : i % size * size + Math.floor(i / size);
          return { index, score: best - distance(i), pv: [index] };
        });
        return complete({ ...candidates[0], depth: 0, candidates });
      }
      const mid = Math.floor(size / 2);
      const index = mid * size + mid;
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
    // Keep direct wins and missed blocks even when omitted from a shortlist.
    // Capture them before a deadline can interrupt a descendant's mutations.
    if (played >= 0) {
      if (views[side].touch[played] === 3) {
        immediate = { index: played, score: WIN - 1, pv: [played], proven: side, proofType: 'tactic' };
      } else {
        const reply = views[foe].touch.findIndex((flags, i) => flags === 3 && !cells[i] && i !== played);
        if (reply !== -1) immediate = { index: played, score: -WIN + 2, pv: [played, reply],
          proven: foe, proofType: 'tactic' };
      }
    }
    const warm = outcomeKey && table.recall(outcomeKey);
    if (warm) {
      for (const proof of warm.proofs) register({ ...proof, reusedProof: true });
      diagnostics.reusedProofs = proofs.size;
    }
    cachedChildren(cells, side, table, remaining, (i, winner, line, score) => retain(i, winner, line, score, true));
    if (remaining <= MAX_EXACT) {
      // A solved root is available even when no new nodes can be searched.
      // Above eight empties reserve time for a proof-only attempt and a
      // normal search. A failed distance search publishes no partial root.
      const share = remaining <= 8 ? 1 : remaining === 9 ? .75 :
        remaining === 10 ? .5 : remaining === 11 ? .35 : .22;
      const until = start + budget.ms * share;
      const exact = solve(cells, side, views, table, remaining, () => {
        if (!enhanced || now() >= until) return false;
        nodes++;
        return true;
      }, analysis, played, retain);
      if (exact) {
        if (exact.forced && nodes <= 1) budget.set(config.min, 'forced');
        return complete(exact);
      }
    }
    const moves = Array.from({ length: remaining }, () => new Uint8Array(board.n));
    const lines = Array.from({ length: remaining + 1 }, () => []);
    // Keep proof provenance separate from the numeric search score. In
    // particular, a fail-high bound or a filtered loss cannot prove a game.
    const winners = new Uint8Array(remaining + 1);
    const killers = new Int16Array(remaining).fill(-1);
    const history = [null, new Uint16Array(board.n), new Uint16Array(board.n)];
    const weights = new Float32Array(board.n);
    let result, candidates, actual, solvedBlock = false, onlySurvivor = false;
    let restriction, certificate, verifyPair, fallback, challenger = -1;
    const shortlist = analysis && config === settings.hard && size >= 9 && remaining > 26 &&
      !options.fullWindow;
    let compareLeaders = false, previousLeaders = [], iterationDeadline;

    // At 27–32 vacancies place a few candidates before solving the replies.
    // Share one work and wall-clock budget, while reserving time for PVS.
    // Build from the original position, even when a timed-out descendant
    // has left the private search board partially filled.
    function probe(index, until, ceiling, phase = 'candidate') {
      if (proofs.has(index) || saturated.has(index)) return;
      const supplement = phase === 'supplement' || phase === 'resume';
      const offset = diagnostics.bitNodes;
      const cap = Math.min(ceiling, Math.floor((frontierCap - offset) / 128) * 128);
      if (cap <= 0 || now() >= until) return;
      tried.add(index);
      diagnostics.childProbes++;
      if (extended) diagnostics.continuationProbes++;
      if (supplement) diagnostics.playedProbes++;
      let run = paused.get(index);
      const resumed = !!run;
      if (!run) {
        const after = Uint8Array.from(input);
        after[index] = side;
        run = createChildProbe(after, foe);
      } else if (index === played) diagnostics.playedResumes++;
      const verdict = run(visits => {
        nodes += offset + visits - diagnostics.bitNodes;
        diagnostics.bitNodes = offset + visits;
        if (visits >= cap) return false;
        return now() < until;
      });
      const visits = diagnostics.bitNodes - offset;
      if (run.saturated) saturated.add(index);
      diagnostics.probeLog.push({ index, visits, resumed, supplement, phase, entries: run.entries,
        stop: verdict ? 'proved' : run.saturated ? 'capacity' : visits >= cap ? 'limit' : 'time' });
      if (!verdict && !run.saturated && !supplement &&
          (phase === 'stage' || phase === 'static' || index === played ||
            phase === 'counter' && diagnostics.bitNodes < frontierCap)) paused.set(index, run);
      else paused.delete(index);
      if (verdict) retain(index, verdict.winner, verdict.pv);
      return verdict;
    }

    // Keep virtual ordering hints local to this root. An interrupted PVS
    // can leave stones on its private board, so always use the input here.
    let hints, tactical = -1;
    function attacks(index) {
      if (hints?.has(index)) return hints.get(index);
      if (budget.deadline - now() < 12) return;
      const after = Uint8Array.from(input);
      after[index] = side;
      const info = virtual.analyze(after, size, side);
      (hints ??= new Map()).set(index, info);
      return info;
    }

    function quietLeader() {
      const info = attacks(fallback[0].index);
      return info && !info.connection && !info.threats.length;
    }

    function displaced(leaders) {
      return !restriction && leaders.length >= 2 &&
        !leaders.slice(0, 2).some(c => c.index === fallback[0].index);
    }

    // With no complete second ranking, look for a move that threatens
    // two distinct keys, or a counter to a newly promoted first-pass
    // leader. Overlapping carriers do not establish a forced win.
    function tacticalOrder(leaders) {
      if (restriction || config !== settings.hard || frontierCap < 24576) return -1;
      if (!extended && (!displaced(leaders) || !quietLeader())) return -1;
      for (const { index } of extended ? leaders : leaders.slice(2)) {
        if (proofs.has(index)) continue;
        const info = attacks(index);
        if (!info) break;
        if (extended ? new Set(info.threats.map(t => t.key)).size > 1 :
            info.threats.some(t => t.key === leaders[0].index || t.key === leaders[1].index)) return index;
      }
      return -1;
    }

    // No ordering heuristic can eliminate an unsearched defense. A
    // refutation promotes its winning reply for a probe of its own.
    function probeChildren(early = false) {
      rankedProbes = true;
      // When the second pass timed out after staging the static leader,
      // continue its saved tree first. A completed ranking still gets to
      // replace that leader. Keep time for recovery and the actual move.
      const resumeAnchor = early && paused.has(fallback[0].index);
      // Earlier ranks only order probes. They cannot establish a value or
      // overrule a completed proof. At wider roots, revisit a move that
      // climbed at least two places into the top three. In a narrower race,
      // consider taking the opponent's reply or keeping a static leader
      // that survived both rankings when the two iterations disagree.
      const ranked = extended ? [...result.candidates, ...previousLeaders] : [];
      const rising = extended && result.candidates.slice(0, 3).find((c, k) =>
        k && previousLeaders.slice(k + 2).some(m => m.index === c.index));
      const reply = result.pv[1], anchor = fallback[0].index;
      const block = !extended && previousLeaders.slice(2).some(c => c.index === reply);
      const stable = !extended && challenger >= 0 && previousLeaders.some(c => c.index === anchor) &&
        result.candidates.some(c => c.index === anchor);
      const leaders = analysis ? result.candidates : previousLeaders;
      const narrow = restriction && mustPlay.length < 12;
      const staticReview = narrow && !result.depth && mustPlay.includes(played);
      if (early && result.depth && tactical < 0) tactical = tacticalOrder(leaders);
      // Check the block while time is still available. Keep the same
      // ordering if its independent proof later runs out of time.
      if (!analysis && block && displaced(leaders) && !proofs.has(reply) &&
          attacks(reply)?.threats.some(t => t.key === result.index)) tactical = reply;
      // Protect the top two defenses on an incomplete ranking. Reserve a
      // longer slice if an actual defense or a prior leader needs testing.
      const share = early && tactical >= 0 || resumeAnchor ? .9 : staticReview || block ? .85 : extended ? .72 : .55;
      const start = now(), until = start + (budget.deadline - start) * share;
      let queue;
      if (early) {
        queue = [anchor, result.index, leaders[1]?.index ?? -1, played,
          ...leaders.slice(2).map(c => c.index), ...mustPlay];
        if (tactical >= 0) queue.unshift(tactical, played);
      } else if (staticReview) {
        queue = [anchor, fallback[1]?.index ?? -1, played, ...fallback.slice(2).map(c => c.index)];
      } else if (restriction && rising) {
        // A fast rise within a forced set can still be a losing reply.
        // Test the static block and the previous pair before chasing it.
        queue = [anchor, result.index, challenger, previousLeaders[1]?.index ?? -1, played,
          ...ranked.map(c => c.index), ...mustPlay];
      } else {
        queue = [block ? reply : -1, stable ? anchor : -1, rising?.index ?? -1,
          result.index, remaining >= 31 ? challenger : played, remaining >= 31 ? played : challenger,
          ...ranked.map(c => c.index), ...fallback.map(c => c.index)];
      }
      let won = false;
      // Include every move in a small proved intersection, even if a
      // short first pass ranked only five. Keep one slot for an outside
      // recorded move. Both time and node ceilings still apply.
      const limit = narrow ? mustPlay.length + 1 : 6;
      // Share a slow opening slice between up to three distinct leaders.
      // Preserve the memo for deeper passes only on this root. Small fixed
      // work budgets still go to the first candidate in priority order.
      if (early && !resumeAnchor && tactical < 0 && frontierCap >= 24576) {
        for (const index of new Set(queue.slice(0, 3))) {
          if (index < 0 || proofs.has(index) || tried.has(index) || tried.size >= limit) continue;
          const verdict = probe(index, until, narrow ? 1024 : 4096, 'stage');
          if (verdict?.winner === side) { won = true; break; }
          // A quick refutation has already resolved the race between the
          // first pair. Give the surviving defense an uninterrupted pass.
          if (narrow && verdict) break;
        }
      }
      const split = early && restriction && !narrow && frontierCap >= 24576;
      const revisited = new Set();
      let promoted = block ? reply : -1;
      while (queue.length) {
        const index = queue.shift();
        if (index < 0 || revisited.has(index) || proofs.has(index)) continue;
        // The played move already leaves a virtual win. In a narrow,
        // unfinished ranking search the viable defenses before spending
        // the slice on a second explanation of the same refutation.
        if (index === played && counter && !won && narrow && result.depth < 2) continue;
        if (tried.size >= limit && !paused.has(index)) continue;
        revisited.add(index);
        if (won && index !== played && (!extended || index !== result.index && index !== challenger)) continue;
        // Keep a wide review request from monopolizing the first slice.
        // If unresolved, let one more leader run before resuming the same
        // tree. A newly promoted reply gets its own short ordering pass.
        const priority = !won && index === promoted && index !== played;
        let verdict;
        if (split && !won && !tried.has(index) && (priority || index === played)) {
          verdict = probe(index, until, priority ? 1024 : 4096, 'stage');
          if (index === played && paused.has(played) && queue.length) {
            queue.splice(1, 0, index);
            revisited.delete(index);
            continue;
          }
        }
        // A wide forced set already staged its counter. Bound this pass
        // and resume on the same memo even when it hit the local work cap.
        const allowance = split && priority ? 5120 : 98304;
        if (!verdict) verdict = probe(index, until, allowance, priority ? 'counter' : 'candidate');
        // A counter can run out of local time just short of a verdict.
        // Reuse only its own memo once, still inside both global limits.
        if (!verdict && priority && paused.has(index)) {
          const begin = now();
          verdict = probe(index, begin + (budget.deadline - begin) * .65, 32768, 'reply');
        }
        if (!tried.has(index)) break;
        if (!verdict) continue;
        if (verdict.winner === side) won = true;
        // Promote refutations inside wide forced sets and when an open
        // ranking was cut short. The point needs a fresh proof as our move.
        else if ((!extended || restriction && !narrow || early && !restriction) && verdict.pv.length &&
            (!restriction || mustPlay.includes(verdict.pv[0]))) {
          promoted = verdict.pv[0];
          queue.unshift(promoted);
        }
      }
      // An unresolved root might use the entire rest of its budget on the
      // next depth. Resume a paused review request first, keeping a tail for
      // PVS. Only a winning child (or full coverage) can settle the root.
      if (!won && paused.has(played)) {
        const begin = now();
        probe(played, Math.max(until, begin + (budget.deadline - begin) * .65), 131072, 'resume');
      }
      for (const index of paused.keys()) if (index !== played) paused.delete(index);
      recover();
      if (certificate || result.proven) return;
      // When the initial leader was refuted, a proved reply to the
      // played move may also be the surviving static runner-up.
      if (split && proofs.get(anchor)?.proven === foe && promoted === fallback[1]?.index &&
          proofs.get(played)?.pv[1] === promoted) tactical = promoted;
      if (tactical >= 0 && tried.has(tactical) && !proofs.has(tactical)) {
        const estimate = fallback.find(c => c.index === tactical);
        if (!estimate || estimate.proven) return;
        // This is a static recommendation, not a new depth or a score
        // comparable with the measured ranking. Retain every real proof.
        diagnostics.recovered = true;
        diagnostics.tactical = tactical;
        result = { ...estimate, depth: 0, candidates: [estimate] };
      }
    }

    function recover() {
      if (!proofs.size || certificate || result.proven) return;
      // The first cache hit need not be the fastest known win. Select the
      // same witness as the recovered ranking, independent of cache order.
      const win = Array.from(proofs.values()).filter(c => c.proven === side)
        .sort((a, b) => b.score - a.score)[0];
      if (win) {
        certificate = { winner: side, type: win.proofType === 'exact' ? 'search' : win.proofType,
          move: win.index, pv: win.pv };
        diagnostics.recovered = true;
      }
      // Reconcile only completed proofs. Ordinary scores from different
      // depths are never compared. If the entire old shortlist is refuted,
      // go back to the full static ranking, not another known losing move.
      const rank = choices => choices.map(c => ({ ...(proofs.get(c.index) || c) }))
        .sort((a, b) => b.score - a.score).slice(0, maxChoices);
      let choices = rank(result.candidates);
      if (!win && choices[0].proven === foe) {
        diagnostics.recovered = true;
        choices = rank(fallback);
        result = { depth: 0, ...choices[0], candidates: choices };
        // Only a proved threat intersection can stand in for all free
        // squares. Each move outside it already loses to a known threat.
        // The static shortlist alone never establishes this coverage.
        const covered = restriction && mustPlay.length &&
          mustPlay.every(index => proofs.get(index)?.proven === foe);
        if (result.proven && !covered && proofs.size !== remaining) {
          delete result.proven;
          delete result.proofType;
          delete result.reusedProof;
          delete result.virtualWitness;
        }
      } else {
        if (result.index !== choices[0].index) diagnostics.recovered = true;
        Object.assign(result, choices[0], { candidates: choices });
      }
      // Even if all siblings were refuted, recovery only certifies the
      // outcome. A child's exact distance belongs in the evidence map.
      if (result.proofType === 'exact') result.proofType = 'search';
    }

    // Keep an independently proved strategy even if a shallow static
    // estimate prefers a different move, or the first iteration expires.
    function certified(answer) {
      if (!answer.played?.proven && proofs.has(played)) answer.played = proofs.get(played);
      if (counter) {
        const after = input.slice();
        after[played] = side;
        const line = virtual.witness(after, size, foe, counter, () => now() < budget.deadline);
        const example = { ...line, pv: [played, ...line.pv] };
        const known = proofs.get(played);
        if (known?.proven === foe && known.proofType === 'search') {
          // Both demonstrate the same refutation. Preserve the searched
          // continuation and present the virtual connection separately.
          known.virtualWitness ??= example;
          // Legacy consumers verify pairs against pv[1]. Expose the plan
          // there too only when the two lines share its actual key.
          if (known.pv[1] === known.virtualWitness.pv[1]) {
            known.carrier = known.virtualWitness.carrier;
            known.pairs = known.virtualWitness.pairs;
          }
          answer.played = known;
        } else {
          answer.played = { ...example, index: played,
            proven: foe, proofType: 'virtual', score: -PROVEN };
        }
      }
      if (!certificate) return answer;
      const { winner, type, move, threat } = certificate;
      if (certificate.played) {
        answer.played = { ...certificate.played,
          score: certificate.played.proven === side ? PROVEN : -PROVEN };
      }
      if (answer.proven === side && winner === side && answer.index !== move) return answer;
      const index = move ?? answer.index;
      const choice = answer.candidates.find(c => c.index === index);
      let pv = certificate.pv;
      if (analysis && threat) {
        ({ carrier, pairs, pv } = virtual.witness(input, size, side, threat, () => now() < budget.deadline));
      }
      // The proof witness can differ from the line at the last search
      // depth. Never attach that other line's mate distance to it.
      const score = winner === side ? PROVEN : -PROVEN;
      const best = { index, score, pv: pv || choice?.pv || [index], proven: winner, proofType: type };
      // A root certificate can outlive an interrupted first ranking. Keep
      // the completed siblings in that ranking instead of their static score.
      const rest = answer.candidates.filter(c => c.index !== index)
        .map(c => c.proven ? c : proofs.get(c.index) || c)
        // A capped score cannot carry an exact distance. The original
        // uncapped entry stays available in proofs and for the played move.
        .map(c => c.score > score ? { ...c, score,
          ...(c.proofType === 'exact' ? { proofType: 'search' } : {}) } : c)
        .sort((a, b) => b.score - a.score);
      if (answer.played?.index === index) answer.played = best;
      else if (answer.played && answer.played.score > score) answer.played = { ...answer.played, score };
      return { ...answer, ...best, proven: winner, proofType: type,
        candidates: [best, ...rest].slice(0, maxChoices) };
    }

    // Both expensive models run once per root. Current through a vacant
    // cell estimates the cost of losing it, even beyond the shortest path.
    let strategy;
    function plan(them) {
      const bonus = new Float32Array(board.n);
      // An enclosed cell cannot join new groups if each color already
      // belongs to a single adjacent component. Demote it only in ordering.
      if (enhanced && remaining > 10 && !them.line) {
        for (let i = 0; i < board.n; i++) {
          if (cells[i] || board.adj[i].length !== 6) continue;
          let red = 0, blue = 0;
          const enclosed = board.adj[i].every(j => {
            if (!cells[j]) return false;
            const group = views[cells[j]].component[j];
            if (cells[j] === 1) return (red ||= group) === group;
            return (blue ||= group) === group;
          });
          if (enclosed) {
            diagnostics.deadCells++;
            bonus[i] -= 512;
          }
        }
      }
      if (!enhanced || now() >= budget.deadline) return bonus;
      const ours = resistance.analyze(cells, size, side);
      if (now() >= budget.deadline) return bonus;
      const theirs = resistance.analyze(cells, size, foe);
      diagnostics.network = true;
      for (let i = 0; i < board.n; i++) {
        bonus[i] += 38 * ours.priority[i] + 35 * theirs.priority[i];
      }
      if ((config === settings.hard || board.n - remaining > size) && now() < budget.deadline) {
        const attack = virtual.analyze(cells, size, side);
        diagnostics.virtual = true;
        const key = attack.threats[0]?.key ?? attack.connection?.[0];
        if (key !== undefined) certificate = { winner: side, type: 'virtual', move: key,
          threat: attack.threats[0] || { key, carrier: attack.connection } };
        if (now() >= budget.deadline) return bonus;
        const defense = virtual.analyze(cells, size, foe);
        const mask = virtual.mustPlay(defense.threats, board.n);
        // Intersect independent long-range threats with the local forks.
        // Neither the priority weights nor the absence of a link is proof.
        const legalDefense = i => !them.line || !them.threatAfter[i];
        if (certificate && (defense.connection || !legalDefense(key) || mask && !mask[key])) {
          // Inconsistent certificates must never justify a cutoff.
          certificate = null;
          return bonus;
        }
        if (played >= 0) counter = defense.threats.find(t => !t.carrier.includes(played));
        if (defense.connection || mask && !mask.some((ok, i) => ok && legalDefense(i))) {
          certificate = { winner: foe, type: 'virtual' };
        } else if (mask) {
          restriction = mask;
          mustPlay = Array.from(mask.keys()).filter(i => mask[i] && legalDefense(i));
          diagnostics.mustPlay = mustPlay.length;
        }
        for (let i = 0; i < board.n; i++) bonus[i] += attack.priority[i] + .9 * defense.priority[i];
      }
      return bonus;
    }

    // On wide boards a change of leader can hide a forcing reply several
    // bridges away. Rebuild both players' virtual links *after* each disputed
    // move. Only a full link or enemy winning key settles that child. A
    // nonempty threat intersection merely narrows the next reply list.
    const replyMasks = new Map(), examined = new Set();
    function recheck(index, limit = 4) {
      if (index < 0 || examined.size >= limit || examined.has(index) || proofs.has(index) ||
          budget.deadline - now() < 12) return;
      examined.add(index);
      diagnostics.virtualProbes++;
      const after = input.slice();
      after[index] = side;
      const attack = virtual.analyze(after, size, side);
      if (now() >= budget.deadline) return false;
      const defense = virtual.analyze(after, size, foe);
      const threat = defense.threats[0] || (defense.connection?.length
        ? { key: defense.connection[0], carrier: defense.connection } : null);
      if (attack.connection && threat) return true;
      if (attack.connection) {
        const key = { key: index, carrier: [index, ...attack.connection].sort((a, b) => a - b) };
        const line = analysis ? virtual.witness(input, size, side, key, () => now() < budget.deadline)
          : { pv: [index] };
        register({ ...line, index, proven: side, proofType: 'virtual' });
      } else if (threat) {
        const line = analysis ? virtual.witness(after, size, foe, threat, () => now() < budget.deadline)
          : { pv: [threat.key] };
        register({ ...line, index, proven: foe, proofType: 'virtual', pv: [index, ...line.pv] });
      } else {
        const mask = virtual.mustPlay(attack.threats, board.n);
        if (mask?.some(Boolean)) {
          replyMasks.set(index, mask);
          diagnostics.replyMasks++;
        }
      }
      return true;
    }

    // A wide review reaches 33–35 cells after the actual move. A single
    // winning reply refutes it. Proving it wins requires an exhaustive set
    // of defenses, never just the top ranked replies.
    function verifyReplies() {
      const block = views[foe].touch.findIndex((flags, i) => flags === 3 && !input[i]);
      const forced = block >= 0 ? [block] : mustPlay.length <= 9 ? mustPlay : [];
      const leaders = result.candidates.map(c => c.index);
      const replies = forced.length
        ? [...new Set([...leaders.filter(i => forced.includes(i)), ...forced])]
        : leaders.slice(0, 2);
      const begin = now(), until = begin + (budget.deadline - begin) * .65;
      const limit = replyLimit(budget.ms, remaining, frontierCap);
      const entries = replies.map(index => ({ index, method: 'skipped', winner: 0 }));
      const trace = diagnostics.replies = { required: forced.length, checked: 0, solved: 0, probes: 0,
        limit, entries };
      function probeReply(entry, share) {
        const cap = limit - diagnostics.bitNodes;
        if (cap < 128) return;
        // A single outstanding defense can settle an otherwise complete
        // set. Spend the tail only after another nested check succeeded.
        const last = remaining > 33 && trace.probes && trace.solved + 1 === forced.length;
        const deadline = last ? budget.deadline - (budget.deadline - begin) * .06 : until;
        const time = Math.min(deadline - now(), budget.ms * share);
        if (time < 3) return;
        const next = Uint8Array.from(input);
        next[entry.index] = side;
        const answer = chooseMove(next, size, foe, { level: options.level,
          analysis: true, timeMs: time, frontierNodeLimit: cap }, undefined, last ? 'last' : remaining > 33);
        trace.probes++;
        entry.method = 'probe';
        nodes += answer.nodes;
        diagnostics.bitNodes += answer.stats.bitNodes;
        if (answer.proven) retain(entry.index, answer.proven, answer.pv);
      }
      function settle(entry) {
        entry.winner = proofs.get(entry.index)?.proven || 0;
        if (!entry.winner) return false;
        trace.solved++;
        if (entry.winner !== side) return false;
        recover();
        return true;
      }
      for (const entry of entries) {
        if (now() >= until) break;
        if (proofs.has(entry.index)) entry.method = 'known';
        else {
          const checked = recheck(entry.index, 9);
          if (checked !== undefined) nodes++;
          if (checked) entry.method = 'virtual';
          if (remaining === 33 && !proofs.has(entry.index)) probeReply(entry, .18);
        }
        if (entry.method !== 'skipped') trace.checked++;
        if (settle(entry)) return;
      }
      // Check cheap virtual refutations across the WHOLE set before
      // spending time on a deeper line. Each child has one fewer empty
      // cell. At 33 the next probe is handled by the bitboard search.
      if (remaining > 33 && forced.length && trace.checked === entries.length) {
        for (const entry of entries) {
          if (entry.winner) continue;
          probeReply(entry, .55);
          if (settle(entry)) return;
        }
      }
      if (forced.length && forced.every(i => proofs.get(i)?.proven === foe)) {
        const move = forced.includes(result.index) ? result.index : forced[0];
        certificate = { winner: foe, type: 'search', move, pv: proofs.get(move).pv };
      }
    }

    // Widen for open positions and narrow as the board fills. Exact tactical
    // defenses and bridge repairs survive both filters, including at depth.
    function order(us, them, ply, preferred, depth, responses) {
      const list = moves[ply], left = remaining - ply;
      const width = ply === 0 ? config.root : ply === 1 ? config.reply : config.later;
      // Reconsider excluded quiet moves at deeper roots. Tactical carriers
      // keep their protection, and descendants keep the normal PVS width.
      const extra = !ply && config === settings.hard && !them.line && !restriction && left > 10
        ? Math.min(6, Math.max(0, depth - 2) * 2) : 0;
      // When the proof pass has refuted several moves, keep all still
      // eligible root defenses in reach, even on a large, crowded board.
      const full = left <= 10 || !ply && left <= (enhanced ? 26 : MAX_EXACT + 1) && proofs.size > 0;
      const limit = full ? left : Math.ceil(width * (0.65 + 0.35 * left / board.n)) + extra;
      if (extra) diagnostics.widenedBy = extra;
      if (!ply && !strategy) strategy = plan(them);
      const staticRoot = !ply && !result;
      const keep = i => responses || them.line || us.tactical[i] || them.tactical[i] || i === preferred ||
        !ply && (restriction || i === certificate?.move || i === played || i === challenger);
      let count = 0, protectedCount = 0;
      for (let i = 0; i < board.n; i++) {
        if (cells[i] || them.line && them.threatAfter[i]) continue;
        if (responses && !responses[i]) continue;
        if (!ply && restriction && !restriction[i]) continue;
        const weight = weights[i] = us.priority[i] * 1.05 + them.priority[i] + 9 * board.center[i]
          + (ply ? Math.min(28, history[us.side][i] / 3) : strategy[i])
          + (staticRoot ? 0 : i === preferred ? 10000 : !ply && i === challenger ? 5000 : i === killers[ply] ? 40 : 0);
        // Keep all tactical moves plus the best ordinary moves. Remove the
        // weakest ordinary choice if a better one arrives at a full list.
        let end = count;
        const protectedMove = keep(i);
        if (!protectedMove && count - protectedCount >= limit) {
          do { end--; } while (keep(list[end]));
          if (weight <= weights[list[end]]) continue;
        } else {
          count++;
          if (protectedMove) protectedCount++;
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
    function search(depth, ply, player, alpha, beta, responses) {
      if (ply && now() >= (iterationDeadline ?? budget.deadline)) throw expired;
      ++nodes;
      const line = lines[ply];
      line.length = 0;
      winners[ply] = 0;
      const key = depth > 0 ? keyOf(cells, player) : null;
      const hit = key && table.get(key);
      if (ply && hit?.solved) {
        winners[ply] = hit.score > 0 ? player : rules.other(player);
        line.push(...hit.pv);
        return hit.score - Math.sign(hit.score) * ply;
      }
      if (ply && hit && hit.generation === table.generation && hit.depth >= depth) {
        if (!hit.bound || hit.bound > 0 && hit.score >= beta || hit.bound < 0 && hit.score <= alpha) {
          winners[ply] = hit.winner || 0;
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
          winners[ply] = player;
          if (!line.length) line.push(i);
          if (ply || !analysis) return WIN - ply - 1;
          if (candidates.length < maxChoices) candidates.push({ index: i, score: WIN - 1, pv: [i],
            proven: player, proofType: 'tactic' });
        }
        if (them.touch[i] === 3) {
          if (first < 0) first = i;
          else second = i;
        }
      }
      if (line.length) return WIN - ply - 1;
      if (second >= 0) {
        winners[ply] = opponent;
        line.push(first, second);
        return -WIN + ply + 2;
      }

      let count, selective = false;
      if (first >= 0) {
        // We cannot win now and every other move loses on their next turn.
        // Only this immediate block can inherit the exact child result.
        // Probe before descending: depth one and zero time skip child keys.
        if (!ply && proofs.get(first)?.proofType === 'exact') {
          const block = proofs.get(first);
          solvedBlock = true;
          line.push(...block.pv);
          return block.score;
        }
        list[0] = first;
        count = 1;
      } else {
        const variations = !ply && analysis ? [] : null;
        us.analyze(true, variations);
        if (us.line) {
          winners[ply] = player;
          line.push(...us.line);
          if (!ply && analysis) {
            for (const length of [3, 5]) {
              for (let i = 0; i < board.n && candidates.length < maxChoices; i++) {
                if (us.proof[i] === length) candidates.push({ index: i, score: WIN - length, pv: variations[i],
                  proven: player, proofType: 'tactic' });
              }
            }
            if (variations[played]) actual = { index: played, score: WIN - us.proof[played],
              pv: variations[played].slice(), proven: player, proofType: 'tactic' };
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
        // The local fork detector already has its own complete set of
        // defenses and loss witness. Do not mix it with a distant mask.
        if (them.line) responses = null;
        count = order(us, them, ply, hit ? hit.move : -1, depth, responses);
        if (!count) {
          winners[ply] = opponent;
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
        selective = !responses && !them.line && (ply || !restriction) && count < left;
      }
      if (!ply && !result) {
        // The root already has threat proofs and ordered candidates.
        // A broad, closely matched field merits time beyond the baseline.
        const close = count >= 10 && budget.reason !== 'opening' && weights[list[0]] - weights[list[2]] <= 12;
        budget.root(count, first < 0 && (them.line || close));
        // Give the proof search only part of the remaining budget. Its
        // preferred list may be selective, but the proof tree never is.
        if (!certificate && enhanced && remaining >= 17 && remaining <= 26) {
          // Above 19 vacancies, try the active root moves first. Reserve an
          // increasing fraction for PVS as the proof tree gets broader.
          const share = remaining <= 20 ? .65 : remaining === 21 ? .45 :
            remaining <= 23 ? .3 : remaining === 24 ? .22 : .16;
          const begin = now(), until = begin + (budget.deadline - begin) * share;
          // An optional work ceiling makes fixed-node comparisons possible.
          // Round down to the frontier's clock interval and keep its deadline.
          if (until > begin && frontierCap > 0) certificate = proveFrontier(cells, side, played, visits => {
            nodes += visits - diagnostics.bitNodes;
            diagnostics.bitNodes = visits;
            return now() < until && visits < frontierCap;
          }, register, remaining > 19 ? list.subarray(0, count) : null);
        } else if (!certificate && enhanced && remaining > 8 && remaining <= 16) {
          // With more empty cells the proof tree grows faster, so reserve
          // more of the clock for fallback iterative deepening.
          const share = remaining <= 12 ? .45 : remaining <= 14 ? .35 : .25;
          const begin = now(), until = begin + (budget.deadline - begin) * share;
          if (until > begin) certificate = prove(cells, side, views, list.subarray(0, count), () => {
            if (now() >= until) return false;
            diagnostics.dfpnNodes++;
            nodes++;
            return true;
          }, register);
        }
        if (!certificate && proofs.size && selective && count < left) {
          // The first ordering runs before we know which moves will be
          // refuted. Rebuild it once to include previously omitted moves.
          count = order(us, them, ply, -1, depth);
          selective = count < left;
        }
        // Anchor the depth-zero ranking to the static position estimate.
        // If a first iteration expires, keep proved refutations below all
        // unresolved defenses, including those outside the initial top five.
        fallback = [];
        const baseline = first >= 0 ? 0 : us.value - them.value - weights[list[0]];
        for (let k = 0; k < count; k++) {
          const index = list[k];
          fallback.push(proofs.get(index) ||
            { index, score: first >= 0 ? 0 : Math.round(baseline + weights[index]), pv: [index] });
        }
        if (proofs.size) fallback.sort((a, b) => b.score - a.score);
        const leader = fallback[0];
        result = { index: leader.index, score: leader.score, depth: 0, pv: leader.pv.slice(),
          candidates: fallback.slice(0, maxChoices) };
        if (warm && !certificate) {
          const loss = proofs.get(warm.loss);
          if (loss?.proven === foe) {
            certificate = { winner: foe, type: loss.proofType, move: loss.index, pv: loss.pv };
          } else recover();
        }
        // A narrow forced defense or a very slow setup may not leave time
        // for two passes. Otherwise stage the static leader only: a pause
        // must not suppress a later probe after the ranking changes.
        if (!certificate && enhanced && remaining === 27 && frontierCap > 0) {
          const spent = (now() - start) / budget.ms;
          if (spent >= .003 && (restriction && mustPlay.length < 12 || spent >= .02 ||
              spent >= .01 && !quietLeader())) probeChildren();
          else if (spent >= .003) {
            const verdict = probe(leader.index, start + budget.ms * .12, 4096, 'static');
            if (verdict?.winner === side) recover();
          }
        }
        if (!analysis && certificate?.move !== undefined) {
          line.push(...(certificate.pv || [certificate.move]));
          return certificate.winner === side ? PROVEN : -PROVEN;
        }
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
      let best = -Infinity, move = list[0], allLost = !selective, survivors = 0;
      // Ranking and randomization both need comparable scores. A bound
      // from a pruned reply could otherwise win after the noise is added.
      const compare = !ply && (analysis || compareLeaders);
      const pair = !ply && verifyPair;
      let secondBest = -Infinity;
      const noisy = !ply && !analysis && config === settings.easy;
      const fullWindow = compare || noisy;
      // Score a requested move outside the defensive intersection separately.
      // It must never enter the fallback, the shortlist or the proof tree.
      const extra = compare && first < 0 && played >= 0 && !list.subarray(0, count).includes(played);
      if (extra) list[count] = played;
      for (let k = 0, end = extra ? count + 1 : count; k < end; k++) {
        const i = list[k];
        const known = !ply && proofs.get(i);
        const replies = !ply && replyMasks.get(i);
        if (!known) cells[i] = player;
        const checkpoint = !known && us.extend(i);
        const childDepth = Math.max(0, depth - 1);
        let score, cutoff;
        if (known) {
          // A complete child remains valid even when another candidate
          // exhausted its slice and the proof pass returned no root verdict.
          score = known.score;
          winners[ply + 1] = known.proven;
          lines[ply + 1] = known.pv.slice(1);
        } else if (compare && shortlist && childDepth && i !== played && candidates.length === maxChoices &&
            Math.abs(candidates[maxChoices - 1].score) < WIN / 4) {
          // Once five comparable scores exist, a single reply can rule out
          // a challenger. Every improvement still needs a full value. Ties
          // keep the earlier move and the recorded move always gets a full
          // window even if it would not reach the shortlist.
          cutoff = candidates[maxChoices - 1].score;
          diagnostics.shortlistChecks++;
          score = -search(childDepth, ply + 1, opponent, -Infinity, -cutoff, replies);
        } else if (pair) {
          // At depth two and on disputed hard roots, establish the best two scores.
          // Any move that can beat the current runner-up gets a full value.
          // A fail-high reply only excludes a challenger from this pair.
          score = -search(childDepth, ply + 1, opponent, -Infinity, -secondBest, replies);
        } else if (k && !fullWindow && alpha + 1 < beta && Number.isFinite(alpha)) {
          // Principal variation search: only pay for the full window
          // when a challenger improves the bound without cutting off.
          diagnostics.scouts++;
          score = -search(childDepth, ply + 1, opponent, -alpha - 1, -alpha, replies);
          if (score > alpha && score < beta) {
            if (!ply) retain(i, winners[1], lines[1]);
            diagnostics.researches++;
            score = -search(childDepth, ply + 1, opponent, -beta, -alpha, replies);
          }
        } else {
          score = -search(childDepth, ply + 1, opponent, -beta, fullWindow ? Infinity : -alpha, replies);
        }
        if (!known) {
          us.restore(checkpoint);
          cells[i] = 0;
          if (!ply) retain(i, winners[1], lines[1]);
        }
        if (noisy && Math.abs(score) < WIN / 2) {
          score += Math.floor(Math.random() * 121) - 60;
        }
        // Keep the first play pass on its normal PVS windows so an early
        // timeout can still recover a tactical win. These bounds are hints
        // for the next probe order, never displayed as comparable scores.
        if (!ply && continuation && !analysis && depth === 1) previousLeaders.push({ index: i, score });
        if (compare && (cutoff === undefined || score > cutoff)) {
          const option = { index: i, score, pv: [i, ...lines[ply + 1]] };
          const winner = winners[ply + 1];
          if (winner) {
            option.proven = winner;
            option.proofType = known?.proofType || 'search';
          }
          if (k === count) option.score = Math.min(score, -PROVEN);
          else if (shortlist) {
            let pos = candidates.length;
            while (pos && candidates[pos - 1].score < score) pos--;
            if (pos < maxChoices) {
              candidates.splice(pos, 0, option);
              if (candidates.length > maxChoices) candidates.pop();
            }
          } else candidates.push(option);
          if (i === played) actual = option;
        }
        if (k === count) continue;
        if (pair) secondBest = Math.max(secondBest, Math.min(score, best));
        if (winners[ply + 1] !== opponent) {
          allLost = false;
          if (!ply) survivors++;
        }
        if (score > best) {
          best = score;
          move = i;
          winners[ply] = winners[ply + 1] === player ? player : 0;
          line.length = 0;
          line.push(i, ...lines[ply + 1]);
        }
        alpha = Math.max(alpha, best);
        if (alpha >= beta) {
          if (k + 1 < count) allLost = false;
          // A cutoff against the fifth choice is local to this root. It
          // should not bias the reply ordering of the next alternative.
          if (shortlist && ply === 1) break;
          killers[ply] = i;
          const row = history[player];
          row[i] = Math.min(1024, row[i] + depth * depth);
          break;
        }
      }
      if (allLost) winners[ply] = opponent;
      if (!ply) onlySurvivor = !selective && count > 1 && survivors === 1;
      if (pair && Math.max(Math.abs(best), Math.abs(secondBest)) < WIN / 4) {
        diagnostics.verifiedGap = best - secondBest;
        diagnostics.pairChecks++;
      }
      // A filtered list can prove a win, but cannot prove a loss: an omitted
      // defense might work. Keep such scores out of the solved range.
      if (selective && best < -WIN / 2) best = -WIN / 4;
      if (key) {
        const bound = best <= initialAlpha ? -1 : best >= beta ? 1 : 0;
        table.put(key, { depth, score: best, move, bound, winner: winners[ply], pv: bound ? null : line.slice() });
      }
      return best;
    }

    // A timeout discards only the unfinished iteration and its private board.
    for (let depth = 1; depth <= Math.min(config.maxDepth, remaining); depth++) {
      try {
        // On wide, unrestricted roots the second ranking can expose a
        // distant defense absent from both first-pass leaders. Give it
        // more time if the opening pass was affordable. Keep at least
        // 40% for probing when it fails to finish.
        const open = !restriction && (extended || depth === 2 && !analysis && displaced(previousLeaders));
        iterationDeadline = continuation && !rankedProbes &&
            (depth === 2 || depth === 1 && budget.ms > settings.normal.min)
          ? start + budget.ms * (depth === 1 ? .45 : open ? .60 : .36) : null;
        candidates = [];
        actual = null;
        let score;
        // Keep PVS on large boards where full windows can starve the
        // next iteration. Analysis already compares the leading moves.
        compareLeaders = extended && size < 9 && !analysis && depth === 2;
        verifyPair = !analysis && !compareLeaders && enhanced &&
          (!budget.fixed && depth === 2 || challenger >= 0);
        if (verifyPair) diagnostics.verifiedGap = null;
        if (!analysis && !compareLeaders && !verifyPair && depth > 1 && Math.abs(result.score) < WIN / 4) {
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
        candidates.length = Math.min(compareLeaders ? 5 : maxChoices, candidates.length);
        if (score === -WIN / 4) {
          for (const choice of candidates) choice.score = Math.max(score, choice.score);
        }
        const changed = depth > 1 && index !== result.index;
        if (changed) diagnostics.switches++;
        challenger = changed && config === settings.hard && remaining > 22 ? result.index : -1;
        if (continuation && !analysis && depth === 1) {
          previousLeaders.sort((a, b) => b.score - a.score);
          previousLeaders = previousLeaders.slice(0, 5);
        } else if (analysis && (remaining === 27 || extended) && depth === 2) {
          previousLeaders = result.candidates;
        }
        result = { index, depth, score, pv, candidates };
        if (analysis) iterations.push({ depth, index, score });
        if (winners[0]) {
          result.proven = winners[0];
          result.proofType = nodes === 1 ? 'tactic' :
            proofs.get(index)?.proofType === 'virtual' ? 'virtual' : 'search';
        }
        if (actual) result.played = actual;
        if (certificate || Math.abs(score) > WIN / 2) {
          if (nodes === 1) budget.set(config.min, 'forced');
          break;
        }
        // This last defense often has a short virtual refutation. Only
        // a verified connection can settle it after the first ranking.
        if (depth === 1 && reviewReply === 'last' && !result.proven) {
          for (const option of result.candidates) {
            recheck(option.index, maxChoices);
            if (proofs.get(option.index)?.proven === side) { recover(); break; }
          }
          if (certificate || result.proven) break;
        }
        if (depth === 2 && reviewReply && !result.proven) {
          verifyReplies();
          if (certificate || result.proven) break;
        }
        // A missing root verdict must not block an independent measurement
        // of the actual move, even if it is also the estimated leader. Only
        // a win or complete defensive coverage may settle the parent.
        if (depth === 2 && wideReview) {
          reviewChild('iteration');
          if (diagnostics.childReview?.proven) {
            recover();
            if (certificate || result.proven) break;
          }
        }
        // A slow first pass can consume the whole budget at depth two.
        // Probe the leader and runner-up while both are still available.
        let early = false;
        if (depth === 1 && continuation && !rankedProbes) {
          const elapsed = extended || analysis && displaced(candidates) ? now() - start : 0;
          early = extended && elapsed >= budget.ms * (restriction ? .04 : .10);
          // A full second pass on an open board can leave neither the root
          // nor the recorded move enough time. Only switch early if the
          // top five actually expose a forcing candidate.
          if (!early && elapsed >= budget.ms * (extended ? .05 : 1 / 16)) {
            tactical = tacticalOrder(analysis ? candidates : previousLeaders);
            early = tactical >= 0;
          }
        }
        if (continuation && (early || depth === 2) && !rankedProbes) {
          probeChildren(early);
          if (certificate || result.proven) break;
        }
        const gap = verifyPair ? diagnostics.verifiedGap : analysis && candidates.length > 1 &&
          Math.abs(score) < WIN / 4 && Math.abs(candidates[1].score) < WIN / 4
          ? score - candidates[1].score : null;
        if (!budget.another(index, now(), onlySurvivor, gap)) break;
        if (challenger >= 0 && size >= 9 && remaining > 26 && board.n - remaining > size) {
          recheck(index);
          recheck(challenger);
          recheck(played);
        }
      } catch (error) {
        if (error !== expired) throw error;
        if (iterationDeadline != null && !certificate && !rankedProbes) probeChildren(true);
        else recover();
        break;
      }
    }
    return complete(certified(result));
  }

  function shouldSwap(cells, size) {
    const i = cells.indexOf(1);
    if (i < 0 || cells.length !== size * size) return false;
    for (let j = 0; j < cells.length; j++) if (i !== j && cells[j]) return false;
    const { value, threshold } = opening(size);
    return value(i) > threshold;
  }

  return Object.freeze({ chooseMove, createSearch, shouldSwap, budgetMs, maxBudgetMs, reviewLimits, replyLimit, MAX_REVIEW, evaluate, scoreMoves });
});
