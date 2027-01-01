'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const review = require('../src/review.js');
const report = require('../src/report.js');
const deep = require('../src/deep.js');
const { validate } = require('../src/archive.js');
const { html } = require('../src/export.js');
const { WIN } = require('../src/search.js');

function complete(game, analyses) {
  const job = report.build(game, analyses);
  while (job.advance()) {}
  return job.result();
}

function proof(side, proven, index, ...pv) {
  return { index, pv: [index, ...pv], proven, proofType: 'search', score: proven === side ? 750000 : -750000 };
}

function exact(side, proven, pv) {
  const line = { index: pv[0], pv, proven, proofType: 'exact',
    score: (side === proven ? 1 : -1) * (WIN - pv.length) };
  return { ...line, solved: true, depth: pv.length, candidates: [line], nodes: 1 };
}

test('retract a played proof and all its descendants, preserving independently proved children', () => {
  const moves = [0, 1, 2], parent = proof(2, 2, 1, 10), scan = { ...parent, played: parent };
  const study = review.timeline();
  const points = study(5, moves, 1, scan);
  assert.deepEqual(points.slice(1).map(p => [p.score, p.inferredFrom]), [[-98, undefined], [-98, 1], [-98, 2]]);
  study(5, moves, 1, { conflict: true });
  assert.equal(points[1].conflictReason, 'winner');
  for (const point of points.slice(1)) {
    assert.equal(point.score, point.staticScore);
    for (const key of ['winner', 'distance', 'best', 'pv', 'inferredFrom', 'lostWin']) {
      assert.equal(point[key], undefined);
    }
  }
  // With a separate scan at #2, the second edge remains justified.
  const child = proof(1, 2, 10, 11);
  const recomputed = study(5, moves, 2, child);
  assert.equal(recomputed[2].inferredFrom, undefined);
  assert.equal(recomputed[2].best, 10);
  assert.equal(recomputed[3].winner, 2);
  assert.equal(recomputed[3].inferredFrom, 2);
  const rows = complete({ size: 5, moves }, [null, scan]).rows;
  assert.deepEqual(rows.slice(1).map(r => [r.beforeFrom, r.afterFrom]), [[null, 1], [1, 2]]);
  const restored = study(5, moves, 2, null, [null, null, child]);
  assert.equal(restored[1].conflict, undefined);
  assert.equal(restored[1].inferredFrom, 2);
  assert.equal(restored[1].best, 1);
  // A fork cannot inherit a continuation from the withdrawn child.
  const fork = study(5, [0, 3], 1);
  assert.equal(fork[1].winner, undefined);
  assert.equal(fork[2].winner, undefined);
});

test('a late conflict retracts earlier curve points, frozen rows, keys and statistics together', () => {
  const game = { size: 7, moves: [0, 1, 2, 3] };
  const analyses = [null, null, proof(1, 2, 4), proof(2, 1, 5), proof(1, 1, 6)];
  const result = complete(game, analyses);
  assert.equal(result.rows[2].conflictReason, 'winner');
  assert.equal(result.rows[1].grade, null);
  assert.equal(result.rows[1].best, undefined);
  assert.equal(result.rows[0].afterWinner, null);
  assert.equal(result.rows[0].after, result.scores[1]);
  assert.equal(result.proofScores[1], null);
  assert.equal(result.proofScores[2], null);
  assert.equal(result.searchScores[2], null);
  assert.deepEqual(result.keys, []);
  assert.equal(result.coverage.rated, 0);
  assert.equal(result.players[1].lostWins + result.players[2].lostWins, 0);
});

test('imported dependent witnesses cannot justify each other after losing their source', () => {
  const game = { size: 7, moves: [0, 1, 2, 3] };
  const inherited = (side, best, from) => ({ inferredFrom: from, ...review.witness({
    side, winner: 2, best, pv: [best, 12]
  }) });
  const revoked = [null, { conflict: true }, inherited(1, 2, 1), inherited(2, 3, 2)];
  const circular = [null, null, inherited(1, 2, 3), inherited(2, 3, 2)];
  for (const records of [revoked, circular]) {
    const result = complete(game, records);
    assert.deepEqual(result.proofScores, [null, null, null, null, null]);
    assert.equal(result.coverage.rated, 0);
    for (const row of result.rows) assert.equal(row.afterWinner, null);
  }
});

