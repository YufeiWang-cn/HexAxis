'use strict';
// Check every placement in 1,000 nine-cell endgames, plus timed tactics.
// All positions are generated locally. No game files or matches are needed.
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const ai = require('../src/ai.js');
const review = require('../src/review.js');
const report = require('../src/report.js');
const { proveFrontier } = require('../src/search.js');
const { boundary, wide } = require('./midgame.cjs');
const N = 5, cells = Array.from({ length: N * N }, (_, i) => i);
const seed = 20260504;
let state = seed;

function sample() {
  const shuffled = cells.slice();
  for (let i = 0; i < 16; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = i + Math.floor(state / 4294967296 * (25 - i));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, 16);
}

// Independent bit-board flood fill. Red connects the first and last
// row, blue the first and last column. Do not wrap at the left/right edge.
const full = (1 << 25) - 1;
const left = 1 | (1 << 5) | (1 << 10) | (1 << 15) | (1 << 20), right = left << 4;
function win(mask, side) {
  let group = mask & (side === 1 ? 31 : left);
  const end = side === 1 ? 31 << 20 : right;
  while (group) {
    if (group & end) return true;
    const near = ((group & ~right) << 1) | ((group & ~left) >>> 1) |
      (group << 5) | (group >>> 5) | ((group & ~right) >>> 4) | ((group & ~left) << 4);
    const more = group | (near & mask);
    if (more === group) break;
    group = more;
  }
  return false;
}

function oracle(moves) {
  const memo = new Map(), stones = [0, 0, 0];
  moves.forEach((v, k) => { stones[1 + k % 2] |= 1 << v; });

  // Magnitude counts empty cells just BEFORE the winning stone lands.
  // Maximizing signed magnitude wins early or delays an unavoidable loss.
  // Walk every legal reply without engine ordering or tactical shortcuts.
  function value(red, blue, side, left, cell) {
    if (side === 1) red |= cell;
    else blue |= cell;
    if (win(side === 1 ? red : blue, side)) return left;
    return -force(red, blue, 3 - side, left - 1);
  }
  function force(red, blue, side, left) {
    const key = red * (1 << 25) + blue;
    if (memo.has(key)) return memo.get(key);
    let best = -Infinity;
    for (let p = full & ~(red | blue); p; p &= p - 1) {
      best = Math.max(best, value(red, blue, side, left, p & -p));
    }
    memo.set(key, best);
    return best;
  }
  const free = cells.filter(i => !((stones[1] | stones[2]) & (1 << i)));
  const scores = new Map(free.map(i => [i, value(stones[1], stones[2], 1, free.length, 1 << i)]));
  const best = Math.max(...scores.values());
  const distance = score => free.length + 1 - Math.abs(score);
  return { scores, best, distance, wins: free.filter(i => scores.get(i) > 0) };
}

const seen = new Set();
const counts = { seed, positions: 0, mixed: 0, uniqueWin: 0, allWin: 0, allLost: 0,
  placements: 0, fastestWins: 0, longestDefenses: 0, wrongMove: 0, wrongBest: 0,
  noWinningBest: 0, wrongChart: 0, wrongProof: 0, wrongDistance: 0, wrongGrade: 0 };
