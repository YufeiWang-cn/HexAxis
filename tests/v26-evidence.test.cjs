'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const ai = require('../src/ai.js');
const engine = require('../src/engine.js');
const review = require('../src/review.js');
const archive = require('../src/archive.js');
const report = require('../src/report.js');
const { WIN } = require('../src/search.js');

function match(size, sequence, cursor) {
  const moves = sequence.split('.').map(c => rules.parseCoord(c, size));
  return { moves, cursor, options: { size, pieRule: false }, state: rules.replay(size, moves.slice(0, cursor), false) };
}
function search(m, timeMs = 2000, step = 0.1) {
  let t = 0;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => (t += step) });
  try {
    const { cells, side } = m.state;
    const r = ai.chooseMove(cells, m.options.size, side,
      { level: 'hard', timeMs, analysis: true, played: m.moves[m.cursor] });
    return { ...r, ms: Math.round(t) };
  } finally { delete performance.now; }
}
const valid = (m, r) => engine.validAnalysis(r, m.state.cells, m.state.side, m.moves[m.cursor]);
function snapshot(m, r) {
  return archive.validate({ ...m.options, moves: m.moves }, structuredClone({
    status: 'paused', budgetMs: 350, auto: false, checks: null, checked: [], checkPlan: null,
    results: Array(m.moves.length + 1).fill(null).with(m.cursor, r)
  }));
}
function row(m, r) {
  const job = report.build({ ...m.options, moves: m.moves }, Array(m.moves.length + 1).fill(null).with(m.cursor, r));
  while (job.advance()) {}
  return job.result().rows.at(-1);
}

function estimate(...indices) {
  const candidates = indices.map((index, i) => ({ index, score: 9 - i, pv: [index] }));
  return { ...candidates[0], candidates, depth: 2, ms: 1, nodes: 1, budgetMs: 350 };
}

function solved(side, proven, pv) {
  const line = { index: pv[0], pv, proven, proofType: 'exact',
    score: (side === proven ? 1 : -1) * (WIN - pv.length) };
  return { ...line, solved: true, depth: pv.length, candidates: [line], nodes: 1, ms: 1, budgetMs: 350 };
}

function child(m, i) {
  const moves = m.moves.slice(0, m.cursor).concat(i);
  return { ...m, moves, cursor: moves.length, state: rules.replay(m.options.size, moves, false) };
}

test('complete independent refutations prove the parent, but optimal defense needs every distance', () => {
  const m = match(5, 'B2.D1.D2.B3.E3.D3.A4.B4.D4.C4.E4.C5.A5.A1', 13);
  const children = [...m.state.cells.keys()].filter(i => !m.state.cells[i]).map(i => {
    const next = child(m, i), proof = search(next, 2000, .01);
    assert.ok(proof.solved && proof.proven === 1 && valid(next, proof));
    return { next, proof };
  });
  assert.equal(children.length, 12);
  const independent = search(m, 10000, .001);
  assert.deepEqual([independent.index, independent.pv.length, independent.proven], [10, 8, 1]);
  const raw = estimate(1, 2, 0), ledger = engine.createEvidence(review.witness);
  const [{ next, proof }, ...rest] = children;
  for (const c of rest) ledger.collect(c.next, 14, c.proof);
  assert.equal(ledger.known(m, 13), undefined);
  const partial = ledger.fork();
  const line = { index: proof.index, proven: proof.proven, score: 750000, proofType: 'search', pv: proof.pv };
  partial.collect(next, 14, { ...line, candidates: [line] });
  const loss = partial.known(m, 13);
  assert.deepEqual([loss.allReplies, loss.proven, loss.solved], [true, 1, false]);
  assert.ok(valid(m, loss) && snapshot(m, loss));
  assert.equal(row(m, loss).beforeDistance, null);
  assert.equal(ledger.known(m, 13), undefined);

  ledger.collect(next, 14, proof);
  const resolved = ledger.resolve(m, 13, raw);
  for (const r of [ledger.known(m, 13), resolved]) {
    assert.deepEqual([r.allReplies, r.solved, r.proven, r.index, r.pv.length], [true, true, 1, 10, 8]);
    assert.ok(valid(m, r) && snapshot(m, r));
    const entry = row(m, r);
    assert.deepEqual([entry.beforeWinner, entry.beforeDistance, entry.best], [1, 8, 10]);
    assert.equal(snapshot(m, { ...r, proofs: r.proofs.slice(1) }), null);
  }
  assert.equal(engine.measurement(resolved), raw);
  assert.equal(ledger.move(m, 1), 10);
  ledger.remember(m, resolved);
  ledger.observe(m, review.timeline(undefined, false)(5, m.moves, m.cursor, resolved));
  // Even withdrawing a short, off-PV line must retract the parent proof.
  const source = rest.find(c => c.proof.pv.length === 3);
  assert.notEqual(source.next.moves[13], 10);
  const copy = ledger.fork();
  copy.collect(source.next, 14, { conflict: true });
  assert.equal(copy.known(m, 13)?.proven, undefined);
  const reverted = copy.resolve(m, 13, structuredClone(resolved));
  assert.equal(reverted.proven, undefined);
  assert.equal(engine.measurement(reverted).index, raw.index);
  assert.equal(copy.move(m, 1, resolved), source.next.moves[13]);
  assert.equal(ledger.move(m, 1), 10);
});