// B3 creates a threat at B4. The two continuations disagree about the
// best defense while both pass the immediate and three-ply bounds.
const disputed = [1, 2, 6, 3, 0, 4, 11];
const slowRoot = () => exact(1, 1, [11, 16, 12, 5, 17, 21, 22]);
const fastChild = () => exact(2, 1, [8, 16, 20, 21]);

test('an exact root and an exact child disagreeing on the same move never cost accuracy', () => {
  const moves = disputed;
  const analyses = [];
  analyses[6] = slowRoot();
  analyses[6].played = analyses[6].candidates[0];
  analyses[7] = fastChild();
  const game = { moves, size: 5 }, result = complete(game, analyses), row = result.rows.at(-1);
  assert.equal(row.reason, 'unverified');
  assert.equal(row.conflict, true);
  assert.equal(row.conflictReason, 'distance');
  assert.equal(result.tail.conflictReason, 'distance');
  assert.equal(row.lossOfTempo, null);
  assert.equal(row.grade, null);
  assert.equal(row.estimateGrade, undefined);
  assert.equal(row.best, undefined);
  assert.deepEqual(row.proofs, []);
  assert.deepEqual(row.candidates, []);
  assert.deepEqual(result.tail.candidates, []);
  assert.deepEqual(row.playedPv, []);
  assert.equal(result.players[1].n, 0);
  assert.equal(result.players[1].points, 0);
  assert.deepEqual(result.proofScores.slice(-2), [null, null]);
  assert.deepEqual(result.searchScores.slice(-2), [null, null]);
  assert.doesNotMatch(html({ report: result, size: 5, lang: 'en', deep: true }), /Win delayed|Defense shortened/);
  const consistent = exact(1, 1, [11, 8, 16, 20, 21]);
  consistent.played = consistent.candidates[0];
  const corrected = complete(game, analyses.with(6, consistent)).rows.at(-1);
  assert.equal(corrected.lossOfTempo, 0);
  assert.equal(corrected.grade, 0);
  assert.equal(corrected.conflictReason, null);
});

test('winning sooner or defending longer than an alleged optimum is a distance contradiction', () => {
  for (const winner of [1, 2]) {
    const before = { side: 1, winner, distance: winner === 1 ? 5 : 6, best: 3 };
    for (const shift of [-2, 0, 2]) {
      const after = { winner, distance: before.distance - 1 + shift };
      for (const move of [3, 7]) {
        const conflict = move === 3 ? shift !== 0 : winner === 1 ? shift < 0 : shift > 0;
        assert.equal(review.edgeConflict(before, after, move), conflict ? 'distance' : null);
        const row = report.grade([before, after], 5, [move], 0, false);
        assert.equal(row.grade, conflict ? null : shift ? 1 : 0);
        assert.equal(row.reason, conflict ? 'unverified' : 'exact');
      }
    }
  }
});

test('an exact claim needs a declared winner and a replayable line, even in a merged result', () => {
  const game = { size: 5, moves: [1, 2, 6, 3, 11, 4, 16] };
  const good = exact(1, 1, [16, 20, 21]);
  const missing = { ...good, candidates: [], proven: undefined };
  const illegal = exact(1, 1, [16]);
  for (const result of [missing, illegal, { played: illegal }, { proofs: [illegal] }, { candidates: [illegal] }]) {
    const noProof = complete({ ...game, moves: game.moves.slice(0, 6) }, [...Array(6), result]);
    assert.equal(noProof.proofScores[6], null);
    assert.equal(noProof.searchScores[6], null);
    const row = complete(game, [...Array(6), result]).rows.at(-1);
    assert.deepEqual(row.proofs, []);
    assert.deepEqual(row.candidates, []);
    assert.equal(row.afterDistance, null);
    assert.equal(row.beforeDistance, null);
    assert.notEqual(row.source, 'exact');
  }
});