for (let trials = 0; seen.size < 1000 && trials < 12000; trials++) {
  const moves = sample();
  let board;
  try { board = rules.replay(N, moves, false); } catch { continue; }
  const key = board.cells.join('');
  if (board.winner || seen.has(key) || [1, 2].some(s => review.route(board.cells, N, s).wins.length)) continue;
  seen.add(key);
  counts.positions++;
  const { scores, best, distance, wins } = oracle(moves);
  const mixed = wins.length > 0 && wins.length < 9;
  if (mixed) counts.mixed++;
  else if (wins.length) counts.allWin++;
  else counts.allLost++;
  if (wins.length === 1) counts.uniqueWin++;
  const play = ai.chooseMove(board.cells, N, 1, { level: 'hard' });
  const scan = ai.chooseMove(board.cells, N, 1, { level: 'hard', analysis: true, timeMs: 800 });
  const winner = best > 0 ? 1 : 2;
  if (wins.length && !wins.includes(play.index)) counts.wrongMove++;
  if (scores.get(play.index) === best) {
    if (wins.length) counts.fastestWins++;
    else counts.longestDefenses++;
  }
  for (const result of [play, scan]) {
    if (!result.solved || result.proven !== winner || scores.get(result.index) !== best ||
        result.pv.length !== distance(best)) counts.wrongDistance++;
  }
  const chart = review.timeline()(N, moves, 16, scan)[16];
  if (chart.winner !== winner || Math.sign(chart.score) !== Math.sign(best)) counts.wrongChart++;
  const timeline = review.timeline(ai.evaluate, 500);
  const started = performance.now();
  const root = timeline(N, moves)[16];
  if (root.winner !== winner || root.distance !== distance(best) || scores.get(root.best) !== best) {
    counts.wrongDistance++;
    console.error('Root mismatch', { trial: trials, position: counts.positions, winner, distance: distance(best),
      actual: root.winner, actualDistance: root.distance, elapsedMs: performance.now() - started });
  }
  let top = 0, correct = 0;
  for (const [cell, score] of scores) {
    counts.placements++;
    const line = [...moves, cell], points = timeline(N, line);
    const row = report.grade(points, N, line, 16, false);
    if (points[17].winner !== (score > 0 ? 1 : 2)) counts.wrongProof++;
    if (points[17].distance !== distance(score) - 1) counts.wrongDistance++;
    if ((row.grade === 0) !== (score === best)) counts.wrongGrade++;
    if (row.grade === 0) {
      top++;
      if (wins.includes(cell)) correct++;
    }
  }
  // Preserve the original mixed-position metrics. On forced losses, the
  // longest possible defense is the correct choice and deserves top grade.
  if (mixed && top !== correct) counts.wrongBest++;
  if (mixed && !correct) counts.noWinningBest++;
}
console.log(counts);
assert.equal(counts.positions, 1000);
assert.equal(counts.mixed, 497);
assert.equal(counts.uniqueWin, 92);
assert.equal(counts.placements, 9000);
assert.equal(counts.fastestWins + counts.longestDefenses, counts.positions);
for (const name of ['wrongMove','wrongBest','noWinningBest','wrongChart','wrongProof','wrongDistance','wrongGrade']) {
  assert.equal(counts[name], 0, name);
}

// Unlike the sample above, this root has two simultaneous enemy wins.
// All placements lose immediately. Exact ties must not award accuracy.
const trapped = [1, 0, 2, 3, 8, 4, 11, 6, 16, 7, 21, 14, 22, 17, 24, 18];
const forced = oracle(trapped), trace = review.timeline(ai.evaluate, 500);
assert.equal(forced.scores.size, 9);
for (const [move, score] of forced.scores) {
  assert.ok(score < 0 && forced.distance(score) === 2);
  const line = [...trapped, move], points = trace(N, line);
  assert.equal(points[16].distance, 2);
  const row = report.grade(points, N, line, 16, false);
  assert.equal(row.reason, 'alreadyLost');
  assert.equal(row.grade, null);
}

// A 19-cell challenge, with an independently verified unique win. Surround
// the board with connected strips of each player's own target edges. This
// preserves the game tree without introducing an extra legal placement.
const middle = rules.replay(5, [24, 2, 12, 18, 19, 14], false).cells;
function frame(input, size) {
  const width = size + 2;
  const board = new Uint8Array(width * width);
  for (let k = 0; k < width - 1; k++) {
    board[k] = board[board.length - 1 - k] = 1;
    board[(k + 1) * width] = board[board.length - 1 - (k + 1) * width] = 2;
  }
  input.forEach((v, i) => { board[(Math.floor(i / size) + 1) * width + 1 + i % size] = v; });
  return board;
}

