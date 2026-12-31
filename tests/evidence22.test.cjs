'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const ai = require('../src/ai.js');
const archive = require('../src/archive.js');
const review = require('../src/review.js');
const report = require('../src/report.js');
const { validAnalysis } = require('../src/engine.js');
const { createEvidence, measurement, promote, certified } = require('../src/evidence.js');

function match(size, sequence, cursor) {
  const moves = sequence.split('.').map(c => rules.parseCoord(c, size));
  return { moves, cursor, options: { size, pieRule: false }, state: rules.replay(size, moves.slice(0, cursor), false) };
}
function estimate(...indices) {
  const candidates = indices.map((index, i) => ({ index, score: 2 - i, pv: [index] }));
  return { ...candidates[0], candidates, depth: 2, ms: 10, budgetMs: 350, nodes: 100 };
}
function snapshot(results, status = 'paused') {
  return { status, results, checks: [], checked: [], checkPlan: [], auto: false, budgetMs: 350 };
}
const game = m => ({ ...m.options, moves: m.moves });
const claim = (index, winner, side) => ({ index, proven: winner, score: winner === side ? 750000 : -750000,
  proofType: 'search', pv: [index] });

test('a lone child refutes the proposed move before any parent analysis, even with an index-only worker', () => {
  const m = match(7, 'G7.A2.F6.B2.G2.B7.A6.C7.A4.C5.E1.C6.D2.C3.B5.G6.B4.B3.C2.D6.D5.C1.F5', 22);
  const book = createEvidence(review.witness), parent = { ...m, moves: m.moves.slice(0, -1) };
  book.collect(m, 23, claim(27, 2, 2));
  assert.equal(book.known(parent, 22), undefined);
  for (const fresh of [undefined, { index: 33 }, estimate(33, 32)]) {
    assert.ok([27, 32].includes(book.move(parent, 33, undefined, fresh)));
  }
  const result = book.resolve(parent, 22, estimate(33, 27, 32));
  assert.equal(result.proven, undefined);
  assert.equal(book.move(parent, 33, result), 27);
  const losing = { ...m, moves: parent.moves.concat(26) };
  book.collect(losing, 23, claim(27, 2, 2));
  assert.equal(book.move(parent, 33, null, [33, 26, 32]), 32);
  book.collect({ ...m, moves: parent.moves.concat(27) }, 23, claim(32, 1, 2));
  assert.equal(book.move(parent, 32), 27);
});

test('C3 wins in one and E4 loses in six, independent of which position was solved first', () => {
  const m = match(5, 'C2.A4.D4.C5.D5.A1.C4.A2.B5.A3.C1.E2.B1.E5.E4', 14);
  const records = Array(16).fill(null);
  for (const k of [14, 15]) {
    const { cells, side } = rules.replay(5, m.moves.slice(0, k), false);
    records[k] = { ...ai.chooseMove(cells, 5, side, {
      analysis: true, played: m.moves[k], level: 'hard', timeMs: 2000
    }), ms: 1 };
    assert.equal(records[k].solved, true);
  }
  for (const order of [[14, 15], [15, 14]]) {
    const book = createEvidence(review.witness);
    for (const k of order) book.remember({ ...m, cursor: k }, records[k]);
    const r = book.known(m, 14), line = certified(r, 19);
    assert.deepEqual([r.index, r.proven, r.pv.length, line.proven, line.pv.length], [12, 1, 1, 2, 6]);
    assert.equal(line.proofType, 'exact');
    assert.equal(line.fromChild, true);
    assert.equal(r.played, line);
    assert.equal(measurement(r), records[14]);
    assert.equal(book.resolve(m, 14, r), r);
    assert.ok(validAnalysis(r, m.state.cells, 1, 19));
    const results = records.with(14, r);
    assert.ok(archive.validate(game(m), structuredClone({ ...snapshot(results), budgetMs: 2000 })));
    const job = report.build(game(m), results);
    while (job.advance()) {}
    const row = job.result().rows.at(-1);
    assert.deepEqual([row.reason, row.beforeDistance, row.afterDistance], ['lostWin', 1, 5]);
  }
});

test('an unchanged leader and a newly refuted played move keep the complete original search through reload', () => {
  const m = match(5, 'C2.B4.A5.D5.D4.C1.E2.A1.B1.D3.E3.C5.B3.B2', 13);
  const book = createEvidence(review.witness);
  const raw = estimate(15, 6), win = claim(15, 2, 2);
  Object.assign(raw, win, { proofs: [win], candidates: [win, raw.candidates[1]], played: raw.candidates[1] });
  const original = structuredClone(raw);
  book.collect(m, 14, claim(10, 1, 1));
  const amended = book.resolve(m, 13, raw);
  assert.deepEqual([amended.index, amended.played.score, amended.proofs.length], [15, -750000, 2]);
  assert.equal(measurement(amended), raw);
  const data = snapshot(Array(15).fill(null).with(13, amended));
  const restored = archive.validate(game(m), structuredClone(data));
  assert.deepEqual(measurement(restored.results[13]), original);
  assert.deepEqual(raw, original);
  const automatic = promote(raw, amended);
  assert.equal(measurement(automatic), raw);
  assert.equal(automatic.history.length, 0);
  const manual = promote(estimate(15), { ...amended, reusedPosition: true }, true);
  assert.equal(manual.history.at(-1).reusedPosition, true);
  assert.ok(archive.validate(game(m), snapshot(data.results.with(13, manual))));
});