const tick = () => new Promise(resolve => setImmediate(resolve));

test('the frozen shortlist rechecks an incompatible exact distance before ordinary priorities', async () => {
  const game = { size: 5, moves: disputed, pieRule: false };
  const createEngine = () => ({ close() {}, async run(cells, size, side, o) {
    const k = cells.filter(Boolean).length, index = cells.lastIndexOf(0);
    const line = { index, score: 0, pv: [index] };
    const result = k === 6 ? slowRoot() : k === 7 ? fastChild() :
      { ...line, depth: 1, nodes: 1, candidates: [line] };
    return { ...result, ms: 1, budgetMs: o.timeMs };
  } });
  const job = deep.create(game, [1, 2, 3, 4], () => {}, { createEngine, lanes: 1 });
  job.start(350, true);
  await tick();
  const snapshot = job.snapshot();
  assert.equal(snapshot.status, 'complete');
  assert.deepEqual(snapshot.checked.slice(0, 2), [6, 7]);
  for (const k of [6, 7]) {
    assert.equal(snapshot.results[k].recheck.reason, 'conflict');
    assert.equal(snapshot.results[k].recheck.budgetMs, 1050);
  }
  assert.deepEqual(validate(game, structuredClone(snapshot)), snapshot);
  const row = complete(game, snapshot.results).rows.at(-1);
  assert.equal(row.conflictReason, 'distance');
  assert.equal(row.grade, null);
  assert.equal(row.lossOfTempo, null);
});

test('automatic checks prioritize incompatible proofs without flagging a real lost win', async () => {
  const game = { size: 5, moves: [0, 1], pieRule: false };
  const child = proof(1, 1, 2), win = proof(2, 2, 1), loss = proof(2, 1, 7);
  for (const [result, reply, conflict] of [
    [{ ...win, played: win }, child, true],
    [win, child, true],
    [{ ...win, limited: true }, child, true],
    [loss, proof(1, 2, 2), true],
    [{ ...proof(2, 2, 7), played: win }, child, true],
    [{ ...proof(2, 2, 7), proofs: [win] }, child, true],
    [{ ...proof(2, 2, 7), candidates: [win] }, child, true],
    [{ ...proof(2, 2, 7), candidates: [{ index: 1, proven: 2, score: 750000 }] }, child, true],
    [proof(2, 2, 7), child, false],
    [{ ...proof(2, 2, 7), played: proof(2, 1, 1) }, child, false],
    [loss, child, false]
  ]) {
    const createEngine = () => ({ close() {}, async run(cells, size, side, o) {
      const k = cells.filter(Boolean).length;
      const r = k === 1 ? result : k === 2 ? reply : { index: 0, score: 0, pv: [0] };
      return { depth: 1, nodes: 1, budgetMs: o.timeMs, candidates: [r], ...r };
    } });
    const job = deep.create(game, [], () => {}, { createEngine, lanes: 1 });
    job.start(350, true);
    await tick();
    const snapshot = job.snapshot();
    assert.equal(snapshot.status, 'complete');
    assert.deepEqual(snapshot.checks, conflict ? [1, 2] : []);
    assert.deepEqual(snapshot.checked, snapshot.checks);
    const resultReport = complete(game, snapshot.results);
    const row = resultReport.rows.at(-1);
    assert.equal(row.conflict, conflict);
    assert.equal(resultReport.tail.conflict, conflict);
    if (conflict) {
      assert.equal(row.conflictReason, 'winner');
      assert.equal(snapshot.checkPlan[0].reason, 'conflict');
      assert.equal(snapshot.checkPlan[1].reason, 'conflict');
      assert.equal(row.recheck.reason, 'conflict');
      assert.equal(resultReport.tail.recheck.reason, 'conflict');
      assert.equal(row.grade, null);
      assert.equal(row.lostWin, false);
    } else if (result.proven === 2) {
      assert.equal(row.reason, 'lostWin');
      assert.equal(row.grade, 5);
    }
  }
});