test('shortest comparable win is independent of collection order and does not claim global optimality', () => {
  const m = match(5, 'A2.D4.A5.B2.A1.C1.C5.C3.C4.E5.C2.E2.D5.B5.E4', 15);
  for (const order of [[3, 11], [11, 3]]) {
    const ledger = engine.createEvidence(review.witness);
    for (const i of order) {
      const after = child(m, i), r = search(after);
      assert.deepEqual([r.solved, r.proven, r.pv.length], [true, 2, i === 3 ? 6 : 4]);
      ledger.collect(after, 16, r);
    }
    const result = ledger.known(m, 15);
    assert.deepEqual([result.index, result.pv.length, result.solved, result.proven], [11, 5, false, 2]);
    assert.ok(valid(m, result) && snapshot(m, result));
    assert.equal(ledger.move(m, 3), 11);
    assert.equal(ledger.resolve(m, 15, estimate(3)).index, 11);
    const clone = ledger.fork();
    clone.collect(child(m, 11), 16, { conflict: true });
    assert.equal(clone.move(m, 0), 3);
    assert.equal(ledger.move(m, 0), 11);
  }
});

test('an exact move must respect the opponent’s immediate win after the forced first step', () => {
  const m = match(5, 'C2.A4.D4.C5.D5.A1.C4.A2.B5.A3.C1.E2.B1.E5', 13);
  const good = solved(2, 1, [24, 12]).candidates[0];
  const slow = solved(2, 1, [24, 8, 12, 13]).candidates[0];
  const result = p => ({ ...estimate(8), played: p, proofs: [p] });
  assert.ok(valid(m, result(good)) && snapshot(m, result(good)));
  assert.equal(valid(m, result(slow)), false);
  assert.equal(snapshot(m, result(slow)), null);
  const entry = row(m, result(slow));
  assert.deepEqual([entry.conflictReason, entry.afterDistance, entry.grade], ['distance', null, null]);
  assert.ok(valid(m, result({ ...slow, proofType: 'search', score: -750000 })));
});

test('the child double threat makes a five-ply exact move impossible even without the child result', () => {
  const m = match(5, 'B1.C1.B2.D1.B3.E1.B4', 6);
  const bad = solved(1, 1, [16, 20, 7, 8, 21]);
  const line = bad.candidates[0];
  const estimateWithProof = { ...estimate(15), played: line };
  for (const r of [bad, estimateWithProof]) {
    assert.equal(valid(m, r), false);
    assert.equal(snapshot(m, r), null);
    assert.equal(row(m, r).conflictReason, 'distance');
  }
  assert.ok(valid(m, solved(1, 1, [16, 20, 21])));
});