// Keep a reproducible work limit independent of processor speed. Rotation
// and color transposition are solver tests of the same strategic position.
const coverage = { orientations: 0, correct: 0, maxVisits: 0, budget: 120000 };
const challenges = [];
for (let size = 5, input = middle; size <= 13; input = frame(input, size), size += 2) {
  const key = (input.length - 1) / 2 - 1;
  const transpose = i => i % size * size + Math.floor(i / size);
  const blue = input.map((_, i) => input[transpose(i)] ? 3 - input[transpose(i)] : 0);
  for (const side of [1, 2]) {
    for (const flip of [false, true]) {
      const cells = (side === 1 ? input : blue).slice();
      if (flip) cells.reverse();
      let move = side === 1 ? key : transpose(key);
      if (flip) move = input.length - 1 - move;
      const result = proveFrontier(cells, side, -1, visits => {
        coverage.maxVisits = Math.max(coverage.maxVisits, visits);
        return visits <= coverage.budget;
      });
      coverage.orientations++;
      assert.equal(result?.winner, side, 'Missing or wrong winner on ' + size);
      assert.equal(result.move, move, 'Missed unique winning connection');
      coverage.correct++;
    }
  }
  if (size <= 7) challenges.push({ cells: input, size, played: key - size, wins: [key] });
}
assert.equal(coverage.correct, 20);
console.log(coverage);

// Both winning and losing roots at the expanded frontier. Check every
// published child against the reference set, not just the first move.
function checkFrontier(group) {
  const expanded = { roots: 0, losingRoots: 0, proofs: 0, maxVisits: 0, budget: 120000 };
  for (const { size, empty, cells, side, played, wins } of group) {
    const seen = new Set(), before = cells.slice();
    const result = proveFrontier(cells, side, played, visits => {
      expanded.maxVisits = Math.max(expanded.maxVisits, visits);
      return visits <= expanded.budget;
    }, proof => {
      assert.equal(cells[proof.index], 0);
      assert.ok(!seen.has(proof.index));
      seen.add(proof.index);
      assert.equal(proof.proven, wins.includes(proof.index) ? side : 3 - side);
      assert.equal(proof.pv[0], proof.index);
      const copy = cells.slice();
      let player = side;
      for (const [k, move] of proof.pv.entries()) {
        assert.equal(copy[move], 0);
        copy[move] = player;
        assert.equal(!!rules.winningPath(copy, size, player).length, k + 1 === proof.pv.length);
        player = 3 - player;
      }
      assert.equal(3 - player, proof.proven);
    });
    assert.deepEqual(cells, before);
    assert.equal(result?.winner, wins.length ? side : 3 - side);
    assert.ok(seen.has(result.move));
    assert.equal(result.played?.index, played);
    assert.equal(result.played.proven, 3 - side);
    if (wins.length) assert.ok(wins.includes(result.move));
    else {
      assert.equal(seen.size, empty);
      expanded.losingRoots++;
    }
    expanded.roots++;
    expanded.proofs += seen.size;
  }
  return expanded;
}
const expanded = checkFrontier(boundary);
assert.equal(expanded.roots, 8);
assert.equal(expanded.losingRoots, 2);
console.log(expanded);

// Each 7x7 position has independently verified labels for every legal move.
// This counts actual child proofs separately from the 1,225 reference labels.
const { frontierPositions, extendedPositions, holdoutPositions } = require('./corpus.cjs');
const puzzles = [...frontierPositions()];
const frontier = checkFrontier(puzzles);
assert.equal(new Set(puzzles.map(p => p.cells.join(''))).size, 50);
assert.equal(frontier.roots, 50);
assert.equal(frontier.losingRoots, 16);
assert.equal(puzzles.filter(p => p.wins.length === 1).length, 15);
const labels = puzzles.reduce((sum, p) => sum + p.empty, 0);
assert.equal(labels, 1225);
console.log({ size: 7, labels, ...frontier });

// Keep the original 50 and their checks intact. Every new label is also
// recomputed by the independent BigInt minimax, including on lost roots.
const additional = [...extendedPositions()];
const extra = checkFrontier(additional);
const all = puzzles.concat(additional);
assert.equal(new Set(all.map(p => p.cells.join(''))).size, 550);
for (const empty of [23, 24, 25, 26]) assert.equal(additional.filter(p => p.empty === empty).length, 125);
const extraLabels = additional.reduce((sum, p) => sum + p.empty, 0);
const extraUnique = additional.filter(p => p.wins.length === 1).length;
assert.equal(extraLabels, 12250);
assert.equal(extraUnique, 85);
assert.equal(extra.losingRoots, 302);
console.log({ size: 7, labels: extraLabels, uniqueWins: extraUnique, ...extra });

