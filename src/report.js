// Prefer proved outcomes and forced moves. Compare a completed search only
// against its own candidates; otherwise score all legal moves in one ply.
((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./ai.js'), require('./review.js'), require('./evidence.js'));
  else root.HexReport = factory(root.HexAI, root.HexReview, root.HexEvidence);
})(globalThis, (ai, review, evidence) => {
  'use strict';
  const grades = ['top', 'excellent', 'sound', 'slow', 'error', 'blunder'];
  const values = [100, 95, 85, 65, 35, 0];
  const emptyStats = () => ({ n: 0, points: 0, hits: 0, misses: 0, lostWins: 0, missedBlocks: 0, mistakes: 0,
    distribution: Array(6).fill(0), ms: 0, timed: 0 });
  const rank = gap => gap === 0 ? 0 : gap <= 3 ? 1 : gap <= 10 ? 2 : gap <= 24 ? 3 : 4;
  const searchGap = gap => 95 * Math.tanh(gap / 440);
  const isEstimate = score => Number.isFinite(score) && Math.abs(score) < 250000;

  // Stability is a diagnostic about consecutive completed searches, not
  // a proof. Even stable searches can miss a winning move beyond the horizon.
  function stable(result) {
    if (result?.conflict || result?.adjusted || result?.fallback) return false;
    if (!Array.isArray(result?.iterations) || result.depth < 3 || !Number.isInteger(result.depth)) return false;
    // A, B, A, A is still recovering from a reversal. Require one further
    // completed iteration before calling the returning leader stable.
    const prior = result.iterations.at(-4), other = result.iterations.at(-3);
    if (prior?.depth === result.depth - 3 && other?.depth === result.depth - 2 &&
        prior.index === result.index && other.index !== result.index) return false;
    const [a, b] = result.iterations.slice(-2);
    return !!a && !!b && b.depth === result.depth && a.depth === b.depth - 1 &&
      Number.isInteger(result.index) && result.index >= 0 && a.index === b.index && b.index === result.index &&
      isEstimate(a.score) && isEstimate(b.score) && Math.sign(a.score) === Math.sign(b.score) &&
      b.score === result.score;
  }

  function sourceOf(rating, before, after) {
    const { grade, reason } = rating;
    if (reason === 'estimate') return 'onePly';
    if (reason === 'preferred' || reason === 'unstable' || reason === 'deep') return 'deep';
    if (reason === 'proven') return 'proof';
    if (reason === 'alreadyLost') return 'tactical';
    if (grade === null) return 'unrated';
    if (reason === 'onePly' || reason === 'deep' || reason === 'exact') return reason;
    if (reason === 'lostWin') return before.solved && after.solved ? 'exact' : 'proof';
    return 'tactical';
  }

  function verifiedLine(line, point) {
    return line && (!(line.solved || line.proofType === 'exact') ||
      evidence.validExact(line, point.cells, point.side));
  }

  function rejected(analysis, point, index) {
    const proof = evidence.certified(analysis, index);
    return proof?.proven === 3 - point.side && verifiedLine(proof, point) &&
      (!proof.fromChild || evidence.validChild(proof, point.cells, point.side));
  }

  function compare(analysis, point, move) {
    if (analysis?.conflict) return null;
    // A caller can pass a search without the live evidence book. Do not
    // reuse its leader after independent evidence has ruled that move out.
    if (!analysis?.proven && rejected(analysis, point, analysis?.index)) {
      return { withdrawn: true, stable: false, comparable: false };
    }
    if (analysis?.adjusted) {
      // The old leader was refuted after the search. Keep the new pick,
      // but never use a truncated ranking to calculate an accuracy gap.
      return { best: analysis.candidates[0], stable: false, comparable: false };
    }
    analysis = evidence.measurement(analysis);
    if (!verifiedLine(analysis, point) || !Number.isInteger(analysis.depth) || analysis.depth < 1) return null;
    const { depth, index, played } = analysis;
    const valid = choice => verifiedLine(choice, point) && Number.isInteger(choice.index) && point.cells[choice.index] === 0 &&
      Number.isFinite(choice.score) && (choice.depth === undefined || choice.depth === depth);
    const candidates = Array.isArray(analysis.candidates) ? analysis.candidates.filter(valid) : [];
    const best = candidates.find(c => c.index === index) || (valid(analysis) ? analysis : null);
    const actual = valid(played) && played.index === move ? played :
      candidates.find(c => c.index === move) || (best?.index === move ? best : null);
    // Mate and selective-search bounds do not share the static evaluation scale.
    const comparable = best && actual && !analysis.solved && !analysis.proven && !best.proven && !actual.proven &&
      isEstimate(best.score) && isEstimate(actual.score) && best.score >= actual.score;
    return { candidates, depth, best, actual, comparable, stable: stable(analysis) };
  }

  function grade(points, size, moves, k, pieRule, comparison, cachedEstimate) {
    const before = points[k], after = points[k + 1], move = moves[k];
    if (move === 'swap' || pieRule && (k === 0 || k === 1)) return { grade: null, reason: 'exchange' };
    const { side, cells } = before;
    const tag = (grade, best, reason, gap = null) => ({ grade, best, reason, gap });
    if (before.conflict || after.conflict || review.edgeConflict(before, after, move)) {
      return tag(null, undefined, 'unverified');
    }
    const unknown = () => {
      // Do not continue recommending a provisional leader once its
      // continuation is refuted. A proved best defense may still be losing.
      const pick = comparison?.best?.index;
      const refuted = pick === move && after.winner === 3 - side;
      return tag(null, before.best ?? (refuted || before.winner ? undefined : pick), 'unverified');
    };
    const both = before.winner && after.winner;
    const change = () => before.winner === side ? tag(5, before.best, 'lostWin') : unknown();
    const exact = both && Number.isInteger(before.distance) && Number.isInteger(after.distance);
    if (exact && before.winner !== after.winner) return change();
    const ours = before.wins || (cells ? review.route(cells, size, side).wins : []);
    const blocks = before.blocks || (cells ? review.route(cells, size, 3 - side).wins : []);
    // A longer calculation may establish the distance to the win, but
    // should never reward overlooking a direct win or mandatory defense.
    if (ours.length && !ours.includes(move)) {
      const loses = after.winner === 3 - side || blocks.some(i => i !== move);
      return tag(loses ? 5 : 4, ours[0], 'missedWin');
    }
    if (!ours.length && blocks.length === 1 && blocks[0] !== move) {
      if (both && before.winner !== after.winner) return change();
      return tag(4, blocks[0], 'missedBlock');
    }
    // Every reply loses on the very next turn. Exact equal distances do
    // not turn a decision with no possible defense into a best-move hit.
    if (!ours.length && blocks.length > 1) return { grade: null, reason: 'alreadyLost' };
    if (exact) {
      const delay = before.distance - 1 !== after.distance;
      return tag(delay ? 1 : 0, delay ? before.best : move, 'exact');
    }
    if (ours.length) return tag(0, move, 'forced');
    if (blocks.length === 1) return tag(0, move, 'block');
    if (both && before.winner !== after.winner) return change();
    if (before.solved && Number.isInteger(before.distance) && before.best === move) return tag(0, move, 'exact');
    // The continuation may prove a win while leaving the fastest route
    // unknown. Keep the certificate visible, outside accuracy and hit rate.
    if (after.winner === side || before.winner === side && before.best === move) {
      return tag(null, before.solved ? before.best : move, 'proven');
    }
    if (after.winner || before.winner) return unknown();

    // The opening book is a policy choice, not a scored iteration. Use
    // exactly the same offer as the engine, including on a quick report.
    if (!k && !comparison) {
      const start = ai.chooseMove(cells, size, side, { analysis: true, pieRule, timeMs: 0 });
      return tag(null, start.index, 'opening');
    }

    // Keep estimates in their own distribution. Including only estimated
    // losses and omitting estimated top moves would bias accuracy downward.
    const estimate = (best, reason, gap, scale) =>
      ({ ...tag(null, best, reason, gap), estimateGrade: rank(scale) });
    if (comparison?.comparable) {
      const { best, actual } = comparison;
      const gap = best.score - actual.score;
      const reason = !gap ? 'preferred' : comparison.stable ? 'deep' : 'unstable';
      return estimate(best.index, reason, gap, searchGap(gap));
    }
    if (comparison?.best || comparison?.withdrawn) return unknown();

    if (cachedEstimate) return cachedEstimate;
    const scores = ai.scoreMoves(cells, size, side);
    let best = move;
    for (let i = 0; i < cells.length; i++) {
      if (!cells[i] && scores[i] > scores[best]) best = i;
    }
    const gap = scores[best] - scores[move];
    return estimate(best, 'estimate', gap, gap);
  }

  function copyLine(line) {
    const result = {};
    for (const key of ['index', 'score', 'depth', 'proven', 'proofType', 'solved', 'fromChild', 'reusedProof']) {
      if (line[key] !== undefined) result[key] = line[key];
    }
    const example = line.virtualWitness;
    if (example?.pv?.length) result.virtualWitness = { pv: example.pv.slice(),
      carrier: example.carrier?.slice() || [], pairs: example.pairs?.map(p => p.slice()) || [] };
    // Report data is read-only. Expose only the evidence needed to display
    // this line, never a reference into a live child record.
    if (line.childSource) {
      result.childType = line.childSource.proofType;
    }
    for (const key of ['pv', 'carrier', 'mustPlay']) {
      if (Array.isArray(line[key])) result[key] = line[key].slice();
    }
    if (Array.isArray(line.pairs)) result.pairs = line.pairs.map(pair => pair.slice());
    return result;
  }
  // Keep the search trace bound to the scan that produced it. A promoted
  // certificate may have a different leader, depth and scale of scores.
  // A promoted root and a separately verified played move need not occur
  // in proofs[]. Keep one supported line per move, even outside the ranking.
  function channels(r) {
    return r ? [...(r.proofs || []), r, r.played, ...(r.candidates || [])].filter(p => p?.proven) : [];
  }

  // A later position may have withdrawn a child that justified an earlier
  // adjustment. Rebuild only affected decisions against the final timeline,
  // retaining the original measurement and any independent certificates.
  function supportedAnalysis(analysis, points, moves, k) {
    const supported = p => review.supportedLine(p, k, moves, points);
    if (!analysis || channels(analysis).every(supported)) return analysis;
    const raw = evidence.measurement(analysis);
    const base = supported(analysis) ? analysis : raw;
    if (!base) return null;
    const current = { ...base, raw, history: analysis.history, recheck: analysis.recheck,
      played: supported(analysis.played) ? analysis.played : raw?.played,
      candidates: base.candidates?.filter(supported), proofs: analysis.proofs?.filter(supported) || [] };
    for (const p of raw?.proofs || []) {
      if (supported(p) && !current.proofs.some(c => c.index === p.index)) current.proofs.push(p);
    }
    if (analysis.adjusted && raw?.candidates) {
      const candidates = raw.candidates.filter(c => !rejected(current, points[k], c.index));
      if (candidates.length) {
        const { index, score, pv } = candidates[0];
        Object.assign(current, { index, score, pv: pv || [index], candidates, fallback: false });
      }
    }
    return current;
  }

  function sameWitness(a, b) {
    return ['pv', 'carrier', 'pairs'].every(key =>
      JSON.stringify(a?.[key] || []) === JSON.stringify(b?.[key] || []));
  }

  // Keep the reason on each position. The row headline must never hide
  // a contested winner behind an unrelated disagreement about distance.
  function conflictDetails(before, after, move) {
    const conflicts = [];
    function add(side, reason, winner) {
      if (reason) conflicts.push({ side, reason, agreedWinner: reason === 'distance' ? winner ?? null : null });
    }
    add('before', before.conflictReason, before.agreedWinner);
    add('after', after.conflictReason, after.agreedWinner);
    add('relation', review.edgeConflict(before, after, move), before.winner);
    conflicts.sort((a, b) => Number(b.reason === 'winner') - Number(a.reason === 'winner'));
    const top = conflicts[0];
    return { conflicts, conflictReason: top?.reason ?? null,
      conflictSide: top && conflicts[1]?.reason === top.reason ? 'both' : top?.side ?? null,
      agreedWinner: conflicts.length === 1 ? top.agreedWinner : null };
  }

  // A diagnostic is never evidence. Only describe a child search attached
  // to this particular measurement, not an earlier cached visit.
  // Counts alone cannot distinguish a skipped reply from a real search.
  // Rebuild every displayed count from the distinct legal reply records.
  // Unverifiable diagnostics do not invalidate independent move proofs.
  function replyTrace(item, point, move) {
    const { required, checked, solved, probes, limit, entries } = item.replies || {};
    if (item.remaining < 33 || !Number.isInteger(required) || required < 0 || required > 9 ||
        !Array.isArray(entries) || !entries.length || (required ? entries.length !== required : entries.length > 2) ||
        limit !== ai.replyLimit(item.budgetMs, item.remaining, item.limit) || item.bitNodes > limit) return null;
    const seen = new Set(), records = [];
    let examined = 0, proven = 0, searched = 0;
    for (const entry of entries) {
      const { index, method, winner } = entry || {};
      if (!Number.isInteger(index) || point.cells[index] !== 0 || index === move || seen.has(index) ||
          !['skipped', 'known', 'virtual', 'probe'].includes(method) || ![0, 1, 2].includes(winner) ||
          method === 'skipped' && winner || method === 'known' && !winner ||
          winner === 3 - point.side && item.proven !== winner) return null;
      seen.add(index);
      records.push({ index, method, winner });
      if (method !== 'skipped') examined++;
      if (method === 'probe') searched++;
      if (winner) proven++;
    }
    if (checked !== examined || solved !== proven || probes !== searched ||
        !searched && item.bitNodes || required && proven === required && !item.proven) return null;
    return { required, checked, solved, probes, limit, entries: records };
  }

  function childTrace(raw, point, move) {
    const item = raw?.stats?.childReview;
    if (!item || !Number.isFinite(raw.budgetMs)) return null;
    const limits = ai.reviewLimits(raw.budgetMs);
    if (point.empty < 33 || point.empty > ai.MAX_REVIEW || item.remaining !== point.empty - 1 || item.index !== move ||
        !Number.isInteger(move) || raw.reusedPosition || raw.played?.reusedProof ||
        raw.played?.index !== move || raw.played.fromChild ||
        item.proven !== (raw.played.proven || 0) || ![0, 1, 2].includes(item.proven) ||
        !(Number.isFinite(item.budgetMs) && item.budgetMs > 0 && item.budgetMs <= Math.min(limits.timeMs, raw.budgetMs / 2)) ||
        ![item.nodes, item.bitNodes].every(n => Number.isSafeInteger(n) && n >= 0) ||
        item.bitNodes > Math.min(limits.cap, item.nodes) || !(item.nodes <= raw.nodes) ||
        !(item.bitNodes <= raw.stats.bitNodes) || item.proven && item.proofType !== raw.played.proofType ||
        (item.proven ? !['tactic', 'search', 'virtual'].includes(item.proofType) : item.proofType !== null)) return null;
    const { index, remaining, budgetMs, nodes, bitNodes, proven, proofType, phase, limit, stop } = item;
    const trace = { index, remaining, budgetMs, nodes, bitNodes, proven, proofType };
    if (phase === undefined && stop === undefined && limit === undefined) {
      return remaining === 32 && budgetMs <= 50 && bitNodes <= 8192 ? trace : null;
    }
    if (!['iteration', 'finish'].includes(phase) || !Number.isInteger(limit) ||
        limit < 128 || limit > limits.cap || limit % 128 || bitNodes > limit ||
        limit <= 8192 && budgetMs > 50 || !proven && (stop === 'limit') !== (bitNodes === limit) ||
        (proven ? stop !== 'proved' : !['time', 'limit', 'incomplete'].includes(stop))) return null;
    if (item.replies !== undefined) {
      trace.replies = replyTrace(item, point, move);
      if (!trace.replies) return null;
    }
    return { ...trace, phase, limit, stop };
  }

  function trace(analysis, search, points, moves, k, conflict = points[k].conflict) {
    const point = points[k], move = moves[k];
    const raw = evidence.measurement(analysis);
    const candidates = conflict ? [] : search?.candidates ||
      (Array.isArray(raw?.candidates) ? raw.candidates.filter(c => verifiedLine(c, point)) : []);
    const directLines = channels(raw);
    const proofs = [];
    if (!conflict && analysis) {
      const byIndex = new Map();
      for (const p of analysis.allReplies ? channels(analysis).concat(directLines) : channels(analysis)) {
        if (!Number.isInteger(p.index) || point.cells[p.index] !== 0 || !p.proofType ||
            p.pv?.[0] !== p.index || !verifiedLine(p, point) ||
            p.fromChild && (!evidence.validChild(p, point.cells, point.side) ||
              !review.supportedLine(p, k, moves, points))) continue;
        const best = evidence.certified(analysis, p.index);
        if (!byIndex.has(p.index) || p === best) byIndex.set(p.index, p);
      }
      for (const p of byIndex.values()) proofs.push(copyLine(p));
    }
    const refuted = analysis?.proven === 3 - point.side ? [] :
      candidates.filter(c => rejected(analysis, point, c.index)).map(c => c.index);
    // A later search can upgrade the same move. Match the actual line,
    // including the witness, rather than crediting it to the old budget.
    const origins = {};
    let added = 0, cachedProofs = 0;
    for (const p of proofs) {
      const direct = directLines.some(q => p.index === q.index && p.proven === q.proven &&
        p.proofType === q.proofType && sameWitness(p, q) && sameWitness(p.virtualWitness, q.virtualWitness));
      const origin = p.fromChild ? 'proofChild' : p.reusedProof || direct && raw?.reusedPosition ? 'proofCached' :
        direct ? 'proofDirect' : 'proofExtra';
      origins[p.index] = origin;
      if (origin === 'proofCached') cachedProofs++;
      else if (origin !== 'proofDirect') added++;
    }
    const original = raw?.played?.index === move ? raw?.played : raw?.candidates?.find(c => c.index === move);
    const rawPlayedScore = !conflict && raw?.depth > 0 && !original?.proven && isEstimate(original?.score) &&
      (original.depth == null || original.depth === raw.depth) ? original.score : null;
    return { depth: raw?.depth ?? 0, candidates: candidates.map(copyLine),
      rawBest: raw?.index ?? null, rawScore: raw?.score ?? null,
      nodes: raw?.nodes ?? null, searchMs: raw?.ms ?? null,
      shared: !!analysis?.shared, conflict: !!conflict,
      childReview: conflict ? null : childTrace(raw, point, move),
      refuted, fallback: !conflict && !!analysis?.fallback && !analysis.proven,
      proofs, origins, added, cachedProofs, rawPlayedScore, reusedPosition: raw?.reusedPosition === true,
      recheck: analysis?.recheck ? { ...analysis.recheck } : null,
      history: Array.isArray(analysis?.history) ? analysis.history.map(h => ({ ...h })) : [],
      budgetMs: Number.isFinite(raw?.budgetMs) ? raw.budgetMs : null,
      limited: !!raw?.limited,
      iterations: Array.isArray(raw?.iterations) ? raw.iterations.map(it => ({ ...it })) : [],
      carrier: !conflict && Array.isArray(analysis?.carrier) ? analysis.carrier.slice() : [],
      mustPlay: !conflict && Array.isArray(analysis?.mustPlay) ? analysis.mustPlay.slice() : [] };
  }

  // The final search concerns a position with no subsequent played move.
  // It can verify the last decision, but never adds a decision of its own.
  function finalPosition(step, points, moves, analysis) {
    const point = points[step];
    analysis = supportedAnalysis(analysis, points, moves, step);
    if (!analysis || point.distance === 0 || !Number.isInteger(analysis.index) ||
        point.cells[analysis.index] !== 0) return null;
    // Sharing a winning line alone is not a scan of this position. If the
    // proof superseded an actual scan, retain that scan's audit trail.
    if (analysis.shared && !analysis.raw && !analysis.recheck && !analysis.history?.length) return null;
    const search = compare(analysis, point);
    // A prior proof may establish a winner without a continuation. Do not
    // dress an unrelated heuristic choice up as the proved winning move.
    const best = point.conflict ? undefined : point.winner ? point.best :
      !search?.withdrawn && !analysis.fromChild && verifiedLine(analysis, point) ? analysis.index : undefined;
    const line = point.winner ? point.pv : analysis.pv;
    const pv = !Number.isInteger(best) ? [] : line?.[0] === best ? line.slice() : [best];
    const confidence = point.conflict ? 'uncertain' :
      point.solved ? 'exact' : point.winner ? 'proof' : search?.stable ? 'stable' : 'uncertain';
    return { step, side: point.side, score: point.score, winner: point.winner || null,
      best, confidence, proofType: point.proofType || null, distance: point.distance ?? null, pv,
      searchScore: review.searchScore(point, analysis), ...trace(analysis, search, points, moves, step),
      agreedWinner: point.agreedWinner ?? null,
      conflictReason: point.conflictReason ?? null, inferredFrom: point.inferredFrom ?? null };
  }

  // analyses[k] describes the position BEFORE moves[k]. Passing it inside
  // data also works for the worker and the cancellable local runner.
  function build(data, analyses = data.analyses || []) {
    const { size, moves, times = [], pieRule = false } = data;
    const timeline = review.timeline(ai.evaluate, 500);
    const prefix = [];
    let points = timeline(size, prefix, 0, analyses[0]);
    const swap = moves[1] === 'swap';
    const rows = [], comparisons = [], estimates = [], players = [null, emptyStats(), emptyStats()];
    const phases = Array.from({ length: 3 }, () => [null, emptyStats(), emptyStats()]);
    const total = moves.length - Number(swap);
    let stones = 0;

    function accumulate(stats, row) {
      if (row.ms > 0) { stats.timed++; stats.ms += row.ms; }
      if (row.missedWin) stats.misses++;
      if (row.lostWin) stats.lostWins++;
      if (row.missedBlock) stats.missedBlocks++;
      if (row.grade === null) return;
      stats.n++;
      stats.points += values[row.grade];
      stats.distribution[row.grade]++;
      if (row.grade === 0) stats.hits++;
      if (row.grade >= 4) stats.mistakes++;
    }
    function append(k) {
      const before = points[k], after = points[k + 1], move = moves[k];
      const seat = 1 + k % 2, color = swap ? 3 - seat : seat;
      const phase = move === 'swap' ? 0 : Math.min(2, Math.floor(stones * 3 / Math.max(1, total)));
      const analysis = supportedAnalysis(analyses[k], points, moves, k);
      const search = analysis === analyses[k] ? comparisons[k] : compare(analysis, before, move);
      const rating = grade(points, size, moves, k, pieRule, search, estimates[k]);
      const { reason } = rating;
      const source = sourceOf(rating, before, after);
      const disputes = conflictDetails(before, after, move);
      const conflict = !!disputes.conflictReason;
      const details = trace(analysis, search, points, moves, k, conflict);
      // The exact distance conditional on a move can be compared even
      // when the global optimum is unknown. Do not assign a grade for it.
      if (!conflict && reason === 'proven' && !before.solved && after.winner === before.side &&
          Number.isInteger(after.distance)) {
        const faster = details.proofs.filter(p => p.index !== move && p.proven === before.side &&
          p.proofType === 'exact' && p.pv.length < after.distance + 1)
          .sort((a, b) => a.pv.length - b.pv.length || a.index - b.index)[0];
        if (faster) {
          rating.best = faster.index;
          rating.fasterDistance = faster.pv.length;
        }
      }
      const { best } = rating;
      const confidence = source === 'exact' ? 'exact' :
        source === 'proof' || source === 'tactical' ? 'proof' :
        reason === 'exchange' || reason === 'opening' ? 'opening' :
        source === 'deep' ? (search.stable ? 'stable' : 'uncertain') :
        source === 'onePly' ? 'estimate' : 'uncertain';
      const choice = details.proofs.find(c => c.index === best) || details.candidates.find(c => c.index === best) ||
        (search?.actual?.index === best ? search?.actual : null);
      let pv = best === undefined ? [] : [best];
      if (rating.fasterDistance) pv = choice.pv;
      else if (before.best === best && before.pv?.length) pv = before.pv;
      else if (reason === 'proven' && best === move) pv = [move, ...(after.pv || [])];
      else if (choice?.pv?.[0] === best && choice?.pv) pv = choice.pv;
      else if (search?.best?.index === best && search?.best?.pv) pv = search.best.pv;
      const beforeDistance = before.distance ?? null, afterDistance = after.distance ?? null;
      const lossOfTempo = !conflict && beforeDistance !== null && afterDistance !== null &&
        before.winner === after.winner && move !== 'swap' ?
        (before.winner === before.side ? 1 + afterDistance - beforeDistance : beforeDistance - 1 - afterDistance) : null;
      const proofType = source === 'tactical' ? 'tactic' : source === 'exact' ? 'exact' :
        source !== 'proof' ? null : reason === 'proven' && move !== before.best ? 'continuation' :
        before.proofType || after.proofType || null;
      const playedPv = conflict ? [] : after.winner && Number.isInteger(move)
        ? [move, ...(after.pv || [])] : search?.actual?.proofType === 'exact' ? [] : search?.actual?.pv?.slice() || [];
      // Proof coverage asks who wins after the actual placement. It is
      // independent of whether the move can be graded for accuracy.
      const moveStatus = reason === 'exchange' ? null : conflict ? 'disputed' :
        after.winner || (before.winner === before.side && before.best === move) ? 'confirmed' : 'unsettled';
      // Only a certificate on the measured played move counts as direct.
      // A neighbouring position may confirm it independently, and even a
      // direct proof says nothing about grading without a prior verdict.
      const played = evidence.measurement(analysis)?.played;
      const directPlayed = moveStatus === 'confirmed' && played?.index === move &&
        !played.fromChild && !played.reusedProof && !details.reusedPosition &&
        !!played.proven && played.proven === (after.winner || before.winner) &&
        verifiedLine(played, before);
      const bothKnown = moveStatus === 'confirmed' && !!before.winner && !!after.winner;
      const row = { moveStatus, directPlayed, bothKnown,
        step: k + 1, color, side: before.side, move, phase, ms: times[k] || 0,
        ...rating, source, confidence, before: before.score, after: after.score, pv: pv.slice(),
        flag: reason === 'exchange' || conflict ? null : after.flag,
        missedWin: !conflict && !!after.missedWin, missedBlock: !conflict && !!after.missedBlock,
        lostWin: !conflict && (!!after.lostWin || reason === 'lostWin'), ...details, ...disputes,
        beforeFrom: before.inferredFrom ?? null, afterFrom: after.inferredFrom ?? null,
        beforeWinner: before.winner || null, afterWinner: after.winner || null,
        beforeProofType: before.proofType || null, afterProofType: after.proofType || null,
        proofType, beforeDistance, afterDistance, lossOfTempo,
        playedPv,
        bestScore: source === 'deep' ? search.best.score : null,
        playedScore: source === 'deep' ? search.actual.score : null };
      if (row.move !== 'swap') stones++;
      rows.push(row);
      accumulate(players[color], row);
      accumulate(phases[phase][color], row);
    }
    function advance() {
      const k = prefix.length;
      if (k === moves.length) return false;
      prefix.push(moves[k]);
      points = timeline(size, prefix, k + 1, analyses[k + 1], null, analyses[k]);
      // Spread the expensive one-ply fallback across cancellable steps.
      // It depends only on the board, and may be superseded by later proof.
      comparisons[k] = compare(analyses[k], points[k], moves[k]);
      const provisional = grade(points, size, moves, k, pieRule, comparisons[k]);
      if (provisional.reason === 'estimate') estimates[k] = provisional;
      // A late conflict can revoke a chain of earlier inferences. Freeze
      // grades and totals only after all independently searched positions.
      if (k + 1 === moves.length) for (let i = 0; i <= k; i++) append(i);
      return true;
    }
    function result() {
      if (rows.length !== moves.length) throw Error('Incomplete report');
      const keys = rows.filter(r => r.grade >= 4 || r.estimateGrade >= 4 || r.flag);
      const tactical = row => Number(row.missedWin || row.missedBlock || row.lostWin);
      const impact = row => row.source === 'deep' ? searchGap(row.gap) : row.gap || 0;
      const byImpact = keys.slice().sort((a, b) =>
        (b.grade ?? -1) - (a.grade ?? -1) || tactical(b) - tactical(a) || impact(b) - impact(a));
      // Bucket each row exactly once. Rated and preserved are cross-cuts:
      // a preserved win is part of proof, never an additional scored move.
      const coverage = { total: rows.length, rated: players[1].n + players[2].n, exact: 0, proof: 0,
        stable: 0, estimate: 0, uncertain: 0, opening: 0, noChoice: 0, preserved: 0 };
      const audit = { total: 0, confirmed: 0, unsettled: 0, disputed: 0 };
      const verification = { directPlayed: 0, bothKnown: 0 };
      for (const row of rows) {
        if (row.moveStatus) { audit.total++; audit[row.moveStatus]++; }
        if (row.directPlayed) verification.directPlayed++;
        if (row.bothKnown) verification.bothKnown++;
        coverage[row.reason === 'alreadyLost' ? 'noChoice' : row.confidence]++;
        if (row.reason === 'proven') coverage.preserved++;
      }
      const tail = finalPosition(moves.length, points, moves, analyses[moves.length]);
      return { players, phases, rows, swap, coverage, audit, verification, tail, scores: points.map(p => p.score),
        staticScores: points.map(p => p.staticScore),
        proofScores: points.map(p => p.winner ? p.score : null),
        searchScores: points.map((point, i) => review.searchScore(point, analyses[i])),
        keys: keys.map(r => r.step), highlight: byImpact[0]?.step || 0 };
    }
    return { advance, result };
  }

  // The hosted app uses a cancellable dedicated worker. Under file://,
  // yield regularly to keep closing the dialog and changing lines responsive.
  function run(data, progress, done, failed) {
    let worker, timer, stopped = false, localStarted = false;
    function stop() {
      stopped = true;
      worker?.terminate();
      clearTimeout(timer);
    }
    function finish(report) {
      if (stopped) return;
      stop();
      done(report);
    }
    function local() {
      if (stopped || localStarted) return;
      localStarted = true;
      worker?.terminate();
      clearTimeout(timer);
      let job, step = 0;
      function chunk() {
        if (stopped) return;
        try {
          const until = performance.now() + 10;
          job ??= build(data);
          do {
            if (!job.advance()) return finish(job.result());
            step++;
          } while (performance.now() < until);
          progress(step);
          if (!stopped) timer = setTimeout(chunk, 0);
        } catch (error) { stop(); failed(error); }
      }
      timer = setTimeout(chunk, 0);
    }
    if (globalThis.location?.protocol === 'file:' || !globalThis.Worker) local();
    else {
      try {
        worker = new Worker('src/analyst.js');
        worker.onmessage = ({ data: message }) => {
          if (stopped || localStarted) return;
          clearTimeout(timer);
          if (message.report) finish(message.report);
          else {
            progress(message.step);
            if (!stopped) timer = setTimeout(local, 8000);
          }
        };
        worker.onerror = worker.onmessageerror = e => { e.preventDefault?.(); local(); };
        timer = setTimeout(local, 8000);
        worker.postMessage(data);
      } catch { local(); }
    }
    return stop;
  }
  return { grades, values, grade, build, run, stable };
});
