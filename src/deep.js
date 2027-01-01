// Each queue operates on one immutable move prefix. Only completed results
// survive cancellation. A nonterminal tail is evidence, not an extra move.
((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./rules.js'), require('./engine.js'),
    require('./report.js'), require('./review.js'), require('./ai.js'));
  else root.HexDeep = factory(root.HexRules, root.HexEngine, root.HexReport, root.HexReview, root.HexAI);
})(globalThis, (rules, engine, report, review, ai) => {
  'use strict';
  // Reconstruct the frozen first pass even if the other worker has
  // replaced a neighbour already. A zero winner denotes an unknown outcome.
  function initial(results, k, budgetMs) {
    const r = results[k];
    const winner = other => other?.recheck?.initialWinner ?? other?.proven ?? 0;
    return { step: k, initialBest: r.index, initialDepth: r.depth ?? 0,
      initialBudgetMs: r.budgetMs ?? budgetMs, initialScore: r.score ?? null,
      initialWinner: r.proven || 0, childWinner: winner(results[k + 1]) || r.played?.proven || 0,
      previousWinner: winner(results[k - 1]) };
  }
  function matchesPending(plan, results, k, budgetMs) {
    return !!plan && plan.receipt == null && !!results[k] && !results[k].recheck &&
      Object.entries(initial(results, k, budgetMs)).every(([key, value]) => plan[key] === value);
  }

  const hasEvidence = r => r?.proven || r?.played?.proven || r?.proofs?.length ||
    r?.candidates?.some(c => c?.proven);

  // A frozen plan describes why we checked a turn. Save the two actual
  // measurements separately from the human-readable revision event. This
  // lets us verify a discarded attempt even after a later manual review.
  function reading(r, budgetMs) {
    const p = r.played;
    return { index: r.index, depth: r.depth ?? 0, score: r.score ?? null,
      winner: r.proven || 0, budgetMs: r.budgetMs ?? budgetMs, limited: !!r.limited,
      solved: !!r.solved, width: r.candidates?.length || 0, plies: r.pv?.length || 0,
      // Bind the measured move and its source, independently of any
      // certificates added later by the ledger or a neighbouring board.
      reusedPosition: !!r.reusedPosition,
      // Old receipts can describe a single bare root through winner,
      // index and score. Every additional claim needs its own binding.
      evidence: r.proofs?.length || r.candidates?.some(c => c?.proven &&
        (c.index !== r.index || c.proven !== r.proven)) ? engine.adoption(r) : undefined,
      played: p && JSON.stringify([p.index, p.score, p.proven, p.proofType, p.pv,
        !!p.reusedProof, !!p.fromChild, p.carrier, p.pairs, p.virtualWitness]),
      support: r.virtualWitness ? 3 : r.pairs?.length ? 2 : r.carrier?.length ? 1 : 0 };
  }
  // Replay the same choice between the two independent measurements. A
  // copy of the rejected move's score alone cannot explain why it lost.
  function ranking(entry) {
    return { index: entry.index, depth: entry.depth, budgetMs: entry.budgetMs,
      solved: entry.solved, proven: entry.winner || undefined, candidates: { length: entry.width },
      pv: { length: entry.plies }, virtualWitness: entry.support === 3,
      pairs: { length: entry.support === 2 }, carrier: { length: entry.support === 1 } };
  }
  function matchesHistory(result, selected, { cells, side }) {
    const history = result?.history;
    const measured = engine.measurement(result);
    if (measured?.reusedPosition !== undefined && measured.reusedPosition !== true) return false;
    if (measured?.limited !== undefined && (typeof measured.limited !== 'boolean' ||
        measured.limited && measured.budgetMs > 650)) return false;
    // Scans with no frozen first pass keep a detached receipt instead.
    // Compare the worker measurement, never a later ledger overlay.
    if (measured?.receipt !== undefined) {
      try { if (measured.receipt !== engine.adoption(measured)) return false; }
      catch { return false; }
    }
    if (history == null) return !measured?.reusedPosition;
    if (!Array.isArray(history) || history.length > 8) return false;
    if (!history.length) return !measured?.reusedPosition;
    if (!measured) return false;
    // A compacted log can start after the batch. All surviving transitions
    // must be contiguous. Positions and scores describe the displayed
    // decision, while budgets and depths refer to the underlying search.
    let expected = history.length < 8 ? selected : null, adopted;
    const consistent = (index, depth, ms, score, winner) =>
      Number.isInteger(index) && cells[index] === 0 &&
      Number.isInteger(depth) && depth >= 0 && depth <= cells.length &&
      Number.isFinite(ms) && ms >= 0 && ms <= 10000 && Number.isFinite(score) &&
      (winner === 0 || score !== 0 && winner === (score > 0 ? side : 3 - side));
    for (const h of history) {
      if (!h || typeof h.manual !== 'boolean' ||
          h.adoptionVersion !== undefined && (h.adoptionVersion !== 1 || typeof h.adoption !== 'string') ||
          h.adoption !== undefined && (!h.manual || typeof h.adoption !== 'string') ||
          h.reusedPosition !== undefined && (!h.manual || h.reusedPosition !== true) ||
          !consistent(h.index, h.depth, h.budgetMs, h.score, h.winner) ||
          !consistent(h.next, h.nextDepth, h.nextBudgetMs, h.nextScore, h.nextWinner) ||
          !h.manual && (h.depth !== h.nextDepth || h.budgetMs !== h.nextBudgetMs) ||
          expected && (h.index !== expected.index || h.score !== expected.score ||
            h.winner !== expected.winner || h.depth !== expected.depth || h.budgetMs !== expected.budgetMs)) return false;
      if (h.manual) adopted = h;
      expected = { index: h.next, score: h.nextScore, winner: h.nextWinner,
        depth: h.nextDepth, budgetMs: h.nextBudgetMs };
    }
    // Ledger-only updates may follow a manual search without replacing it.
    // The most recent adoption still owns the measurement and its origin.
    if (!!adopted?.reusedPosition !== !!measured.reusedPosition) return false;
    if (adopted && adopted.adoption === undefined) {
      // Old estimate-only logs have no receipt. They cannot substantiate
      // an actual move, a proof, a reused position or a limited search.
      if (hasEvidence(result) || hasEvidence(measured) || measured.played ||
          measured.limited || measured.reusedPosition) return false;
    } else if (adopted) {
      try { if (adopted.adoption !== engine.adoption(measured)) return false; }
      catch { return false; }
    }
    return expected.depth === measured.depth && expected.budgetMs === measured.budgetMs &&
      expected.index === result.index && expected.score === result.score && expected.winner === (result.proven || 0);
  }
  function copyPlan(p) {
    if (!p?.receipt) return { ...p };
    const { first, attempt, kept } = p.receipt;
    return { ...p, receipt: { first: { ...first }, attempt: { ...attempt }, kept } };
  }
  function matchesCompleted(plan, result, k, budgetMs, position) {
    const event = result?.recheck;
    if (!event || !plan?.receipt || plan.step !== k) return false;
    const { first, attempt, kept } = plan.receipt;
    const matches = (entry, limit, index, depth, score, winner, ms) =>
      entry && entry.index === index && entry.depth === depth && entry.score === score &&
      entry.winner === winner && entry.budgetMs === ms && typeof entry.limited === 'boolean' &&
      ms === (entry.limited ? Math.min(650, limit) : limit);
    if (!['step', 'reason', 'previousWinner', 'childWinner', 'initialBest', 'initialBudgetMs',
      'initialDepth', 'initialScore', 'initialWinner'].every(key => event[key] === plan[key]) ||
        typeof kept !== 'boolean' || event.kept !== kept ||
        !matches(first, budgetMs, event.initialBest, event.initialDepth, event.initialScore,
          event.initialWinner, event.initialBudgetMs) ||
        !matches(attempt, Math.min(2000, budgetMs * 3), event.finalBest, event.finalDepth, event.finalScore,
          event.finalWinner, event.budgetMs)) return false;
    const { cells, side } = position;
    const remaining = cells.reduce((n, c) => n + Number(!c), 0);
    const dimensions = ['solved', 'width', 'plies', 'support', 'played', 'reusedPosition', 'evidence'];
    for (const entry of [first, attempt]) {
      if (!Number.isInteger(entry.index) || cells[entry.index] !== 0 ||
          !Number.isInteger(entry.depth) || entry.depth < 0 || entry.depth > cells.length ||
          !Number.isFinite(entry.score) || entry.winner !== 0 &&
          (!entry.score || entry.winner !== (entry.score > 0 ? side : 3 - side))) return false;
      if (entry.reusedPosition !== false || typeof entry.solved !== 'boolean' || entry.solved && !entry.winner ||
          !Number.isInteger(entry.width) || entry.width < 1 || entry.width > 5 ||
          !Number.isInteger(entry.plies) || entry.plies < 1 || entry.plies > remaining ||
          ![0, 1, 2, 3].includes(entry.support) || !entry.winner && entry.support) return false;
    }
    // Quarantine removes the measured winner, but any displayed history
    // must still agree with the resulting, unproven decision.
    if (result.conflict) return matchesHistory(result, null, position);
    if (first.winner && attempt.winner && first.winner !== attempt.winner) return false;
    const a = ranking(first), b = ranking(attempt);
    if (kept !== (engine.rootChoice(a, b) === a)) return false;
    const selected = kept ? first : attempt;
    if (!matchesHistory(result, selected, position)) return false;
    if (result.history?.some(h => h.manual)) return true;
    const measured = engine.measurement(result);
    if (!measured) return false;
    const observed = reading(measured, budgetMs);
    if (dimensions.some(key => observed[key] !== selected[key])) return false;
    return matches(selected, kept ? budgetMs : Math.min(2000, budgetMs * 3),
      measured.index, measured.depth, measured.score, measured.proven || 0, measured.budgetMs) &&
      selected.limited === !!measured.limited;
  }

  function schedule(data, cache, priorities) {
    const { moves, pieRule } = data, end = moves.length;
    const order = Array.from(new Set([...priorities.map(step => step - 1), ...moves.keys()]))
      .filter(k => Number.isInteger(k) && k >= 0 && k < end && !(pieRule && k < 2));
    const total = order.length;
    const tail = total > 0 && !cache.at(end).winner;
    if (tail) order.push(end);
    return { order, total, tail };
  }

  // Re-run this pure selection for a restored queue using its frozen first pass.
  function shortlist(data, cache, priorities, order, results, budgetMs) {
    const { moves, size } = data, end = moves.length;
    // A verified child can expose an incorrect preference in its parent.
    // Conversely, a winning root alone cannot grade a different played move.
    function reason(k, conflicts) {
      const r = results[k], child = results[k + 1], prev = results[k - 1];
      if (!k || !r) return null;
      if (r.conflict || conflicts.has(k)) return 'conflict';
      if (r.solved || r.limited) return null;
      const { side, cells } = cache.at(k);
      // A solved child establishes a winning continuation but does not
      // establish whether another first move would end the game sooner.
      if (child?.solved && child.proven === side && cells.length - k + Number(moves[1] === 'swap') <= 12) {
        return 'distance';
      }
      if (r.proven) return null;
      const outcome = child?.proven || r.played?.proven;
      if (outcome && (outcome === side) !== (moves[k] === r.index)) return 'conflict';
      if (prev?.proven === 3 - side && prev.index !== moves[k - 1] && !prev.played?.proven) return 'missing';
      if (priorities.includes(k + 1)) return 'critical';
      if (!report.stable(r)) return 'unstable';
      if (r.candidates?.length > 1 && r.score - r.candidates[1].score < 20) return 'close';
      return null;
    }
    function plan(k, conflicts) {
      return { ...initial(results, k, budgetMs), reason: reason(k, conflicts) };
    }

    const urgency = { conflict: 6, missing: 5, distance: 4, critical: 3, unstable: 2, close: 1 };
    // Mark both ends of a contradiction before ranking the queue. An
    // unsupported estimate challenged by a proof only rechecks the guess.
    const conflicts = new Set();
    for (const k of order) {
      if (!k || k >= end) continue;
      const { local, adjacent } = review.analysisConflict(cache.at(k), results[k], moves[k],
        cache.at(k + 1), results[k + 1]);
      if (local || adjacent) conflicts.add(k);
      if (adjacent) conflicts.add(k + 1);
    }
    // A lost child and an unresolved parent are one proof away from
    // exposing a missed win. Among otherwise equal priorities, prefer
    // those decisions and boards within reach of the child solver.
    // Keep conflict pairs in their original order, including the tail.
    function benefit(k, p) {
      if (p.reason === 'conflict') return 0;
      const { side } = cache.at(k);
      const empty = size * size - k + Number(moves[1] === 'swap');
      const opportunity = !p.initialWinner && p.childWinner === 3 - side;
      // Prioritize established shorter checks before the wider 35/36-cell
      // window, then earlier estimates outside the reachable frontier.
      const reachable = empty <= 34 || results[k].stats?.bitNodes > 0 ? 3 :
        empty <= ai.MAX_REVIEW ? ai.MAX_REVIEW - empty + 1 : 0;
      return 4 * Number(opportunity) + reachable;
    }
    const selected = order.map(k => plan(k, conflicts)).filter(p => p.reason)
      .map(p => ({ plan: p, benefit: benefit(p.step, p) }))
      .sort((a, b) => urgency[b.plan.reason] - urgency[a.plan.reason] || b.benefit - a.benefit)
      .slice(0, 4);
    return selected.map(item => item.plan);
  }

  // Even a pause before planning, or a run without automatic checks, must
  // retain a consistent first-pass budget. Later manual searches own their
  // own budgets. Shared certificates alone have no search time to verify.
  function matchesBudget(result, budgetMs) {
    const measured = engine.measurement(result);
    if (!measured) return result.shared === true && result.budgetMs === 0;
    const history = result.history;
    if (Array.isArray(history) && history.some(h => h?.manual)) {
      // A full log may have discarded the initial adoption. Otherwise its
      // first transition must start at the requested or main-thread budget.
      return history.length === 8 || history[0]?.budgetMs === budgetMs ||
        history[0]?.budgetMs === Math.min(650, budgetMs);
    }
    return measured.budgetMs === (measured.limited ? Math.min(650, budgetMs) : budgetMs);
  }

  // Apply the same constraints on both sides of freezing. A valid paused
  // measurement must still be valid when copied into the frozen first pass.
  function independent(first, budgetMs, { cells, side }, played) {
    return !!first && !first.recheck && !first.history && !first.shared && !first.raw &&
      !first.adjusted && !first.fallback && !first.reusedPosition &&
      first.budgetMs === (first.limited ? Math.min(650, budgetMs) : budgetMs) &&
      Number.isInteger(first.depth) && first.depth >= 0 && first.depth <= cells.length &&
      Number.isFinite(first.score) && engine.validAnalysis(first, cells, side, played);
  }

  // No plan may exist before the first pass, including the final position,
  // is complete. An empty frozen plan is valid only if replay also selects
  // no checks. Later manual choices must never rewrite the selection basis.
  function matchesPlan(data, snapshot, cache) {
    const { auto, budgetMs, results, checks, checked, checkPlan, firstPass, priorities = [] } = snapshot;
    if (!Array.isArray(results) || !Array.isArray(checked) || !Array.isArray(priorities) ||
        priorities.length > data.moves.length || new Set(priorities).size !== priorities.length ||
        !priorities.every(k => Number.isInteger(k) && k > 0 && k <= data.moves.length)) return false;
    const { order, tail } = schedule(data, cache, priorities);
    if (results.length !== data.moves.length + Number(tail) ||
        data.pieRule && (results[0] || results[1]) ||
        results.some((r, k) => r?.recheck && !checked.includes(k))) return false;
    for (const k of order) {
      const r = results[k];
      // Include the nonterminal tail and exclude only the swap window.
      // Legacy paused scans without automatic checks may still have gaps.
      if (!r && snapshot.status === 'complete') return false;
      if (r && !r.recheck && !matchesBudget(r, budgetMs)) return false;
      if (r && checks === null && auto && budgetMs < 2000 &&
          !independent(r, budgetMs, cache.at(k), data.moves[k])) return false;
    }
    if (checks === null) return !firstPass && !checked.length && snapshot.status !== 'complete' &&
      (checkPlan === null || !auto && Array.isArray(checkPlan) && !checkPlan.length);
    if (!Array.isArray(checks) || !Array.isArray(checkPlan) || checkPlan.length !== checks.length ||
        new Set(checked).size !== checked.length || checked.some(k => !checks.includes(k)) ||
        snapshot.status === 'complete' && checked.length !== checks.length) return false;
    if (!auto || budgetMs >= 2000) return !checks.length && !firstPass;
    if (!Array.isArray(firstPass) || firstPass.length !== results.length ||
        data.pieRule && (firstPass[0] || firstPass[1])) return false;
    for (const k of order) {
      const first = firstPass[k], current = results[k];
      const position = cache.at(k);
      if (!current || !independent(first, budgetMs, position, data.moves[k])) return false;
      const original = reading(first, budgetMs);
      // The discarded first result remains independently bound to its
      // receipt. For an unchecked move the measurement itself is available
      // unless a later explicit adoption is recorded in its history.
      let observed;
      if (checked.includes(k)) observed = checkPlan[checks.indexOf(k)]?.receipt?.first;
      else {
        if (!matchesHistory(current, original, position)) return false;
        if (current.conflict || current.history?.some(h => h.manual)) continue;
        const measured = engine.measurement(current);
        if (measured) observed = reading(measured, budgetMs);
      }
      if (!observed || Object.keys(original).some(key => observed[key] !== original[key])) return false;
    }
    const expected = shortlist(data, cache, priorities, order, firstPass, budgetMs);
    return expected.length === checks.length && expected.every((plan, j) => plan.step === checks[j] &&
      Object.keys(plan).every(key => checkPlan[j]?.[key] === plan[key]));
  }

  function create(data, priorities, notify, {
    createEngine = engine.create, lanes = (globalThis.navigator?.hardwareConcurrency || 1) >= 4 ? 2 : 1,
    resume = null
  } = {}) {
    const { size, pieRule } = data, moves = data.moves.slice(), end = moves.length;
    const cache = rules.replayCache(size, moves, pieRule);
    priorities = [...new Set(resume?.priorities ?? priorities)]
      .filter(k => Number.isInteger(k) && k > 0 && k <= end);
    const { order, total, tail } = schedule({ moves, pieRule }, cache, priorities);
    const results = Array(end + Number(tail)).fill(null);
    const pool = new Set(), checked = new Set();
    let status = 'idle', budgetMs = 800, generation = 0, auto = false, checks = null, checkPlan = null;
    let firstPass = null;
    if (resume) {
      if (!matchesPlan(data, resume, cache)) throw Error('Invalid recheck plan for first-pass measurements');
      firstPass = resume.firstPass?.slice() || null;
      budgetMs = resume.budgetMs;
      auto = resume.auto;
      for (const k of order) results[k] = resume.results[k] || null;
      checks = resume.checks?.slice() || null;
      checkPlan = resume.checkPlan?.map(copyPlan) || null;
      if (checks?.length && checks.length !== checkPlan?.length) throw Error('Incomplete recheck plan');
      for (const k of resume.checked) checked.add(k);
      for (const [i, k] of (checks || []).entries()) {
        if (checked.has(k) ? !matchesCompleted(checkPlan[i], results[k], k, budgetMs, cache.at(k)) :
            !matchesPending(checkPlan[i], results, k, budgetMs)) {
          throw Error('Recheck does not match the saved measurements');
        }
      }
      for (const k of order) {
        if (!checked.has(k) && !matchesHistory(results[k], null, cache.at(k))) {
          throw Error('Review history does not match the saved measurement');
        }
      }
      status = resume.status === 'complete' ? 'complete' : 'paused';
    }
    function snapshot() {
      const count = order.reduce((sum, k) => sum + Number(k < end && !!results[k]), 0);
      return { status, budgetMs, count, total, tail, auto, results: results.slice(),
        priorities: priorities.slice(), firstPass: firstPass?.slice() || null,
        checks: checks?.slice() || null, checked: [...checked],
        checkPlan: checkPlan?.map(copyPlan) || null };
    }
    function emit() { notify(snapshot()); }
    function halt(next) {
      generation++;
      for (const worker of pool) worker.close();
      pool.clear();
      status = next;
    }
    function pause() {
      if (status !== 'running') return;
      halt('paused');
      emit();
    }

    function start(ms = budgetMs, verify = auto) {
      if (status === 'running' || status === 'disposed') return;
      if (!Number.isFinite(ms) || ms < 1 || ms > 2000) throw RangeError('Invalid review budget');
      if (budgetMs !== ms || status === 'complete' || auto !== verify) {
        results.fill(null);
        checked.clear();
        checks = null;
        checkPlan = null;
        firstPass = null;
      }
      budgetMs = ms;
      auto = verify;
      const token = ++generation;
      status = 'running';
      emit();
      async function run(queue, repeat) {
        async function lane() {
          if (generation !== token) return;
          const worker = createEngine();
          pool.add(worker);
          try {
            while (queue.length && generation === token) {
              const k = queue.shift(), { cells, side } = cache.at(k);
              const result = await worker.run(cells, size, side, {
                level: 'hard', timeMs: repeat ? Math.min(2000, budgetMs * 3) : budgetMs,
                analysis: true, independentReview: repeat, pieRule, played: moves[k]
              });
              if (generation !== token) return;
              if (!result) throw Error('Interrupted search');
              const prior = results[k], chosen = engine.prefer(prior, result);
              if (repeat) {
                const j = checks.indexOf(k), plan = checkPlan[j];
                const kept = engine.measurement(chosen)?.candidates !== result.candidates;
                checkPlan[j] = { ...plan, receipt: { kept, first: reading(prior, budgetMs),
                  attempt: reading(result, Math.min(2000, budgetMs * 3)) } };
                results[k] = { ...chosen, recheck: {
                  ...plan, finalBest: result.index,
                  finalDepth: result.depth ?? 0, finalScore: result.score ?? null, finalWinner: result.proven || 0,
                  budgetMs: result.budgetMs ?? Math.min(2000, budgetMs * 3),
                  kept
                } };
                checked.add(k);
              } else {
                results[k] = auto && budgetMs < 2000 ? chosen :
                  { ...chosen, receipt: engine.adoption(chosen) };
              }
              emit();
            }
          } finally {
            if (pool.delete(worker)) worker.close();
          }
        }
        const width = Math.min(2, Math.max(1, lanes), queue.length);
        await Promise.all(Array.from({ length: width }, lane));
      }
      (async () => {
        try {
          await run(order.filter(k => !results[k]), false);
          if (generation !== token) return;
          if (!checks) {
            // IndexedDB preserves object aliases. A shallow copy would let
            // edits to a result silently alter its own verification record.
            firstPass = auto && budgetMs < 2000 ? structuredClone(results) : null;
            checkPlan = firstPass ? shortlist({ size, moves }, cache, priorities, order, firstPass, budgetMs) : [];
            checks = checkPlan.map(p => p.step);
          }
          if (checks.length) {
            emit();
            await run(checks.filter(k => !checked.has(k)), true);
          }
          if (generation !== token) return;
          halt('complete');
        } catch {
          if (generation !== token) return;
          halt('failed');
        }
        emit();
      })();
    }
    return Object.freeze({ start, pause, snapshot, dispose: () => halt('disposed') });
  }
  return { create, matchesPlan, matchesPending, matchesCompleted, matchesHistory, matchesBudget };
});
