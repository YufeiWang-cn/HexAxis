((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./rules.js'), require('./ai.js'), require('./search.js'));
  else root.HexReview = factory(root.HexRules, root.HexAI, root.HexSearch);
})(globalThis, (rules, ai, search) => {
  'use strict';
  const { WIN } = search;

  // Only the position is shared between forks. Reconstruct a single witness,
  // never a played move, a candidate ranking or a search budget from a sibling.
  function witness(point) {
    if (!point?.winner || !Number.isInteger(point.best) || point.pv?.[0] !== point.best) return null;
    const solved = !!point.solved;
    const line = { index: point.best, pv: point.pv.slice(), proven: point.winner,
      proofType: solved ? 'exact' : 'continuation',
      score: (point.winner === point.side ? 1 : -1) * (solved ? WIN - point.pv.length : 750000) };
    return { ...line, candidates: [line], solved, shared: true, depth: 0, nodes: 0, ms: 0, budgetMs: 0 };
  }

  // Zero-cost edges through friendly stones, unit cost for each empty cell.
  // The deque holds at most one improvement per incoming edge plus the seeds.
  function distances(cells, n, side, reverse) {
    const graph = rules.neighbors(n);
    const cost = new Int16Array(cells.length).fill(1000);
    const from = new Int16Array(cells.length).fill(-1);
    const queue = new Int16Array(14 * cells.length + 2);
    let head = 7 * cells.length, tail = head;
    function relax(i, prev, d) {
      if (cells[i] && cells[i] !== side) return;
      const weight = cells[i] ? 0 : 1;
      if (d + weight >= cost[i]) return;
      cost[i] = d + weight;
      from[i] = prev;
      if (weight) queue[tail++] = i;
      else queue[--head] = i;
    }
    const edge = reverse ? n - 1 : 0;
    for (let k = 0; k < n; k++) relax(side === 1 ? edge * n + k : k * n + edge, -1, 0);
    while (head < tail) {
      const i = queue[head++];
      for (const j of graph[i]) relax(j, i, cost[i]);
    }
    return { cost, from };
  }

  function route(cells, n, side) {
    const { cost, from } = distances(cells, n, side, false);
    const back = distances(cells, n, side, true).cost;
    const wins = [], path = [];
    let best = -1;
    for (let i = 0; i < cells.length; i++) {
      if (!cells[i] && cost[i] === 1 && back[i] === 1) wins.push(i);
      if (side === 1 ? i < n * (n - 1) : i % n !== n - 1) continue;
      if (cost[i] < 1000 && (best < 0 || cost[i] < cost[best])) best = i;
    }
    for (let i = best; i !== -1; i = from[i]) path.push(i);
    return { path: path.reverse(), missing: best < 0 ? null : cost[best], wins };
  }

  // Search scores use the mover's perspective. Keep holes in the curve for
  // unavailable positions, depth-zero ordering scores and unproved bounds.
  function searchScore(point, analysis) {
    if (analysis?.shared) return null;
    if (analysis?.proven || analysis?.solved) {
      return point.winner && (!analysis.proven || analysis.proven === point.winner) ? point.score : null;
    }
    if (!Number.isInteger(analysis?.depth) || analysis.depth < 1 ||
        !Number.isFinite(analysis.score) || Math.abs(analysis.score) >= 250000) return null;
    const red = point.side === 1 ? analysis.score : -analysis.score;
    return Math.sign(red) * Math.round(95 * Math.tanh(Math.abs(red) / 440)) || 0;
  }

  // Cache only the common prefix. Seeking does no analysis, and a branch
  // invalidates everything after its first changed move.
  function timeline(evaluate = ai.evaluate, solveMs = 40) {
    let n, sequence = [], points = [];
    const solve = ai.createSearch(4096);
    // Only the distance solver encodes the exact number of plies in the
    // score. Replay its line, including the last stone, before inheriting it.
    function exactLine(point, result, winner) {
      const { index, score, pv } = result;
      if (!Array.isArray(pv) || !pv.length || pv[0] !== index || pv.length > point.empty ||
          score !== (point.side === winner ? 1 : -1) * (WIN - pv.length)) return false;
      const cells = point.cells.slice();
      let side = point.side;
      for (const [k, move] of pv.entries()) {
        if (!Number.isInteger(move) || cells[move] !== 0) return false;
        cells[move] = side;
        if (rules.winningPath(cells, n, side).length) return k === pv.length - 1 && side === winner;
        side = rules.other(side);
      }
      return false;
    }
    function recordProof(i, result) {
      const point = points[i];
      if (!point || !result || point.solved) return;
      const winner = result.proven ?? (result.solved && result.score
        ? result.score > 0 ? point.side : rules.other(point.side) : null);
      if (winner !== 1 && winner !== 2) return;
      if (point.winner && point.winner !== winner) return;
      const exact = result.solved === true;
      if (exact && !exactLine(point, result, winner)) return;
      if (point.proofType === 'tactic' && !exact) return;
      point.winner = winner;
      // Reserve the endpoints for physical connections, and keep solved
      // positions outside the static evaluation range of -95 to +95.
      point.score = point.winner === 1 ? 98 : -98;
      point.pv = result.pv?.slice() || [];
      point.solved = exact;
      point.proofType = point.solved ? 'exact' : result.proofType || 'search';
      if (point.solved) point.distance = point.pv.length;
      point.best = result.index;
      for (const k of [i, i + 1]) {
        const before = points[k - 1], after = points[k];
        if (!before || !after) continue;
        if (before.winner === before.side && after.winner === rules.other(before.side)) {
          after.lostWin = true;
          // Keep the concrete tactical explanation on the chart.
          if (!after.missedWin && !after.missedBlock) after.flag = 'lostWin';
        } else if (after.flag === 'swing') after.flag = null;
      }
    }
    // A verified played continuation belongs to the child, never to a
    // sibling variation. A proof of its winner alone gives no mate distance.
    function recordPlayed(i, result, moves) {
      if (!Number.isInteger(moves[i]) || !points[i + 1] || points[i + 1].solved) return;
      const actual = result?.played?.index === moves[i] && result.played.proven ? result.played :
        result?.candidates?.find(c => c.index === moves[i] && c.proven);
      if (!actual) return;
      const pv = actual.pv?.[0] === actual.index ? actual.pv.slice(1) : [];
      const solved = actual.proofType === 'exact';
      if (solved && !exactLine(points[i], actual, actual.proven)) return;
      const score = solved ? -actual.score - Math.sign(actual.score) : undefined;
      recordProof(i + 1, { proven: actual.proven, proofType: actual.proofType || 'search',
        index: pv[0], pv, score, solved });
    }
    // A single winning continuation establishes the parent's winner. It
    // cannot establish optimal length, or a loss for the parent on its own.
    function inheritWin(i, move) {
      const before = points[i], after = points[i + 1];
      if (!Number.isInteger(move) || before.winner || after.winner !== before.side) return;
      recordProof(i, { proven: before.side, proofType: 'continuation', index: move,
        pv: [move, ...(after.pv || [])] });
    }
    return function update(size, moves, cursor, analysis, evidence, previous) {
      if (size !== n) {
        n = size;
        sequence = [];
        points = [{ score: 0, staticScore: 0, side: 1, cells: new Uint8Array(n * n), flag: null,
          empty: n * n, wins: [], blocks: [] }];
      }
      let start = 0;
      while (start < moves.length && moves[start] === sequence[start]) start++;
      points.length = start + 1;
      for (let k = start; k < moves.length; k++) {
        const prev = points[k], side = prev.side, move = moves[k];
        if (move === 'swap') {
          points.push({ ...prev, flag: null, missedWin: false, missedBlock: false });
          continue;
        }
        let flag = null;
        if (prev.wins.length && !prev.wins.includes(move)) flag = 'missedWin';
        else if (!prev.wins.length && prev.blocks.length === 1 && prev.blocks[0] !== move) flag = 'missedBlock';
        const cells = prev.cells.slice();
        cells[move] = side;
        const score = evaluate(cells, n);
        // A healthy opening often alternates between an advantage and zero.
        // Mark only substantial changes of leader, never the final win itself.
        if (!flag && !prev.winner && score * prev.score < 0 && Math.abs(score - prev.score) >= 30 &&
            Math.abs(score) !== 100) flag = 'swing';
        const next = { cells, score, staticScore: score, flag, side: rules.other(side), empty: prev.empty - 1, wins: [], blocks: [],
          missedWin: flag === 'missedWin', missedBlock: flag === 'missedBlock' };
        points.push(next);
        if (Math.abs(score) === 100) {
          Object.assign(next, { winner: side, distance: 0, solved: true, proofType: 'terminal' });
          continue;
        }
        // An immediate connection takes precedence over any opposing threats.
        // A single threat can be blocked and is not by itself a proof.
        if (n * n - next.empty >= 2 * n - 3) {
          next.wins = route(cells, n, next.side).wins;
          next.blocks = route(cells, n, side).wins;
          if (next.wins.length) {
            const index = next.wins[0];
            recordProof(k + 1, { proven: next.side, proofType: 'tactic', index, pv: [index] });
          } else if (next.blocks.length >= 2) {
            recordProof(k + 1, { proven: side, proofType: 'tactic' });
          }
        }
        // Share the engine's exact solver and its cache. Never rerun it
        // for positions that already have a completed exact analysis.
        const known = (cursor === k + 1 ? analysis : null) || evidence?.[k + 1];
        if (known?.solved) recordProof(k + 1, known);
        const parent = (cursor === k + 1 ? previous : cursor === k ? analysis : null) || evidence?.[k];
        if (parent?.played?.proofType === 'exact') recordPlayed(k, parent, moves);
        if (next.empty <= 9 && !next.solved) {
          recordProof(k + 1, solve(cells, n, next.side, { level: 'hard', timeMs: solveMs }));
        }
      }
      evidence?.forEach((proof, i) => {
        recordPlayed(i, proof, moves);
        if (proof?.solved || proof?.proven) recordProof(i, proof);
      });
      if (previous) recordPlayed(cursor - 1, previous, moves);
      if (analysis) recordPlayed(cursor, analysis, moves);
      if (analysis?.solved || analysis?.proven) recordProof(cursor, analysis);
      for (let k = 0; k < moves.length; k++) inheritWin(k, moves[k]);
      sequence = moves.slice();
      return points;
    };
  }

  function share(match) {
    const { size, pieRule } = match.options;
    const prefix = match.moves.slice(0, match.cursor);
    return '#pos=' + [size, +pieRule, ...prefix.map(m => m === 'swap' ? 's' : rules.coord(m, size))].join('.');
  }

  function parse(hash) {
    if (!hash.startsWith('#pos=') || hash.length > 900) throw new Error('Invalid position');
    const [n, pie, ...tokens] = hash.slice(5).split('.');
    if (!/^(5|7|9|11|13)$/.test(n) || !/^[01]$/.test(pie)) throw new Error('Invalid options');
    const record = { format: 'hexaxis/1', size: +n, pieRule: pie === '1',
      moves: tokens.map(m => m === 's' ? 'swap' : m) };
    return { ...rules.decodeRecord(JSON.stringify(record)), mode: 'local' };
  }

  return { route, timeline, searchScore, share, parse, witness };
});
