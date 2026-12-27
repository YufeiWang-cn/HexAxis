// One search at a time. A completed worker can keep its cached board geometry.
(() => {
  'use strict';
  const ai = typeof module === 'object' ? require('./ai.js') : globalThis.HexAI;

  function validLine(pv, index, cells) {
    if (!Array.isArray(pv) || pv[0] !== index || pv.length > cells.length) return false;
    const seen = new Set();
    for (const i of pv) {
      if (!Number.isInteger(i) || cells[i] !== 0 || seen.has(i)) return false;
      seen.add(i);
    }
    return true;
  }

  const proofs = new Set(['exact', 'tactic', 'search', 'virtual', 'dfpn', 'continuation']);
  function validAnalysis({ index, score, candidates, pv, played, proven, proofType, solved }, cells, side, requested) {
    if (!Array.isArray(candidates) || candidates.length > 5 ||
        candidates[0]?.index !== index || candidates[0].score !== score ||
        !validLine(pv, index, cells)) return false;
    if (played !== undefined && (!played || !Number.isInteger(requested) || played.index !== requested ||
        !Number.isFinite(played.score) || !validLine(played.pv, requested, cells))) return false;
    if (proven !== undefined && (!proofs.has(proofType) || !score ||
        proven !== (score > 0 ? side : 3 - side))) return false;
    if (solved && (proofType !== 'exact' || !proven)) return false;
    if (played?.proven && (!proofs.has(played.proofType) || !played.score ||
        played.proven !== (played.score > 0 ? side : 3 - side))) return false;

    // Alternative lines may share moves, but each starts at its own candidate.
    const seen = new Set();
    const free = i => Number.isInteger(i) && cells[i] === 0 && !seen.has(i);
    let previous = score;
    for (const choice of candidates) {
      if (!free(choice?.index) || !Number.isFinite(choice.score) || choice.score > previous) return false;
      if (choice.proven && (!proofs.has(choice.proofType) || !choice.score ||
          choice.proven !== (choice.score > 0 ? side : 3 - side))) return false;
      if (choice.pv !== undefined && !validLine(choice.pv, choice.index, cells)) return false;
      previous = choice.score;
      seen.add(choice.index);
    }
    return true;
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

  // The actual move can have an independent proof even when the root
  // search is inconclusive. Keep that proof when the root itself improves.
  function prefer(previous, next) {
    if (!previous || !next || previous === next) return next || previous;
    const best = rootChoice(previous, next);
    const other = best === previous ? next : previous;
    const proof = other.played, own = best.played;
    if (!proof?.proven || own && own.index !== proof.index ||
        best.proven && other.proven && best.proven !== other.proven) return best;
    const strength = p => !p?.proven ? 0 : p.proofType === 'exact' ? 4 :
      p.pairs?.length ? 3 : p.carrier?.length ? 2 : 1;
    if (strength(own) > strength(proof) || strength(own) === strength(proof) &&
        (own.proven !== proof.proven || (own.pv?.length || 0) >= (proof.pv?.length || 0))) return best;
    return { ...best, played: proof };
  }

  // A promotion replaces a complete search. Preserve the audit trail from
  // this batch, not activity from another line in the position cache.
  function promote(prior, next, manual = false) {
    if (!prior || !next || prior === next) return prior || next;
    const choice = prefer(next, prior);
    if (choice === prior) return prior;
    const changed = choice.candidates !== prior.candidates;
    const result = { ...choice, recheck: prior.recheck, history: prior.history || [] };
    if (changed) {
      const event = { index: prior.index, depth: prior.depth, budgetMs: prior.budgetMs,
        next: choice.index, nextBudgetMs: choice.budgetMs, manual };
      result.history = [...result.history.slice(-7), event];
    }
    return result;
  }

  function create({
    Worker = globalThis.Worker,
    protocol = globalThis.location?.protocol,
    offline = globalThis.HexOffline,
    chooseMove = ai.createSearch()
  } = {}) {
    let worker = null, pending = null, serial = 0;

    function discardWorker() {
      if (!worker) return;
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      worker = null;
    }

    function cancel() {
      if (!pending) return;
      clearTimeout(pending.timer);
      discardWorker();
      pending.resolve(null);
      pending = null;
    }

    function close() {
      cancel();
      discardWorker();
    }

    function run(input, size, side, settings = {}) {
      cancel();
      return new Promise((resolve, reject) => {
        const start = performance.now(), id = ++serial;
        const cells = Uint8Array.from(input), options = { ...settings };
        const ceiling = ai.maxBudgetMs(options);
        const job = pending = { resolve, timer: null };

        function finish(result) {
          clearTimeout(job.timer);
          pending = null;
          if (worker) worker.onmessage = worker.onerror = worker.onmessageerror = null;
          if (!Number.isInteger(result?.depth) || result.depth < 0 ||
              !Number.isInteger(result.nodes) || result.nodes < 0 || !Number.isFinite(result.score)) {
            reject(new Error('Invalid search result'));
          } else if (!Number.isInteger(result.index) || cells[result.index] !== 0) {
            reject(new Error('Illegal search move'));
          } else if (options.analysis && !validAnalysis(result, cells, side, options.played)) {
            reject(new Error('Invalid search analysis'));
          } else {
            resolve({ ...result, ms: Math.round(performance.now() - start) });
          }
        }

        function local() {
          clearTimeout(job.timer);
          discardWorker();
          // Give navigation a chance to cancel before entering synchronous code.
          job.timer = setTimeout(() => {
            if (pending !== job) return;
            try {
              // Preserve automatic planning within the main-thread cap.
              const cap = Math.min(ceiling, 650);
              const localOptions = Number.isFinite(options.timeMs)
                ? { ...options, timeMs: cap } : { ...options, maxTimeMs: cap };
              const answer = chooseMove(cells, size, side, localOptions);
              finish(cap < ceiling ? { ...answer, limited: true, budgetMs: answer.budgetMs ?? cap } : answer);
            } catch (error) {
              pending = null;
              reject(error);
            }
          }, 0);
        }

        if (!Worker || (protocol === 'file:' && !offline)) return local();
        try {
          worker ??= protocol === 'file:' ? offline.create(Worker) : new Worker('src/worker.js');
          const source = worker;
          // A terminated worker can still have events queued during a retry.
          const active = () => pending === job && worker === source;
          worker.onmessage = ({ data }) => {
            if (!active()) return;
            if (Number.isSafeInteger(data?.id) && data.id > 0 && data.id < id) return;
            finish(data?.id === id ? data.result : null);
          };
          worker.onerror = worker.onmessageerror = event => {
            event.preventDefault?.();
            if (active()) local();
          };
          job.timer = setTimeout(() => {
            if (active()) local();
          }, Math.min(ceiling + 1500, 2147483647));
          worker.postMessage({ id, cells, size, side, options });
        } catch { local(); }
      });
    }

    return Object.freeze({ run, cancel, close });
  }

  const api = Object.freeze({ create, prefer, promote, validAnalysis });
  if (typeof module === 'object') module.exports = api;
  else globalThis.HexEngine = api;
})();
