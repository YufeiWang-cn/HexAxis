'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const report = require('../src/report.js');
const { parseCoord, replay, winningPath } = require('../src/rules.js');

// Fixed legal positions on a 5x5 board. Red has exactly one winning cell
// after step seven. Blue can either close it or leave it to Red.
const opening = [0, 24, 5, 23, 10, 22, 15];
const finished = { size: 5, moves: [...opening, 12, 20] };

function complete(data, analyses) {
  const job = report.build(data, analyses);
  for (let k = 0; k < data.moves.length; k++) assert.equal(job.advance(), true);
  assert.equal(job.advance(), false);
  return job.result();
}

test('a complete report grades each turn, ranks key decisions and reconciles the three phases', () => {
  const moves = Object.freeze([...finished.moves]);
  const times = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const job = report.build({ size: 5, moves, times });
  assert.throws(() => job.result(), /incomplete/i);
  while (job.advance()) { /* drain the incremental job */ }
  assert.equal(job.advance(), false);
  const { rows, phases, players, scores, keys, highlight, swap } = job.result();
  assert.equal(swap, false);
  assert.equal(rows.length, 9);
  assert.equal(scores.length, 10);
  assert.equal(scores[0], 0);
  assert.equal(scores.at(-1), 100);
  assert.deepEqual(rows.map(row => row.move), moves);
  assert.deepEqual(rows.map(row => row.phase), [0, 0, 0, 1, 1, 1, 2, 2, 2]);
  assert.equal(rows[0].reason, 'opening');
  assert.equal(rows[0].grade, null);
  assert.equal(rows[7].reason, 'missedBlock');
  assert.equal(rows[7].best, 20);
  assert.equal(rows[7].grade, 4);
  assert.equal(rows[8].reason, 'forced');
  assert.equal(rows[8].grade, 0);
  assert.equal(rows[8].best, 20);
  assert.ok(keys.includes(8));
  assert.ok(keys.includes(highlight));
  assert.equal(rows[highlight - 1].grade, Math.max(...keys.map(k => rows[k - 1].grade)));
  assert.deepEqual(report.values, [100, 95, 85, 65, 35, 0]);
  for (const color of [1, 2]) {
    const own = rows.filter(row => row.color === color && row.grade !== null);
    const stats = players[color];
    assert.equal(stats.n, own.length);
    assert.equal(stats.ms, color === 1 ? 25 : 20);
    assert.equal(stats.points, own.reduce((sum, row) => sum + report.values[row.grade], 0));
    assert.equal(stats.hits, own.filter(row => row.grade === 0).length);
    assert.equal(stats.mistakes, own.filter(row => row.grade >= 4).length);
    assert.deepEqual(stats.distribution, report.grades.map((_, grade) =>
      own.filter(row => row.grade === grade).length));
    for (const field of ['n', 'points', 'hits', 'misses', 'lostWins', 'missedBlocks', 'mistakes', 'ms', 'timed']) {
      assert.equal(stats[field], phases.reduce((sum, phase) => sum + phase[color][field], 0));
    }
  }
});

test('the only defense is top-rated, while passing up a win is recorded for the right player', () => {
  const defended = complete({ size: 5, moves: [...opening, 20] }).rows.at(-1);
  assert.equal(defended.reason, 'block');
  assert.equal(defended.best, 20);
  assert.equal(defended.grade, 0);
  const miss = complete({ size: 5, moves: [...opening, 12, 6] });
  assert.equal(miss.rows[8].reason, 'missedWin');
  assert.equal(miss.rows[8].grade, 4);
  assert.equal(miss.rows[8].best, 20);
  assert.equal(miss.players[1].misses, 1);
  assert.equal(miss.players[2].misses, 0);
  assert.ok(miss.keys.includes(9));
});

test('swap clocks follow player seats, including the ungraded opening and exchange', () => {
  const data = { size: 5, pieRule: true, moves: [0, 'swap', 24, 5], times: [11, 22, 33, 44] };
  const { rows, scores, players, phases, swap } = complete(data);
  assert.equal(swap, true);
  assert.deepEqual(rows.map(row => row.side), [1, 2, 2, 1]);
  assert.deepEqual(rows.map(row => row.color), [2, 1, 2, 1]);
  assert.deepEqual(rows.map(row => row.phase), [0, 0, 1, 2]);
  assert.equal(scores[1], scores[2]);
  for (const row of rows.slice(0, 2)) {
    assert.equal(row.grade, null);
    assert.equal(row.reason, 'exchange');
  }
  assert.equal(players[1].ms, 22 + 44);
  assert.equal(players[2].ms, 11 + 33);
  assert.equal(phases[0][2].ms, 11);
  assert.equal(phases[0][1].ms, 22);
  for (const color of [1, 2]) {
    const estimate = rows.find(row => row.color === color && row.confidence === 'estimate');
    assert.equal(players[color].timed, 2);
    assert.ok(Number.isInteger(estimate.estimateGrade));
    assert.equal(players[color].n, 0);
    assert.equal(players[color].points, 0);
  }
});