test('only independent opposing proof triggers a child recheck, preserving order and the four-item cap', async () => {
  for (const estimates of [true, false]) {
    const game = { size: 7, moves: estimates ? [0, 1] : [0, 1, 2, 3, 4, 5], pieRule: false };
    const createEngine = () => ({ close() {}, async run(cells, size, side, o) {
      const k = cells.filter(Boolean).length;
      const line = estimates && k === 1 ? { index: 1, pv: [1], score: 73 } : proof(side, side, k);
      return { ...line, depth: 2, nodes: 1, ms: 1, budgetMs: o.timeMs, candidates: [line] };
    } });
    const job = deep.create(game, [5, 3, 6, 2], () => {}, { createEngine, lanes: 2 });
    job.start(350, true);
    await tick();
    const snapshot = job.snapshot();
    assert.equal(snapshot.status, 'complete');
    assert.deepEqual(snapshot.checks, estimates ? [1] : [4, 2, 5, 1]);
    assert.deepEqual(snapshot.checked, snapshot.checks);
    assert.ok(snapshot.checkPlan.every(p => p.reason === 'conflict'));
    assert.deepEqual(validate(game, structuredClone(snapshot)), snapshot);
  }
});

// Every fixture has legal, distinct moves. Vary board, swap window, queue
// width, interruption point and evidence independently of search timing.
function fixture(seed) {
  const size = [5, 7, 9, 11, 13][seed % 5], pieRule = seed % 3 !== 0;
  const cells = Array.from({ length: size * size }, (_, i) => i);
  let state = 48271 + seed;
  const moves = Array.from({ length: 5 + (seed >> 2) % 2 }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return cells.splice(state % cells.length, 1)[0];
  });
  if (seed % 3 === 2) moves.splice(1, 0, 'swap');
  return { size, moves, pieRule };
}

test('240 inferred chains retract transitively and can be rebuilt from independent evidence', () => {
  for (let seed = 0; seed < 240; seed++) {
    const { moves, size } = fixture(seed), k = moves.length - 3;
    const side = 1 + (k - Number(moves[1] === 'swap')) % 2;
    const reply = moves[k + 2], parent = proof(side, side, moves[k], reply);
    const child = proof(3 - side, side, reply);
    const update = review.timeline();
    const points = update(size, moves, k, { ...parent, played: parent });
    assert.equal(points[k + 1].inferredFrom, k);
    assert.equal(points[k + 2].inferredFrom, k + 1);
    assert.equal(points[k + 2].winner, side);
    if (seed % 2) update(size, moves, k + 1, child);
    update(size, moves, k, { conflict: true });
    assert.equal(points[k].conflictReason, 'winner');
    assert.equal(points[k + 1].inferredFrom, undefined);
    assert.equal(points[k + 2].winner, seed % 2 ? side : undefined);
    if (!(seed % 2)) {
      assert.equal(points[k + 2].score, points[k + 2].staticScore);
      update(size, moves, k + 1, child);
    }
    assert.equal(points[k + 2].winner, side);
    assert.equal(points[k + 2].inferredFrom, k + 1);
  }
});

