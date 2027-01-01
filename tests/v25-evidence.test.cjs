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
    status: 'paused', budgetMs: engine.measurement(r)?.budgetMs || 350, auto: false, checks: null, checked: [], checkPlan: null,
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

test('the first registered F6 child reaches analysis, hints, saved evidence and withdrawal outside the five', () => {
  const parent = 'C1.A1.A2.E1.B2.G2.E2.B3.F2.E3.A3.F3.D3.A5.A7.C6.C7.D7';
  const m = match(7, parent, 18), child = match(7, parent + '.F6', 19);
  const proof = search(child, 800), raw = estimate(24, 30, 22, 21, 32);
  assert.equal(proof.proven, 1);
  const index = rules.parseCoord('F6', 7);
  for (const addEstimate of [true, false]) {
    const ledger = engine.createEvidence(review.witness);
    if (addEstimate) ledger.collect(m, 18, raw);
    ledger.collect(child, 19, proof);
    const resolved = ledger.resolve(m, 18, raw);
    for (const result of [ledger.known(m, 18), resolved]) {
      assert.deepEqual([result.index, result.proven, result.solved, result.fromChild], [index, 1, false, true]);
      assert.equal(engine.certified(result, index).childSource.index, proof.index);
      assert.ok(valid(m, result) && snapshot(m, result));
    }
    assert.equal(ledger.move(m, raw.index), index);
    assert.equal(engine.measurement(resolved), raw);
    ledger.collect(child, 19, { conflict: true });
    assert.equal(ledger.known(m, 18), undefined);
    assert.equal(ledger.resolve(m, 18, resolved).index, raw.index);
    assert.equal(ledger.move(m, raw.index, resolved), raw.index);
  }
});

test('a terminal G2 search variation cannot reverse its winner or continue after connection', () => {
  const m = match(7, 'A1.C1.G1.E1.A2.F2.B3.A3.C4.G5.G4.A6.F5.B6.E6.F6.A7.B7.E7.C7.F7.G2', 21);
  const r = search(m, 2000, 0.5);
  assert.equal(r.proven, 2);
  assert.equal(r.played.proven, 1);
  const pv = [13, 3, 24, 18, 17, 11, 25, 31, 30, 19, 10, 5, 26, 20];
  assert.equal(rules.replay(7, m.moves.slice(0, 21).concat(pv), false).winner, 1);
  assert.ok(valid(m, r) && snapshot(m, r));
  assert.equal(row(m, r).reason, 'lostWin');
  const spare = m.state.cells.findIndex((v, i) => !v && !pv.includes(i));
  for (const [proven, moves] of [[2, pv], [1, pv.concat(spare)]]) {
    const bad = structuredClone(r);
    for (const c of [bad.played, ...bad.proofs, ...bad.candidates]) {
      if (c.index === 13) Object.assign(c, { proven, pv: moves, proofType: 'search',
        score: proven === 2 ? 750000 : -750000 });
    }
    bad.candidates.sort((a, b) => b.score - a.score);
    assert.equal(valid(m, bad), false);
    assert.equal(snapshot(m, bad), null);
    const entry = row(m, bad);
    assert.deepEqual([entry.conflictReason, entry.grade, entry.proofs], ['winner', null, []]);
    const ledger = engine.createEvidence(review.witness);
    ledger.collect(m, 21, bad);
    assert.equal(ledger.conflictAt(m, 21).conflictReason, 'winner');
  }
  // An incomplete search line may represent a strategy without a terminal.
  assert.ok(engine.validProof({ ...r.played, pv: pv.slice(0, -1) }, m.state.cells, 2));
});

test('all response assignments must connect for either a direct key or a virtual refutation', () => {
  const { cells, played, size } = require('./midgame.cjs').wide[0];
  const moves = [];
  for (let j = 0; j < cells.filter(Boolean).length; j++) {
    moves.push(cells.findIndex((v, i) => v === 1 + j % 2 && !moves.includes(i)));
  }
  const m = { options: { size, pieRule: false }, moves: moves.concat(played), cursor: moves.length,
    state: rules.replay(size, moves, false) };
  const r = search(m, 350, 1);
  assert.equal(r.index, 26);
  assert.deepEqual(r.pairs, [[7, 8], [49, 58], [57, 70]]);
  assert.ok(valid(m, r) && snapshot(m, r));
  const broken = [[7, 49], [8, 58], [57, 70]];
  const wrong = { ...r, pairs: broken };
  assert.equal(valid(m, wrong), false);
  assert.equal(valid(m, { ...r, raw: wrong }), false);
  assert.equal(snapshot(m, wrong), null);
  const ledger = engine.createEvidence(review.witness);
  const partial = { ...r, pv: [26], pairs: [], carrier: [] };
  ledger.collect(m, m.cursor, partial);
  ledger.collect(m, m.cursor, r);
  const points = review.timeline(undefined, false)(size, m.moves, m.cursor, r);
  for (const saved of [ledger.known(m, m.cursor), review.witness(points[m.cursor])]) {
    assert.deepEqual(saved.pairs, r.pairs);
    assert.notEqual(saved.pairs, r.pairs);
    assert.ok(valid(m, saved));
  }
  const first = moves.at(-1), before = rules.replay(9, moves.slice(0, -1), false);
  const proof = { index: first, proven: 1, proofType: 'search', score: -750000, pv: [first],
    virtualWitness: { pv: [first, ...r.pv], pairs: r.pairs, carrier: r.carrier } };
  assert.ok(engine.validProof(proof, before.cells, 2));
  assert.equal(engine.validProof({ ...proof, virtualWitness: { ...proof.virtualWitness, pairs: broken } },
    before.cells, 2), false);
  for (const pairs of [broken, [[7, 8], [8, 49]], [[26, 7]], Array(5).fill([7, 8])]) {
    assert.equal(engine.validProof({ ...proof, pv: [first, 26], carrier: r.carrier, pairs }, before.cells, 2), false);
  }
  assert.deepEqual(m.state.cells, cells);
});