test('a swap without another stone stays in the opening, and exchange swings are not key errors', () => {
  const swap = complete({ size: 5, moves: [0, 'swap'], pieRule: true, times: [15, 23] });
  assert.deepEqual(swap.rows.map(r => r.phase), [0, 0]);
  assert.equal(swap.phases[0][1].ms, 23);
  assert.equal(swap.phases[2][1].ms, 0);
  const noSwap = complete({ size: 5, moves: [0, 4], pieRule: true });
  assert.deepEqual(noSwap.keys, []);
  assert.equal(noSwap.highlight, 0);
});

test('declining swap and facing two immediate losses are ungraded, not mistakes', () => {
  const declined = complete({ size: 5, pieRule: true, moves: [0, 1] });
  assert.equal(declined.swap, false);
  assert.deepEqual(declined.rows.map(row => row.grade), [null, null]);
  assert.equal(declined.players[1].n + declined.players[2].n, 0);
  const lost = complete({ size: 5, moves: [1, 24, 6, 23, 11, 22, 16, 12] });
  assert.equal(lost.rows.at(-1).reason, 'alreadyLost');
  assert.equal(lost.rows.at(-1).grade, null);
  assert.equal(lost.players[2].n, 0);
  assert.equal(lost.rows.filter(r => r.color === 2 && r.source === 'onePly').length, 2);
  assert.equal(lost.rows[5].reason, 'unverified');
  assert.equal(lost.rows[6].proofType, 'continuation');
  assert.equal(lost.players[2].mistakes, lost.rows.slice(0, -1)
    .filter(row => row.color === 2 && row.grade >= 4).length);
});

test('empty, untimed and partially timed records have no invented thinking times', () => {
  const empty = complete({ size: 5, moves: [] });
  assert.deepEqual(empty.scores, [0]);
  assert.deepEqual(empty.keys, []);
  assert.equal(empty.highlight, 0);
  const noTimes = complete(finished);
  for (const stats of noTimes.players.slice(1)) {
    assert.equal(stats.timed, 0);
    assert.equal(stats.ms, 0);
    assert.ok(stats.n > 0);
  }
  assert.ok(noTimes.rows.every(row => row.ms === 0));
  const partial = complete({ size: 5, moves: [0, 1, 2, 3], times: [0, 17] });
  assert.deepEqual(partial.rows.map(row => row.ms), [0, 17, 0, 0]);
  assert.equal(partial.players[2].timed, 1);
  assert.equal(partial.players[2].ms, 17);
});

test('a real solved ending overrides the one-move tactical label', () => {
  const moves = [0, 4, 5, 9, 10, 14, 1, 19, 2, 24, 6, 3, 7, 8, 11, 13, 15, 18, 20];
  const { scores, rows } = complete({ size: 5, moves });
  assert.deepEqual(scores.slice(-2), [98, 100]);
  assert.equal(rows.at(-1).reason, 'exact');
  assert.equal(rows.at(-1).grade, 0);
  assert.equal(rows.at(-1).best, 20);
});

test('exact results distinguish optimal length, delayed wins and a lost forced win', () => {
  const before = { side: 1, winner: 1, best: 7, distance: 5 };
  const grade = after => report.grade([before, after], 5, [3], 0, false);
  assert.deepEqual(grade({ winner: 1, distance: 4 }),
    { grade: 0, best: 3, reason: 'exact', gap: null });
  assert.deepEqual(grade({ winner: 1, distance: 6 }),
    { grade: 1, best: 7, reason: 'exact', gap: null });
  assert.deepEqual(grade({ winner: 2, distance: 3 }),
    { grade: 5, best: 7, reason: 'lostWin', gap: null });
});

const coords = text => text.split(' ').map(value => parseCoord(value, 5));

test('a proved reversal keeps its blunder grade even when the immediate block was missed', () => {
  const moves = coords('C4 A3 C2 B2 D4 E4 C3 C1 B1 E1 E5 A2 D3 A4 A1');
  const analyses = [];
  analyses[14] = { index: 3, proven: 1, proofType: 'dfpn', depth: 1, pv: [3, 21, 23] };
  const row = complete({ size: 5, moves }, analyses).rows.at(-1);
  assert.equal(row.grade, 5);
  assert.equal(row.reason, 'lostWin');
  assert.equal(row.missedBlock, true);
  assert.equal(row.lostWin, true);
  assert.equal(row.best, 3);
  assert.equal(row.confidence, 'proof');
  assert.deepEqual([row.before, row.after], [98, -98]);
});

