// Three separate layers: the original search, certified choices and the
// decision shown to the player. A prefix owns facts, a branch owns its work.
(() => {
  'use strict';
  const rules = typeof module === 'object' ? require('./rules.js') : globalThis.HexRules;
  const ai = typeof module === 'object' ? require('./ai.js') : globalThis.HexAI;
  const { WIN } = typeof module === 'object' ? require('./search.js') : globalThis.HexSearch;
  const virtual = typeof module === 'object' ? require('./virtual.js') : globalThis.HexVirtual;

  // A selective line may stop before a physical connection. Once connected,
  // the first terminal must be its last move, by the claimed winner. Hex is
  // monotone, so checking the final board and removing its last stone is
  // sufficient even for long continuations.
  function validVariation(line, cells, side, exact = false) {
    const { index, proven, pv } = line || {};
    const size = Math.sqrt(cells.length);
    if (!Number.isInteger(size) || ![1, 2].includes(proven) || ![1, 2].includes(side) ||
        !Array.isArray(pv) || !pv.length || pv[0] !== index || pv.length > cells.length) return false;
    const board = Uint8Array.from(cells);
    let player = side;
    for (const move of pv) {
      if (!Number.isInteger(move) || board[move] !== 0) return false;
      board[move] = player;
      player = rules.other(player);
    }
    if (rules.winningPath(board, size, 3 - proven).length) return false;
    if (!rules.winningPath(board, size, proven).length) return !exact;
    if (player === proven) return false;
    board[pv.at(-1)] = 0;
    return !rules.winningPath(board, size, proven).length;
  }

  // Mark the empty cells reachable from each goal through friendly stones.
  // A cell touching both edges wins immediately. This avoids replaying a
  // full path search for each possible second move of a three-ply tactic.
  function edgeTouches(board, size, side) {
    const graph = rules.neighbors(size), mask = new Uint8Array(board.length);
    const stride = side === 1 ? 1 : size;
    for (const edge of [1, 2]) {
      const queue = [];
      function visit(i) {
        if (mask[i] & edge || board[i] === 3 - side) return;
        mask[i] |= edge;
        if (board[i] === side) queue.push(i);
      }
      const first = edge === 1 ? 0 : board.length - 1 - (size - 1) * stride;
      for (let k = 0; k < size; k++) visit(first + k * stride);
      for (let j = 0; j < queue.length; j++) for (const n of graph[queue[j]]) visit(n);
    }
    return mask;
  }

  // A replayed line only certifies its own distance. A solved root also
  // claims optimality, even if a shorter tactic is absent from the shortlist.
  function tacticalConflict(board, side, winner, distance) {
    if (distance <= 1) return null;
    const size = Math.sqrt(board.length);
    const ours = edgeTouches(board, size, side), theirs = edgeTouches(board, size, 3 - side);
    let threats = 0, block = -1;
    for (let i = 0; i < board.length; i++) {
      if (board[i]) continue;
      if (ours[i] === 3) return winner === side ? 'distance' : 'winner';
      if (theirs[i] === 3) { threats++; block = i; }
    }
    // At an optimal node a single immediate threat can be blocked. A
    // two-ply loss there would certify a winner the line did not establish.
    // exactConflict skips this check for a fixed (possibly bad) first move.
    if (distance === 2 && threats < 2) return 'winner';
    if (threats >= 2) {
      if (winner === side) return 'winner';
      return distance !== 2 ? 'distance' : null;
    }
    // A winning pair spans the two edges. Its first cell must touch one
    // edge and must also answer any existing immediate opponent threat.
    if (distance > 3) for (let i = 0; i < board.length; i++) {
      if (board[i] || !ours[i] || block >= 0 && i !== block) continue;
      board[i] = side;
      const after = edgeTouches(board, size, side);
      board[i] = 0;
      let wins = 0;
      for (let j = 0; j < board.length; j++) {
        if (j !== i && !board[j] && after[j] === 3 && ++wins === 2) {
          return winner === side ? 'distance' : 'winner';
        }
      }
    }
    return null;
  }

  function exactConflict(line, cells, side) {
    if (!validVariation(line, cells, side, true)) return 'winner';
    const score = (line.proven === side ? 1 : -1) * (WIN - line.pv.length);
    // A fixed first move need not be optimal, but its exact continuation
    // must be optimal from the opponent's board, including off-list moves.
    const board = Uint8Array.from(cells);
    for (let i = 0; i < line.pv.length - 1; i++) {
      if (i || line.solved) {
        const reason = tacticalConflict(board, side, line.proven, line.pv.length - i);
        // After an avoidable delay the rest of the line no longer
        // represents optimal play. Its tactics cannot refute the root.
        if (reason) return reason;
      }
      board[line.pv[i]] = side;
      side = 3 - side;
    }
    return line.score === score ? null : 'distance';
  }

  function validExact(line, cells, side) {
    return !exactConflict(line, cells, side);
  }

  // Compare whole root analyses. Never splice estimates from two searches.
  function rootChoice(previous, next) {
    const rank = r => r.solved ? 3 : r.proven ? 2 : r.depth > 0 ? 1 : 0;
    if (rank(previous) !== rank(next)) return rank(next) > rank(previous) ? next : previous;
    if (previous.proven && previous.proven === next.proven) {
      if (!!previous.shared !== !!next.shared) return previous.shared ? next : previous;
      // Depth can mean a single search iteration or an exact distance.
      // A verified pairing or a fuller exact shortlist is more useful.
      const witness = r => r.virtualWitness ? 3 : r.pairs?.length ? 2 : r.carrier?.length ? 1 : 0;
      if (witness(previous) !== witness(next)) return witness(previous) > witness(next) ? previous : next;
      if (previous.solved && previous.candidates?.length !== next.candidates?.length) {
        return (previous.candidates?.length || 0) > (next.candidates?.length || 0) ? previous : next;
      }
    }
    if (previous.depth !== next.depth) return previous.depth > next.depth ? previous : next;
    if (previous.candidates?.length !== next.candidates?.length) {
      return (previous.candidates?.length || 0) > (next.candidates?.length || 0) ? previous : next;
    }
    if (previous.proven && previous.proven === next.proven && previous.index === next.index &&
        previous.pv?.length !== next.pv?.length) {
      return (previous.pv?.length || 0) > (next.pv?.length || 0) ? previous : next;
    }
    return previous.budgetMs > next.budgetMs ? previous : next;
  }

  const strength = p => !p?.proven ? 0 : p.proofType === 'exact' ? 5 : p.virtualWitness ? 4 :
    p.pairs?.length ? 3 : p.carrier?.length ? 2 : 1;
  function stronger(a, b) {
    return strength(a) > strength(b) || strength(a) === strength(b) &&
      (a?.pv?.length || 0) > (b?.pv?.length || 0);
  }
  // All analysis views use the same proof for a given first move.
  function certified(result, index) {
    if (!result || result.conflict || !Number.isInteger(index)) return null;
    let best = null;
    // A complete proof reserves proofs[] for independent replies. Its raw
    // search may contain a better demonstration of the same outcome.
    for (const r of result.allReplies && result.raw ? [result, result.raw] : [result]) {
      for (const p of [proofOf(r, index), r.played, r, r.candidates?.find(c => c.index === index)]) {
        if (p?.index === index && p.proven && (!best || stronger(p, best))) best = p;
      }
    }
    return best;
  }
  const measurement = r => r?.raw || (r?.shared || r?.supplemented || r?.adjusted ? null : r);
  const proofOf = (r, index) => r?.proofs?.find(p => p.index === index);
  const contradicts = (root, line) => !!(root.proven && line?.proven &&
    (root.index === line.index || root.score < 0) && root.proven !== line.proven);

  // A quarantine may forget the measurements but not which choices it
  // quarantined. These pairs can only invalidate claims, never prove them.
  function moveClaims(...results) {
    const winners = new Map();
    function add(index, winner) {
      if (!Number.isInteger(index) || !winner) return true;
      if (winners.has(index) && winners.get(index) !== winner) return false;
      winners.set(index, winner);
      return true;
    }
    for (const result of results) {
      for (const r of [result, result?.raw]) {
        if (!r) continue;
        if (r.conflictMoves !== undefined) {
          if (!Array.isArray(r.conflictMoves)) return null;
          for (const pair of r.conflictMoves) if (!Array.isArray(pair) || !add(pair[0], pair[1])) return null;
        }
        for (const line of [r, r.played, ...(r.proofs || []), ...(r.candidates || [])]) {
          if (!add(line?.index, line?.proven)) return null;
        }
      }
    }
    return [...winners].sort((a, b) => a[0] - b[0]);
  }

  // Contradictory claims are never resolved by depth, score or arrival order.
  function quarantine(a, b, conflictReason = 'winner') {
    const source = [measurement(a), measurement(b), a, b].find(Boolean);
    const plain = c => ({ index: c.index, score: c.score, pv: c.pv });
    const conflictMoves = conflictReason === 'distance' && moveClaims(a, b);
    if (!conflictMoves) conflictReason = 'winner';
    const agreedWinner = conflictReason === 'distance' && (a?.proven || b?.proven || a?.agreedWinner || b?.agreedWinner);
    return { ...plain(source), conflict: true, conflictReason, depth: source.depth, nodes: source.nodes,
      ...(conflictMoves?.length ? { conflictMoves } : {}),
      ...(agreedWinner ? { agreedWinner } : {}),
      ms: source.ms, budgetMs: source.budgetMs, candidates: source.candidates?.map(plain),
      played: source.played && plain(source.played) };
  }

  // A disagreement about the winner dominates one about distance.
  // Never recover a consensus by merging another record into quarantine.
  function escalates(conflict, other) {
    if (conflict.conflictReason !== 'distance') return false;
    if (other?.conflict && other.conflictReason !== 'distance') return true;
    if (!moveClaims(conflict, other)) return true;
    const winner = conflict.agreedWinner;
    if (!winner) return false;
    for (const r of [other, other?.raw]) {
      if (!r) continue;
      const root = r.proven || r.agreedWinner;
      if (root && root !== winner) return true;
      for (const c of [r.played, ...(r.proofs || []), ...(r.candidates || [])]) {
        if (c?.score > 0 && c.proven && c.proven !== winner) return true;
      }
    }
    return false;
  }

  // A line belongs to its first move. It never imports a sibling's
  // measurement, played flag, or ranking.
  function certificate(line) {
    const { index, score, proven, proofType, pv, carrier, pairs, virtualWitness } = line;
    return { index, score, proven, proofType, pv: pv.slice(),
      ...(line.reusedProof ? { reusedProof: true } : {}),
      ...(virtualWitness ? { virtualWitness: {
        pv: virtualWitness.pv.slice(), carrier: virtualWitness.carrier.slice(),
        pairs: virtualWitness.pairs.map(pair => pair.slice()) } } : {}),
      ...(line.fromChild ? { fromChild: true, childSource: line.childSource } : {}),
      ...(carrier?.length ? { carrier: carrier.slice() } : {}),
      ...(pairs?.length ? { pairs: pairs.map(p => p.slice()) } : {}) };
  }
  function publicRoot(r) {
    const line = certificate(r);
    return { ...line, candidates: [line], shared: true, solved: !!r.solved,
      ...(Number.isInteger(r.inferredFrom) ? { inferredFrom: r.inferredFrom } : {}),
      depth: 0, nodes: 0, ms: 0, budgetMs: 0 };
  }
  const differentDistance = (a, b) => a?.proofType === 'exact' && b?.proofType === 'exact' &&
    a.pv?.length !== b.pv?.length;
  const childRecord = r => ({ ...certificate(r), solved: !!r.solved });

  // Compare facts before selecting a measurement. A candidate may be the
  // only channel carrying a proof, even when it later moves into raw.
  function evidenceConflict(...results) {
    let root, exact, loss, inconsistent = false;
    const outcomes = new Map(), distances = new Map();
    for (const result of results) {
      if (result?.conflict && results.some(other => other !== result && escalates(result, other))) return 'winner';
      for (const r of [result, result?.raw]) {
        if (!r) continue;
        if (r.proven) {
          if (root && root !== r.proven) return 'winner';
          root = r.proven;
          if (r.score < 0) loss = root;
          if (r.solved && r.proofType === 'exact') {
            if (differentDistance(exact, r)) inconsistent = true;
            exact = r;
          }
        }
        for (const c of [r, r.played, ...(Array.isArray(r.proofs) ? r.proofs : []),
          ...(Array.isArray(r.candidates) ? r.candidates : [])]) {
          if (!c?.proven) continue;
          if (outcomes.has(c.index) && outcomes.get(c.index) !== c.proven) return 'winner';
          outcomes.set(c.index, c.proven);
          if (c.proofType !== 'exact' && !(c.fromChild && c.childSource?.solved)) continue;
          if (distances.has(c.index) && distances.get(c.index).pv?.length !== c.pv?.length) inconsistent = true;
          distances.set(c.index, c);
        }
      }
    }
    if (loss) for (const winner of outcomes.values()) if (winner !== loss) return 'winner';
    // A solved root claims optimality across the board. Only exact choices
    // with the same winner can challenge its distance. A PV from a selective
    // search (even one reaching the edge) is not an optimality claim.
    if (exact) for (const line of distances.values()) {
      if (line.proven !== exact.proven) continue;
      const delta = line.pv?.length - exact.pv?.length;
      if (exact.score > 0 ? delta < 0 : delta > 0) return 'distance';
    }
    return inconsistent ? 'distance' : null;
  }

  // A virtual response can start at the mover's key, or refute that
  // move with the opponent's key. Never count either stone as a free reply.
  function validPlan(plan, line, cells, side) {
    const { pairs = [], carrier = [], pv } = plan;
    if (!Array.isArray(pairs) || pairs.length > 4 || !Array.isArray(carrier) ||
        carrier.length > cells.length || pairs.length * 2 > carrier.length) return false;
    const free = new Set(carrier);
    if (free.size !== carrier.length || [...free].some(i => !Number.isInteger(i) || cells[i] !== 0)) return false;
    if (!pairs.length) return true;
    if (![1, 2].includes(line.proven) || !Array.isArray(pv) || pv[0] !== line.index) return false;
    const reply = line.proven !== side, key = pv[reply ? 1 : 0];
    if (!free.delete(key) || reply && (key === line.index || free.has(line.index))) return false;
    for (const pair of pairs) {
      if (!Array.isArray(pair) || pair.length !== 2 || !free.delete(pair[0]) || !free.delete(pair[1])) return false;
    }
    const board = Uint8Array.from(cells);
    if (reply) board[line.index] = side;
    board[key] = line.proven;
    return virtual.allRepliesConnect(board, Math.sqrt(board.length), line.proven, pairs);
  }

  function validWitness(line, cells, side) {
    if (line.reusedProof !== undefined && (line.reusedProof !== true || !line.proven)) return false;
    if ((line.pairs !== undefined || line.carrier !== undefined) && !validPlan(line, line, cells, side)) return false;
    const w = line.virtualWitness;
    if (w === undefined) return true;
    if (!w || !Array.isArray(w.pairs) || !Array.isArray(w.carrier) ||
        Object.keys(w).some(k => !['pv', 'carrier', 'pairs'].includes(k)) ||
        !validVariation({ ...line, pv: w.pv }, cells, side) ||
        line.proven !== side && w.pv.length < 2 ||
        w.carrier.length && w.pv.slice(1).some(i => !w.carrier.includes(i))) return false;
    return validPlan(w, line, cells, side);
  }

  // A losing child refutes only its own move. The whole parent is lost
  // only when every legal choice has independent support. Selective PV
  // lengths cannot participate in minimax distance or certify optimal play.
  function lossProof(cells, side, lines) {
    if (!Array.isArray(lines)) return null;
    const choices = new Map();
    for (const p of lines) {
      if (!p || p.proven !== 3 - side || p.score >= 0 || !p.fromChild && p.proofType !== 'exact') continue;
      if (!choices.has(p.index) || stronger(p, choices.get(p.index))) choices.set(p.index, p);
    }
    const empty = cells.length - cells.filter(Boolean).length;
    if (!empty || choices.size !== empty) return null;
    const proofs = [...choices.values()].sort((a, b) => a.index - b.index);
    for (const p of proofs) {
      if (p.allReplies || p.inferredFrom != null || !validProof(p, cells, side)) return null;
    }
    const solved = proofs.every(p => p.proofType === 'exact');
    const best = solved ? proofs.reduce((a, b) => b.pv.length > a.pv.length ? b : a) : proofs[0];
    return { proofs, best, solved };
  }

  function validProof(line, cells, side) {
    if (line.allReplies !== undefined) {
      const loss = lossProof(cells, side, line.proofs);
      if (line.allReplies !== true || !line.shared || !loss || line.fromChild || line.inferredFrom != null ||
          line.proofs.length !== loss.proofs.length || line.proofs.some((p, i) => p !== loss.proofs[i]) ||
          line.proven !== 3 - side || line.index !== loss.best.index || line.solved !== loss.solved ||
          line.proofType !== (loss.solved ? 'exact' : 'continuation') ||
          line.pv?.length !== loss.best.pv.length || !loss.best.pv.every((i, k) => i === line.pv[k])) return false;
    }
    const exact = line.solved || line.proofType === 'exact';
    return (exact ? validExact(line, cells, side) : !line.proven || validVariation(line, cells, side)) &&
      validWitness(line, cells, side) && validChild(line, cells, side);
  }

  // A winning move proves existence. A single refuted move cannot establish
  // a forced loss at its parent, even with an independently solved child.
  const validRootScope = (root, side) => !root?.fromChild || root.proven === side;

  // Also guard direct callers of the book and timeline, which can accept
  // partial facts without the complete worker envelope. Child references
  // are handled separately so withdrawing one never erases a sibling.
  function boardConflict(result, cells, side) {
    let distance = false;
    for (const r of [result, result?.raw]) {
      if (!r) continue;
      if (!validRootScope(r, side)) return 'winner';
      if (r.allReplies && !validProof(r, cells, side)) return 'winner';
      for (const line of [r, r.played, ...(r.proofs || []), ...(r.candidates || [])]) {
        if (!line?.proven || line.fromChild || !line.pv) continue;
        if (line.solved || line.proofType === 'exact') {
          const reason = exactConflict(line, cells, side);
          if (reason === 'winner' || !validWitness(line, cells, side)) return 'winner';
          if (reason) distance = true;
        } else if (!validProof(line, cells, side)) return 'winner';
      }
    }
    return distance ? 'distance' : null;
  }

  // An imported child has its own score, perspective and legal continuation.
  // It can support a parent, but a reference back to the parent cannot be
  // reused as that child's evidence. Each nested source consumes one stone.
  function validChild(line, cells, side) {
    if (!line?.fromChild) return line?.childSource == null;
    const child = line.childSource, index = line.index;
    if (line.fromChild !== true || !Number.isInteger(index) || cells[index] !== 0 ||
        !child || child.inferredFrom != null || child.conflict || child.raw ||
        !child.allReplies && (child.proofs !== undefined || child.shared !== undefined) ||
        child.allReplies && (line.proven !== side || line.proofType !== 'continuation') ||
        !Number.isFinite(line.score) || !line.score || (line.score > 0) !== (line.proven === side) ||
        ![1, 2].includes(child.proven) || line.proven !== child.proven ||
        !Number.isFinite(child.score) || !child.score || (child.score < 0) !== (line.proven === side) ||
        !['exact', 'tactic', 'search', 'virtual', 'dfpn', 'continuation'].includes(child.proofType) ||
        child.solved !== (child.proofType === 'exact') || line.proofType === 'exact' && !child.solved ||
        !Array.isArray(line.pv) || !Array.isArray(child.pv) || !child.pv.length ||
        line.pv.length !== child.pv.length + 1 || line.pv[0] !== index || child.pv[0] !== child.index ||
        new Set(line.pv).size !== line.pv.length ||
        child.pv.some((i, k) => !Number.isInteger(i) || cells[i] !== 0 || i !== line.pv[k + 1])) return false;
    const board = Uint8Array.from(cells);
    board[index] = side;
    return (!child.fromChild || child.proven === 3 - side) &&
      validProof(child, board, 3 - side);
  }

  // An untimed ordering pass does not create another measurement. Use a
  // legal, uncertified alternative even if the second shortlist also runs out.
  function reserve(cells, size, side, legal) {
    const ordered = ai.chooseMove(cells, size, side, { level: 'hard', timeMs: 0, analysis: true });
    const suggestion = ordered.candidates?.find(c => legal.has(c.index));
    if (suggestion) return suggestion.index;
    const scores = ai.scoreMoves(cells, size, side);
    let best;
    for (const index of legal) if (best == null || scores[index] > scores[best]) best = index;
    return best;
  }

  function mergeLines(best, other) {
    const reason = evidenceConflict(best, other);
    if (reason) return quarantine(best, other, reason);
    let result = best;
    const proof = other.played, own = result.played;
    if (proof?.proven && (!own || own.index === proof.index)) {
      if (own?.proven && own.proven !== proof.proven) return quarantine(best, other);
      if (differentDistance(own, proof)) return quarantine(best, other, 'distance');
      if (stronger(proof, own)) result = { ...result, played: proof };
    }
    // A non-selected record can be the sole witness for a move. Keep its
    // certificate without importing its ranking into another measurement.
    const extra = [...(other.proofs || [])];
    for (const c of [other, ...(other.candidates || [])]) {
      if (!c?.proven || !c.pv || other.inferredFrom != null || other.allReplies ||
          c.proofType === 'continuation' && !c.fromChild) continue;
      const known = certified(result, c.index);
      if (!known || stronger(c, known)) extra.push(certificate(c));
    }
    for (const p of extra) {
      const prior = proofOf(result, p.index);
      const played = result.played?.index === p.index ? result.played : null;
      if (prior && prior.proven !== p.proven || played?.proven && played.proven !== p.proven ||
          contradicts(result, p)) return quarantine(best, other);
      if (differentDistance(prior, p) || differentDistance(played, p) ||
          result.index === p.index && differentDistance(result, p)) return quarantine(best, other, 'distance');
      // The sorted reply set is one certificate. Replacing just one
      // dependency with a longer illustration could invalidate its proof.
      // Keep the search in raw and the display line in played instead.
      if (!prior || !result.allReplies && stronger(p, prior)) {
        const proofs = (result.proofs || []).filter(v => v !== prior);
        result = { ...result, proofs: [...proofs, p] };
      }
    }
    const actual = proofOf(result, result.played?.index);
    if (contradicts(result, result.played) ||
        actual && result.played.proven && actual.proven !== result.played.proven) return quarantine(best, other);
    if (differentDistance(actual, result.played)) return quarantine(best, other, 'distance');
    if (actual && stronger(actual, result.played)) result = { ...result, played: actual };
    // Sharing a single certificate changes the decision layer even when the
    // leader stays put. Keep the first, unmodified worker result by reference.
    if (result !== best && !best.shared && !best.raw) {
      result.raw = best;
      result.supplemented = true;
    }
    return result;
  }

  function prefer(previous, next) {
    if (!previous || !next || previous === next) {
      const single = next || previous, reason = evidenceConflict(single);
      return reason ? quarantine(single, null, reason) : single;
    }
    if (previous.conflict || next.conflict) {
      const [conflict, other] = previous.conflict ? [previous, next] : [next, previous];
      if (escalates(conflict, other)) return quarantine(conflict, other);
      if (conflict.conflictReason !== 'distance') return conflict;
      const conflictMoves = moveClaims(conflict, other);
      return conflictMoves.length > (conflict.conflictMoves?.length || 0) ? { ...conflict, conflictMoves } : conflict;
    }
    if (previous.proven && next.proven && previous.proven !== next.proven) return quarantine(previous, next);
    if (previous.solved && next.solved && differentDistance(previous, next)) {
      return quarantine(previous, next, evidenceConflict(previous, next) || 'distance');
    }
    const best = rootChoice(previous, next);
    const other = best === previous ? next : previous;
    let result = best;
    if (best.shared) {
      const a = measurement(previous), b = measurement(next);
      const raw = a && b ? rootChoice(a, b) : a || b;
      if (raw && raw !== best.raw) result = { ...best, raw,
        played: best.played?.proven ? best.played : raw.played };
    }
    return mergeLines(result, other);
  }

  // Automatic updates may add facts. Only an explicit manual update may
  // replace the batch estimate with a different measurement.
  function supplement(prior, next) {
    if (prior.conflict || next.conflict) return prefer(prior, next);
    const reason = evidenceConflict(prior, next);
    if (reason) return quarantine(prior, next, reason);

    if (!next.proven || prior.proven && (prior.solved || !next.solved)) return mergeLines(prior, next);
    const root = next.shared ? next : publicRoot(next);
    const result = mergeLines({ ...root, raw: measurement(prior), played: prior.played }, prior);
    return result.conflict ? result : mergeLines(result, next);
  }

  // Keep the accepted measurement separate from changes to the displayed
  // decision. Copy scalar data only, with no mutable links to a candidate.
  function adoption(r) {
    const line = c => c && [c.index, c.score, c.proven, c.proofType, !!c.reusedProof,
      !!c.fromChild, c.pv, c.carrier, c.pairs, c.virtualWitness, c.childSource, !!c.solved];
    return JSON.stringify([r.budgetMs, r.depth, !!r.reusedPosition, line(r), line(r.played),
      Array.isArray(r.candidates) && r.candidates.map(line), !!r.limited,
      Array.isArray(r.proofs) && r.proofs.map(line)]);
  }

  function promote(prior, next, manual = false) {
    if (!prior || !next || prior === next) return prior || next;
    // A caller may mark the adopted view rather than its raw search. Keep
    // provenance on the chosen measurement, without mutating either input.
    if (manual && next.reusedPosition === true && next.raw && !next.raw.reusedPosition) {
      next = { ...next, raw: { ...next.raw, reusedPosition: true } };
    }
    const choice = manual ? prefer(next, prior) : supplement(prior, next);
    if (choice === prior) return prior;
    const result = { ...choice, recheck: prior.recheck, history: prior.history || [] };
    const from = measurement(prior), to = measurement(choice);
    if (choice.candidates !== prior.candidates || from !== to && from?.candidates !== to?.candidates) {
      const event = { index: prior.index, depth: from?.depth ?? 0, budgetMs: from?.budgetMs ?? 0,
        next: choice.index, nextBudgetMs: to?.budgetMs ?? 0, manual };
      if (manual && to?.reusedPosition === true) event.reusedPosition = true;
      if (Number.isFinite(prior.score) && Number.isFinite(choice.score)) {
        if (manual && to) {
          event.adoptionVersion = 1;
          event.adoption = adoption(to);
        }
        Object.assign(event, { nextDepth: to?.depth ?? 0, score: prior.score, nextScore: choice.score,
          winner: prior.proven || 0, nextWinner: choice.proven || 0 });
      }
      result.history = [...result.history.slice(-7), event];
    }
    return result;
  }

  // A retraction changes the displayed choice, not the measurement.
  // Keep the manual adoption bound to the budget and depth it actually used.
  function adjustedHead(previous, next) {
    if (!previous.history?.length && !previous.recheck) return next;
    if (previous.index === next.index && previous.score === next.score && previous.proven === next.proven) {
      return { ...next, history: previous.history, recheck: previous.recheck };
    }
    const raw = measurement(next);
    if (!raw) return next;
    return { ...next, history: [...(previous.history || []).slice(-7), {
      index: previous.index, score: previous.score, winner: previous.proven || 0,
      next: next.index, nextScore: next.score, nextWinner: next.proven || 0,
      depth: raw.depth, nextDepth: raw.depth, budgetMs: raw.budgetMs, nextBudgetMs: raw.budgetMs, manual: false
    }], recheck: previous.recheck };
  }

  // Compare exact distances only. One known fast move does not establish
  // the global minimum. Break equal distances by coordinate for stable hints.
  function winningChoice(lines) {
    let best;
    const distance = l => l.proofType === 'exact' ? l.pv.length : Infinity;
    for (const line of lines) {
      if (!line?.proven || !(line.score > 0) || !line.pv?.length) continue;
      if (!best || distance(line) < distance(best) ||
          distance(line) === distance(best) && line.index < best.index) best = line;
    }
    return best;
  }

  function createEvidence(witness, copy) {
    const branches = new Map(copy?.branches), positions = new Map(copy?.positions);
    const children = new Map(copy?.children);
    // Index every child by its actual parent, not by shortlist membership.
    // Both maps are updated together on eviction and withdrawal.
    function indexChild(id, add) {
      const cut = id.lastIndexOf('.'), base = id.slice(0, cut), move = id.slice(cut + 1);
      if (!base.includes('.') || move === 'swap') return;
      if (add) {
        if (!children.has(base)) children.set(base, new Set());
        children.get(base).add(+move);
      } else {
        const bucket = children.get(base);
        if (bucket?.delete(+move) && !bucket.size) children.delete(base);
      }
    }
    function childOf(base, index) {
      const id = base + '.' + index;
      const edge = dependencies.get(id);
      // Only a reference back to the caller would be circular. An inherited
      // win can refute the preceding move while carrying its full reply set.
      return edge?.source === base ? undefined : positions.get(id);
    }
    function checkBoard(m, k, result) {
      if (!result?.proven && !result?.played?.proven && !result?.proofs?.length &&
          !result?.candidates?.some(c => c.proven)) return null;
      const { cells, side } = rules.replay(m.options.size, m.moves.slice(0, k), m.options.pieRule);
      return boardConflict(result, cells, side);
    }
    const prefix = (m, k) => [m.options.size, +m.options.pieRule, ...m.moves.slice(0, k)].join('.');
    const key = (m, k) => prefix(m, k) + '.@' + (m.moves[k] ?? '-');
    // Store individual choices separately from branch history. Keys in
    // dependencies name the actual supporting prefix, even after a fork.
    const moves = new Map(copy?.moves), blocked = new Map(copy?.blocked);
    const dependencies = new Map(copy?.dependencies), withdrawn = new Map(copy?.withdrawn);
    // Keep an independent live ledger while overlaying a review batch.
    // Certificates are immutable. Index buckets, unlike records, are mutable.
    function fork() {
      return createEvidence(witness, { branches, positions, blocked, dependencies, withdrawn,
        children: [...children].map(([key, set]) => [key, new Set(set)]),
        moves: [...moves].map(([key, map]) => [key, new Map(map)]) });
    }
    function trim(map, limit) {
      if (map.size <= limit) return;
      const oldest = map.keys().next().value;
      // Evict the support and all conclusions that need it together.
      // Unlike a conflict, this leaves independent searches admissible.
      if (map === positions) withdraw(oldest, 'capacity');
      else map.delete(oldest);
    }
    // A withdrawn source invalidates dependent roots, not every independent
    // choice at those positions. Purge branch copies before tombstones age out.
    function withdraw(id, reason = 'conflict') {
      // Collect the entire closure before rebuilding a single branch. A
      // dependent root may be a refutation at its own parent, two plies up.
      const affected = new Set([id]);
      for (const invalid of affected) {
        for (const [dependent, edge] of dependencies) {
          if (edge.source === invalid || edge.replies?.includes(invalid)) affected.add(dependent);
        }
      }
      for (const invalid of affected) {
        positions.delete(invalid);
        indexChild(invalid, false);
        dependencies.delete(invalid);
        withdrawn.set(invalid, reason);
        trim(withdrawn, 340);
      }
      for (const [k, result] of branches) {
        const base = k.slice(0, k.lastIndexOf('.@'));
        const next = affected.has(base) && result.shared ? measurement(result) : retract(base, result);
        if (!next) branches.delete(k);
        else if (next !== result) branches.set(k, next);
      }
    }
    function isolate(id, reason = 'winner', winner, incoming) {
      const old = blocked.get(id);
      if (old?.conflictReason === 'winner') return false;
      const claims = reason === 'distance' && moveClaims(old, incoming, positions.get(id),
        { proofs: [...(moves.get(id)?.values() || []), ...childLines(id)] });
      if (!claims || old && escalates(old, { conflict: true, conflictReason: reason, agreedWinner: winner })) {
        reason = 'winner';
      } else if (old) {
        if (claims.length <= (old.conflictMoves?.length || 0)) return false;
        winner = old.agreedWinner;
      }
      blocked.set(id, { conflict: true, conflictReason: reason,
        ...(reason === 'distance' && claims.length ? { conflictMoves: claims } : {}),
        ...(reason === 'distance' && winner ? { agreedWinner: winner } : {}) });
      moves.delete(id);
      for (const k of branches.keys()) if (k.startsWith(id + '.@')) branches.delete(k);
      withdraw(id);
      trim(blocked, 340);
      return true;
    }
    function challenge(id, result) {
      const prior = blocked.get(id);
      return escalates(prior, result) ? isolate(id) :
        isolate(id, prior.conflictReason, prior.agreedWinner, result);
    }
    function* childLines(base) {
      for (const index of children.get(base) || []) {
        const child = childOf(base, index);
        if (!child?.proven) continue;
        const pv = [index, ...child.pv], magnitude = child.solved ? WIN - pv.length : 750000;
        yield { index, pv, proven: child.proven, fromChild: true, childSource: childRecord(child),
          proofType: child.solved ? 'exact' : 'continuation', score: child.score < 0 ? magnitude : -magnitude };
      }
    }
    // The solved parent and a separately solved child can arrive in either
    // order, including a child not present in the parent's ranked choices.
    function childConflict(base, root) {
      if (!root?.proven || !children.has(base)) return null;
      let reason = null;
      for (const index of children.get(base)) {
        const child = childOf(base, index);
        if (!child) continue;
        if (root.proven !== child.proven) {
          if (root.score < 0 || root.index === index) return 'winner';
        } else if (root.solved && child.solved) {
          const delta = child.pv.length + 1 - root.pv.length;
          if (index === root.index ? delta !== 0 : root.score > 0 ? delta < 0 : delta > 0) reason = 'distance';
        }
      }
      return reason;
    }
    function storeRoot(id, root, source, direct = false, replies) {
      const stale = key => blocked.has(key) || withdrawn.has(key);
      if (revoked(id, root) || source && stale(source) || replies?.some(stale)) return false;
      if (blocked.has(id)) return challenge(id, root);
      const old = positions.get(id);
      if (old && old.proven !== root.proven) return isolate(id);
      if (old?.solved && root.solved && differentDistance(old, root)) return isolate(id, 'distance', old.proven, root);
      // A sibling can see the conclusion without carrying its source step
      // on that branch. Observing it again must not erase the dependency.
      const independent = direct && dependencies.has(id) && !source;
      const improved = direct && old?.index === root.index && stronger(root, old);
      if (old && !improved && !(root.solved && !old.solved) && !(independent && !!root.solved === !!old.solved)) return false;
      positions.set(id, root);
      indexChild(id, true);
      withdrawn.delete(id);
      if (source) dependencies.set(id, { source, replies });
      else dependencies.delete(id);
      trim(positions, 340);
      // A child received after its parent can also contradict a move-only
      // claim retained by an existing distance quarantine.
      const parent = id.slice(0, id.lastIndexOf('.'));
      if (source !== parent && blocked.has(parent)) challenge(parent, { proofs: [...childLines(parent)] });
      return true;
    }
    // Materialize the source at its own position before installing a
    // dependent root. A complete reply set is rebuilt from its constituents
    // on demand. A single representative PV is never its substitute.
    function importChild(base, line, reload = false) {
      const child = line.childSource, id = base + '.' + line.index;
      if (blocked.has(id) || withdrawn.has(id) && !(reload && withdrawn.get(id) === 'capacity')) return false;
      if (child.allReplies) {
        const changed = importReplies(id, child, reload);
        if (revoked(base, line)) return changed;
        return storeRoot(base, publicRoot(certificate(line)), id, false, replyIds(id, child)) || changed;
      }
      const source = child.fromChild ? id + '.' + child.index : null;
      const changed = source && importChild(id, child, reload);
      // Offer stronger imports to the same comparator as independent
      // measurements, even when a shorter search already owns this key.
      return storeRoot(id, publicRoot(child), source, !source, replyIds(source, child.childSource)) || !!changed;
    }

    function importReplies(id, loss, reload) {
      if (blocked.has(id)) return false;
      // Refresh this set together. Otherwise filling the last missing
      // slot can evict a sibling we already visited in this very pass.
      if (reload) for (const key of replyIds(id, loss)) {
        const old = positions.get(key);
        if (old) {
          positions.delete(key);
          positions.set(key, old);
        }
      }
      let changed = false;
      for (const p of loss.proofs) {
        if (p.fromChild) changed = importChild(id, p, reload) || changed;
      }
      const local = moves.get(id) || new Map();
      const reason = evidenceConflict(loss, positions.get(id), { proofs: [...local.values()] }) ||
        childConflict(id, loss);
      if (reason) return isolate(id, reason, loss.proven, loss);
      for (const p of loss.proofs) {
        if (p.fromChild || !stronger(p, local.get(p.index))) continue;
        local.set(p.index, certificate(p));
        changed = true;
      }
      if (local.size) moves.set(id, local);
      trim(moves, 340);
      return changed;
    }

    function collect(m, k, result, reload = true) {
      if (!result || m.options.pieRule && k < 2) return false;
      const id = prefix(m, k);
      if (result.conflict) return isolate(id, result.conflictReason, result.agreedWinner, result);
      let changed = false, imported;
      // A single withdrawn line invalidates the combined outcome, not the
      // other independent replies. Only a revalidated full import may
      // repopulate capacity evictions. Reusing an old display never can.
      if (!blocked.has(id) && (result.allReplies || result.fromChild && result.childSource?.allReplies)) {
        const { cells, side } = rules.replay(m.options.size, m.moves.slice(0, k), m.options.pieRule);
        if (validProof(result, cells, side)) {
          if (result.allReplies) changed = importReplies(id, result, reload);
          else {
            imported = result.childSource;
            changed = importChild(id, result);
          }
        }
      }
      result = retract(id, result, m, k);
      if (!result) return changed;
      if (blocked.has(id)) return challenge(id, result) || changed;
      const reason = evidenceConflict(result, positions.get(id), { proofs: [...(moves.get(id)?.values() || [])] }) ||
        childConflict(id, result) || checkBoard(m, k, result);
      if (reason) return isolate(id, reason, result.proven || positions.get(id)?.proven, result);
      // A collective certificate reserves its lines for its dependencies.
      // Ingest an independent measurement as if delivered separately so
      // invalidating a single borrowed reply cannot erase its root or moves.
      const raw = result.raw;
      changed = !!(raw && !raw.raw && !raw.shared && !raw.adjusted &&
        !raw.conflict && !raw.supplemented && collect(m, k, raw, false)) || changed;
      if (blocked.has(id)) return changed;
      if (result.proven && !result.shared && !result.fromChild && !result.allReplies && result.pv?.[0] === result.index &&
          Number.isFinite(result.score) && result.inferredFrom == null) {
        changed = storeRoot(id, publicRoot(result), null, true) || changed;
      }
      if (blocked.has(id)) return changed;
      const lines = moves.get(id) || new Map();
      for (const line of [result.fromChild && result, ...(result.proofs || []), result.played, ...(result.candidates || [])]) {
        if (line?.fromChild) {
          // A validated import supports its specific child, never a new
          // independent fact at the parent. Keep the edge revocable.
          if (!result.allReplies && line.childSource !== imported && !revoked(id, line)) {
            changed = importChild(id, line) || changed;
          }
          continue;
        }
        if (!line?.proven || line.pv?.[0] !== line.index || !Number.isFinite(line.score) ||
            line.proofType === 'continuation' ||
            (result.inferredFrom != null || result.allReplies) && result.candidates?.includes(line)) continue;
        const old = lines.get(line.index);
        if (old && old.proven !== line.proven || contradicts(result, line)) return isolate(id);
        if (differentDistance(old, line)) return isolate(id, 'distance');
        if (old && !stronger(line, old)) continue;
        lines.set(line.index, certificate(line));
        changed = true;
      }
      if (lines.size) moves.set(id, lines);
      trim(moves, 340);
      return changed;
    }
    function remember(m, result) {
      if (!result) return false;
      if (!result.proven && !result.solved && !result.played?.proven && !result.proofs?.length && !result.conflict) {
        // Keep the live ranking when independent replies can refute it.
        // Store only the measurement. resolve() must rebuild any adjustment
        // from the current ledger so a withdrawn scan cannot leak back in.
        const base = prefix(m, m.cursor);
        if (!result.candidates?.length || !children.has(base) && !moves.has(base)) return false;
      }
      if (result.played && result.played.index !== m.moves[m.cursor]) return false;
      const changed = collect(m, m.cursor, result, false);
      if (blocked.has(prefix(m, m.cursor))) return changed;
      result = retract(prefix(m, m.cursor), result, m, m.cursor);
      if (!result) return changed;
      const id = key(m, m.cursor), prior = branches.get(id);
      const best = prefer(result, prior);
      if (best?.conflict) return isolate(prefix(m, m.cursor), best.conflictReason, best.agreedWinner, best);
      if (best === prior) return changed;
      branches.set(id, best);
      trim(branches, 170);
      return true;
    }
    function observe(m, points) {
      let changed = false;
      for (const [k, point] of points.entries()) {
        if (m.options.pieRule && k < 2) continue;
        if (point.conflict) {
          changed = isolate(prefix(m, k), point.conflictReason, point.agreedWinner, point) || changed;
          continue;
        }
        const proof = witness(point);
        if (!proof) continue;
        const source = point.fromChild ? prefix(m, k) + '.' + point.best :
          point.inferredFrom == null ? null : prefix(m, point.inferredFrom);
        if (point.inferredFrom === k + 1) {
          const child = points[k + 1]?.replySet || witness(points[k + 1]);
          if (child) {
            // A timeline witness deliberately omits measurements. Copy the
            // original proof type and strategy only for this exact path.
            const stored = positions.get(source);
            const same = stored && !dependencies.has(source) && !stored.fromChild && (!child.solved || stored.solved) &&
              stored.proven === child.proven && stored.pv.length === child.pv.length &&
              stored.pv.every((i, j) => child.pv[j] === i);
            const edge = { fromChild: true, childSource: child.allReplies ? child : childRecord(same ? stored : child) };
            Object.assign(proof, edge);
            Object.assign(proof.candidates[0], edge);
          }
        }
        // An all-replies loss is built on demand, so there is no position
        // entry connecting it to its supporting children. Bind its consumer
        // to every imported reply, including responses outside the PV.
        const replies = replyIds(source, proof.childSource);
        if (replies) {
          if (!validChild(proof, point.cells, point.side)) continue;
          changed = importReplies(source, proof.childSource, false) || changed;
        }
        changed = storeRoot(prefix(m, k), proof, source, false, replies) || changed;
      }
      return changed;
    }
    // Include non-PV replies and nested sources even when a sibling only
    // imported the parent and none of these children have local entries.
    function replyIds(source, child) {
      if (!child?.allReplies) return;
      const ids = [];
      for (let line of child.proofs) {
        let id = source;
        while (line.fromChild) {
          id += '.' + line.index;
          ids.push(id);
          line = line.childSource;
        }
        if (line.allReplies) ids.push(...replyIds(id, line));
      }
      return ids;
    }
    // Child facts are tied to the stone that led to the child. Even when
    // one candidate fails, siblings stay unproved unless independently solved.
    function revoked(id, line) {
      let left = 169;
      while (line?.fromChild) {
        if (!left-- || !line.childSource) return true;
        id += '.' + line.index;
        if (blocked.has(id) || withdrawn.has(id)) return true;
        line = line.childSource;
        if (line.allReplies && replyIds(id, line).some(key => blocked.has(key) || withdrawn.has(key))) return true;
      }
      return false;
    }
    function retract(base, result, m, k) {
      let board;
      function invalid(line) {
        // A sibling can carry the same derived root without a local step
        // number. A stale copy must not restore a withdrawn continuation.
        if (withdrawn.has(base) && (line?.inferredFrom != null ||
            line?.shared && line.proofType === 'continuation' && !line.allReplies)) return true;
        if (!line?.fromChild) return false;
        if (!m) return revoked(base, line);
        board ??= rules.replay(m.options.size, m.moves.slice(0, k), m.options.pieRule);
        return !validChild(line, board.cells, board.side) || revoked(base, line);
      }
      const invalidRank = result.candidates?.some(invalid);
      if (!invalidRank && !invalid(result) && !invalid(result.played) && !result.proofs?.some(invalid)) return result;
      // Reconstruct from the original ranking, including any independently
      // certified alternatives. Never edit a stored or displayed snapshot.
      const raw = result.raw;
      const reset = invalidRank || invalid(result) || result.adjusted || result.allReplies;
      if (!raw && reset) return undefined;
      const baseResult = reset ? { ...raw, raw, supplemented: true,
        recheck: result.recheck } : { ...result,
        proofs: raw?.proofs, played: raw?.played };
      return adjustedHead(result, mergeLines(baseResult, { proofs: result.proofs?.filter(p => !invalid(p)),
        played: invalid(result.played) ? undefined : result.played }));
    }

    function winRoot(m, k, line) {
      const fact = witness({ side: line.proven, winner: line.proven, best: line.index, pv: line.pv,
        fromChild: line.fromChild, childSource: line.childSource });
      if (line.fromChild && m.moves[k] === line.index) fact.inferredFrom = k + 1;
      return fact;
    }
    function lossRoot(m, k, lines) {
      const empty = m.options.size ** 2 - k + Number(k > 1 && m.moves[1] === 'swap');
      if (!lines.length || lines.length < empty) return;
      const { cells, side } = rules.replay(m.options.size, m.moves.slice(0, k), m.options.pieRule);
      const loss = lossProof(cells, side, lines);
      if (!loss) return;
      const { best, solved, proofs } = loss;
      const root = witness({ side, winner: best.proven, best: best.index, pv: best.pv, solved });
      return { ...root, allReplies: true, proofs, played: proofs.find(p => p.index === m.moves[k]) };
    }

    function resolve(m, k, result) {
      if (!result || m.options.pieRule && k < 2) return result;
      const base = prefix(m, k);
      if (blocked.has(base)) {
        challenge(base, result);
        return { ...quarantine(result, null), ...blocked.get(base) };
      }
      if (result.conflict) return result;
      result = retract(base, result, m, k);
      if (!result || result.conflict) return result;
      const reason = evidenceConflict(result, positions.get(base)) || childConflict(base, result) || checkBoard(m, k, result);
      if (reason) return quarantine(result, null, reason);
      let updated = result;
      const lines = moves.get(base);
      if (lines) {
        const played = lines.get(m.moves[k]);
        updated = mergeLines(result, { proofs: [...lines.values()], played });
        if (updated.conflict) return updated;
      }
      const children = [...childLines(base)];
      for (const line of children) {
        const { index } = line, prior = certified(updated, index);
        if (prior && prior.proven !== line.proven) return quarantine(updated, line);
        if (differentDistance(prior, line)) return quarantine(updated, null, 'distance');
        if (prior && !stronger(line, prior) && (index !== m.moves[k] || updated.played?.proven)) continue;
        updated = mergeLines(updated, { proofs: [line], played: m.moves[k] === index ? line : undefined });
        if (updated.conflict) return updated;
      }
      if (updated.solved || !updated.candidates?.length) return updated;
      const facts = [...(updated.proofs || []), updated.played, ...updated.candidates].filter(p => p?.proven);
      // Display preferences can hide an independent source. Reconstruct
      // a complete proof from the ledger, not the displayed ranking alone.
      const completeLoss = () => lossRoot(m, k, [...facts, ...children, ...(lines?.values() || [])]);
      if (!facts.length) return updated;
      const win = winningChoice(facts);
      if (updated.proven) {
        if (win?.proofType === 'exact' && updated.index !== win.index) {
          const fact = winRoot(m, k, win);
          return adjustedHead(updated, { ...fact, raw: measurement(updated), proofs: updated.proofs, played: updated.played });
        }
        if (updated.score < 0) {
          const loss = completeLoss();
          if (loss?.solved) return promote(updated, loss);
        }
        return updated;
      }
      const refuted = new Set(facts.filter(p => p.score < 0).map(p => p.index));
      const candidates = updated.candidates.filter(c => !refuted.has(c.index));
      if (!win && (!candidates.length || updated.fallback)) {
        const { size, pieRule } = m.options;
        const { cells, side } = rules.replay(size, m.moves.slice(0, k), pieRule);
        const available = new Set();
        for (let index = 0; index < cells.length; index++) {
          if (!cells[index] && !refuted.has(index)) available.add(index);
        }
        if (updated.fallback && available.has(updated.index)) return updated;
        // A fallback has no comparable search value. The original score
        // remains available in raw. Solved losses returned above already
        // have their optimal defense.
        if (!available.size) {
          const loss = completeLoss();
          if (loss) return promote(updated, loss);
          // Nothing is unverified. Keep the refutations available for
          // inspection without manufacturing a new outside choice.
          const raw = measurement(updated);
          const original = { ...updated, index: raw.index, score: raw.score, pv: raw.pv, candidates: raw.candidates };
          delete original.fallback;
          delete original.adjusted;
          return adjustedHead(updated, original);
        }
        const index = reserve(cells, size, side, available);
        const choice = { index, pv: [index], score: 0 };
        return adjustedHead(updated, { ...updated, ...choice, candidates: [choice], raw: measurement(result),
          adjusted: true, fallback: true });
      }
      if (win) return promote(updated, winRoot(m, k, win));
      if (!refuted.has(updated.index)) return updated;
      const { index, score, pv } = candidates[0];
      return adjustedHead(updated, { ...updated, raw: measurement(result), adjusted: true,
        index, score, pv: pv || [index], candidates });
    }
    function known(m, k) {
      const base = prefix(m, k);
      if (blocked.has(base)) return undefined;
      let root = positions.get(base);
      // A solved child can prove that a win exists, even if its parent
      // timed out. Its distance applies to this choice only.
      if (!root && (moves.has(base) || children.has(base))) {
        const lines = [...(moves.get(base)?.values() || []), ...childLines(base)];
        const win = winningChoice(lines);
        root = win ? winRoot(m, k, win) : lossRoot(m, k, lines);
      }
      const source = dependencies.get(base)?.source;
      if (source && k < m.moves.length && source === prefix(m, k + 1)) root = { ...root, inferredFrom: k + 1 };
      if (source && k && source === prefix(m, k - 1)) root = { ...root, inferredFrom: k - 1 };
      return resolve(m, k, prefer(root, branches.get(key(m, k))));
    }
    // Hints and play can use certified wins, never a sibling's heuristic ranking.
    function move(m, proposed, batch, fresh) {
      const k = m.cursor, base = prefix(m, k);
      if (proposed === 'swap' || m.state.canSwap || m.options.pieRule && k < 2) return proposed;
      if (blocked.has(base)) {
        if (batch) challenge(base, batch);
        if (fresh) challenge(base, fresh);
        return proposed;
      }
      const fact = prefer(known(m, k), resolve(m, k, batch));
      if (fact?.conflict) return proposed;
      const { side, cells } = m.state;
      const reason = evidenceConflict(fact, fresh) || childConflict(base, fresh) ||
        boardConflict(fresh, cells, side);
      if (reason) {
        isolate(base, reason, fresh?.proven || fact?.proven, fresh);
        return proposed;
      }
      // The exact root encodes the shortest victory or the longest defense.
      // A child only proves its own distance, regardless of arrival order.
      if (fresh?.solved && validExact(fresh, cells, side)) return fresh.index;
      if (fact?.solved && validExact(fact, cells, side)) return fact.index;
      const quickest = winningChoice([...(fact?.proofs || []), ...(fresh?.proofs || []),
        ...(fact?.candidates || []), ...(fresh?.candidates || []), fact?.played, fresh?.played]);
      if (quickest?.proofType === 'exact' && quickest.proven === side && cells[quickest.index] === 0) return quickest.index;
      if (fresh?.proven === side && cells[fresh.index] === 0) return fresh.index;
      if (fact?.proven === side && cells[fact.index] === 0) return fact.index;
      const win = fact?.proofs?.find(p => p.proven === side && cells[p.index] === 0);
      if (win) return win.index;
      if (fact?.proven) return proposed;
      // A child can be known even when its parent was never analysed. Check
      // every legal reply, including wins outside the worker's shortlist.
      const unknown = new Set();
      for (let i = 0; i < cells.length; i++) {
        if (cells[i]) continue;
        const winner = childOf(base, i)?.proven || moves.get(base)?.get(i)?.proven ||
          certified(fact, i)?.proven || certified(fresh, i)?.proven;
        if (winner === side) return i;
        if (!winner) unknown.add(i);
      }
      if (unknown.has(proposed) || !unknown.size) return proposed;
      if (fact?.fallback && unknown.has(fact.index)) return fact.index;
      const alternative = list => Array.isArray(list) ? list.map(c => c.index ?? c).find(i => unknown.has(i)) : undefined;
      const backup = alternative(fresh?.candidates || fresh) ?? alternative(fact?.candidates);
      if (backup != null) return backup;
      return reserve(cells, m.options.size, side, unknown);
    }
    function conflictAt(m, k) {
      const conflict = blocked.get(prefix(m, k));
      return conflict ? { ...conflict } : null;
    }
    return { fork, observe, remember, collect, resolve, known, move, conflictAt,
      empty: () => !positions.size && !branches.size && !moves.size && !blocked.size };
  }

  const api = Object.freeze({ prefer, promote, measurement, adoption, rootChoice, createEvidence, validExact, certified,
    validProof, validRootScope, boardConflict,
    evidenceConflict, moveClaims, validChild, validWitness });
  if (typeof module === 'object') module.exports = api;
  else globalThis.HexEvidence = api;
})();