test('a legal D2 line remains a move proof, but cannot displace the immediate C3 win', () => {
  const m = match(5, 'C2.A4.D4.C5.D5.A1.C4.A2.B5.A3.C1.E2.B1.E5.D2', 14);
  const bad = solved(1, 1, [8, 12, 13]);
  const good = { ...solved(1, 1, [12]), played: bad.candidates[0] };
  assert.ok(valid(m, good) && snapshot(m, good));
  assert.equal(valid(m, bad), false);
  assert.equal(snapshot(m, bad), null);
  const entry = row(m, bad);
  assert.deepEqual([entry.conflictReason, entry.grade, entry.lossOfTempo], ['distance', null, null]);
  const ledger = engine.createEvidence(review.witness);
  assert.equal(ledger.move(m, 12, bad), 12);
  ledger.remember(m, bad);
  assert.equal(ledger.conflictAt(m, 14).conflictReason, 'distance');
  assert.equal(ledger.move(m, 12), 12);
  const reversed = solved(1, 2, [12]);
  const isolated = engine.createEvidence(review.witness);
  isolated.collect(m, 14, reversed);
  assert.equal(isolated.conflictAt(m, 14).conflictReason, 'winner');
  assert.equal(isolated.known(m, 14), undefined);
});

test('two opposing threats force a loss in two unless the mover can connect immediately', () => {
  const m = match(5, 'B1.C1.B2.D1.B3.E1.B4', 7);
  assert.ok(valid(m, solved(2, 1, [20, 21])));
  const wrong = solved(2, 1, [20, 7, 8, 21]);
  assert.equal(valid(m, wrong), false);
  assert.equal(snapshot(m, wrong), null);
  assert.equal(engine.createEvidence(review.witness).resolve(m, 7, wrong).conflictReason, 'distance');
});

test('winner disagreement supersedes a distance quarantine in all six arrival orders', () => {
  const m = match(5, 'A2.D4.A5.B2.A1.C1.C5.C3.C4.E5.C2.E2.D5.B5.E4.D1', 15);
  const a = solved(2, 2, [11, 1, 8, 10, 15]), b = solved(2, 2, [3, 4, 8, 10, 15, 11, 16]);
  const line = { index: 11, score: -750000, proven: 1, pv: [11], proofType: 'search' };
  const c = { ...estimate(11), ...line, candidates: [line] };
  for (const item of [a, b, c]) assert.ok(valid(m, item));
  const distance = engine.prefer(a, b);
  assert.equal(distance.agreedWinner, 2);
  assert.equal(engine.prefer(distance, a), distance);
  assert.equal(engine.evidenceConflict(distance, c), 'winner');
  for (const channel of ['resolve', 'move', 'observe']) {
    const ledger = engine.createEvidence(review.witness);
    ledger.collect(m, 15, distance);
    if (channel === 'move') ledger.move(m, 3, undefined, c);
    if (channel === 'resolve') ledger.resolve(m, 15, c);
    if (channel === 'observe') ledger.observe(m, review.timeline(undefined, false)(5, m.moves, 15, c));
    assert.deepEqual(ledger.conflictAt(m, 15), { conflict: true, conflictReason: 'winner' });
  }
  for (const order of [[a, b, c], [b, a, c], [b, c, a], [c, b, a], [a, c, b], [c, a, b]]) {
    const ledger = engine.createEvidence(review.witness), update = review.timeline(undefined, false);
    for (const item of order) ledger.collect(m, 15, item);
    const points = order.map(item => update(5, m.moves, 15, item)).at(-1);
    const merged = order.reduce(engine.prefer);
    const records = [merged, order.reduce((x, y) => engine.promote(x, y)), ledger.conflictAt(m, 15),
      ledger.resolve(m, 15, a), points[15], row(m, merged)];
    for (const record of records) {
      assert.equal(record.conflictReason, 'winner');
      assert.equal(record.agreedWinner ?? null, null);
    }
    assert.equal(ledger.move(m, 3), 3);
    assert.equal(ledger.known(m, 15), undefined);
  }
});