// Keep the cost-filtered and unfiltered groups disjoint. Both play and
// analysis get the same wall-clock simulation and frontier ceiling.
const heldOut = [...holdoutPositions()];
assert.equal(new Set(all.concat(heldOut).map(p => p.cells.join(''))).size, 646);
const { measure } = require('./strength21.cjs');
const [play, analysis] = measure();
console.log({ size: 7, empty: 26, labels: 2496, play, analysis });
for (const mode of [play, analysis]) {
  assert.equal(mode.winnable, 60);
  assert.equal(mode.winningPicks, 60);
  assert.ok(mode.rootProofs >= 95, 'Missing holdout root proofs');
}
assert.ok(analysis.playedProofs >= 64, 'Missing holdout analysis proofs');

// Cover the next boundary with independent labels. measure() checks every
// claimed winner, including alternatives and refutations, in both modes.
// Count regressions per position and adjacent pair of budgets so that a
// gain on another board cannot hide a switch from a winning to a losing move.
const scan22 = require('./strength22.cjs').measure();
console.table(scan22);
assert.equal(scan22.reduce((n, row) => n + row.positions, 0), 650);
for (const row of scan22) {
  const label = [row.group, row.mode, row.timeMs].join('/');
  assert.equal(row.regressions, 0, label);
  assert.equal(row.winningPicks, row.winnable, label);
  assert.equal(row.rootProofs, row.positions, label);
  if (row.group.startsWith('wide')) {
    assert.equal(row.winnable, 20, label);
    if (row.mode === 'analysis') assert.ok(row.playedProofs >= 10, label);
  } else if (row.group === 'holdout') {
    assert.equal(row.winnable, 44, label);
    if (row.mode === 'analysis') assert.ok(row.playedProofs >= 38, label);
    assert.ok(row.bitNodes > 0, label);
  } else if (row.group === 'audit') {
    assert.equal(row.winnable, 43, label);
  } else {
    assert.equal(row.group, 'regressions');
    assert.equal(row.winnable, 4, label);
  }
}

// A transpose swaps the target edges. Verify Blue's outcomes as well as
// Red's, without pooling these variants into the two-version comparison.
const orientations = require('./strength22.cjs').measure(ai, true);
assert.equal(orientations.length, 4);
for (const row of orientations) {
  assert.equal(row.positions, 131);
  assert.equal(row.rootProofs, 131);
  assert.equal(row.winnable, 91);
  assert.equal(row.winningPicks, 91);
}
console.log({ orientations: 4, placementsChecked: orientations.reduce((n, r) => n + r.childProofs, 0) });

// Check every claim at the next three occupancies. Keep directed counterexamples,
// interrupted searches and the cost-limited holdout as separate populations.
const strength23 = require('./strength23.cjs');
const scan23 = strength23.measure(), counts23 = strength23.totals(scan23);
console.table(scan23);
console.log(counts23);
assert.equal(counts23.calls, 594);
assert.equal(counts23.winnable, 380);
assert.equal(counts23.requested, 272);
assert.ok(counts23.rootProofs >= 555);
assert.ok(counts23.playedProofs >= 203);
for (const row of scan23) {
  const label = [row.group, row.mode, row.timeMs, row.cap, row.step].join('/');
  const small = row.cap === 4096;
  assert.equal(row.regressions, 0, label);
  if (row.group.startsWith('holdout')) {
    const [wins, roots] = {
      holdout28: [28, small ? 47 : 50],
      holdout29: [21, small ? 34 : 38],
      holdout30: [18, small ? 29 : 31]
    }[row.group];
    assert.equal(row.winnable, wins, label);
    assert.ok(row.winningPicks >= wins - Number(small && row.group === 'holdout28'), label);
    assert.ok(row.rootProofs >= roots, label);
    assert.ok(row.bitNodes > 0, label);
    if (row.mode === 'analysis') {
      assert.ok(row.playedProofs >= { holdout28: 34, holdout29: 26, holdout30: 25 }[row.group], label);
    }
  } else if (row.group === 'clock27') {
    assert.ok(row.winningPicks >= 3, label);
    assert.ok(row.rootProofs >= (row.step === .25 ? 3 : 2), label);
  } else if (row.group === 'known27') {
    assert.equal(row.positions, 4, label);
    assert.ok(row.winningPicks >= (small && row.mode === 'analysis' ? 2 : 4), label);
    if (!small) assert.equal(row.rootProofs, 4, label);
  } else {
    assert.equal(row.winningPicks, row.winnable, label);
    assert.equal(row.rootProofs, row.positions, label);
    if (row.mode === 'analysis') {
      assert.equal(row.playedProofs, row.group === 'audit28' ? 2 : row.positions, label);
    }
  }
}

