// The same one-ply test for every legal move, independent of clock speed,
// search ordering and the length of the live engine's shortlist.
((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./ai.js'), require('./review.js'));
  else root.HexReport = factory(root.HexAI, root.HexReview);
})(globalThis, (ai, review) => {
  'use strict';
  const grades = ['top', 'excellent', 'sound', 'slow', 'error', 'blunder'];
  const values = [100, 95, 85, 65, 35, 0];
  const emptyStats = () => ({ n: 0, points: 0, hits: 0, misses: 0, mistakes: 0,
    distribution: Array(6).fill(0), ms: 0, timed: 0 });

  function grade(points, size, moves, k, pieRule) {
    const before = points[k], after = points[k + 1], move = moves[k];
    if (move === 'swap' || pieRule && (k === 0 || k === 1)) return { grade: null, reason: 'exchange' };
    const { side, cells } = before;
    const tag = (grade, best, reason, gap = null) => ({ grade, best, reason, gap });
    if (before.winner && after.winner) {
      const best = before.best;
      if (before.winner !== after.winner) return tag(5, best, 'lostWin');
      const delay = Math.abs(before.distance - 1 - (after.distance || 0));
      return tag(delay === 0 ? 0 : 1, delay ? best : move, 'exact');
    }

    const ours = review.route(cells, size, side).wins;
    const blocks = review.route(cells, size, 3 - side).wins;
    if (ours.length) {
      if (ours.includes(move)) return tag(0, move, 'forced');
      const loses = blocks.some(i => i !== move);
      return tag(loses ? 5 : 4, ours[0], 'missedWin');
    }
    if (blocks.length === 1) {
      const forced = blocks[0];
      return tag(move === forced ? 0 : 4, forced, move === forced ? 'block' : 'missedBlock');
    }
    // Multiple immediate opposing wins cannot be defended in one move.
    if (blocks.length > 1) return { grade: null, reason: 'alreadyLost' };

    const scores = ai.scoreMoves(cells, size, side);
    let best = move;
    for (let i = 0; i < cells.length; i++) {
      if (!cells[i] && scores[i] > scores[best]) best = i;
    }
    const gap = scores[best] - scores[move];
    const rank = gap === 0 ? 0 : gap <= 3 ? 1 : gap <= 10 ? 2 : gap <= 24 ? 3 : 4;
    return tag(rank, best, 'onePly', gap);
  }

  function build({ size, moves, times = [], pieRule = false }) {
    const timeline = review.timeline(ai.evaluate, 500);
    const prefix = [];
    let points = timeline(size, prefix);
    const swap = moves[1] === 'swap';
    const rows = [], players = [null, emptyStats(), emptyStats()];
    const phases = Array.from({ length: 3 }, () => [null, emptyStats(), emptyStats()]);
    const total = moves.length - Number(swap);
    let stones = 0;

    function accumulate(stats, row) {
      if (row.ms > 0) { stats.timed++; stats.ms += row.ms; }
      if (row.grade === null) return;
      stats.n++;
      stats.points += values[row.grade];
      stats.distribution[row.grade]++;
      if (row.grade === 0) stats.hits++;
      if (row.grade >= 4) stats.mistakes++;
      if (row.reason === 'missedWin' || row.reason === 'lostWin') stats.misses++;
    }
    function advance() {
      const k = rows.length;
      if (k === moves.length) return false;
      prefix.push(moves[k]);
      points = timeline(size, prefix);
      const seat = 1 + k % 2, color = swap ? 3 - seat : seat;
      const phase = Math.min(2, Math.floor(stones * 3 / Math.max(1, total)));
      const row = { step: k + 1, color, side: points[k].side, move: moves[k],
        phase, ms: times[k] || 0, flag: points[k + 1].flag,
        ...grade(points, size, moves, k, pieRule) };
      if (row.move !== 'swap') stones++;
      rows.push(row);
      accumulate(players[color], row);
      accumulate(phases[phase][color], row);
      return true;
    }
    function result() {
      if (rows.length !== moves.length) throw Error('Incomplete report');
      const keys = rows.filter(r => r.grade >= 4 || r.flag);
      const tactical = row => Number(['missedWin', 'missedBlock', 'lostWin'].includes(row.reason));
      const byImpact = keys.slice().sort((a, b) =>
        b.grade - a.grade || tactical(b) - tactical(a) || (b.gap || 0) - (a.gap || 0));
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
