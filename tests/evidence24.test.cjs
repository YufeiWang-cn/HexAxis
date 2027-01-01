'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const archive = require('../src/archive.js');
const engine = require('../src/engine.js');
const report = require('../src/report.js');
const review = require('../src/review.js');
const rules = require('../src/rules.js');

const book = () => engine.createEvidence(review.witness);
function match(sequence, cursor) {
  const moves = sequence.split('.').map(c => rules.parseCoord(c, 5));
  return { moves, cursor, options: { size: 5, pieRule: false }, state: rules.replay(5, moves.slice(0, cursor), false) };
}
function estimate(...indices) {
  const candidates = indices.map((index, i) => ({ index, score: 9 - i, pv: [index] }));
  return { ...candidates[0], candidates, depth: 2, ms: 1, nodes: 1, budgetMs: 350 };
}
function restore(m, results, status = 'paused') {
  return archive.validate({ ...m.options, moves: m.moves }, structuredClone({
    results, status, budgetMs: 350, auto: false, checks: [], checked: [], checkPlan: []
  }));
}
function finish(m, results) {
  const job = report.build({ ...m.options, moves: m.moves }, results);
  while (job.advance()) {}
  return job.result();
}
function exact(m) {
  const { cells, side } = m.state;
  const result = ai.chooseMove(cells, 5, side, {
    analysis: true, played: m.moves[m.cursor], timeMs: 5000, level: 'hard'
  });
  assert.equal(result.solved, true);
  return { ...result, ms: 1 };
}

for (const [label, sequence, k, direction] of [
  // Both the five- and seven-ply lines must survive the local three-ply
  // bound before comparing the independent alternatives.
  ['shortest win', 'A2.D4.A5.B2.A1.C1.C5.C3.C4.E5.C2.E2.D5.B5.E4.D1', 15, 1],
  ['longest defense', 'E4.D2.B2.B4.C3.B5.E5.D4.A2.B3.C5.E1.E2.A1.A3.B1.C1', 16, -1]
]) {
  test('a solved root must be consistent with every exact choice for the ' + label, () => {
    const m = match(sequence, k), result = exact(m);
    const best = result.proofs.find(p => p.index === result.index);
    const played = result.proofs.find(p => p.index === m.moves[k]);
    assert.equal(best.proven, played.proven);
    assert.equal(played.pv.length - best.pv.length, 2 * direction);
    const valid = r => engine.validAnalysis(r, m.state.cells, m.state.side, m.moves[k]);
    const wrong = { ...result, ...played, depth: played.pv.length, candidates: [played], proofs: [played] };
    const bad = { ...wrong, proofs: result.proofs };
    const results = Array(k + 2).fill(null).with(k, bad);
    assert.ok(valid(result) && valid(wrong));
    assert.equal(valid(bad), false);
    assert.equal(restore(m, results), null);
    const points = review.timeline(undefined, false)(5, m.moves, k, null, results);
    assert.equal(points[k].conflictReason, 'distance');
    assert.equal(points[k].agreedWinner, best.proven);
    assert.equal(points[k].distance, undefined);
    const row = finish(m, results).rows.at(-1);
    assert.deepEqual([row.reason, row.grade, row.lossOfTempo], ['unverified', null, null]);
    for (const other of [{ played: best }, { candidates: [best] }, { proofs: [best] },
      { raw: { proofs: [best] } }]) {
      for (const [a, b] of [[wrong, other], [other, wrong]]) {
        assert.equal(engine.evidenceConflict(a, b), 'distance');
        const merged = engine.prefer(a, b);
        assert.equal(merged.conflictReason, 'distance');
        assert.equal(merged.agreedWinner, best.proven);
      }
    }
    // Equal-distance alternatives and non-optimal search examples are legal.
    assert.equal(engine.evidenceConflict(result), null);
    assert.equal(engine.evidenceConflict(wrong, { proofs: [{ ...best, proofType: 'search' }] }), null);
    const ledger = book();
    ledger.remember(m, bad);
    assert.equal(ledger.conflictAt(m, k).agreedWinner, best.proven);
    assert.equal(ledger.move(m, best.index), best.index);
  });
}

test('a solved child outside the shortlist challenges an alleged optimum in either arrival order', () => {
  const m = match('B5.C3.E4.D5.B3.D4.E2.C1.E1.B2.B4.E3.E5.C2.A5.A1', 15);
  const child = match('B5.C3.E4.D5.B3.D4.E2.C1.E1.B2.B4.E3.E5.C2.A5.A2', 16);
  const actual = exact(m), after = exact(child), slow = actual.proofs.find(p => p.index === 0);
  const wrong = { ...actual, ...slow, depth: 5, candidates: [slow], proofs: [slow] };
  for (const order of [[m, child], [child, m]]) {
    const ledger = book();
    for (const item of order) ledger.remember(item, item === m ? wrong : after);
    assert.equal(ledger.resolve(m, 15, wrong).conflictReason, 'distance');
    assert.equal(ledger.move(m, 5), 5);
    assert.equal(ledger.known(child, 16).solved, true);
  }
});