test('the opening policy and static runner agree on all five boards without inflating accuracy', () => {
  const { chooseMove } = require('../src/ai.js');
  for (const size of [5, 7, 9, 11, 13]) {
    const first = chooseMove(new Uint8Array(size * size), size, 1, { level: 'hard', analysis: true });
    for (const data of [[], [first]]) {
      const report = complete({ size, moves: [first.index] }, data);
      assert.equal(report.rows[0].grade, null);
      assert.equal(report.rows[0].best, first.index);
      assert.equal(report.rows[0].confidence, 'opening');
      assert.equal(report.players[1].n, 0);
    }
  }
});

test('a depth-four favorite stays provisional until a played-line proof resolves the decision', () => {
  for (const moves of [[21, 0, 9, 13, 24, 23, 4], [10, 4, 13, 14, 23, 21, 15]]) {
    const index = moves.at(-1), analyses = [];
    const search = { index, score: 150, depth: 4, pv: [index], budgetMs: 350, limited: true,
      iterations: [{ index, depth: 3, score: 95 }, { index, depth: 4, score: 150 }],
      carrier: [2, 3], mustPlay: [3], candidates: [{ index, score: 150, pv: [index] }] };
    analyses[6] = search;
    const data = { size: 5, moves };
    const result = complete(data, analyses);
    const row = result.rows.at(-1);
    assert.equal(row.confidence, 'stable');
    assert.equal(row.grade, null);
    assert.equal(row.estimateGrade, 0);
    assert.equal(row.reason, 'preferred');
    assert.equal(row.budgetMs, 350);
    assert.equal(row.limited, true);
    assert.deepEqual(row.iterations, search.iterations);
    assert.deepEqual(row.carrier, search.carrier);
    assert.deepEqual(row.mustPlay, search.mustPlay);
    assert.deepEqual(row.candidates, search.candidates);
    assert.equal(result.players[1].hits, 0);
    assert.equal(result.players[1].n, 0);
    search.iterations[0].score = -70;
    assert.equal(complete(data, analyses).rows.at(-1).confidence, 'uncertain');
    search.played = { index, score: -750000, proven: 2, pv: [index] };
    const refuted = complete(data, analyses).rows.at(-1);
    assert.equal(refuted.after, -98);
    assert.equal(refuted.grade, null);
    assert.equal(refuted.reason, 'unverified');
    assert.equal(refuted.best, undefined);
    assert.deepEqual(refuted.pv, []);
    Object.assign(search, { index: 12, proven: 1, proofType: 'search', pv: [12], score: 750000 });
    assert.equal(complete(data, analyses).rows.at(-1).grade, 5);
  }
});

test('stability requires consecutive completed depths, matching leaders and comparable scores', () => {
  const result = { index: 3, score: 75, depth: 3 };
  const current = { ...result }, prior = { index: 3, score: 66, depth: 2 };
  const check = (a, b) => report.stable({ ...result, iterations: [a, b] });
  assert.ok(check(prior, current));
  for (const extra of [{ depth: 1 }, { index: 4 }, { score: 750000 }, { score: -15 }]) {
    assert.equal(check({ ...prior, ...extra }, current), false);
  }
  assert.equal(report.stable({ ...result, iterations: [current] }), false);
  assert.equal(report.stable({ ...result, depth: 2, iterations: [{ ...prior, depth: 1 }, prior] }), false);
});

test('a returning leader needs a third consecutive depth to recover from a reversal', () => {
  const search = picks => ({ index: 12, score: 55, depth: picks.length,
    iterations: picks.map((index, i) => ({ index, depth: 1 + i, score: 55 })) });
  assert.equal(report.stable(search([12, 14, 12])), false);
  assert.equal(report.stable(search([12, 14, 12, 12])), false);
  assert.equal(report.stable(search([12, 14, 12, 12, 12])), true);
  assert.equal(report.stable(search([13, 14, 12, 12])), true);
  const reportWith = picks => complete({ size: 5, moves: [12] }, [search(picks)]);
  const uncertain = reportWith([12, 14, 12, 12]);
  assert.equal(uncertain.rows[0].confidence, 'uncertain');
  assert.equal(uncertain.coverage.uncertain, 1);
  assert.equal(uncertain.coverage.stable, 0);
  const settled = reportWith([12, 14, 12, 12, 12]);
  assert.equal(settled.coverage.stable, 1);
  assert.equal(settled.coverage.rated, 0);
});

test('search curve is aligned, red-relative and leaves unknown positions blank', () => {
  const analyses = [];
  analyses[1] = { depth: 3, index: 11, score: 440 };
  analyses[3] = { depth: 2, index: 11, score: -440 };
  analyses[5] = { depth: 0, index: 11, score: -10 };
  const { searchScores, scores, proofScores } = complete(finished, analyses);
  assert.deepEqual(searchScores, [null, -72, null, 72, null, null, null, null, null, null]);
  assert.deepEqual(proofScores.slice(-2), [98, 100]);
  assert.notDeepEqual(searchScores, scores);
});

