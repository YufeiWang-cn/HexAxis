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
  function validAnalysis(result, cells, side, requested) {
    const { index, score, candidates, pv, played, proven, proofType, solved, proofs: lines, conflict } = result;
    if (result.supplemented !== undefined && (result.supplemented !== true || !result.raw ||
        result.raw.shared || result.raw.supplemented || result.raw.conflict || result.raw.adjusted)) return false;
    const claims = result.conflictMoves;
    if (claims !== undefined && (!conflict || result.conflictReason !== 'distance' || !Array.isArray(claims) ||
        claims.length > cells.length || [...claims].some((p, i) => !Array.isArray(p) || p.length !== 2 ||
          !Number.isInteger(p[0]) || cells[p[0]] !== 0 || ![1, 2].includes(p[1]) || i && claims[i - 1][0] >= p[0]))) return false;
    if (result.agreedWinner !== undefined && (!conflict || result.conflictReason !== 'distance' ||
        ![1, 2].includes(result.agreedWinner))) return false;
    if (!Array.isArray(candidates) || !candidates.length || candidates.length > 5 ||
        candidates[0]?.index !== index || candidates[0].score !== score ||
        !validLine(pv, index, cells)) return false;
    if (played !== undefined && (!played || !Number.isInteger(requested) || played.index !== requested ||
        !Number.isFinite(played.score) || !validLine(played.pv, requested, cells))) return false;
    if (proven !== undefined && (!proofs.has(proofType) || !score ||
        proven !== (score > 0 ? side : 3 - side))) return false;
    if (!!solved !== (proofType === 'exact') || solved && !proven) return false;
    if (played?.proven && (!proofs.has(played.proofType) || !played.score ||
        played.proven !== (played.score > 0 ? side : 3 - side))) return false;
    if (proven && played?.proven && (score < 0 || played.index === index) && played.proven !== proven) return false;

    if (conflict && (proven || played?.proven || lines?.length || candidates.some(c => c?.proven))) return false;
    if (lines != null) {
      if (!Array.isArray(lines) || lines.length > cells.length) return false;
      const moves = new Set();
      for (const p of lines) {
        if (!p || !Number.isFinite(p.score) || !p.score || !proofs.has(p.proofType) ||
            p.proven !== (p.score > 0 ? side : 3 - side) || !validLine(p.pv, p.index, cells) ||
            moves.has(p.index) || proven && (score < 0 || p.index === index) && proven !== p.proven ||
            played?.proven && p.index === played.index && p.proven !== played.proven) return false;
        moves.add(p.index);
      }
    }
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
    const records = [result, played, ...candidates, ...(lines || [])];
    // The standalone classic worker bridge can validate plain estimates
    // without the evidence module. Never accept certificates in that mode.
    if (!evidence) return !result.raw && !records.some(c => c?.proven || c?.proofType || c?.fromChild ||
      c?.childSource || c?.virtualWitness || c?.reusedProof);
    if (!evidence.validRootScope(result, side)) return false;
    for (const line of records) {
      if (!line) continue;
      if (!evidence.validProof(line, cells, side)) return false;
    }
    if (result.raw && (result.raw.raw || !validAnalysis(result.raw, cells, side, requested))) return false;
    return !evidence.evidenceConflict(result);
  }

  const evidence = typeof module === 'object' ? require('./evidence.js') : globalThis.HexEvidence;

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
          } else if (options.analysis && (result.raw || result.shared ||
              !validAnalysis(result, cells, side, options.played)) ||
              !options.analysis && (result.solved || result.proven) &&
              (!evidence || !evidence.validRootScope(result, side) || !evidence.validProof(result, cells, side))) {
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

  const api = Object.freeze({ create, ...evidence, validAnalysis });
  if (typeof module === 'object') module.exports = api;
  else globalThis.HexEngine = api;
})();