test('same-move contradiction supersedes distance even through a late off-list refutation', () => {
  const m = match(5, 'B5.C3.E4.D5.B3.D4.E2.C1.E1.B2.B4.E3.E5.C2.A5.A2', 15);
  const a = solved(2, 2, [5, 13, 17]), b = solved(2, 2, [0, 1, 5, 13, 17]);
  const line = { index: 5, proven: 1, pv: [5], proofType: 'search', score: -750000 };
  const after = { index: 0, proven: 1, pv: [0], proofType: 'search', score: 750000, solved: false };
  const inherited = { ...line, pv: [5, 0], proofType: 'continuation', fromChild: true, childSource: after };
  const disputed = engine.prefer(a, b);
  assert.deepEqual(disputed.conflictMoves, [[0, 2], [5, 2]]);
  assert.ok(valid(m, disputed) && snapshot(m, disputed));
  assert.equal(valid(m, { ...disputed, conflictMoves: [[5, 1], [5, 2]] }), false);
  assert.equal(engine.prefer(disputed, { proofs: [{ ...line, index: 1, pv: [1] }] }).conflictReason, 'distance');

  for (const extra of [{ proofs: [line] }, { played: line }, { candidates: [...estimate(0).candidates, line] },
    { proofs: [inherited] }]) {
    const c = { ...estimate(0), ...extra };
    assert.ok(valid(m, c));
    for (const order of [[a, b, c], [a, c, b], [c, b, a], [c, a, b], [b, a, c], [b, c, a]]) {
      const ledger = engine.createEvidence(review.witness), update = review.timeline(undefined, false);
      for (const r of order) ledger.collect(m, 15, r);
      const points = order.map(r => update(5, m.moves, 15, r)).at(-1);
      const results = [order.reduce(engine.prefer), order.reduce((x, y) => engine.promote(x, y)),
        ledger.conflictAt(m, 15), points[15]];
      for (const result of results) {
        assert.equal(result.conflictReason, 'winner');
        assert.equal(result.agreedWinner, undefined);
      }
    }
  }
  const next = child(m, 5);
  for (const order of [[a, b, after], [b, a, after], [after, b, a], [b, after, a], [after, a, b], [a, after, b]]) {
    const ledger = engine.createEvidence(review.witness);
    for (const r of order) ledger.collect(r === after ? next : m, r === after ? 16 : 15, r);
    assert.equal(ledger.conflictAt(m, 15).conflictReason, 'winner');
  }
});

test('dropping a supplemental decision’s measurement cannot manufacture a direct played proof', () => {
  const m = match(7, 'A1.C1.G1.E1.A2.F2.B3.A3.C4.G5.G4.A6.F5.B6.E6.F6.A7.B7.E7.C7.F7.G2', 21);
  const first = estimate(31, 13), played = search(m).played;
  assert.equal(played.proven, 1);
  const result = engine.promote(first, { ...first, played, proofs: [played] });
  assert.equal(engine.measurement(result), first);
  assert.equal(row(m, result).directPlayed, false);
  assert.ok(valid(m, result) && snapshot(m, result));
  const detached = structuredClone(result);
  delete detached.raw;
  assert.equal(valid(m, detached), false);
  assert.equal(snapshot(m, detached), null);
  assert.equal(engine.measurement(detached), null);
  assert.equal(row(m, detached).directPlayed, false);
});

test('a clock interruption does not turn a winning line into a shortest-win grade before verification', () => {
  // A unique C3 win in the generated nine-vacancy corpus. Simulate a long
  // scheduling pause during the parent pass, then let its child finish.
  const m = match(5, 'B1.E1.D4.D2.B5.C4.E4.E2.E3.A2.E5.A4.A3.C5.B2.C1.C3', 16);
  const study = review.timeline(ai.evaluate, 500);
  const previous = Object.getOwnPropertyDescriptor(performance, 'now');
  let ms = 0;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => (ms += 1000) });
  try {
    assert.equal(study(5, m.moves.slice(0, 16))[16].distance, undefined);
  } finally {
    if (previous) Object.defineProperty(performance, 'now', previous);
    else delete performance.now;
  }
  const after = search(child(m, 12), 2000, .01);
  const points = study(5, m.moves, 17, after);
  const grade = () => report.grade(points, 5, m.moves, 16, false);
  assert.deepEqual([points[17].winner, points[17].distance, grade().grade, grade().reason], [1, 4, null, 'proven']);
  study(5, m.moves, 16, search(m, 2000, .01));
  assert.deepEqual([points[16].best, points[16].distance, grade().grade, grade().reason], [12, 5, 0, 'exact']);
});
