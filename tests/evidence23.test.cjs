'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const ai = require('../src/ai.js');
const engine = require('../src/engine.js');
const archive = require('../src/archive.js');
const review = require('../src/review.js');

const book = () => engine.createEvidence(review.witness);
function match(sequence, cursor, size = 5) {
  const moves = sequence.split('.').map(c => rules.parseCoord(c, size));
  return { moves, cursor, options: { size, pieRule: false }, state: rules.replay(size, moves.slice(0, cursor), false) };
}
function estimate(...indices) {
  const candidates = indices.map((index, i) => ({ index, score: 9 - i, pv: [index] }));
  return { ...candidates[0], candidates, depth: 2, ms: 1, nodes: 1, budgetMs: 350 };
}
function claim(index, proven, side) {
  return { index, proven, pv: [index], score: side === proven ? 750000 : -750000, proofType: 'search' };
}
function restore(m, parent, child = null) {
  const results = Array(m.moves.length + 1).fill(null);
  results[m.cursor] = parent;
  if (child) results[m.cursor + 1] = child;
  return archive.validate({ ...m.options, moves: m.moves }, structuredClone({
    results, status: 'paused', budgetMs: 350, auto: false, checks: null, checked: [], checkPlan: null
  }));
}
function search(m, k, analysis = true, timeMs = 5000) {
  const { cells, side } = rules.replay(5, m.moves.slice(0, k), false);
  return { ...ai.chooseMove(cells, 5, side, {
    analysis, timeMs, level: analysis ? 'hard' : 'normal', played: analysis ? m.moves[k] : undefined
  }), ms: 1 };
}

test('exhaustion replaces the entire ranking without changing the historical measurement or certifying the root', () => {
  const m = match('A1.C1.G1.E1.A2.F2.B3.A3.C4.G5.G4.A6.F5.B6.E6.F6.A7.B7.E7.C7.F7', 21, 7);
  const indices = [13, 26, 31, 20, 32], raw = estimate(...indices), original = structuredClone(raw);
  const ledger = book();
  for (const [j, index] of indices.entries()) {
    ledger.collect({ ...m, moves: m.moves.concat(index) }, 22, claim([8, 13, 19, 31, 13][j], 1, 1));
  }
  const result = ledger.resolve(m, 21, raw);
  assert.equal(result.fallback, true);
  assert.equal(result.adjusted, true);
  assert.equal(result.proven, undefined);
  assert.ok(!indices.includes(result.index));
  assert.equal(m.state.cells[result.index], 0);
  assert.equal(ledger.move(m, 13, result, raw), result.index);
  assert.equal(ledger.resolve(m, 21, result), result);
  assert.deepEqual(engine.measurement(restore(m, result).results[21]), original);
  assert.deepEqual(raw, original);
  ledger.collect({ ...m, moves: m.moves.concat(19) }, 22, claim(8, 2, 1));
  const winning = ledger.resolve(m, 21, raw);
  assert.deepEqual([winning.index, winning.proven, winning.solved], [19, 2, false]);
  assert.equal(ledger.resolve(m, 21, result).index, 19);
  assert.ok(restore(m, winning));
});

test('a fresh exact win or longest defense takes priority over an older outcome in either cache order', () => {
  const m = match('B5.C3.E4.D5.B3.D4.E2.C1.E1.B2.B4.E3.E5.C2.A5.A1', 15);
  const parent = search(m, 15, false), child = search(m, 16);
  assert.deepEqual([parent.solved, parent.index, parent.pv.length, child.pv.length], [true, 5, 3, 4]);
  const preceding = { ...m, moves: m.moves.slice(0, -1) };
  for (const withParent of [false, true]) {
    for (const order of [[15, 16], [16, 15]]) {
      const ledger = book();
      for (const k of order) {
        if (k === 15 && !withParent) continue;
        ledger.collect(m, k, k === 15 ? parent : child);
      }
      const points = review.timeline(undefined, false)(5, m.moves, 16, child);
      ledger.observe(m, points);
      for (const position of [m, preceding]) {
        assert.equal(ledger.move(position, parent.index, ledger.known(position, 15), parent), 5);
      }
    }
  }
  const loss = match('E4.D2.B2.B4.C3.B5.E5.D4.A2.B3.C5.E1.E2.A1.A3.B1', 16);
  const ledger = book(), defense = search(loss, 16);
  const other = defense.proofs.find(p => p.pv.length < defense.pv.length);
  assert.deepEqual([defense.solved, defense.pv.length, other.pv.length], [true, 6, 4]);
  ledger.collect(loss, 16, claim(other.index, defense.proven, loss.state.side));
  assert.equal(ledger.move(loss, defense.index, undefined, defense), defense.index);
  ledger.collect(loss, 16, defense);
  assert.equal(ledger.move(loss, other.index, undefined, estimate(other.index)), defense.index);
  const conflict = book();
  conflict.collect({ ...m, moves: preceding.moves.concat(5) }, 16, claim(1, 1, 1));
  conflict.move(m, parent.index, undefined, parent);
  assert.equal(conflict.conflictAt(m, 15).conflictReason, 'winner');
});

