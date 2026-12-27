// Three separate layers: the original search, certified choices and the
// decision shown to the player. A prefix owns facts, a branch owns its work.
(() => {
  'use strict';
  const rules = typeof module === 'object' ? require('./rules.js') : globalThis.HexRules;
  const ai = typeof module === 'object' ? require('./ai.js') : globalThis.HexAI;
  const { WIN } = typeof module === 'object' ? require('./search.js') : globalThis.HexSearch;

  // A line certifies its own outcome only. Replay to the first physical
  // connection, checking distance encoding and turn order at the same time.
  function validExact(line, cells, side) {
    const { index, score, proven, pv } = line || {};
    if (![1, 2].includes(proven) || ![1, 2].includes(side) ||
        !Array.isArray(pv) || !pv.length || pv[0] !== index || pv.length > cells.length ||
        score !== (proven === side ? 1 : -1) * (WIN - pv.length)) return false;
    const board = Uint8Array.from(cells), size = Math.sqrt(board.length);
    if (!Number.isInteger(size) || rules.winningPath(board, size, 1).length ||
        rules.winningPath(board, size, 2).length) return false;
    for (const [k, move] of pv.entries()) {
      if (!Number.isInteger(move) || board[move] !== 0) return false;
      board[move] = side;
      if (rules.winningPath(board, size, side).length) return k === pv.length - 1 && side === proven;
      side = rules.other(side);
    }
    return false;
  }

  // Compare whole root analyses. Never splice estimates from two searches.
  function rootChoice(previous, next) {
    const rank = r => r.solved ? 3 : r.proven ? 2 : r.depth > 0 ? 1 : 0;
    if (rank(previous) !== rank(next)) return rank(next) > rank(previous) ? next : previous;
    if (previous.proven && previous.proven === next.proven) {
      if (!!previous.shared !== !!next.shared) return previous.shared ? next : previous;
      // Depth can mean a single search iteration or an exact distance.
      // A verified pairing or a fuller exact shortlist is more useful.
      const witness = r => r.pairs?.length ? 2 : r.carrier?.length ? 1 : 0;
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

  const strength = p => !p?.proven ? 0 : p.proofType === 'exact' ? 4 :
    p.pairs?.length ? 3 : p.carrier?.length ? 2 : 1;
  function stronger(a, b) {
    return strength(a) > strength(b) || strength(a) === strength(b) &&
      (a?.pv?.length || 0) > (b?.pv?.length || 0);
  }
  // All analysis views use the same proof for a given first move.
  function certified(result, index) {
    if (!result || result.conflict || !Number.isInteger(index)) return null;
    let best = null;
    for (const p of [proofOf(result, index), result.played, result, result.candidates?.find(c => c.index === index)]) {
      if (p?.index === index && p.proven && (!best || stronger(p, best))) best = p;
    }
    return best;
  }
  const measurement = r => r?.raw || (r?.shared ? null : r);
  const proofOf = (r, index) => r?.proofs?.find(p => p.index === index);
  const contradicts = (root, line) => !!(root.proven && line?.proven &&
    (root.index === line.index || root.score < 0) && root.proven !== line.proven);

  // Contradictory claims are never resolved by depth, score or arrival order.
  function quarantine(a, b, conflictReason = 'winner') {
    const source = [measurement(a), measurement(b), a, b].find(Boolean);
    const plain = c => ({ index: c.index, score: c.score, pv: c.pv });
    return { ...plain(source), conflict: true, conflictReason, depth: source.depth, nodes: source.nodes,
      ms: source.ms, budgetMs: source.budgetMs, candidates: source.candidates?.map(plain),
      played: source.played && plain(source.played) };
  }

  // A line belongs to its first move. It never imports a sibling's
  // measurement, played flag, or ranking.
  function certificate(line) {
    const { index, score, proven, proofType, pv, carrier, pairs } = line;
    return { index, score, proven, proofType, pv: pv.slice(),
      ...(carrier?.length ? { carrier: carrier.slice() } : {}),
      ...(pairs?.length ? { pairs: pairs.map(p => p.slice()) } : {}) };
  }
  function publicRoot(r) {
    const line = certificate(r);
    return { ...line, candidates: [line], shared: true, solved: !!r.solved,
      ...(r.fromChild ? { fromChild: true } : {}),
      ...(Number.isInteger(r.inferredFrom) ? { inferredFrom: r.inferredFrom } : {}),
      depth: 0, nodes: 0, ms: 0, budgetMs: 0 };
  }
  const differentDistance = (a, b) => a?.proofType === 'exact' && b?.proofType === 'exact' &&
    a.pv?.length !== b.pv?.length;

  function mergeLines(best, other) {
    let result = best;
    const proof = other.played, own = result.played;
    if (proof?.proven && (!own || own.index === proof.index)) {
      if (own?.proven && own.proven !== proof.proven) return quarantine(best, other);
      if (differentDistance(own, proof)) return quarantine(best, other, 'distance');
      if (stronger(proof, own)) result = { ...result, played: proof };
    }
    for (const p of other.proofs || []) {
      const prior = proofOf(result, p.index);
      const played = result.played?.index === p.index ? result.played : null;
      if (prior && prior.proven !== p.proven || played?.proven && played.proven !== p.proven ||
          contradicts(result, p)) return quarantine(best, other);
      if (differentDistance(prior, p) || differentDistance(played, p) ||
          result.index === p.index && differentDistance(result, p)) return quarantine(best, other, 'distance');
      if (!prior || stronger(p, prior)) {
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
    if (result !== best && !best.shared && !best.raw) result.raw = best;
    return result;
  }

  function prefer(previous, next) {
    if (!previous || !next || previous === next) return next || previous;
    if (previous.conflict || next.conflict) return previous.conflict ? previous : next;
    if (previous.proven && next.proven && previous.proven !== next.proven) return quarantine(previous, next);
    if (previous.solved && next.solved && differentDistance(previous, next)) return quarantine(previous, next, 'distance');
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
    if (prior.conflict) return prior;
    if (next.conflict || prior.proven && next.proven && prior.proven !== next.proven) {
      return quarantine(prior, next, next.conflictReason);
    }
    if (prior.solved && next.solved && differentDistance(prior, next)) return quarantine(prior, next, 'distance');
    if (!next.proven || prior.proven && (prior.solved || !next.solved)) return mergeLines(prior, next);
    const root = next.shared ? next : publicRoot(next);
    const result = mergeLines({ ...root, raw: measurement(prior), played: prior.played }, prior);
    return result.conflict ? result : mergeLines(result, next);
  }

  function promote(prior, next, manual = false) {
    if (!prior || !next || prior === next) return prior || next;
    const choice = manual ? prefer(next, prior) : supplement(prior, next);
    if (choice === prior) return prior;
    const result = { ...choice, recheck: prior.recheck, history: prior.history || [] };
    const from = measurement(prior), to = measurement(choice);
    if (choice.candidates !== prior.candidates || from !== to && from?.candidates !== to?.candidates) {
      const event = { index: prior.index, depth: from?.depth ?? 0, budgetMs: from?.budgetMs ?? 0,
        next: choice.index, nextBudgetMs: to?.budgetMs ?? 0, manual };
      if (manual && (next.reusedPosition === true || measurement(next)?.reusedPosition === true)) event.reusedPosition = true;
      if (Number.isFinite(prior.score) && Number.isFinite(choice.score)) {
        Object.assign(event, { nextDepth: to?.depth ?? 0, score: prior.score, nextScore: choice.score,
          winner: prior.proven || 0, nextWinner: choice.proven || 0 });
      }
      result.history = [...result.history.slice(-7), event];
    }
    return result;
  }

  function createEvidence(witness) {
    const branches = new Map(), positions = new Map();
    const prefix = (m, k) => [m.options.size, +m.options.pieRule, ...m.moves.slice(0, k)].join('.');
    const key = (m, k) => prefix(m, k) + '.@' + (m.moves[k] ?? '-');
    // Store individual choices separately from branch history. Keys in
    // dependencies name the actual supporting prefix, even after a fork.
    const moves = new Map(), blocked = new Map(), dependencies = new Map();
    function trim(map, limit) {
      if (map.size <= limit) return;
      const oldest = map.keys().next().value;
      map.delete(oldest);
      if (map === positions) dependencies.delete(oldest);
    }
    // A withdrawn source invalidates dependent roots, not every independent
    // choice at those positions. Purge branch copies before tombstones age out.
    function withdraw(id) {
      positions.delete(id);
      dependencies.delete(id);
      for (const [k, result] of branches) {
        const base = k.slice(0, k.lastIndexOf('.@'));
        const next = base === id && result.shared ? measurement(result) : retract(base, result);
        if (!next) branches.delete(k);
        else if (next !== result) branches.set(k, next);
      }
      for (const [dependent, source] of dependencies) {
        if (source === id) withdraw(dependent);
      }
    }
    function isolate(id, reason = 'winner') {
      if (blocked.has(id)) return false;
      blocked.set(id, reason);
      moves.delete(id);
      for (const k of branches.keys()) if (k.startsWith(id + '.@')) branches.delete(k);
      withdraw(id);
      trim(blocked, 340);
      return true;
    }
    function storeRoot(id, root, source, direct = false) {
      if (blocked.has(id) || source && blocked.has(source)) return false;
      const old = positions.get(id);
      if (old && old.proven !== root.proven) return isolate(id);
      if (old?.solved && root.solved && differentDistance(old, root)) return isolate(id, 'distance');
      // A sibling can see the conclusion without carrying its source step
      // on that branch. Observing it again must not erase the dependency.
      const independent = direct && dependencies.has(id) && !source;
      if (old && !(root.solved && !old.solved) && !(independent && !!root.solved === !!old.solved)) return false;
      positions.set(id, root);
      if (source) dependencies.set(id, source);
      else dependencies.delete(id);
      trim(positions, 340);
      return true;
    }
    function collect(m, k, result) {
      if (!result || m.options.pieRule && k < 2) return false;
      const id = prefix(m, k);
      if (result.conflict) return isolate(id, result.conflictReason);
      if (blocked.has(id)) return false;
      let changed = false;
      if (result.proven && !result.shared && !result.fromChild && result.pv?.[0] === result.index &&
          Number.isFinite(result.score) && result.inferredFrom == null) {
        changed = storeRoot(id, publicRoot(result), null, true);
      }
      if (blocked.has(id)) return changed;
      const lines = moves.get(id) || new Map();
      for (const line of [...(result.proofs || []), result.played, ...(result.candidates || [])]) {
        if (!line?.proven || line.pv?.[0] !== line.index || !Number.isFinite(line.score) ||
            line.fromChild || line.proofType === 'continuation' ||
            result.inferredFrom != null && result.candidates?.includes(line)) continue;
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
      if (!result?.proven && !result?.solved && !result?.played?.proven && !result?.proofs?.length && !result?.conflict) return false;
      if (result.played && result.played.index !== m.moves[m.cursor]) return false;
      const changed = collect(m, m.cursor, result);
      if (blocked.has(prefix(m, m.cursor))) return changed;
      const id = key(m, m.cursor), prior = branches.get(id);
      const best = prefer(result, prior);
      if (best?.conflict) return isolate(prefix(m, m.cursor), best.conflictReason);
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
          changed = isolate(prefix(m, k), point.conflictReason) || changed;
          continue;
        }
        const proof = witness(point);
        if (!proof) continue;
        const source = point.inferredFrom == null ? null : prefix(m, point.inferredFrom);
        if (point.inferredFrom === k + 1) proof.fromChild = true;
        changed = storeRoot(prefix(m, k), proof, source) || changed;
      }
      return changed;
    }
    // Child facts are tied to the stone that led to the child. Even when
    // one candidate fails, siblings stay unproved unless independently solved.
    function retract(base, result) {
      const revoked = line => line?.fromChild && blocked.has(base + '.' + line.index);
      if (!revoked(result) && !revoked(result.played) && !result.proofs?.some(revoked)) return result;
      // Reconstruct from the original ranking, including any independently
      // certified alternatives. Never edit a stored or displayed snapshot.
      const raw = measurement(result);
      if (!raw && revoked(result)) return undefined;
      const baseResult = revoked(result) || result.adjusted ? { ...raw, raw,
        history: result.history, recheck: result.recheck } : { ...result,
        proofs: raw?.proofs, played: raw?.played };
      return mergeLines(baseResult, { proofs: result.proofs?.filter(p => !revoked(p)),
        played: revoked(result.played) ? undefined : result.played });
    }

    function resolve(m, k, result) {
      if (!result || result.conflict || m.options.pieRule && k < 2) return result;
      const base = prefix(m, k);
      if (blocked.has(base)) return quarantine(result, null, blocked.get(base));
      result = retract(base, result);
      if (!result || result.conflict) return result;
      let updated = result;
      const lines = moves.get(base);
      if (lines) {
        const played = lines.get(m.moves[k]);
        updated = mergeLines(result, { proofs: lines.values(), played });
        if (updated.conflict) return updated;
      }
      const examined = new Set((measurement(result)?.candidates || []).map(c => c.index));
      for (const c of result.candidates || []) examined.add(c.index);
      if (Number.isInteger(m.moves[k])) examined.add(m.moves[k]);
      for (const index of examined) {
        const id = base + '.' + index, child = positions.get(id);
        if (!child?.proven || dependencies.get(id) === base) continue;
        const prior = certified(updated, index);
        const pv = [index, ...child.pv], magnitude = child.solved ? WIN - pv.length : 750000;
        const line = { index, pv, proven: child.proven, fromChild: true,
          proofType: child.solved ? 'exact' : 'continuation', score: child.score < 0 ? magnitude : -magnitude };
        if (prior && prior.proven !== line.proven) return quarantine(updated, child);
        if (differentDistance(prior, line)) return quarantine(updated, child, 'distance');
        if (prior && !stronger(line, prior) && (index !== m.moves[k] || updated.played?.proven)) continue;
        updated = mergeLines(updated, { proofs: [line], played: m.moves[k] === index ? line : undefined });
        if (updated.conflict) return updated;
      }
      if (updated.proven || !updated.proofs?.length) return updated;
      const win = updated.proofs.find(p => p.score > 0);
      if (win) {
        const fact = witness({ side: win.proven, winner: win.proven, best: win.index, pv: win.pv });
        if (win.fromChild) {
          fact.fromChild = true;
          if (m.moves[k] === win.index) fact.inferredFrom = k + 1;
        }
        return promote(updated, fact);
      }
      if (!proofOf(updated, updated.index)) return updated;
      const candidates = updated.candidates.filter(c => !proofOf(updated, c.index));
      if (!candidates.length) return updated;
      const { index, score, pv } = candidates[0];
      return { ...updated, raw: measurement(result), adjusted: true, index, score, pv: pv || [index], candidates };
    }
    function known(m, k) {
      const base = prefix(m, k);
      if (blocked.has(base)) return undefined;
      let root = positions.get(base);
      // A solved child can prove that a win exists, even if its parent
      // timed out. Its distance applies to this choice only.
      if (!root && moves.has(base)) {
        const win = [...moves.get(base).values()].find(p => p.score > 0);
        if (win) root = witness({ side: win.proven, winner: win.proven, best: win.index, pv: win.pv });
      }
      const source = dependencies.get(base);
      if (source && k < m.moves.length && source === prefix(m, k + 1)) root = { ...root, inferredFrom: k + 1 };
      if (source && k && source === prefix(m, k - 1)) root = { ...root, inferredFrom: k - 1 };
      return resolve(m, k, prefer(root, branches.get(key(m, k))));
    }
    // Hints and play can use certified wins, never a sibling's heuristic ranking.
    function move(m, proposed, batch, fresh) {
      const k = m.cursor, base = prefix(m, k);
      if (blocked.has(base) || proposed === 'swap' || m.state.canSwap || m.options.pieRule && k < 2) return proposed;
      const fact = prefer(known(m, k), resolve(m, k, batch));
      if (fact?.conflict) return proposed;
      const { side, cells } = m.state;
      if (fact?.proven === side && cells[fact.index] === 0) return fact.index;
      const win = fact?.proofs?.find(p => p.proven === side && cells[p.index] === 0);
      if (win) return win.index;
      if (fact?.proven) return proposed;
      // A child can be known even when its parent was never analysed. Check
      // every legal reply, including wins outside the worker's shortlist.
      const unknown = new Set();
      for (let i = 0; i < cells.length; i++) {
        if (cells[i]) continue;
        const winner = positions.get(base + '.' + i)?.proven || moves.get(base)?.get(i)?.proven ||
          certified(fact, i)?.proven || certified(fresh, i)?.proven;
        if (winner === side) return i;
        if (!winner) unknown.add(i);
      }
      if (unknown.has(proposed) || !unknown.size) return proposed;
      const alternative = list => Array.isArray(list) ? list.map(c => c.index ?? c).find(i => unknown.has(i)) : undefined;
      const backup = alternative(fresh?.candidates || fresh) ?? alternative(fact?.candidates);
      if (backup != null) return backup;
      // A short, deterministic ordering pass also works for a bare Worker
      // index. No extra timed search or sibling estimates enter the book.
      const ordered = ai.chooseMove(cells, m.options.size, side, { level: 'hard', timeMs: 0, analysis: true });
      return alternative(ordered.candidates) ?? unknown.values().next().value;
    }
    function conflictAt(m, k) {
      const conflictReason = blocked.get(prefix(m, k));
      return conflictReason ? { conflict: true, conflictReason } : null;
    }
    return { observe, remember, collect, resolve, known, move, conflictAt,
      empty: () => !positions.size && !branches.size && !moves.size && !blocked.size };
  }

  const api = Object.freeze({ prefer, promote, measurement, createEvidence, validExact, certified });
  if (typeof module === 'object') module.exports = api;
  else globalThis.HexEvidence = api;
})();