test('retract only the contradicted child from cached and restored sibling choices', () => {
  const m = match(5, 'A1.B1.C1', 2), sibling = match(5, 'A1.B1.D1', 2);
  const book = createEvidence(review.witness), direct = claim(4, 2, 1);
  const raw = { ...estimate(2, 3), proofs: [direct] };
  book.collect(m, 3, claim(5, 2, 2));
  const cached = book.resolve(sibling, 2, raw);
  book.remember(sibling, cached);
  assert.equal(book.move(sibling, 2), 3);
  book.collect(m, 3, { conflict: true });
  for (const r of [book.known(sibling, 2), book.resolve(sibling, 2, structuredClone(cached))]) {
    assert.equal(r.index, 2);
    assert.equal(certified(r, 2), null);
    assert.equal(certified(r, 4).proven, 2);
    assert.equal(book.move(sibling, 2, r), 2);
  }
  assert.equal(book.move(sibling, 2, cached), 2);
  assert.equal(cached.index, 3);
});

test('withdrawing a derived win preserves independent choices and the original ranking', () => {
  const m = match(5, 'A1.B1.C1', 2), book = createEvidence(review.witness);
  const raw = { ...estimate(3, 2), proofs: [claim(4, 2, 1)] };
  book.collect(m, 3, claim(5, 1, 2));
  const decision = book.resolve(m, 2, raw);
  book.remember(m, decision);
  book.observe(m, [{}, {}, { winner: 1, side: 1, best: 2, pv: [2, 5], inferredFrom: 3 },
    { winner: 1, side: 2, best: 5, pv: [5] }]);
  assert.equal(book.move(m, 3), 2);
  book.collect(m, 3, { conflict: true });
  const restored = book.known(m, 2);
  assert.equal(restored.proven, undefined);
  assert.equal(book.move(m, 3, decision), 3);
  assert.equal(certified(restored, 4).proven, 2);
  assert.equal(measurement(restored), raw);
});

test('rebuild inherited witnesses only from independent evidence, including a parent without a root', () => {
  const m = match(5, 'A1.B1', 1), records = [estimate(0), estimate(1), estimate(2)];
  const inferred = (side, best, from) => ({ ...review.witness({ side, best, pv: [best], winner: 2 }), inferredFrom: from });
  records[1] = { ...inferred(2, 1, 2), raw: estimate(1) };
  const data = game(m), verify = () => archive.validate(data, snapshot(records, 'complete'));
  for (const child of [estimate(2), inferred(1, 2, 1)]) {
    records[2] = child;
    assert.equal(verify(), null);
    const job = report.build(data, records);
    while (job.advance()) {}
    assert.deepEqual(job.result().proofScores, [null, null, null]);
    assert.equal(job.result().coverage.rated, 0);
  }
  records[2] = { ...estimate(2), ...claim(2, 2, 1), candidates: [claim(2, 2, 1)] };
  assert.ok(verify());
  records[1] = inferred(2, 3, 2);
  assert.equal(verify(), null);
  records[1] = { ...estimate(3), played: { ...claim(1, 2, 2), pv: [1, 2] } };
  records[2] = inferred(1, 2, 1);
  assert.ok(verify());
  const points = review.timeline()(5, m.moves, 1, null, records);
  assert.equal(points[1].inferredFrom, undefined);
  assert.equal(points[2].inferredFrom, 1);
});

test('an unplanned pause only accepts null or an empty array, and a plan must name its own step', () => {
  const data = game(match(5, 'A1.B1', 2)), saved = snapshot([estimate(0), estimate(1), estimate(2)]);
  for (const checkPlan of [{}, { length: 0 }, false, '', undefined, [null]]) {
    assert.equal(archive.validate(data, { ...saved, checks: null, checkPlan }), null);
  }
  assert.ok(archive.validate(data, { ...saved, checks: null, checkPlan: null }));
  const plan = { step: 1, initialBest: 1, initialDepth: 2, initialScore: 2, initialBudgetMs: 350,
    reason: 'unstable', initialWinner: 0, childWinner: 0, previousWinner: 0 };
  saved.results[2].limited = true;
  const pending = { ...saved, auto: true, firstPass: saved.results.slice(), checks: [1], checkPlan: [plan] };
  assert.ok(archive.validate(data, pending));
  assert.equal(archive.validate(data, { ...pending, auto: false }), null);
  assert.equal(archive.validate(data, { ...pending, budgetMs: 2000 }), null);
  assert.equal(archive.validate(data, { ...pending, checks: [2] }), null);
  assert.equal(archive.validate(data, { ...pending, checked: [1] }), null);
});