test('raw evaluations never incorporate later proofs and no search is fabricated', () => {
  const data = { size: 7, moves: [4, 1, 9, 14, 11, 21, 12, 24, 15, 29, 38, 36, 46, 43, 26] };
  const quick = complete(data);
  const analyses = [];
  analyses[14] = { index: 25, proven: 1, proofType: 'virtual', pv: [25], score: 750000,
    played: { index: 26, proven: 2, proofType: 'virtual', pv: [26, 19], score: -750000 } };
  const deep = complete(data, analyses);
  assert.deepEqual(quick.staticScores, deep.staticScores);
  assert.deepEqual(deep.staticScores.slice(-2), [23, 55]);
  assert.deepEqual(deep.proofScores.slice(-2), [98, -98]);
  assert.deepEqual(deep.scores.slice(-2), [98, -98]);
  assert.deepEqual(deep.searchScores.slice(-2), [98, null]);
  assert.ok(complete(finished).searchScores.every(v => v === null));
});

test('exact played lines inherit win and defense distances without a separate child scan', () => {
  const { chooseMove } = require('../src/ai.js');
  for (const [prefix, move, before, after] of [
    [[2, 5, 1, 15, 17, 0, 14, 10, 3, 24, 9, 23, 7, 18], 4, 3, 4],
    [[14, 19, 17, 7, 11, 24, 3, 4, 2, 5, 15, 12, 1, 20], 0, 6, 3]
  ]) {
    const data = { size: 5, moves: [...prefix, move] };
    const { cells, side } = replay(5, prefix);
    const analyses = [];
    const root = chooseMove(cells, 5, side, { level: 'hard', timeMs: 2000, analysis: true, played: move });
    assert.ok(root.solved);
    analyses[14] = root;
    const row = complete(data, analyses).rows.at(-1);
    assert.equal(row.grade, 1);
    assert.equal(row.source, 'exact');
    assert.equal(row.beforeDistance, before);
    assert.equal(row.afterDistance, after);
    assert.equal(row.lossOfTempo, 2);
    assert.deepEqual(row.playedPv, root.played.pv);
  }
});

test('a proved child can establish a winning move, without claiming an optimal distance', () => {
  const data = { size: 5, moves: [2, 5, 1, 15, 17, 0, 14, 10, 3, 24, 9, 23, 7, 18, 4] };
  const analyses = [];
  const recheck = { budgetMs: 1050, initialBest: 6, finalBest: 8, kept: false, reason: 'unstable' };
  analyses[14] = { index: 8, score: 120, depth: 2, pv: [8], recheck,
    played: { index: 4, score: 110, pv: [4, 21] } };
  analyses[15] = { index: 6, proven: 1, proofType: 'search', pv: [6, 12, 21, 22] };
  const result = complete(data, analyses);
  const row = result.rows.at(-1);
  assert.deepEqual(result.proofScores.slice(-2), [98, 98]);
  assert.deepEqual(result.searchScores.slice(-2), [25, 98]);
  assert.equal(result.rows.at(-2).after, 98);
  assert.equal(row.grade, null);
  assert.equal(row.reason, 'proven');
  assert.equal(row.confidence, 'proof');
  assert.equal(result.players[1].hits, result.rows.slice(0, -1).filter(r => r.color === 1 && r.grade === 0).length);
  assert.equal(row.best, 4);
  assert.equal(row.proofType, 'continuation');
  assert.deepEqual(row.pv, [4, 6, 12, 21, 22]);
  assert.equal(row.beforeDistance, null);
  assert.equal(row.afterDistance, null);
  assert.equal(row.lossOfTempo, null);
  assert.deepEqual(row.recheck, recheck);
});

test('a different move with only a win certificate cannot claim the fastest win', () => {
  const data = { size: 5, moves: [2, 5, 1, 15, 17, 0, 14, 10, 3, 24, 9, 23, 7, 18, 4] };
  const analyses = [];
  analyses[14] = { index: 12, score: 999997, proven: 1, proofType: 'exact', solved: true,
    pv: [12, 21, 22], depth: 3, played: { index: 4, score: 750000, proven: 1, proofType: 'search', pv: [4] } };
  const row = complete(data, analyses).rows.at(-1);
  assert.equal(row.grade, null);
  assert.equal(row.reason, 'proven');
  assert.equal(row.confidence, 'proof');
  assert.equal(row.best, 12);
  assert.equal(row.beforeDistance, 3);
  assert.equal(row.afterDistance, null);
  assert.equal(row.lossOfTempo, null);
});

