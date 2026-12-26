((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./rules.js'), require('./ai.js'));
  else root.HexReview = factory(root.HexRules, root.HexAI);
})(globalThis, (rules, ai) => {
  'use strict';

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

  // Cache only the common prefix. Seeking does no analysis, and a branch
  // invalidates everything after its first changed move.
  function timeline(evaluate = ai.evaluate) {
    let n, sequence = [], points = [];
    return function update(size, moves) {
      if (size !== n) {
        n = size;
        sequence = [];
        points = [{ score: 0, side: 1, cells: new Uint8Array(n * n), flag: null }];
      }
      let start = 0;
      while (start < moves.length && moves[start] === sequence[start]) start++;
      points.length = start + 1;
      for (let k = start; k < moves.length; k++) {
        const prev = points[k], side = prev.side, move = moves[k];
        if (move === 'swap') {
          points.push({ ...prev, flag: null });
          continue;
        }
        let flag = null;
        // Blue may need to defend as soon as red has n - 1 stones.
        if (k >= 2 * n - 3) {
          const ours = route(prev.cells, n, side).wins;
          if (ours.length && !ours.includes(move)) flag = 'missedWin';
          else if (!ours.length) {
            const blocks = route(prev.cells, n, rules.other(side)).wins;
            if (blocks.length === 1 && blocks[0] !== move) flag = 'missedBlock';
          }
        }
        const cells = prev.cells.slice();
        cells[move] = side;
        const score = evaluate(cells, n);
        // A healthy opening often alternates between an advantage and zero.
        // Mark only substantial changes of leader, never the final win itself.
        if (!flag && score * prev.score < 0 && Math.abs(score - prev.score) >= 30 &&
            Math.abs(score) !== 100) flag = 'swing';
        points.push({ cells, score, flag, side: rules.other(side) });
      }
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

  return { route, timeline, share, parse };
});
