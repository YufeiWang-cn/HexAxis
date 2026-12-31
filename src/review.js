((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./rules.js'), require('./ai.js'),
    require('./search.js'), require('./evidence.js'));
  else root.HexReview = factory(root.HexRules, root.HexAI, root.HexSearch, root.HexEvidence);
})(globalThis, (rules, ai, search, evidence) => {
  'use strict';
  const { WIN } = search;

  // Only the position is shared between forks. Reconstruct a single witness,
  // never a played move, a candidate ranking or a search budget from a sibling.
  function witness(point) {
    // A conclusion requiring every legal reply cannot become a single
    // independent witness, even if its longest line reaches the far edge.
    if (!point?.winner || point.conflict || point.allReplies ||
        !Number.isInteger(point.best) || point.pv?.[0] !== point.best) return null;
    const solved = !!point.solved;
    const direct = !point.fromChild && point.inferredFrom == null &&
      ['search', 'dfpn', 'tactic', 'virtual'].includes(point.proofType);
    const line = { index: point.best, pv: point.pv.slice(), proven: point.winner,
      proofType: solved ? 'exact' : direct ? point.proofType : 'continuation',
      ...(point.carrier?.length ? { carrier: point.carrier.slice() } : {}),
      ...(point.pairs?.length ? { pairs: point.pairs.map(pair => pair.slice()) } : {}),
      ...(point.virtualWitness ? { virtualWitness: point.virtualWitness } : {}),
      ...(point.reusedProof ? { reusedProof: true } : {}),
      ...(point.fromChild ? { fromChild: true, childSource: point.childSource } : {}),
      score: (point.winner === point.side ? 1 : -1) * (solved ? WIN - point.pv.length : 750000) };
    return { ...line, candidates: [line], solved, shared: true, depth: 0, nodes: 0, ms: 0, budgetMs: 0 };
  }

  // Zero-cost edges through friendly stones, unit cost for each empty cell.
  // The deque holds at most one improvement per incoming edge plus the seeds.
  function distances(cells, n, side, reverse) {
    const graph = rules.neighbors(n);
    const cost = new Int16Array(cells.length).fill(1000);
    const from = new Int16Array(cells.length).fill(-1);
    const queue = new Int16Array(14 * cells.length + 2);
    let head = 7 * cells.length, tail = head;
    function relax(i, prev, d) {
      if (cells[i] && cells[i] !== side) return;
      const weight = cells[i] ? 0 : 1;
      if (d + weight >= cost[i]) return;
      cost[i] = d + weight;
      from[i] = prev;
      if (weight) queue[tail++] = i;
      else queue[--head] = i;
    }
    const edge = reverse ? n - 1 : 0;
    for (let k = 0; k < n; k++) relax(side === 1 ? edge * n + k : k * n + edge, -1, 0);
    while (head < tail) {
      const i = queue[head++];
      for (const j of graph[i]) relax(j, i, cost[i]);
    }
    return { cost, from };
  }

  function route(cells, n, side) {
    const { cost, from } = distances(cells, n, side, false);
    const back = distances(cells, n, side, true).cost;
    const wins = [], path = [];
    let best = -1;
    for (let i = 0; i < cells.length; i++) {
      if (!cells[i] && cost[i] === 1 && back[i] === 1) wins.push(i);
      if (side === 1 ? i < n * (n - 1) : i % n !== n - 1) continue;
      if (cost[i] < 1000 && (best < 0 || cost[i] < cost[best])) best = i;
    }
    for (let i = best; i !== -1; i = from[i]) path.push(i);
    return { path: path.reverse(), missing: best < 0 ? null : cost[best], wins };
  }

  // Search scores use the mover's perspective. Keep holes in the curve for
  // unavailable positions, depth-zero ordering scores and unproved bounds.
  function searchScore(point, analysis) {
    if (point.conflict || analysis?.conflict) return null;
    analysis = evidence.measurement(analysis);
    if ((analysis?.solved || analysis?.proofType === 'exact') &&
        (!point.cells || !evidence.validExact(analysis, point.cells, point.side))) return null;
    if (analysis?.proven || analysis?.solved) {
      return point.winner && analysis.proven === point.winner ? point.score : null;
    }
    if (!Number.isInteger(analysis?.depth) || analysis.depth < 1 ||
        !Number.isFinite(analysis.score) || Math.abs(analysis.score) >= 250000) return null;
    const red = point.side === 1 ? analysis.score : -analysis.score;
    return Math.sign(red) * Math.round(95 * Math.tanh(Math.abs(red) / 440)) || 0;
  }

  // Whether the decision is consistent with the outcomes on its two sides.
  // A root loss covers every move. A win only binds the certified choice.
  // Among moves preserving the winner, the mover minimizes a win's length
  // and maximizes a loss's length. The selected optimum must tie exactly.
  function edgeConflict(before, after, move) {
    if (!Number.isInteger(move) || !before?.winner || !after?.winner) return null;
    const wins = before.winner === before.side;
    if (before.winner !== after.winner) return !wins || before.best === move ? 'winner' : null;
    if (!Number.isInteger(before.distance) || !Number.isInteger(after.distance)) return null;
    const delta = 1 + after.distance - before.distance;
    if (before.best === move ? delta !== 0 : wins ? delta < 0 : delta > 0) return 'distance';
    return null;
  }

  function disagreement(a, b) {
    if (!a?.winner || !b?.winner) return null;
    if (a.winner !== b.winner) return 'winner';
    return a.solved && b.solved && a.distance !== b.distance ? 'distance' : null;
  }

  function claim(line, offset = 0) {
    const pv = Array.isArray(line.pv) ? line.pv.slice(offset) : [];
    const solved = offset ? line.proofType === 'exact' : line.solved === true;
    const fact = { winner: line.proven, best: offset ? pv[0] : line.index, pv, solved,
      proofType: solved ? 'exact' : line.proofType || 'search' };
    if (solved) fact.distance = pv.length;
    if (line.allReplies) {
      fact.allReplies = true;
      // An earlier move may need the whole set to justify its win on a
      // different branch. Never copy the search, played move or ranking.
      const { index, score, proven, proofType, proofs } = line;
      fact.replySet = { index, score, proven, proofType, pv, solved, proofs, allReplies: true, shared: true };
    }
    if (!offset && line.carrier?.length) fact.carrier = line.carrier.slice();
    if (!offset && line.pairs?.length) fact.pairs = line.pairs.map(pair => pair.slice());
    if (!offset && line.virtualWitness) fact.virtualWitness = line.virtualWitness;
    if (line.reusedProof) fact.reusedProof = true;
    if (line.fromChild) Object.assign(fact, { fromChild: true, childSource: line.childSource });
    if (Number.isInteger(line.inferredFrom)) fact.inferredFrom = line.inferredFrom;
    return fact;
  }

  // Keep the root and the played continuation distinct. A solved alternative
  // gives a distance only for its child, never for the whole position.
  function facts(point, result, move) {
    if (!result) return {};
    if (result.conflict) return { conflict: result.conflictReason === 'distance' ? 'distance' : 'winner',
      agreedWinner: result.agreedWinner };
    const reason = evidence.evidenceConflict(result) || evidence.boardConflict(result, point.cells, point.side);
    if (reason) return { conflict: reason, agreedWinner: result.proven || result.raw?.proven };
    const valid = p => (p?.proven === 1 || p?.proven === 2) &&
      (!(p.solved || p.proofType === 'exact') || evidence.validExact(p, point.cells, point.side));
    // A reference is never itself a certificate. Rebuild inherited outcomes
    // from their sources below, including independent proofs of played moves.
    // This also drops references to a branch that has since been replaced.
    const inherited = result.inferredFrom != null || result.fromChild;
    let root = !inherited && valid(result) && (result.proofType !== 'exact' || result.solved) ? claim(result) : null;
    let played, supplement;
    for (const p of [result.fromChild && result, result.played, ...(result.proofs || []), ...(result.candidates || [])]) {
      if (p?.fromChild) {
        if (!evidence.validChild(p, point.cells, point.side)) continue;
        // A child-derived line must never count as a direct played proof.
        // Import its source on the child board instead. Across forks only
        // its winning choice is relevant and still owns the original edge.
        if (p.index === move) {
          const source = claim(p.childSource);
          if (!supplement || source.solved) supplement = source;
        } else if (!root && p.proven === point.side) {
          root = claim({ ...p, solved: false, proofType: 'continuation' });
        }
        continue;
      }
      if (p?.inferredFrom != null || inherited && p?.index === result.index &&
          (result.candidates?.includes(p) || p.proofType === result.proofType)) continue;
      if (p?.index !== move && (root || p?.proven !== point.side)) continue;
      if (!Number.isInteger(p?.index) || point.cells[p.index] !== 0 ||
          p.pv != null && p.pv[0] !== p.index || !valid(p)) continue;
      if (!root && p.proven === point.side && p.pv?.length) {
        root = claim({ ...p, solved: false, proofType: p.proofType === 'exact' ? 'continuation' : p.proofType });
      }
      if (p.index !== move) continue;
      const child = claim(p, 1);
      const conflict = disagreement(played, child);
      if (conflict) return { conflict };
      if (!played || child.solved && !played.solved) played = child;
    }
    return { root, played, supplement };
  }

  // Follow each dependency along the actual moves. After a fork only the
  // independent, replay-checked source inside the certificate applies.
  function traceSource(line, k, moves, cells, side, accepts) {
    if (!evidence.validChild(line, cells, side)) return false;
    while (line.fromChild && line.index === moves[k]) {
      line = line.childSource;
      if (!accepts(++k, line)) return false;
      if (line.allReplies) {
        line = line.proofs.find(p => p.index === moves[k]);
        if (!line) break;
      }
    }
    return true;
  }

  function supportedLine(line, k, moves, points) {
    if (!line?.fromChild) return true;
    const root = points[k];
    if (!root?.cells || root.conflict) return false;
    return traceSource(line, k, moves, root.cells, root.side, (j, child) => {
      const after = points[j];
      return after?.winner === child.proven && !after.conflict &&
        (!child.solved || after.distance === child.pv.length);
    });
  }

  // Validate source chains without relying on a timeline built from those
  // same claims. An independently recorded child may be stronger than the
  // estimate saved for that step, or belong to an entirely different fork.
  function validSources(size, moves, results) {
    let positions;
    const submitted = new Map();
    function accepts(j, source) {
      const child = results[j];
      if (child?.conflict || evidence.evidenceConflict(source, child, submitted.get(j))) return false;
      if (!submitted.has(j) || source.solved) submitted.set(j, source);
      return true;
    }
    for (const [k, r] of results.entries()) {
      if (!r) continue;
      for (const item of [r, r.raw]) {
        if (!item) continue;
        for (const line of [item, item.played, ...(item.proofs || []), ...(item.candidates || [])]) {
          if (!line || !line.fromChild && line.childSource == null) continue;
          if (item === r.raw || line.fromChild !== true) return false;
          positions ??= rules.replayCache(size, moves, moves[1] === 'swap');
          const { cells, side } = positions.at(k);
          if (!traceSource(line, k, moves, cells, side, accepts)) return false;
        }
      }
    }
    return true;
  }

  function conflictOnMove(side, root, played, after, move) {
    const before = root && { ...root, side };
    return { local: edgeConflict(before, played, move),
      adjacent: disagreement(played, after) || edgeConflict(before, after, move) };
  }

  // The deep queue must also consider a proved root. A different winning
  // move by itself is fully compatible with the played move losing.
  function analysisConflict(point, result, move, next, child) {
    const { root, played, conflict, supplement } = facts(point, result, move);
    if (conflict) return { local: conflict };
    const after = facts(next, child).root;
    const reason = disagreement(supplement, after);
    if (reason) return { adjacent: reason };
    return conflictOnMove(point.side, root, played, after || supplement, move);
  }

  // Cache board geometry, static scores and independent evidence only.
  // Rebuild implications after a fork or a new proof so an invalidated
  // source cannot survive as a descendant two or more steps away.
  function timeline(evaluate = ai.evaluate, solveMs = 40) {
    let n, sequence = [], points = [], sources = [];
    const solve = solveMs === false ? null : ai.createSearch(4096);

    function collect(i, result, move) {
      if (!points[i] || !result) return;
      const source = sources[i], incoming = facts(points[i], result, move);
      const prior = source.agreedWinner || source.root?.winner;
      const winner = incoming.agreedWinner || incoming.root?.winner;
      // Retain every quarantined choice, even when it is off the played
      // branch or its source is no longer the preferred measurement.
      const claims = evidence.moveClaims(source, result);
      if (claims) source.conflictMoves = claims;
      const conflict = !claims || prior && winner && prior !== winner ? 'winner' :
        incoming.conflict || disagreement(source.root, incoming.root) || disagreement(source.played, incoming.played);
      if (conflict && source.conflict !== 'winner') {
        source.conflict = conflict;
        source.agreedWinner = conflict === 'distance' ? winner || prior : undefined;
      }
      for (const key of ['root', 'played', 'supplement']) {
        const old = source[key], next = incoming[key];
        if (next && (!old || next.solved && !old.solved ||
            next.solved === old.solved && (old.inferredFrom != null || next.inferredFrom == null))) source[key] = next;
      }
    }

    function resolve(moves) {
      const conflicts = sources.map(s => s.conflict);
      const supplements = [];
      // Import only the final source on the shared prefix. All intermediate
      // positions must earn their conclusions again in the propagation pass.
      // In particular a revoked grandchild cannot come back via its parent.
      for (let k = 0; k < moves.length; k++) {
        let next = sources[k].supplement, j = k + 1;
        if (!next) continue;
        while (next.fromChild && next.best === moves[j]) {
          next = claim(next.childSource);
          j++;
        }
        const old = supplements[j], reason = disagreement(old, next);
        if (reason && conflicts[j] !== 'winner') conflicts[j] = reason;
        else if (!old || next.solved && !old.solved) supplements[j] = next;
      }
      const independent = sources.map((s, i) => {
        if (s.local?.proofType === 'terminal') {
          conflicts[i] = null;
          return s.local;
        }
        const source = supplements[i];
        const consensus = s.agreedWinner && { winner: s.agreedWinner };
        const conflict = disagreement(consensus, s.local) || disagreement(consensus, source) ||
          disagreement(s.local, s.root) || disagreement(source, s.root) || disagreement(source, s.local);
        if (conflict && conflicts[i] !== 'winner') conflicts[i] = conflict;
        const direct = s.root?.solved ? s.root : s.local || s.root;
        return source && (!direct || source.solved && !direct.solved) ? { ...source, supplemental: true } : direct;
      });

      // Resolve all direct claims before propagating anything. A played
      // proof certifies the child even if it is absent from the top five.
      // Keep an independent child as the source on equal evidence.
      let proofs, changed;
      do {
        changed = false;
        proofs = independent.map((root, i) => conflicts[i] ? null : root);
        for (let i = 0; i < moves.length; i++) {
          const move = moves[i];
          if (!Number.isInteger(move) || conflicts[i] || conflicts[i + 1]) continue;
          const after = proofs[i + 1], played = sources[i].played;
          const { local, adjacent } = conflictOnMove(points[i].side, proofs[i], played, after, move);
          if (local || adjacent) {
            conflicts[i] = adjacent || local;
            if (adjacent && after?.proofType !== 'terminal') conflicts[i + 1] = adjacent;
            changed = true;
          } else if (played && (!after || played.solved && !after.solved)) {
            proofs[i + 1] = { ...played, inferredFrom: i };
          }
        }
      } while (changed);

      for (let i = 0; i < moves.length; i++) {
        const move = moves[i];
        if (!Number.isInteger(move) || conflicts[i] || conflicts[i + 1]) continue;
        const before = proofs[i], after = proofs[i + 1], side = points[i].side;
        if (!after && before?.winner === rules.other(side)) {
          proofs[i + 1] = { winner: before.winner, proofType: 'forcedLoss', pv: [], solved: false, inferredFrom: i };
        } else if (!before && after?.winner === side && after.inferredFrom !== i) {
          proofs[i] = { winner: side, proofType: 'continuation', best: move,
            pv: [move, ...(after.pv || [])], solved: false, inferredFrom: i + 1 };
        }
      }
      for (const [i, point] of points.entries()) {
        for (const key of ['winner', 'solved', 'distance', 'proofType', 'best', 'pv', 'inferredFrom',
          'conflict', 'conflictReason', 'lostWin', 'fromChild', 'childSource', 'supplemental',
          'agreedWinner', 'conflictMoves', 'allReplies', 'replySet', 'carrier', 'pairs', 'virtualWitness', 'reusedProof']) delete point[key];
        point.score = point.staticScore;
        point.flag = sources[i].flag;
        if (conflicts[i]) {
          point.conflict = true;
          point.conflictReason = conflicts[i];
          const agreed = sources[i].agreedWinner || independent[i]?.winner;
          if (conflicts[i] === 'distance' && agreed) point.agreedWinner = agreed;
          if (conflicts[i] === 'distance' && sources[i].conflictMoves?.length) {
            point.conflictMoves = sources[i].conflictMoves;
          }
        } else if (proofs[i]) {
          Object.assign(point, proofs[i]);
          // Reserve the endpoints for physical connections.
          if (point.proofType !== 'terminal') point.score = point.winner === 1 ? 98 : -98;
        }
        const before = points[i - 1];
        if (!before) continue;
        if (point.conflict || before.conflict) point.flag = null;
        else if (before.winner === before.side && point.winner === point.side && moves[i - 1] !== 'swap') {
          point.lostWin = true;
          if (!point.missedWin && !point.missedBlock) point.flag = 'lostWin';
        } else if ((point.winner || before.winner) && point.flag === 'swing') point.flag = null;
      }
    }

    return function update(size, moves, cursor, analysis, records, previous) {
      if (size !== n) {
        n = size;
        sequence = [];
        points = [{ score: 0, staticScore: 0, side: 1, cells: new Uint8Array(n * n), flag: null,
          empty: n * n, wins: [], blocks: [] }];
        sources = [{ flag: null }];
      }
      let start = 0;
      while (start < moves.length && moves[start] === sequence[start]) start++;
      points.length = sources.length = start + 1;
      if (moves[start] !== sequence[start]) {
        delete sources[start].played;
        delete sources[start].supplement;
        if (sources[start].root?.fromChild) delete sources[start].root;
      }
      for (let k = start; k < moves.length; k++) {
        const prev = points[k], side = prev.side, move = moves[k];
        if (move === 'swap') {
          points.push({ ...prev, flag: null, missedWin: false, missedBlock: false });
          sources.push({ flag: null });
          continue;
        }
        let flag = null;
        if (prev.wins.length && !prev.wins.includes(move)) flag = 'missedWin';
        else if (!prev.wins.length && prev.blocks.length === 1 && prev.blocks[0] !== move) flag = 'missedBlock';
        const cells = prev.cells.slice();
        cells[move] = side;
        const score = evaluate(cells, n);
        if (!flag && score * prev.staticScore < 0 && Math.abs(score - prev.staticScore) >= 30 &&
            Math.abs(score) !== 100) flag = 'swing';
        const next = { cells, score, staticScore: score, flag, side: rules.other(side), empty: prev.empty - 1, wins: [], blocks: [],
          missedWin: flag === 'missedWin', missedBlock: flag === 'missedBlock' };
        const source = { flag };
        sources.push(source);
        points.push(next);
        if (Math.abs(score) === 100) {
          source.local = { winner: side, distance: 0, solved: true, proofType: 'terminal' };
          continue;
        }
        // An immediate connection takes precedence over any opposing threats.
        // A single threat can be blocked and is not by itself a proof.
        if (n * n - next.empty >= 2 * n - 3) {
          next.wins = route(cells, n, next.side).wins;
          next.blocks = route(cells, n, side).wins;
          if (next.wins.length) {
            const index = next.wins[0];
            source.local = { winner: next.side, proofType: 'tactic', best: index, pv: [index], solved: false };
          } else if (next.blocks.length >= 2) {
            source.local = { winner: side, proofType: 'tactic', pv: [], solved: false };
          }
        }
        if (solve && next.empty <= 9) {
          const known = (cursor === k + 1 ? analysis : null) || records?.[k + 1];
          const parent = (cursor === k + 1 ? previous : cursor === k ? analysis : null) || records?.[k];
          if (!facts(next, known, moves[k + 1]).root?.solved && !facts(prev, parent, move).played?.solved) {
            const local = facts(next, solve(cells, n, next.side, { level: 'hard', timeMs: solveMs })).root;
            if (local?.solved || local && !source.local) source.local = local;
          }
        }
      }
      // A supplied ledger is an authoritative snapshot, including gaps
      // left by revoked facts. Incremental callers supply only new results.
      if (records) {
        for (const [i, source] of sources.entries()) {
          sources[i] = { local: source.local, flag: source.flag };
          collect(i, records[i], moves[i]);
        }
      }
      if (previous) collect(cursor - 1, previous, moves[cursor - 1]);
      if (analysis) collect(cursor, analysis, moves[cursor]);
      resolve(moves);
      sequence = moves.slice();
      return points;
    };
  }

  function share(match) {
    const { size, pieRule } = match.options;
    const prefix = match.moves.slice(0, match.cursor);
    return '#pos=' + [size, +pieRule, ...prefix.map(m => m === 'swap' ? 's' : rules.coord(m, size))].join('.');
  }

  function parse(hash) {
    if (!hash.startsWith('#pos=') || hash.length > 900) throw new Error('Invalid position');
    const [n, pie, ...tokens] = hash.slice(5).split('.');
    if (!/^(5|7|9|11|13)$/.test(n) || !/^[01]$/.test(pie)) throw new Error('Invalid options');
    const record = { format: 'hexaxis/1', size: +n, pieRule: pie === '1',
      moves: tokens.map(m => m === 's' ? 'swap' : m) };
    return { ...rules.decodeRecord(JSON.stringify(record)), mode: 'local' };
  }

  return { route, timeline, searchScore, share, parse, witness, edgeConflict, analysisConflict, validSources, supportedLine };
});