test('a winning move at the nine-cell boundary earns a hit only after proving optimal distance', t => {
  // The three winning blue moves have lengths 5, 5 and 7. A solved
  // child alone cannot tell those choices apart.
  t.mock.method(performance, 'now', () => 0);
  const prefix = coords('A2 D4 A5 B2 A1 C1 C5 C3 C4 E5 C2 E2 D5 B5 E4');
  const { cells, side } = replay(5, prefix);
  for (const [move, length] of [['B3', 5], ['A4', 5], ['D1', 7]]) {
    const played = parseCoord(move, 5);
    const data = { size: 5, moves: [...prefix, played] };
    const quick = complete(data), row = quick.rows.at(-1);
    assert.equal(row.beforeDistance, null);
    assert.equal(row.afterDistance + 1, length);
    assert.equal(row.reason, 'proven');
    assert.equal(row.confidence, 'proof');
    assert.equal(row.grade, null);
    assert.equal(quick.players[2].hits, 0);
    assert.equal(quick.players[2].n, 0);
    assert.equal(quick.coverage.preserved, 1);
    const analyses = [];
    analyses[prefix.length] = require('../src/ai.js').chooseMove(cells, 5, side,
      { level: 'hard', timeMs: 350, analysis: true, played });
    const solved = complete(data, analyses), last = solved.rows.at(-1);
    assert.equal(last.confidence, 'exact');
    assert.equal(last.beforeDistance, 5);
    assert.equal(last.lossOfTempo, length - 5);
    assert.equal(last.grade, length === 5 ? 0 : 1);
    assert.equal(solved.players[2].n, 1);
    assert.equal(solved.players[2].hits, Number(length === 5));
    assert.equal(solved.players[2].points, length === 5 ? 100 : 95);
    assert.equal(solved.coverage.preserved, 0);
  }
});

test('two opposing winning cells stay outside accuracy even when every reply has exact distance', t => {
  t.mock.method(performance, 'now', () => 0);
  const moves = coords('B1 E5 B2 D5 B3 C5 C1 E1 C2 E2 C3 E3 B4 E4');
  const analyses = [];
  for (const k of [13, 14]) {
    const { cells, side } = replay(5, moves.slice(0, k));
    analyses[k] = require('../src/ai.js').chooseMove(cells, 5, side,
      { level: 'hard', timeMs: 350, analysis: true, played: moves[k] });
  }
  const quick = complete({ size: 5, moves }), solved = complete({ size: 5, moves }, analyses);
  assert.equal(solved.rows.at(-1).beforeDistance, 2);
  assert.equal(solved.rows.at(-1).afterDistance, 1);
  for (const result of [quick, solved]) {
    assert.equal(result.rows.at(-1).reason, 'alreadyLost');
    assert.equal(result.rows.at(-1).grade, null);
    assert.equal(result.players[2].n, 0);
    assert.equal(result.players[2].hits, 0);
    assert.equal(result.players[2].points, 0);
    assert.equal(result.coverage.noChoice, 1);
  }
  // Own immediate connections take precedence, even with multiple threats.
  const before = { side: 1, wins: [3], blocks: [7, 9] };
  assert.equal(report.grade([before, {}], 5, [3], 0, false).grade, 0);
});

test('final-position verification is retained without inventing a move, a grade or a second recheck', () => {
  const data = { size: 9, moves: [40, 39, 41] };
  const analyses = [];
  const recheck = { reason: 'unstable', initialBest: 30, finalBest: 31, budgetMs: 1050, kept: false };
  const best = { index: 31, score: 440, pv: [31, 32] };
  analyses[3] = { ...best, recheck, depth: 3, budgetMs: 1050, candidates: [best],
    iterations: [{ index: 31, depth: 2, score: 300 }, { index: 31, depth: 3, score: 440 }] };
  const quick = complete(data), result = complete(data, analyses);
  assert.equal(quick.tail, null);
  assert.equal(result.tail.step, 3);
  assert.equal(result.tail.side, 2);
  assert.equal(result.tail.best, 31);
  assert.equal(result.tail.confidence, 'stable');
  assert.equal(result.tail.score, result.scores.at(-1));
  assert.equal(result.tail.searchScore, -72);
  assert.equal(result.tail.depth, 3);
  assert.equal(result.tail.budgetMs, 1050);
  assert.deepEqual(result.tail.pv, [31, 32]);
  assert.deepEqual(result.tail.recheck, recheck);
  assert.deepEqual(result.tail.candidates, [best]);
  assert.deepEqual(result.rows, quick.rows);
  assert.deepEqual(result.coverage, quick.coverage);
  assert.deepEqual(result.players, quick.players);
  recheck.initialBest = 6;
  assert.equal(result.tail.recheck.initialBest, 30);
  const ended = [];
  ended[finished.moves.length] = analyses[3];
  assert.equal(complete(finished, ended).tail, null);
});