// Same-budget continuation searches. Count only labeled, cold calls in
// the comparison. A timing improvement cannot offset a missed win.
const strength24 = require('./strength24.cjs');
const scan24 = strength24.measure(), counts24 = strength24.totals(scan24.rows);
console.table(scan24.rows);
console.log({ counts24, pressure: scan24.pressure, cache: scan24.cache });
assert.equal(counts24.calls, 344);
assert.equal(counts24.winnable, 241);
assert.equal(counts24.requested, 275);
assert.ok(counts24.rootProofs >= 334);
assert.ok(counts24.playedProofs >= 271);
for (const row of scan24.rows) {
  const label = [row.group, row.mode, row.timeMs, row.cap].join('/');
  assert.equal(row.regressions, 0, label);
  assert.equal(row.winningPicks, row.winnable, label);
  if (row.group === 'played27') {
    assert.equal(row.rootProofs, 131, label);
    assert.ok(row.playedProofs >= 125, label);
  } else if (row.group === 'retried') {
    assert.equal(row.calls, 25, label);
    assert.ok(row.rootProofs >= 23, label);
    assert.ok(row.playedProofs >= 24, label);
  } else if (row.group === 'holdout31') {
    const minProofs = row.mode === 'analysis' ? 27 : 29;
    assert.ok(row.rootProofs >= (row.cap === 4096 ? minProofs : 30), label);
    if (row.mode === 'analysis') assert.equal(row.playedProofs, 30, label);
  } else {
    assert.equal(row.group, 'audit');
    assert.equal(row.rootProofs, 3, label);
  }
}
// A healthy total can hide a clock-starved position. Require at least
// one probe on each of the three challenges and the slow 29-cell board.
assert.equal(scan24.trace.length, 21);
for (const turn of scan24.trace) {
  assert.ok(turn.probes > 0 && turn.wins && turn.proven,
    [turn.seed, turn.mode, turn.timeMs].join('/'));
}
assert.equal(scan24.excluded31, 34);
assert.equal(scan24.pressure.positions, 47);
assert.equal(scan24.cache.long.index, 19);
assert.equal(scan24.cache.warm.index, 19);
assert.equal(scan24.cache.warm.proven, 2);
assert.equal(scan24.cache.warm.played, 1);
assert.ok(scan24.cache.warm.reusedProofs >= 2);

// Use every legal move, not just the first empty cell. Keep new labels
// separate from the original sample, including their work-limit stops.
const strength25 = require('./strength25.cjs');
const scan25 = strength25.measure(ai, true);
const baseline25 = scan25.baseline.count, expanded25 = scan25.extension.count;
console.table([baseline25, expanded25]);
console.log({ cold: scan25.clocks, retention: scan25.retention, unlabelled: scan25.excluded });
assert.equal(scan25.excluded, 69);
assert.equal(scan25.clocks.wins, 16);
assert.equal(scan25.clocks.proven, 16);
assert.equal(scan25.clocks.regressions, 0);
assert.equal(scan25.retention.boards, 313);
assert.ok(scan25.retention.comparable >= 287 && scan25.retention.withCarrier >= 76);
assert.equal(scan25.retention.shorter, 0);
assert.equal(scan25.retention.lostCarrier, 0);
for (const [result, calls, winning, unique] of [[baseline25, 5289, 3691, 429], [expanded25, 916, 566, 125]]) {
  assert.equal(result.calls, calls);
  assert.equal(result.winnable, winning);
  assert.equal(result.winningPicks, winning);
  assert.equal(result.unique, unique);
  assert.equal(result.uniquePicks, unique);
}
assert.ok(baseline25.roots >= 5231 && baseline25.played >= 5248 && baseline25.both >= 5192);
assert.ok(baseline25.complete >= 178);
assert.ok(baseline25.played >= 5250);
assert.equal(expanded25.both, expanded25.calls);
assert.equal(expanded25.complete, 29);
// Enforce separate work ceilings so improvements do not require unbounded search.
assert.ok(baseline25.nodes > 0 && baseline25.nodes <= 47000000);
assert.ok(expanded25.nodes > 0 && expanded25.nodes <= 5400000);

