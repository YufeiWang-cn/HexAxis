// Each queue operates on one immutable move prefix. Only completed results
// survive cancellation. A nonterminal tail is evidence, not an extra move.
((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./rules.js'), require('./engine.js'),
    require('./report.js'), require('./review.js'));
  else root.HexDeep = factory(root.HexRules, root.HexEngine, root.HexReport, root.HexReview);
})(globalThis, (rules, engine, report, review) => {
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

  // A frozen plan describes why we checked a turn. Save the two actual
  // measurements separately from the human-readable revision event. This
  // lets us verify a discarded attempt even after a later manual review.
  function reading(r, budgetMs) {
    return { index: r.index, depth: r.depth ?? 0, score: r.score ?? null,
      winner: r.proven || 0, budgetMs: r.budgetMs ?? budgetMs, limited: !!r.limited };
  }
  function copyPlan(p) {
    if (!p?.receipt) return { ...p };
    const { first, attempt, kept } = p.receipt;
    return { ...p, receipt: { first: { ...first }, attempt: { ...attempt }, kept } };
  }
  function matchesCompleted(plan, result, k, budgetMs) {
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
    const measured = engine.measurement(result);
    const latest = Array.isArray(result.history) && result.history.findLast(h => h?.manual);
    if (result.conflict) return true; // quarantine removes the measured winner
    if (!measured) return false;
    const selected = kept ? first : attempt;
    if (latest) {
      // Manual adoption replaces the measurement. Check both ends of a
      // complete history, allowing later proof-only revisions to adjust
      // the visible decision without changing the recorded search.
      const history = result.history, start = history[0];
      if (history.length < 8 && start?.nextDepth != null &&
          (start.depth !== selected.depth || start.budgetMs !== selected.budgetMs ||
            start.winner !== selected.winner)) return false;
      if (measured.budgetMs !== latest.nextBudgetMs || measured.depth !== latest.nextDepth) return false;
      return latest !== history.at(-1) || result.shared || result.adjusted ||
        latest.next === measured.index && latest.nextScore === measured.score &&
        latest.nextWinner === (measured.proven || 0);
    }
    return matches(selected, kept ? budgetMs : Math.min(2000, budgetMs * 3),
      measured.index, measured.depth, measured.score, measured.proven || 0, measured.budgetMs) &&
      selected.limited === !!measured.limited;
  }

  function create(data, priorities, notify, {
    createEngine = engine.create, lanes = (globalThis.navigator?.hardwareConcurrency || 1) >= 4 ? 2 : 1,
    resume = null
  } = {}) {
    const { size, pieRule } = data, moves = data.moves.slice(), end = moves.length;
    const cache = rules.replayCache(size, moves, pieRule);
    const order = Array.from(new Set([...priorities.map(step => step - 1), ...moves.keys()]))
      .filter(k => Number.isInteger(k) && k >= 0 && k < end && !(pieRule && k < 2));
    const total = order.length;
    const tail = total > 0 && !cache.at(end).winner;
    if (tail) order.push(end);
    const results = Array(end + Number(tail)).fill(null);
    const pool = new Set(), checked = new Set();
    let status = 'idle', budgetMs = 800, generation = 0, auto = false, checks = null, checkPlan = null;
    if (resume) {
      budgetMs = resume.budgetMs;
      auto = resume.auto;
      for (const k of order) results[k] = resume.results[k] || null;
      checks = resume.checks?.slice() || null;
      checkPlan = resume.checkPlan?.map(copyPlan) || null;
      if (checks?.length && checks.length !== checkPlan?.length) throw Error('Incomplete recheck plan');
      for (const k of resume.checked) checked.add(k);
      for (const [i, k] of (checks || []).entries()) {
        if (checked.has(k) ? !matchesCompleted(checkPlan[i], results[k], k, budgetMs) :
            !matchesPending(checkPlan[i], results, k, budgetMs)) {
          throw Error('Recheck does not match the saved measurements');
        }
      }
      status = resume.status === 'complete' ? 'complete' : 'paused';
    }
    function snapshot() {
      const count = order.reduce((sum, k) => sum + Number(k < end && !!results[k]), 0);
      return { status, budgetMs, count, total, tail, auto, results: results.slice(),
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

    // Freeze the entire shortlist before starting either lane. A completed
    // check can change a neighbour's outcome, even across a pause or reload.
    function plan(k, conflicts) {
      return { ...initial(results, k, budgetMs), reason: reason(k, conflicts) };
    }

    function shortlist() {
      const urgency = { conflict: 6, missing: 5, distance: 4, critical: 3, unstable: 2, close: 1 };
      const eligible = auto && budgetMs < 2000 ? order : [];
      // Mark both ends of a contradiction before ranking the queue. An
      // unsupported estimate challenged by a proof only rechecks the guess.
      const conflicts = new Set();
      for (const k of eligible) {
        if (!k || k >= end) continue;
        const { local, adjacent } = review.analysisConflict(cache.at(k), results[k], moves[k],
          cache.at(k + 1), results[k + 1]);
        if (local || adjacent) conflicts.add(k);
        if (adjacent) conflicts.add(k + 1);
      }
      const selected = eligible.map(k => [k, plan(k, conflicts)]).filter(([, p]) => p.reason)
        .sort((a, b) => urgency[b[1].reason] - urgency[a[1].reason]).slice(0, 4);
      checks = selected.map(([k]) => k);
      checkPlan = selected.map(([, p]) => p);
    }

    function start(ms = budgetMs, verify = auto) {
      if (status === 'running' || status === 'disposed') return;
      if (!Number.isFinite(ms) || ms < 1 || ms > 2000) throw RangeError('Invalid review budget');
      if (budgetMs !== ms || status === 'complete' || auto !== verify) {
        results.fill(null);
        checked.clear();
        checks = null;
        checkPlan = null;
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
                analysis: true, pieRule, played: moves[k]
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
              } else results[k] = chosen;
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
          if (!checks) shortlist();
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
  return { create, matchesPending, matchesCompleted };
});