test('only local searches add tail metadata and the retained promotion history stays attached to each step', () => {
  const data = { size: 5, moves: [...opening, 12] };
  const analyses = [];
  const history = [{ index: 4, next: 20, budgetMs: 350, nextBudgetMs: 2000, depth: 3, manual: true }];
  analyses[7] = { index: 20, history, budgetMs: 2000, depth: 4, score: 100 };
  analyses[8] = { witness: { index: 20, proven: 1 } };
  assert.equal(complete(data, analyses).tail, null);
  analyses[8] = { index: 20, proven: 1, pv: [20], proofType: 'continuation', shared: true };
  assert.equal(complete(data, analyses).tail, null);
  const promotion = { index: 8, next: 20, budgetMs: 800, nextBudgetMs: 0, depth: 3, manual: false };
  analyses[8].history = [promotion];
  const { rows, tail } = complete(data, analyses);
  assert.deepEqual(rows[7].history, history);
  assert.deepEqual(tail.history, [promotion]);
  assert.equal(tail.winner, 1);
  assert.equal(tail.confidence, 'proof');
  assert.equal(tail.best, 20);
  assert.deepEqual(tail.pv, [20]);
  assert.equal(tail.score, 98);
  assert.equal(rows[6].history.length, 0);
  history[0].budgetMs = promotion.budgetMs = 100;
  assert.equal(rows[7].history[0].budgetMs, 350);
  assert.equal(tail.history[0].budgetMs, 800);
});

test('a proved final outcome without a continuation never certifies an unrelated heuristic reply', () => {
  const data = { size: 9, moves: [40, 39, 41] };
  const analyses = [];
  analyses[2] = { played: { index: 41, proven: 2, pv: [41], proofType: 'search' } };
  analyses[3] = { index: 31, depth: 3, score: -440, pv: [31, 32] };
  const { tail } = complete(data, analyses);
  assert.equal(tail.winner, 2);
  assert.equal(tail.score, -98);
  assert.equal(tail.searchScore, 72);
  assert.equal(tail.confidence, 'proof');
  assert.equal(tail.best, undefined);
  assert.deepEqual(tail.pv, []);
});

test('coverage partitions the decision rows without double counting preserved wins and rated moves', () => {
  for (const data of [finished, { size: 5, moves: [] }, { size: 5, moves: [0, 'swap', 1], pieRule: true },
    { size: 5, moves: [...opening, 12] }, { size: 5, moves: [1, 24, 6, 23, 11, 22, 16, 12] }]) {
    const { coverage, rows, players } = complete(data);
    assert.equal(coverage.total, rows.length);
    assert.equal(coverage.rated, players[1].n + players[2].n);
    assert.equal(coverage.preserved, rows.filter(row => row.reason === 'proven').length);
    assert.ok(coverage.preserved <= coverage.proof);
    assert.equal(coverage.noChoice, rows.filter(row => row.reason === 'alreadyLost').length);
    let count = coverage.noChoice;
    for (const key of ['exact', 'proof', 'stable', 'estimate', 'uncertain', 'opening']) {
      assert.equal(coverage[key], rows.filter(row => row.reason !== 'alreadyLost' && row.confidence === key).length);
      count += coverage[key];
    }
    assert.equal(count, rows.length);
  }
});

test('independent exhaustive search verifies all nine entrances to the solved endgame', () => {
  const opening = coords('E4 B4 D3 B5 A5 A1 C3 E1 C4 D5 C5 B3 A4 D1 E3 D2');
  const { cells, side } = replay(5, opening, false);
  // No engine scores, search order, shortlists or tactical shortcuts.
  const cache = new Map();
  function winner(turn) {
    if (winningPath(cells, 5, 3 - turn).length) return 3 - turn;
    const key = cells.join('') + turn;
    if (cache.has(key)) return cache.get(key);
    let result = 3 - turn;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i]) continue;
      cells[i] = turn;
      const child = winner(3 - turn);
      cells[i] = 0;
      if (child === turn) { result = turn; break; }
    }
    cache.set(key, result);
    return result;
  }
  const wins = [];
  for (let i = 0; i < cells.length; i++) {
    if (cells[i]) continue;
    cells[i] = side;
    const won = winner(3 - side) === side;
    cells[i] = 0;
    if (won) wins.push(i);
    const result = complete({ size: 5, moves: [...opening, i] });
    const last = result.rows.at(-1);
    assert.equal(last.source, 'exact');
    assert.equal(last.best, parseCoord('B2', 5));
    assert.equal(last.pv[0], last.best);
    assert.equal(last.before, 98);
    assert.equal(last.after, won ? 98 : -98);
    assert.equal(last.grade, won ? 0 : 5);
    assert.equal(last.lostWin, !won);
    assert.equal(result.players[1].lostWins, Number(!won));
    assert.equal(result.players[1].misses, 0);
    if (!won) assert.equal(result.highlight, 17);
  }
  assert.deepEqual(wins, [parseCoord('B2', 5)]);
});

