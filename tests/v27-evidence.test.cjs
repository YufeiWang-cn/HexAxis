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

function at(size, moves, cursor = moves.length) {
  return { options: { size, pieRule: false }, moves, cursor, state: rules.replay(size, moves.slice(0, cursor), false) };
}
function match(size, sequence) {
  const moves = sequence.split('.').map(c => rules.parseCoord(c, size));
  return at(size, moves, moves.length - 1);
}
function search(m, timeMs = 2000, step = .01) {
  const saved = Object.getOwnPropertyDescriptor(performance, 'now');
  let t = 0;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => (t += step) });
  try {
    const r = ai.chooseMove(m.state.cells, m.options.size, m.state.side, {
      level: 'hard', timeMs, analysis: true, played: m.moves[m.cursor]
    });
    return { ...r, ms: Math.round(t) };
  } finally {
    if (saved) Object.defineProperty(performance, 'now', saved);
    else delete performance.now;
  }
}
const valid = (m, r) => engine.validAnalysis(r, m.state.cells, m.state.side, m.moves[m.cursor]);
const records = (m, r) => Array(m.moves.length + 1).fill(null).with(m.cursor, r);
const restore = (m, r) => archive.validate({ ...m.options, moves: m.moves }, structuredClone({
  status: 'paused', budgetMs: engine.measurement(r)?.budgetMs || 350, auto: false, checks: null,
  checked: [], checkPlan: null, results: records(m, r)
}));
function refutations(m, step) {
  const ledger = engine.createEvidence(review.witness), children = [];
  for (const [index, cell] of m.state.cells.entries()) {
    if (cell) continue;
    const child = at(m.options.size, [...m.moves.slice(0, m.cursor), index]);
    const proof = search(child, 2000, step);
    assert.ok(valid(child, proof) && proof.proven === 1);
    ledger.collect(child, child.cursor, proof);
    children.push(child);
  }
  return { ledger, children };
}

test('a longer same-winner variation cannot displace any of the 28 independent refutations', () => {
  const m = match(7, 'B1.A1.D2.A2.F2.A3.G3.B4.A4.D4.A5.F4.B5.D5.G5.E5.C6.F5.D6.F7.G6.D1');
  const { ledger, children } = refutations(m, .1);
  const loss = ledger.known(m, 21), raw = search(m, 800, .1);
  assert.ok(valid(m, loss) && loss.allReplies && valid(m, raw));
  const longer = raw.proofs.filter(p => p.pv.length > loss.proofs.find(q => q.index === p.index).pv.length);
  assert.ok(longer.length);
  const merged = engine.prefer(loss, raw);
  ledger.remember(m, raw);
  const replay = engine.createEvidence(review.witness);
  replay.remember(m, raw);
  replay.collect(m, 21, loss);
  for (const r of [merged, engine.prefer(raw, loss), engine.prefer(merged, raw),
    engine.promote(raw, loss), ledger.resolve(m, 21, raw), ledger.known(m, 21), replay.known(m, 21)]) {
    assert.deepEqual([r.proven, r.allReplies, !!r.conflict], [1, true, false]);
    assert.equal(r.proofs.filter(p => p.fromChild).length, 28);
    assert.ok(valid(m, r) && restore(m, r));
    assert.equal(engine.measurement(r), raw);
    for (const p of longer) assert.deepEqual(engine.certified(r, p.index).pv, p.pv);
  }
  const job = report.build({ ...m.options, moves: m.moves }, records(m, merged));
  while (job.advance()) {}
  const row = job.result().rows.at(-1);
  assert.equal(row.conflict, false);
  for (const p of longer) assert.deepEqual(row.proofs.find(q => q.index === p.index)?.pv, p.pv);
  assert.equal(ledger.conflictAt(m, 21), null);
  for (const child of children) {
    const copy = ledger.fork();
    copy.collect(child, 22, { conflict: true });
    assert.equal(copy.known(m, 21)?.proven, undefined);
  }
});

test('withdrawing any reply retracts the inferred grandparent win without erasing independent evidence', () => {
  const m = match(5, 'B2.D1.D2.B3.E3.D3.A4.B4.D4.C4.E4.C5.A5.A1');
  const { ledger, children } = refutations(m, .01);
  const prior = at(5, m.moves, 12), loss = ledger.known(m, 13);
  const points = review.timeline(ai.evaluate, false)(5, m.moves, 13, loss);
  ledger.observe(m, points);
  const inherited = ledger.known(prior, 12);
  const sibling = at(5, m.moves.slice(0, 12).concat(9), 12);
  const shared = ledger.known(sibling, 12);
  assert.deepEqual([shared.index, shared.inferredFrom], [20, undefined]);
  assert.deepEqual([loss.allReplies, inherited.index, inherited.inferredFrom], [true, 20, 13]);
  assert.equal(ledger.move(prior, 9), 20);
  assert.equal(children.length, 12);
  for (const child of children) {
    const copy = ledger.fork();
    copy.collect(child, 14, { conflict: true });
    assert.equal(copy.known(m, 13)?.proven, undefined);
    assert.equal(copy.known(prior, 12)?.proven, undefined);
    assert.equal(copy.move(prior, 9, inherited), 9);
    assert.equal(copy.move(sibling, 9, shared), 9);
    copy.observe(m, points);
    assert.equal(copy.move(prior, 9), 9);
    assert.equal(ledger.move(prior, 9), 20);
  }
  const independent = search(prior, 2000, .001);
  assert.equal(independent.proven, 1);
  ledger.collect(prior, 12, independent);
  ledger.collect(children[0], 14, { conflict: true });
  assert.equal(ledger.known(prior, 12).proven, 1);
  assert.equal(ledger.known(prior, 12).inferredFrom, undefined);
});

test('a legal exact line cannot pass up a win on ply five and claim a seven-ply optimum', () => {
  const m = match(5, 'A2.D4.A5.B2.A1.C1.C5.C3.C4.E5.C2.E2.D5.B5.E4.D1');
  const good = search(m, 350, .01);
  assert.ok(valid(m, good) && restore(m, good));
  assert.deepEqual([good.index, good.pv.length, good.played.pv.length], [11, 5, 7]);
  const pv = [11, 1, 8, 10, 3, 4, 15];
  const line = { index: pv[0], pv, score: WIN - pv.length, proven: 2, proofType: 'exact' };
  const bad = { ...line, depth: pv.length, solved: true, candidates: [line], played: good.played,
    proofs: [line, good.played], nodes: 1, ms: 1, budgetMs: 350 };
  assert.equal(valid(m, bad), false);
  assert.equal(restore(m, bad), null);
  const job = report.build({ ...m.options, moves: m.moves }, records(m, bad));
  while (job.advance()) {}
  const row = job.result().rows.at(-1);
  assert.deepEqual([row.conflictReason, row.grade, row.lossOfTempo], ['distance', null, null]);
});