function nested() {
  const m = match('A1.B1.C1.D1', 2), ledger = book();
  const origin = { index: 4, proven: 2, proofType: 'search', pv: [4], score: -750000 };
  ledger.observe(m, review.timeline()(5, m.moves, 4, origin));
  const result = ledger.resolve(m, 2, estimate(2, 4));
  assert.deepEqual(result.played.pv, [2, 3, 4]);
  return { m, ledger, result, records: [estimate(0), estimate(1), result, estimate(3), estimate(4)] };
}

test('a missing, conflicting or contradictory nested source cannot restore a played verdict', () => {
  const { m, ledger, result, records } = nested();
  const study = review.timeline(undefined, false);
  const valid = restore(m, records, 'complete').results;
  const points = study(5, m.moves, 2, null, valid);
  assert.deepEqual([points[3].winner, points[3].inferredFrom, points[4].supplemental], [2, 4, true]);
  assert.equal(review.supportedLine(result.played, 2, m.moves, points), true);
  const opposite = { index: 4, score: 750000, proofType: 'search', pv: [4], proven: 1 };
  for (const change of [
    copy => { copy[4].conflict = true; },
    copy => { copy[4] = { ...estimate(4), ...opposite, candidates: [opposite] }; },
    copy => { delete copy[2].played.childSource.childSource; },
    copy => { copy[2].played.childSource.childSource.inferredFrom = 3; }
  ]) {
    const bad = structuredClone(records);
    change(bad);
    assert.equal(restore(m, bad, 'complete'), null);
    const revoked = study(5, m.moves, 2, null, bad);
    assert.equal(revoked[3].winner, undefined);
    assert.equal(review.supportedLine(bad[2].played, 2, m.moves, revoked), false);
    const summary = finish(m, bad);
    assert.equal(summary.proofScores[3], null);
    assert.notEqual(summary.rows[2].moveStatus, 'confirmed');
    assert.equal(summary.rows[2].afterWinner, null);
  }
  const corrupt = structuredClone(result);
  corrupt.played.childSource.childSource.proven = 1;
  assert.equal(book().resolve(m, 2, corrupt).index, 2);
  assert.equal(book().move(m, 2, corrupt), 2);
  ledger.collect(m, 4, { conflict: true });
  ledger.remember(m, result);
  assert.equal(ledger.resolve(m, 2, result).index, 2);
  assert.equal(ledger.move(m, 2, result), 2);
  assert.equal(ledger.known(m, 3), undefined);
});

test('a sibling source and a separate direct proof survive an unrelated descendant conflict', () => {
  const { m, records, result } = nested();
  const sibling = match('A1.B1.C1.A2', 2);
  const conflict = { ...estimate(4), conflict: true };
  const onFork = records.with(4, conflict);
  const restored = restore(sibling, onFork, 'complete');
  assert.ok(restored);
  const points = review.timeline()(5, sibling.moves, 2, null, restored.results);
  assert.deepEqual([points[3].winner, points[3].best, points[4].conflict], [2, 3, true]);
  assert.equal(review.supportedLine(result.played, 2, sibling.moves, points), true);
  const proof = { index: 6, pv: [6], proven: 2, score: 750000, proofType: 'search' };
  const direct = { ...estimate(6), ...proof, candidates: [proof] };
  const retained = review.timeline()(5, m.moves, 2, null, onFork.with(3, direct));
  assert.equal(retained[3].winner, 2);
  assert.equal(retained[3].best, 6);
  assert.equal(review.supportedLine(result.played, 2, m.moves, retained), false);
  assert.equal(review.supportedLine(direct, 3, m.moves, retained), true);
});

test('a complete refutation and its virtual witness survive copying, merging and archive verification', () => {
  const m = match('A1.A2.B1.B2.C1.C2.D1.D2.E1', 8);
  const proof = { index: 4, proven: 2, score: -750000, pv: [4, 9], proofType: 'search', reusedProof: true,
    virtualWitness: { pv: [4, 9], carrier: [9, 10, 11], pairs: [[10, 11]] } };
  const original = { ...estimate(12), played: proof, proofs: [proof] };
  const ledger = book();
  ledger.collect(m, 8, original);
  const merged = ledger.resolve(m, 8, estimate(12));
  const records = Array(10).fill(null).with(8, merged);
  const restored = restore(m, records).results[8];
  assert.deepEqual(engine.certified(restored, 4), proof);
  assert.notEqual(merged.played.virtualWitness.pairs, proof.virtualWitness.pairs);
  assert.equal(merged.raw.played, undefined);
  for (const alter of [w => { w.pv[0] = 12; }, w => { w.pv.push(9); }, w => { w.carrier = [9, 1]; },
    w => { w.pairs = [[11, 11]]; }, w => { w.pairs = [[10, 17]]; }, w => { w.pairs = {}; },
    w => { w.proven = 1; }]) {
    const bad = structuredClone(records);
    alter(bad[8].played.virtualWitness);
    assert.equal(engine.validAnalysis(bad[8], m.state.cells, m.state.side, 4), false);
    assert.equal(restore(m, bad), null);
  }
});