// Distinguish the two known failures, fresh positions, and newly solved
// requests. Do not mix the 5-point subset or unlabelled boards into totals.
const scan26 = require('./strength26.cjs').measure(ai);
console.log('v2.6.0', JSON.stringify(scan26));
assert.deepEqual(scan26.challenges.misses, []);
assert.equal(scan26.challenges.count.proven, 5);
assert.ok(scan26.challenges.count.bits < 438783);
const newGames = scan26.holdout.count;
assert.equal(newGames.calls, 318);
assert.equal(newGames.winnable, 234);
assert.equal(newGames.wins, newGames.winnable);
assert.equal(newGames.only, 24);
assert.ok(newGames.proven >= 316);
const hard32 = scan26.retried.count;
assert.equal(hard32.calls, 224);
assert.equal(hard32.winningPicks, 128);
assert.ok(hard32.both >= 192 && hard32.played >= 223 && hard32.nodes <= 12000000);
const bySize = [[7, 3, 98, 66], [9, 21, 692, 660], [11, 23, 759, 759], [13, 24, 792, 792]];
assert.equal(scan26.boundary.length, bySize.length);
for (const [i, row] of scan26.boundary.entries()) {
  const [size, boards, verified, both] = bySize[i];
  assert.equal(row.size, size);
  assert.equal(row.boards, boards);
  assert.equal(row.calls, 33 * boards);
  assert.equal(row.sample, 5 * boards);
  assert.equal(row.sampleProven, row.sample);
  assert.equal(row.wins, row.winnable);
  assert.ok(row.played >= verified && row.both >= both, '33 vacancies on size ' + size);
}
const total33 = key => scan26.boundary.reduce((n, row) => n + row[key], 0);
assert.equal(total33('winnable'), 1650);
assert.ok(total33('bits') <= 50000 && total33('childNodes') <= 80000);
assert.equal(scan26.pressure.positions, 76);

// Keep the clock-sensitive challenges apart from unseen positions. Every
// labelled request also checks the returned certificates against the oracle.
assert.equal(total33('played'), 2343);
assert.ok(total33('both') >= 2279);
const scan27 = require('./strength27.cjs').measure(ai);
console.log('v2.7.0', JSON.stringify(scan27));
const { challenges: hard27, middle: fresh27 } = scan27;
assert.equal(hard27.requests, 58);
assert.equal(hard27.wins, 58);
assert.equal(hard27.only, 2);
assert.ok(hard27.roots >= 34 && hard27.played >= 45 && hard27.both >= 25);
assert.ok(hard27.bits > 0 && hard27.bits <= 2326983);
assert.equal(fresh27.requests, 240);
assert.equal(fresh27.unknown, 8);
assert.equal(fresh27.wins, 162);
assert.equal(fresh27.only, 18);
assert.equal(fresh27.roots, 240);
assert.equal(fresh27.played, 120);
assert.ok(fresh27.bits > 0 && fresh27.bits <= 217621);
for (const [group, calls, wins, unique, played, both, ceiling] of [
  ['audit33', 2310, 1584, 198, 2310, 2181, 500000],
  ['audit34', 2312, 1462, 476, 2280, 2190, 50000],
  ['holdout34', 2312, 1394, 136, 2269, 2205, 110000]
]) {
  const c = scan27[group];
  assert.equal(c.boards + c.unknown, 96);
  assert.equal(c.requests, calls);
  assert.equal(c.wins, wins);
  assert.equal(c.only, unique);
  assert.ok(c.played >= played && c.both >= both, group);
  assert.ok(c.resolved > 0 && c.resolved <= c.attempts && c.attempts <= calls);
  assert.ok(c.childNodes > 0 && c.childNodes <= ceiling);
}