async function queues(game, seed) {
  const { moves, size, pieRule } = game, n = moves.length;
  const ms = seed % 2 ? 350 : 800, lanes = 1 + (seed >> 1) % 2;
  const priorities = [n, 3, 5], interrupt = (seed >> 4) % 3, mode = (seed >> 2) % 4;
  const seen = new Set();
  const createEngine = () => ({
    close() {},
    async run(cells, board, side, o) {
      const k = cells.filter(Boolean).length + Number(moves[1] === 'swap');
      const repeat = o.timeMs > ms;
      seen.add(k + '/' + repeat);
      const played = moves[k], other = cells.findIndex((v, i) => !v && i !== played);
      let line = { index: other, pv: [other], score: 12 + k };
      // A quarter of the queues contain incompatible proofs. Others
      // include real reversals, prior losses and wins on recheck.
      if (k === n) line = proof(side, side, other);
      else if (k === n - 1 && mode < 2) line = proof(side, side, mode ? other : played);
      else if (k === n - 1 && mode === 3) line = proof(side, 3 - side, other);
      else if (k === 2 && repeat) line = proof(side, side, played);
      return { ...line, candidates: [line], depth: repeat ? 4 : 2, ms: 8, nodes: 100 + k, budgetMs: o.timeMs };
    }
  });
  const create = (notify, resume) => deep.create(game, priorities, notify, { createEngine, lanes, resume });
  const uninterrupted = create(() => {});
  uninterrupted.start(ms, true);
  await tick();
  const baseline = uninterrupted.snapshot();
  assert.equal(baseline.status, 'complete');
  assert.equal(baseline.count, n - (pieRule ? 2 : 0));
  assert.ok(baseline.checks.length >= 2);
  assert.deepEqual(baseline.checked, baseline.checks);
  assert.deepEqual(validate(game, structuredClone(baseline)), baseline);
  assert.equal(seen.size, baseline.total + 1 + baseline.checks.length);
  seen.clear();
  const paused = create(s => {
    if (s.status !== 'running') return;
    if (interrupt === 0 ? s.count === 1 : interrupt === 1 ? s.checks?.length && !s.checked.length :
      s.checked.length === 1) paused.pause();
  });
  paused.start(ms, true);
  await tick();
  const snapshot = paused.snapshot();
  assert.equal(snapshot.status, 'paused');
  const resume = validate(game, structuredClone(snapshot));
  assert.deepEqual(resume, snapshot);
  paused.dispose();
  seen.clear();
  const reloaded = create(() => {}, resume);
  reloaded.start();
  await tick();
  for (const [k, r] of resume.results.entries()) if (r) assert.ok(!seen.has(k + '/false'));
  for (const k of resume.checked) assert.ok(!seen.has(k + '/true'));
  const actual = reloaded.snapshot();
  assert.deepEqual(actual, baseline);
  // A full rerun must start from a clean plan and produce the same report.
  reloaded.start(ms, true);
  assert.equal(reloaded.snapshot().count, 0);
  assert.equal(reloaded.snapshot().checks, null);
  await tick();
  const rerun = reloaded.snapshot();
  assert.deepEqual(rerun, baseline);
  const a = complete(game, baseline.results), b = complete(game, actual.results), c = complete(game, rerun.results);
  assert.deepEqual(a, b);
  assert.deepEqual(a, c);
  const render = report => html({ report, size, pieRule, deep: true, lang: seed % 2 ? 'zh-CN' : 'en' });
  assert.equal(render(a), render(b));
  assert.equal(render(a), render(c));
  if (mode === 0) {
    assert.equal(b.rows.at(-1).conflictReason, 'winner');
    assert.equal(b.rows.at(-1).grade, null);
    assert.equal(b.rows.at(-1).recheck.reason, 'conflict');
    assert.equal(b.tail.recheck.reason, 'conflict');
  } else if (mode === 1) {
    assert.equal(b.rows.at(-1).reason, 'lostWin');
    assert.equal(b.rows.at(-1).grade, 5);
  } else if (mode === 3) {
    assert.equal(b.rows.at(-1).conflict, false);
    assert.equal(b.rows.at(-1).lostWin, false);
  }
}

test('240 distinct queues retain decisions, recheck triggers and exports after reload and rerun', async () => {
  const games = Array.from({ length: 240 }, (_, seed) => fixture(seed));
  assert.equal(new Set(games.map(game => JSON.stringify(game))).size, 240);
  for (const [seed, game] of games.entries()) await queues(game, seed);
});