test('missing a direct win, losing a proved win and missing a block are independent events', () => {
  const win = complete({ size: 5, moves: coords('B1 E1 B2 E2 B3 E3 A1 E4 A2 E5 A3 D1 C1 D2 C2 D3 B4 D4 C3') });
  const delayed = win.rows.at(-1);
  assert.equal(delayed.missedWin, true);
  assert.equal(delayed.lostWin, false);
  assert.equal(delayed.reason, 'missedWin');
  assert.equal(delayed.grade, 4);
  assert.equal(win.players[1].misses, 1);
  assert.equal(win.players[1].lostWins, 0);
  assert.equal(win.phases[2][1].misses, 1);
  const block = complete({ size: 5, moves: coords('A1 E1 A2 E2 A3 E3 B1 E4 C1 E5 B2 D1 C2 D2 B3 D3 A4 D4') });
  assert.equal(block.rows.at(-1).missedBlock, true);
  assert.equal(block.players[2].missedBlocks, 1);
  assert.equal(block.players[2].lostWins, 0);
  assert.equal(block.players[2].misses, 0);
});

test('missing a direct win or unique block keeps the same penalty when still won or lost', () => {
  const moves = coords('A1 E1 A2 E2 A3 E3 C1 E4 C2 E5 C3 D5 A4 C5 B5');
  const data = { size: 5, moves };
  const analyses = [];
  for (let k = 13; k <= 15; k++) {
    const { cells, side } = replay(5, moves.slice(0, k));
    analyses[k] = require('../src/ai.js').chooseMove(cells, 5, side,
      { level: 'hard', timeMs: 2000, played: moves[k], analysis: true });
    assert.ok(analyses[k].solved);
  }
  for (const result of [complete(data), complete(data, analyses)]) {
    const end = result.rows.slice(-2);
    assert.deepEqual(end.map(r => r.grade), [4, 4]);
    assert.deepEqual(end.map(r => r.reason), ['missedBlock', 'missedWin']);
    assert.equal(result.players[1].distribution[4], 1);
    assert.equal(result.players[1].misses, 1);
  }
  assert.deepEqual(complete(data, analyses).rows.slice(-2).map(r => r.lossOfTempo), [2, 2]);
});

test('the example keeps its concrete tactical labels when a missed win also loses the game', () => {
  const { puzzle } = require('../src/match.js');
  const result = complete(puzzle());
  const last = result.rows.slice(-3);
  assert.deepEqual(result.scores.slice(-3), [98, -98, 98]);
  assert.deepEqual(last.map(row => row.flag), ['missedBlock', 'missedWin', 'missedWin']);
  assert.deepEqual(last.map(row => row.reason), ['missedBlock', 'missedWin', 'missedWin']);
  assert.deepEqual(last.map(row => row.lostWin), [false, true, true]);
  assert.ok(last.every(row => row.best === 40 && result.keys.includes(row.step)));
  assert.equal(result.highlight, 25);
  for (const player of result.players.slice(1)) {
    assert.equal(player.misses, 1);
    assert.equal(player.lostWins, 1);
  }
  assert.equal(result.players[2].missedBlocks, 1);
});

test('completed searches compare only the same depth, including explicitly scored off-list moves', () => {
  const best = { index: 12, score: 125, pv: [12, 0] };
  const played = { index: 0, score: 85, pv: [0, 12] };
  const analysis = { ...best, depth: 4, candidates: [best], played,
    iterations: [{ index: 12, depth: 3, score: 100 }, { index: 12, depth: 4, score: 125 }] };
  const data = { size: 5, moves: [0, 1] };
  const rows = complete(data, [analysis]).rows;
  assert.equal(rows[0].reason, 'deep');
  assert.equal(rows[0].depth, 4);
  assert.equal(rows[0].bestScore, 125);
  assert.equal(rows[0].playedScore, 85);
  assert.equal(rows[0].gap, 40);
  assert.deepEqual(rows[0].pv, best.pv);
  assert.deepEqual(rows[0].playedPv, played.pv);
  assert.equal(rows[1].source, 'onePly');
  const listed = complete({ ...data, analyses: [{ ...analysis, played: null, candidates: [best, played] }] });
  assert.equal(listed.rows[0].grade, rows[0].grade);
  assert.equal(listed.rows[0].source, 'deep');
  for (const change of [{ played: null }, { played: { ...played, depth: 3 } }, { depth: 0 }]) {
    const result = complete(data, [{ ...analysis, ...change }]).rows[0];
    assert.equal(result.source, 'unrated');
    assert.equal(result.grade, null);
    assert.equal(result.playedScore, null);
    assert.equal(result.bestScore, null);
  }
});