// Keep individual placement and per-position floors alongside aggregate
// coverage. Gaining an easy proof must not mask a lost difficult one.
const v28 = require('./strength28.cjs').measure(ai);
const races = Object.values(v28.races);
const sum28 = key => races.reduce((n, r) => n + r[key], 0);
assert.equal(sum28('calls'), 165);
assert.equal(sum28('hits'), 165);
assert.ok(sum28('roots') >= 115 && sum28('played') >= 158 && sum28('both') >= 111);
assert.ok(sum28('bits') > 0 && sum28('bits') <= 5500000);
console.log('v2.8.0 middlegame', JSON.stringify(v28.races));

const floors28 = {
  audit34: { expected: [2210, 1462, 2139, 2107, 31], ceiling: 145000,
    misses: {
      5440707: [4, 10, 20, 32, 33, 34, 38, 39, 41, 43, 44, 45, 47, 48],
      5440903: [2, 12],
      5440906: [12, 20],
      5440911: [49, 58, 66, 75, 76],
      5440913: [14, 15, 23],
      5440916: [0, 1, 3, 5, 8, 9, 10, 11, 15, 16, 19, 23, 24, 37, 45, 46, 47, 49, 64, 69, 70, 71, 72, 77, 80],
      5441132: [3, 16, 17, 22, 31, 36, 46, 51, 60, 66, 67, 78, 106, 108, 109, 110, 116],
      5441343: [7, 43, 96]
    },
    incomplete: { 5440707: 14, 5440903: 34, 5440906: 2, 5440911: 5, 5440913: 3, 5440916: 25, 5441132: 17, 5441343: 3 } },
  audit35: { expected: [2135, 1400, 2079, 1942, 35], ceiling: 79000,
    misses: {
      5451132: [35],
      5451322: [0, 10, 14, 15, 36, 39, 52, 54, 57, 59, 60, 64, 68, 70, 76, 81, 91, 92, 94, 97, 102, 109, 114, 120, 121, 130, 140, 153, 166],
      5451341: [3, 4, 7, 16, 22, 27, 31, 51, 52, 56, 60, 67, 68, 80, 83, 92, 106, 112, 115, 117, 118, 136, 138, 142, 154, 165]
    },
    incomplete: { 5450719: 34, 5450920: 34, 5451132: 35, 5451322: 29, 5451335: 35, 5451341: 26 } },
  holdout35: { expected: [2065, 1540, 2058, 1995, 37], ceiling: 35000,
    misses: {
      8450914: [50],
      8451124: [32, 43, 70],
      8451311: [50, 58, 62]
    },
    incomplete: { 8450914: 35, 8451124: 32, 8451311: 3 } },
  small35: { expected: [280, 140, 280, 280, 232], ceiling: 1000,
    misses: {},
    incomplete: {  } }
};
for (const [name, floor] of Object.entries(floors28)) {
  const { sizes, kinds, misses, incomplete, coverage, ...row } = v28[name];
  console.log('v2.8.0', name, JSON.stringify(row));
  const [calls, winnable, proven, both, unknown] = floor.expected;
  assert.deepEqual([row.calls, row.hits, row.winnable, row.unknown], [calls, winnable, winnable, unknown]);
  assert.ok(row.played >= proven && row.both >= both, name);
  assert.ok(row.childNodes > 0 && row.childNodes <= floor.ceiling, name);
  for (const [seed, missing] of Object.entries(misses)) {
    for (const move of missing) assert.ok(floor.misses[seed]?.includes(move), name + '/' + seed + '/' + move);
  }
  for (const [seed, count] of Object.entries(incomplete)) {
    assert.ok(count <= (floor.incomplete[seed] || 0), name + '/' + seed + ' paired proofs');
  }
  for (const split of [sizes, kinds]) {
    assert.equal(Object.values(split).reduce((sum, item) => sum + item.calls, 0), calls);
    for (const item of Object.values(split)) assert.equal(item.hits, item.winnable);
  }
}

console.log('v' + require('../package.json').version + ' middlegame', require('./middle29.cjs').measure(ai));
require('./strength29.cjs').check(ai, v28);

