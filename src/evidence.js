// Three separate layers: the original search, certified choices and the
// decision shown to the player. A prefix owns facts, a branch owns its work.
(() => {
  'use strict';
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
  const measurement = r => r?.raw || (r?.shared ? null : r);
  const proofOf = (r, index) => r?.proofs?.find(p => p.index === index);
  const contradicts = (root, line) => !!(root.proven && line?.proven &&
    (root.index === line.index || root.score < 0) && root.proven !== line.proven);

  // Contradictory claims are never resolved by depth, score or arrival order.
  function quarantine(a, b) {
    const source = [measurement(a), measurement(b), a, b].find(Boolean);
    const plain = c => ({ index: c.index, score: c.score, pv: c.pv });
    return { ...plain(source), conflict: true, depth: source.depth, nodes: source.nodes,
      ms: source.ms, budgetMs: source.budgetMs, candidates: source.candidates?.map(plain),
      played: source.played && plain(source.played) };
  }

  function prefer(previous, next) {
    if (!previous || !next || previous === next) return next || previous;
    if (previous.conflict || next.conflict) return previous.conflict ? previous : next;
    if (previous.proven && next.proven && previous.proven !== next.proven) return quarantine(previous, next);
    const best = rootChoice(previous, next);
    const other = best === previous ? next : previous;
    let result = best;
    if (best.shared) {
      const a = measurement(previous), b = measurement(next);
      const raw = a && b ? rootChoice(a, b) : a || b;
      if (raw && raw !== best.raw) result = { ...best, raw,
        played: best.played?.proven ? best.played : raw.played };
    }
    const proof = other.played, own = result.played;
    if (proof?.proven && (!own || own.index === proof.index)) {
      if (own?.proven && own.proven !== proof.proven) return quarantine(best, other);
      if (stronger(proof, own)) result = { ...result, played: proof };
    }
    // Merge certified moves only. A partial set of losses cannot prove a root loss.
    for (const p of other.proofs || []) {
      const prior = proofOf(result, p.index);
      if (prior && prior.proven !== p.proven ||
          result.played?.proven && result.played.index === p.index && result.played.proven !== p.proven ||
          contradicts(result, p)) {
        return quarantine(best, other);
      }
      if (!prior || stronger(p, prior)) {
        const proofs = (result.proofs || []).filter(v => v !== prior);
        result = { ...result, proofs: [...proofs, p] };
      }
    }
    const actual = proofOf(result, result.played?.index);
    if (contradicts(result, result.played) ||
        actual && result.played.proven && actual.proven !== result.played.proven) return quarantine(best, other);
    if (actual && stronger(actual, result.played)) result = { ...result, played: actual };
    return result;
  }

  function promote(prior, next, manual = false) {
    if (!prior || !next || prior === next) return prior || next;
    // A witness can arrive from a board recheck. Import its certificate
    // automatically, but keep the batch's measurements until the user applies it.
    if (!manual && next.shared && next.raw && measurement(prior)) {
      next = { ...next, raw: measurement(prior),
        played: next.played?.proven ? next.played : prior.played };
    }
    const choice = prefer(next, prior);
    if (choice === prior) return prior;
    const result = { ...choice, recheck: prior.recheck, history: prior.history || [] };
    const from = measurement(prior), to = measurement(choice);
    if (choice.candidates !== prior.candidates || from !== to && from?.candidates !== to?.candidates) {
      const event = { index: prior.index, depth: from?.depth ?? 0, budgetMs: from?.budgetMs ?? 0,
        next: choice.index, nextBudgetMs: to?.budgetMs ?? 0, manual };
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
    function store(map, id, result, limit) {
      const prior = map.get(id), best = prefer(result, prior);
      if (best === prior) return false;
      map.set(id, best);
      if (map.size > limit) map.delete(map.keys().next().value);
      return true;
    }
    function remember(m, result) {
      if (!result?.proven && !result?.solved && !result?.played?.proven && !result?.proofs?.length && !result?.conflict) return false;
      if (result.played && result.played.index !== m.moves[m.cursor]) return false;
      return store(branches, key(m, m.cursor), result, 170);
    }
    function observe(m, points) {
      let changed = false;
      for (const [k, point] of points.entries()) {
        if (!point.winner || point.conflict || m.options.pieRule && k < 2) continue;
        const proof = witness(point);
        if (!proof) continue;
        const prior = positions.get(prefix(m, k));
        if (prior?.proven === proof.proven && (prior.solved || !proof.solved)) continue;
        changed = store(positions, prefix(m, k), proof, 340) || changed;
      }
      return changed;
    }
    // Child facts are tied to the stone that led to the child. Even when
    // one candidate fails, siblings stay unproved unless independently solved.
    function resolve(m, k, result) {
      if (!result || result.conflict || result.solved || m.options.pieRule && k < 2) return result;
      const base = prefix(m, k);
      const examined = new Set((result.candidates || []).map(c => c.index));
      if (Number.isInteger(m.moves[k])) examined.add(m.moves[k]);
      let updated = result;
      for (const index of examined) {
        const child = positions.get(base + '.' + index);
        if (!child?.proven || child.conflict) continue;
        const proof = proofOf(updated, index);
        if (proof?.proven === child.proven) continue;
        const line = { index, pv: [index, ...child.pv], proven: child.proven, proofType: 'continuation',
          score: child.score < 0 ? 750000 : -750000 };
        if (proof || contradicts(updated, line) ||
            updated.played?.index === index && updated.played.proven && updated.played.proven !== line.proven) {
          return quarantine(updated, child);
        }
        updated = { ...updated, proofs: [...(updated.proofs || []), line] };
        if (m.moves[k] === index && !updated.played?.proven) updated.played = line;
      }
      if (updated.proven || !updated.proofs?.length) return updated;
      const win = updated.proofs.find(p => p.score > 0);
      if (win) {
        const fact = witness({ side: win.proven, winner: win.proven, best: win.index, pv: win.pv });
        return promote(updated, fact);
      }
      if (!proofOf(updated, updated.index)) return updated;
      const candidates = updated.candidates.filter(c => !proofOf(updated, c.index));
      if (!candidates.length) return updated;
      const { index, score, pv } = candidates[0];
      return { ...updated, raw: measurement(result), adjusted: true, index, score, pv: pv || [index], candidates };
    }
    function known(m, k) {
      return resolve(m, k, prefer(positions.get(prefix(m, k)), branches.get(key(m, k))));
    }
    // Hints and play can use certified wins, never a sibling's heuristic ranking.
    function move(m, proposed, batch) {
      const fact = prefer(known(m, m.cursor), batch);
      if (!fact || fact.conflict || proposed === 'swap' || m.state.canSwap) return proposed;
      const { side, cells } = m.state;
      if (fact.proven === side && cells[fact.index] === 0) return fact.index;
      const win = fact.proofs?.find(p => p.proven === side && cells[p.index] === 0);
      if (win) return win.index;
      if (!fact.proven && proofOf(fact, proposed)?.proven === 3 - side) {
        const safe = fact.candidates?.find(c => cells[c.index] === 0 && !proofOf(fact, c.index) && !c.proven);
        if (safe) return safe.index;
      }
      return proposed;
    }
    return { observe, remember, resolve, known, move, empty: () => !positions.size && !branches.size };
  }

  const api = Object.freeze({ prefer, promote, measurement, createEvidence });
  if (typeof module === 'object') module.exports = api;
  else globalThis.HexEvidence = api;
})();