test('key-move sorting compares deep and static losses on a common scale', () => {
  const data = { size: 5, moves: [0, 24] };
  const deep = { index: 12, depth: 3, score: 130, played: { index: 0, score: 0 } };
  const mixed = complete(data, [deep]);
  assert.deepEqual(mixed.rows.map(row => row.grade), [null, null]);
  assert.deepEqual(mixed.rows.map(row => row.estimateGrade), [4, 4]);
  assert.equal(mixed.rows[0].gap, 130);
  assert.equal(mixed.rows[1].source, 'onePly');
  assert.ok(mixed.rows[1].gap > 95 * Math.tanh(130 / 440));
  assert.equal(mixed.highlight, 2);
  assert.equal(complete(data, [{ ...deep, score: 450 }]).highlight, 1);
});

test('large heuristic values alone never create a proof or a cross-depth comparison', () => {
  const data = { size: 5, moves: [0] };
  const result = complete(data, [{ index: 12, score: 999997, depth: 3, pv: [12, 0, 1],
    candidates: [{ index: 0, score: 1 }] }]);
  const row = result.rows[0];
  assert.equal(row.source, 'unrated');
  assert.equal(row.reason, 'unverified');
  assert.equal(row.proofType, null);
  assert.equal(row.before, 0);
  assert.equal(row.bestScore, null);
  assert.equal(row.lostWin, false);
});

test('proof-only outcomes outrank search scores without inventing exact distances', () => {
  const data = { size: 5, moves: [0] };
  const before = { index: 12, proven: 1, proofType: 'virtual', pv: [12], score: 20 };
  const after = { index: 6, proven: 2, proofType: 'dfpn', pv: [6], score: -3 };
  const loss = complete(data, [before, after]).rows[0];
  assert.equal(loss.source, 'proof');
  assert.equal(loss.reason, 'lostWin');
  assert.equal(loss.grade, 5);
  assert.equal(loss.best, 12);
  assert.equal(loss.before, 98);
  assert.equal(loss.after, -98);
  assert.equal(complete(data, [null, after]).rows[0].reason, 'unverified');
  assert.equal(complete(data, [null, after]).rows[0].grade, null);
  assert.equal(complete(data, [{ ...before, index: 0, pv: [0] }]).rows[0].reason, 'proven');
});

test('local execution completes once and a cancelled job calls no callbacks', async () => {
  const events = [];
  const record = () => events.push('unexpected');
  const stop = report.run(finished, record, record, record);
  stop();
  const done = await new Promise((resolve, reject) => {
    report.run(finished, () => {}, result => { events.push('done'); resolve(result); }, reject);
  });
  assert.deepEqual(done, complete(finished));
  assert.deepEqual(events, ['done']);
});

test('a local report that cannot be built signals the error without a partial result', async () => {
  const events = [];
  await new Promise(resolve => {
    report.run({ size: 5, moves: null }, () => events.push('progress'),
      () => { events.push('done'); resolve(); },
      error => { events.push(error instanceof Error ? 'failed' : 'invalid error'); resolve(); });
  });
  assert.deepEqual(events, ['failed']);
});

function fakeWorker(t) {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'Worker', old);
    else delete globalThis.Worker;
  });
  let worker;
  globalThis.Worker = class {
    constructor() { worker = this; }
    postMessage(data) { this.input = data; }
    terminate() { this.stopped = true; }
  };
  return () => worker;
}

test('worker progress stops on cancellation and delayed messages cannot publish a result', t => {
  const current = fakeWorker(t);
  const events = [];
  const stop = report.run(finished, n => events.push(n),
    () => events.push('done'), () => events.push('failed'));
  t.after(stop);
  const worker = current();
  assert.deepEqual(worker.input, finished);
  worker.onmessage({ data: { step: 4 } });
  stop();
  assert.equal(worker.stopped, true);
  worker.onmessage({ data: { step: 8 } });
  worker.onmessage({ data: { report: {} } });
  worker.onerror({});
  assert.deepEqual(events, [4]);
});

test('worker failure restarts locally once and ignores stale worker results', async t => {
  const current = fakeWorker(t);
  const results = [];
  const expected = complete(finished);
  await new Promise((resolve, reject) => {
    const stop = report.run(finished, () => {}, result => { results.push(result); resolve(); }, reject);
    t.after(stop);
    const worker = current();
    worker.onerror({});
    assert.equal(worker.stopped, true);
    worker.onmessageerror({});
    worker.onmessage({ data: { report: { stale: true } } });
  });
  assert.deepEqual(results, [expected]);
});