// Timed runs report actual proof coverage separately. Wall-clock pressure
// may leave a result unproved, but a claimed win must always be correct.
// The two 5x5 winning sets were computed by independent exhaustive search.
const fixtures = [
  { size: 5, cells: rules.replay(5, [21, 0, 9, 13, 24, 23], false).cells,
    played: 4, wins: [6, 7, 8, 12, 14, 15, 16] },
  { size: 5, cells: rules.replay(5, [10, 4, 13, 14, 23, 21], false).cells,
    played: 15, wins: [7, 8, 16] },
  { size: 7, cells: Uint8Array.from('0200100001011021000002002000020000002010000200100', Number),
    played: 26, wins: [25] },
  ...challenges
];
const timed = { attempts: 0, correctPicks: 0, firstProved: 0, replyProved: 0, pairedResponses: 0 };
for (const timeMs of [350, 800, 2000]) {
  for (const { size, cells, played, wins } of fixtures) {
    const before = cells.slice();
    const answer = ai.chooseMove(cells, size, 1, { level: 'hard', analysis: true, played, timeMs });
    timed.attempts++;
    assert.deepEqual(cells, before);
    assert.equal(answer.budgetMs, timeMs);
    assert.equal(cells[answer.index], 0);
    if (wins.includes(answer.index)) timed.correctPicks++;
    if (answer.proven) {
      assert.equal(answer.proven, 1);
      assert.ok(wins.includes(answer.index));
      timed.firstProved++;
    }
    if (answer.played?.proven) {
      assert.equal(answer.played.index, played);
      assert.equal(answer.played.proven, 2);
      if (size === 7 && played === 26) assert.deepEqual(answer.played.pv.slice(0, 2), [26, 19]);
      timed.replyProved++;
    }
    if (size === 7 && answer.pairs?.length && answer.played?.pairs?.length) {
      for (const [proof, player, key] of [[answer, 1, 25], [answer.played, 2, 19]]) {
        const used = [key, ...proof.pairs.flat()];
        assert.equal(new Set(used).size, used.length);
        assert.ok(used.every(i => !cells[i] && i !== played));
        for (let mask = 0; mask < 2 ** proof.pairs.length; mask++) {
          const copy = cells.slice();
          if (player === 2) copy[played] = 1;
          copy[key] = player;
          proof.pairs.forEach((pair, i) => { copy[pair[(mask >> i) & 1]] = player; });
          assert.ok(rules.winningPath(copy, size, player).length);
        }
      }
      timed.pairedResponses++;
    }
  }
}
console.log(timed);
assert.equal(timed.attempts, 15);
// Require strong overall coverage even when individual timed runs vary.
assert.ok(timed.correctPicks >= 13, 'Timed leading moves regressed');
assert.ok(timed.firstProved >= 12, 'Timed root proof coverage regressed');
assert.ok(timed.replyProved >= 10, 'Timed refutation coverage regressed');
assert.ok(timed.pairedResponses >= 2, 'Missing paired virtual responses');

// Keep real-clock observations distinct from fixed-work assertions above
// and the deterministic play + analysis tests in midgame.test.cjs.
for (const group of [boundary, wide]) {
  const observed = { boards: group === boundary ? '5/7' : '9/11/13', timeMs: 350, attempts: 0,
    winnable: 0, winningPicks: 0, rootProofs: 0, refutations: 0 };
  for (const { size, cells, side, played, wins } of group) {
    const before = cells.slice();
    const answer = ai.chooseMove(cells, size, side, { level: 'hard', analysis: true, played, timeMs: observed.timeMs });
    observed.attempts++;
    assert.deepEqual(cells, before);
    assert.equal(cells[answer.index], 0);
    if (wins.length) observed.winnable++;
    if (wins.includes(answer.index)) observed.winningPicks++;
    if (answer.proven) {
      assert.equal(answer.proven, wins.length ? side : 3 - side);
      if (wins.length) assert.ok(wins.includes(answer.index));
      observed.rootProofs++;
    }
    if (answer.played?.proven) {
      assert.equal(answer.played.index, played);
      assert.equal(answer.played.proven, 3 - side);
      observed.refutations++;
    }
  }
  console.log(observed);
}
