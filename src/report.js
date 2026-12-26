// Prefer proved outcomes and forced moves. Compare a completed search only
// against its own candidates; otherwise score all legal moves in one ply.
((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./ai.js'), require('./review.js'));
  else root.HexReport = factory(root.HexAI, root.HexReview);
})(globalThis, (ai, review) => {
  'use strict';
  const grades = ['top', 'excellent', 'sound', 'slow', 'error', 'blunder'];
  const values = [100, 95, 85, 65, 35, 0];
  const emptyStats = () => ({ n: 0, points: 0, hits: 0, misses: 0, lostWins: 0, missedBlocks: 0, mistakes: 0,
    distribution: Array(6).fill(0), ms: 0, timed: 0 });
  const rank = gap => gap === 0 ? 0 : gap <= 3 ? 1 : gap <= 10 ? 2 : gap <= 24 ? 3 : 4;
  const searchGap = gap => 95 * Math.tanh(gap / 440);

  function sourceOf(rating, before, after) {
    const { grade, reason } = rating;
    if (grade === null) return 'unrated';
    if (reason === 'onePly' || reason === 'deep' || reason === 'exact') return reason;
    if (reason === 'lostWin') return before.solved && after.solved ? 'exact' : 'proof';
    return reason === 'proven' ? 'proof' : 'tactical';
  }

  function compare(analysis, cells, move) {
    if (!analysis || !Number.isInteger(analysis.depth) || analysis.depth < 1) return null;
    const { depth, index, played } = analysis;
    const valid = choice => choice && Number.isInteger(choice.index) && cells[choice.index] === 0 &&
      Number.isFinite(choice.score) && (choice.depth === undefined || choice.depth === depth);
    const candidates = Array.isArray(analysis.candidates) ? analysis.candidates.filter(valid) : [];
    const best = candidates.find(c => c.index === index) || (valid(analysis) ? analysis : null);
    const actual = valid(played) && played.index === move ? played :
      candidates.find(c => c.index === move) || (best?.index === move ? best : null);
    // Mate and selective-search bounds do not share the static evaluation scale.
    const comparable = best && actual && !analysis.solved && !analysis.proven &&
      Math.max(Math.abs(best.score), Math.abs(actual.score)) < 250000 && best.score >= actual.score;
    return { candidates, depth, best, actual, comparable };
  }

  function grade(points, size, moves, k, pieRule, comparison) {
    const before = points[k], after = points[k + 1], move = moves[k];
    if (move === 'swap' || pieRule && (k === 0 || k === 1)) return { grade: null, reason: 'exchange' };
    const { side, cells } = before;
    const tag = (grade, best, reason, gap = null) => ({ grade, best, reason, gap });
    const unknown = () => tag(null, before.best, 'unverified');
    const both = before.winner && after.winner;
    const change = () => before.winner === side ? tag(5, before.best, 'lostWin') : unknown();
    if (both && Number.isInteger(before.distance) && Number.isInteger(after.distance)) {
      if (before.winner !== after.winner) return change();
      const delay = before.distance - 1 !== after.distance;
      return tag(delay ? 1 : 0, delay ? before.best : move, 'exact');
    }

    const ours = before.wins || review.route(cells, size, side).wins;
    const blocks = before.blocks || review.route(cells, size, 3 - side).wins;
    if (ours.length) {
      if (ours.includes(move)) return tag(0, move, 'forced');
      const loses = after.winner === 3 - side || blocks.some(i => i !== move);
      return tag(loses ? 5 : 4, ours[0], 'missedWin');
    }
    if (blocks.length === 1) {
      const forced = blocks[0];
      return tag(move === forced ? 0 : 4, forced, move === forced ? 'block' : 'missedBlock');
    }
    // Multiple immediate opposing wins cannot be defended in one move.
    if (blocks.length > 1) return { grade: null, reason: 'alreadyLost' };
    if (both && before.winner !== after.winner) return change();
    if (after.winner === side || before.winner === side && before.best === move) {
      return tag(0, move, 'proven');
    }
    if (after.winner || before.winner) return unknown();

    if (comparison?.comparable) {
      const { best, actual } = comparison;
      const gap = best.score - actual.score;
      // Map a search-value difference to the same 95-point scale as staticScore.
      // Preserve the raw difference for display, including nonzero near ties.
      return tag(rank(searchGap(gap)), gap ? best.index : move, 'deep', gap);
    }

    const scores = ai.scoreMoves(cells, size, side);
    let best = move;
    for (let i = 0; i < cells.length; i++) {
      if (!cells[i] && scores[i] > scores[best]) best = i;
    }
    const gap = scores[best] - scores[move];
    return tag(rank(gap), best, 'onePly', gap);
  }

  // analyses[k] describes the position BEFORE moves[k]. Passing it inside
  // data also works for the worker and the cancellable local runner.
  function build(data, analyses = data.analyses || []) {
    const { size, moves, times = [], pieRule = false } = data;
    const timeline = review.timeline(ai.evaluate, 500);
    const prefix = [];
    let points = timeline(size, prefix, 0, analyses[0]);
    const swap = moves[1] === 'swap';
    const rows = [], players = [null, emptyStats(), emptyStats()];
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
    function advance() {
      const k = rows.length;
      if (k === moves.length) return false;
      prefix.push(moves[k]);
      points = timeline(size, prefix, k + 1, analyses[k + 1]);
      const before = points[k], after = points[k + 1], move = moves[k];
      const seat = 1 + k % 2, color = swap ? 3 - seat : seat;
      const phase = move === 'swap' ? 0 : Math.min(2, Math.floor(stones * 3 / Math.max(1, total)));
      const search = compare(analyses[k], before.cells, move);
      const rating = grade(points, size, moves, k, pieRule, search);
      const { best, reason } = rating;
      const source = sourceOf(rating, before, after);
      const candidates = search?.candidates || [];
      const choice = candidates.find(c => c.index === best) ||
        (search?.actual?.index === best ? search?.actual : null);
      let pv = best === undefined ? [] : [best];
      if (before.best === best && before.pv?.length) pv = before.pv;
      else if (choice?.pv?.[0] === best && choice?.pv) pv = choice.pv;
      else if (search?.best?.index === best && search?.best?.pv) pv = search.best.pv;
      const row = { step: k + 1, color, side: before.side, move, phase, ms: times[k] || 0,
        ...rating, source, before: before.score, after: after.score, pv: pv.slice(),
        flag: reason === 'exchange' ? null : after.flag,
        missedWin: !!after.missedWin, missedBlock: !!after.missedBlock,
        lostWin: !!after.lostWin || reason === 'lostWin', depth: search?.depth || 0, candidates,
        proofType: before.proofType || after.proofType || null,
        playedPv: search?.actual?.pv?.slice() || [],
        bestScore: source === 'deep' ? search.best.score : null,
        playedScore: source === 'deep' ? search.actual.score : null };
      if (row.move !== 'swap') stones++;
      rows.push(row);
      accumulate(players[color], row);
      accumulate(phases[phase][color], row);
      return true;
    }
    function result() {
      if (rows.length !== moves.length) throw Error('Incomplete report');
      const keys = rows.filter(r => r.grade >= 4 || r.flag);
      const tactical = row => Number(row.missedWin || row.missedBlock || row.lostWin);
      const impact = row => row.source === 'deep' ? searchGap(row.gap) : row.gap || 0;
      const byImpact = keys.slice().sort((a, b) =>
        b.grade - a.grade || tactical(b) - tactical(a) || impact(b) - impact(a));
      return { players, phases, rows, swap, scores: points.map(p => p.score),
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
  return { grades, values, grade, build, run };
});