test('a winning sibling survives reload but cannot become independent by passing through the timeline', () => {
  const a = match('A1.B1.C1', 2), b = match('A1.B1.D1', 2);
  const ledger = book();
  ledger.collect(a, 3, claim(4, 1, 2));
  const result = ledger.resolve(b, 2, estimate(3, 2));
  assert.equal(result.inferredFrom, undefined);
  const reloaded = restore(b, result).results[2];
  ledger.remember(b, reloaded);
  const points = review.timeline()(5, b.moves, 2, reloaded);
  assert.deepEqual([points[2].fromChild, points[2].best], [true, 2]);
  ledger.observe(b, points);
  assert.equal(ledger.move(b, 3), 2);
  ledger.collect(a, 3, { conflict: true });
  assert.equal(ledger.known(b, 2).proven, undefined);
  assert.equal(ledger.move(b, 3, reloaded), 3);
  assert.equal(reloaded.proven, 1);
});

test('two levels of dependent refutations retract together without dropping independently measured choices', () => {
  const a = match('A1.B1.C1.D1', 4), b = match('A1.B1.E1', 2);
  const ledger = book(), raw = { ...estimate(2, 4), proofs: [claim(7, 2, 1)] };
  ledger.observe(a, review.timeline()(5, a.moves, 4, claim(4, 2, 1)));
  const adjusted = ledger.resolve(b, 2, raw);
  ledger.remember(b, adjusted);
  assert.equal(ledger.move(b, 2), 4);
  assert.ok(restore(b, adjusted));
  ledger.collect(a, 4, { conflict: true });
  assert.equal(ledger.known(a, 3), undefined);
  for (const result of [ledger.known(b, 2), ledger.resolve(b, 2, structuredClone(adjusted)), ledger.resolve(b, 2, raw)]) {
    assert.equal(result.index, 2);
    assert.equal(engine.certified(result, 2), null);
    assert.equal(engine.certified(result, 7).proven, 2);
  }
  assert.equal(ledger.move(b, 2, adjusted), 2);
  assert.equal(adjusted.index, 4);
});

test('candidate-only facts cannot be contradicted by later proofs, played choices or raw records', () => {
  const m = match('A1.B1.D1', 2), a = estimate(2, 3);
  a.candidates[1] = claim(3, 2, 1);
  const valid = r => engine.validAnalysis(r, m.state.cells, 1, 3);
  for (const extra of [{ proofs: [claim(3, 1, 1)] }, { played: claim(3, 1, 1) }]) {
    const b = { ...estimate(4), ...extra };
    assert.ok(valid(a) && valid(b));
    for (const [first, second] of [[a, b], [b, a]]) {
      for (const merged of [engine.prefer(first, second), engine.promote(first, second)]) {
        assert.equal(merged.conflictReason, 'winner');
        const points = review.timeline()(5, m.moves, 2, merged);
        assert.equal(points[2].winner, undefined);
        assert.equal(points[3].winner, undefined);
      }
    }
    const imported = { ...a, candidates: [a.candidates[0]], raw: a, ...extra };
    assert.equal(valid(imported), false);
    assert.equal(restore(m, imported), null);
  }
  const exact = { ...claim(3, 1, 1), proofType: 'exact' };
  assert.equal(engine.evidenceConflict({ candidates: [exact] },
    { proofs: [{ ...exact, pv: [3, 4, 5] }] }), 'distance');
  assert.equal(engine.evidenceConflict(estimate(2, 3), { proofs: [claim(3, 2, 1)] }), null);
});

test('a missing or altered child source cannot certify itself through a parent with a different winning move', () => {
  const m = match('C2.A4.D4.C5.D5.A1.C4.A2.B5.A3.C1.E2.B1.E5.E4', 14);
  const ledger = book(), parent = search(m, 14, true, 350), child = search(m, 15), weak = estimate(12);
  ledger.collect(m, 15, child);
  const amended = ledger.resolve(m, 14, parent);
  const reload = restore(m, amended, weak);
  assert.ok(reload);
  const timeline = records => review.timeline(undefined, false)(5, m.moves, 14, null, records);
  const after = timeline(reload.results)[15];
  assert.deepEqual([after.winner, after.distance, after.inferredFrom, after.supplemental], [2, 5, undefined, true]);
  for (const change of [line => delete line.childSource,
    line => Object.assign(line, { proven: 1, score: 750000, proofType: 'continuation', pv: [19, 12] }),
    line => { line.childSource.inferredFrom = 14; },
    line => { line.childSource.pv[1] = 19; }]) {
    const copy = structuredClone(reload.results);
    change(copy[14].played);
    assert.equal(restore(m, copy[14], weak), null);
    const points = timeline(copy);
    assert.equal(points[14].winner, 1);
    assert.equal(points[15].winner, undefined);
  }
});
