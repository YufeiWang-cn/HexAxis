'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const ai = require('../src/ai.js');
const engine = require('../src/engine.js');
const review = require('../src/review.js');
const report = require('../src/report.js');
const archive = require('../src/archive.js');
const { WIN } = require('../src/search.js');
const { solve } = require('./strength21-oracle.cjs');

const book = () => engine.createEvidence(review.witness);
const coords = s => s.split('.').map(x => rules.parseCoord(x, 5));
const at = (moves, cursor = moves.length) => ({
  options: { size: 5, pieRule: false }, moves, cursor, state: rules.replay(5, moves.slice(0, cursor), false)
});
const valid = (m, r) => engine.validAnalysis(r, m.state.cells, m.state.side, m.moves[m.cursor]);
const records = (m, r) => Array(m.moves.length + 1).fill(null).with(m.cursor, r);
function restored(m, r) {
  return archive.validate({ ...m.options, moves: m.moves }, structuredClone({
    status: 'paused', budgetMs: 350, auto: false, checks: null,
    checked: [], checkPlan: null, results: records(m, r)
  }))?.results[m.cursor];
}
function search(m, timeMs = 350, step = .01) {
  const descriptor = Object.getOwnPropertyDescriptor(performance, 'now');
  let t = 0;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => (t += step) });
  try {
    const { cells, side } = m.state;
    const r = ai.chooseMove(cells, 5, side, { level: 'hard', timeMs, analysis: true, played: m.moves[m.cursor] });
    return { ...r, ms: Math.round(t) };
  } finally {
    if (descriptor) Object.defineProperty(performance, 'now', descriptor);
    else delete performance.now;
  }
}

// Build the set once from independent searches. A5 wins because all twelve
// replies at k=13 lose. Blue could have avoided that position one ply earlier.
const sequence = coords('B2.D1.D2.B3.E3.D3.A4.B4.D4.C4.E4.C5.A5.A1');
const m = at(sequence, 13), prior = at(sequence, 12), sibling = at(sequence.slice(0, 12).concat(9), 12);
const ancestor = at(sequence.slice(0, 12), 11);
const children = [...m.state.cells.keys()].filter(i => !m.state.cells[i]).map(i => at(sequence.slice(0, 13).concat(i)));
const off = children.find(x => x.moves[13] === 1);
const base = book();
for (const c of children) base.collect(c, 14, search(c, 2000));
const loss = base.known(m, 13);
assert.ok(loss.solved && loss.allReplies && loss.proofs.length === 12);
base.observe(m, review.timeline(ai.evaluate, false)(5, m.moves, m.cursor, loss));
const shared = restored(sibling, base.known(sibling, 12));
assert.ok(shared.childSource.allReplies);

test('an imported exact child upgrades a shorter independent search in either order', () => {
  for (const c of children) {
    const quick = search(c, 350, 2);
    assert.ok(quick.proven === 1 && valid(c, quick));
    const set = [[m, 13, loss], [c, 14, quick]];
    for (const order of [set, set.slice().reverse()]) {
      const ledger = book();
      for (const item of order) ledger.collect(...item);
      const known = ledger.known(m, 13);
      assert.deepEqual([known.proven, known.solved, known.index, known.pv.length], [1, true, 10, 8]);
      assert.equal(ledger.move(m, 1), 10);
      assert.equal(ledger.known(c, 14).solved, true);
    }
  }
});

test('both collection and timeline observation materialize every off-branch reply', () => {
  for (const observe of [false, true]) {
    const ledger = book();
    if (observe) ledger.observe(sibling, review.timeline(ai.evaluate, false)(5, sibling.moves, 12, shared));
    else ledger.collect(sibling, 12, shared);
    assert.equal(ledger.known(sibling, 12).index, 20);
    assert.equal(ledger.known(m, 13).pv.length, 8);
    assert.equal(ledger.move(m, 0), 10);
    for (const c of children) assert.equal(ledger.known(c, 14).proven, 1);
  }
});

test('an opposite off-line result cannot coexist with an inherited win in either order', () => {
  const q = { index: 2, score: -750000, proven: 2, proofType: 'search', pv: [2] };
  const opposite = { ...q, candidates: [q], nodes: 1, depth: 1, budgetMs: 350, ms: 1 };
  assert.ok(valid(off, opposite) && restored(off, opposite));
  const set = [[sibling, 12, shared], [off, 14, opposite]];
  for (const order of [set, set.slice().reverse()]) {
    const ledger = book();
    for (const item of order) ledger.collect(...item);
    assert.equal(ledger.conflictAt(off, 14)?.conflictReason, 'winner');
    assert.equal(ledger.known(off, 14), undefined);
    assert.equal(ledger.known(m, 13)?.proven, undefined);
    assert.equal(ledger.known(sibling, 12)?.proven, undefined);
    assert.equal(ledger.move(sibling, 9, shared), 9);
  }
});

test('a complete inherited win refutes an earlier move, including after reload and revocation', () => {
  // Keep the original estimate free of independent winning tactics. Only
  // the imported collective result should be able to change this choice.
  const c5 = { index: 22, pv: [22], score: 2 };
  const raw = { ...c5, candidates: [c5], played: c5, nodes: 1, depth: 1, ms: 1, budgetMs: 350 };
  const ledger = base.fork();
  const supported = ledger.resolve(ancestor, 11, raw);
  assert.ok(valid(ancestor, supported));
  assert.equal(supported.played.proven, 1);
  assert.ok(supported.played.childSource.childSource.allReplies);
  const saved = restored(ancestor, supported);
  const loaded = book();
  loaded.collect(ancestor, 11, saved);
  for (const b of [ledger, loaded]) {
    assert.equal(b.move(ancestor, 22), 9);
    assert.equal(b.known(prior, 12).proven, 1);
    b.collect(off, 14, { conflict: true });
    assert.equal(b.known(prior, 12)?.proven, undefined);
    assert.equal(b.resolve(ancestor, 11, saved).played?.proven, undefined);
    assert.equal(b.move(ancestor, 22), 22);
  }
});

test('a withdrawn reply leaves the other eleven child positions reusable in both orders', () => {
  const set = [[m, 13, loss], [off, 14, { conflict: true }]];
  for (const order of [set, set.slice().reverse()]) {
    const ledger = book();
    for (const item of order) ledger.collect(...item);
    assert.equal(ledger.known(m, 13)?.proven, undefined);
    assert.equal(children.filter(c => ledger.known(c, 14)).length, 11);
    assert.equal(ledger.resolve(m, 13, search(m, 350, 350)).proofs.length, 11);
    assert.equal(ledger.move(m, 10), 1);
    ledger.collect(m, 13, restored(m, loss));
    assert.equal(ledger.known(off, 14), undefined);
  }
});

test('only reloading a complete source can replenish its capacity-evicted supports', () => {
  const forward = book(), reverse = book();
  forward.collect(m, 13, loss);
  for (const c of children.slice().reverse()) reverse.collect(c, 14, search(c, 2000));
  function orders(a) {
    return a.length ? a.flatMap(x => orders(a.filter(i => i !== x)).map(t => [x, ...t])) : [[]];
  }
  let n = 0;
  outer: for (const red of orders([0, 5, 10, 15])) for (const blue of orders([3, 9, 17, 24])) {
    const p = at(red.flatMap((v, i) => [v, blue[i]]));
    const proof = search(p, 350, 10);
    for (const ledger of [forward, reverse]) ledger.collect(p, 8, proof);
    if (++n === 329) break outer;
  }
  for (const ledger of [forward, reverse]) {
    assert.equal(children.filter(c => ledger.known(c, 14)).length, 11);
    assert.equal(ledger.conflictAt(ledger === forward ? children[0] : children.at(-1), 14), null);
    ledger.remember(m, loss);
    assert.equal(ledger.known(m, 13)?.proven, undefined);
    ledger.collect(m, 13, restored(m, loss));
    assert.equal(children.filter(c => ledger.known(c, 14)).length, 12);
    assert.deepEqual(ledger.known(m, 13).pv, loss.pv);
  }
});

test('a genuine child refutation cannot be promoted to a root loss', () => {
  const b = book();
  b.collect(prior, 12, search(prior, 2000, .001));
  const result = b.resolve(ancestor, 11, search(ancestor, 350, 350));
  const q = result.played;
  assert.ok(q.fromChild && q.proven === 1 && valid(ancestor, result));
  const { cells, side } = ancestor.state;
  const mask = color => cells.reduce((n, c, i) => c === color ? n | 1n << BigInt(i) : n, 0n);
  assert.deepEqual(solve({ free: mask(0), mine: mask(side), rival: mask(3 - side), side, size: 5 }),
    [1, 2, 4, 7, 9]);
  const bad = { ...q, candidates: [q], played: q, proofs: [q], shared: true, depth: 0, nodes: 0, budgetMs: 0, ms: 0 };
  assert.equal(valid(ancestor, bad), false);
  assert.equal(restored(ancestor, bad), undefined);
  const ledger = book();
  assert.equal(ledger.resolve(ancestor, 11, bad).conflictReason, 'winner');
  ledger.remember(ancestor, bad);
  assert.equal(ledger.known(ancestor, 11), undefined);
  assert.equal(ledger.conflictAt(ancestor, 11).conflictReason, 'winner');
});

function exact(side, winner, pv) {
  const p = { index: pv[0], score: (side === winner ? 1 : -1) * (WIN - pv.length), proven: winner, proofType: 'exact', pv };
  return { ...p, solved: true, played: p, candidates: [p], proofs: [p], depth: pv.length, ms: 1, nodes: 1, budgetMs: 350 };
}

test('a three-ply fork contradicts an alleged loss but a fixed first move may squander it', () => {
  const root = at(coords('C1.E2.E1.B4.B2.D4.C3.B5.D3.C5.A5.D5.A1'), 12);
  const bad = exact(1, 2, [0, 15, 14, 19]);
  const good = search(root, 350, .1);
  assert.deepEqual(good.pv, [15, 10, 11]);
  assert.ok(valid(root, good) && restored(root, good));
  assert.equal(valid(root, bad), false);
  assert.equal(restored(root, bad), undefined);
  assert.equal(book().resolve(root, 12, bad).conflictReason, 'winner');
  const job = report.build({ ...root.options, moves: root.moves }, records(root, bad));
  while (job.advance()) {}
  const row = job.result().rows.at(-1);
  assert.deepEqual([row.conflictReason, row.beforeWinner, row.grade], ['winner', null, null]);
  assert.ok(engine.validExact(bad.played, root.state.cells, 1));
});

test('same-winner three-ply bounds reject slower optima while preserving the winning player', () => {
  for (const [moves, side, pv] of [
    [coords('B5.C3.E4.D5.B3.D4.E2.C1.E1.B2.B4.E3.E5.C2.A5.A1'), 2, [0, 1, 5, 13, 17]],
    [[1, 2, 6, 3, 11, 4, 7], 1, [7, 8, 16, 20, 21]],
    [[1, 2, 6, 3, 11, 4, 7], 1, [7, 8, 12, 9, 16, 20, 21]]
  ]) {
    const p = at(moves, moves.length - 1), slow = exact(side, side, pv);
    assert.equal(valid(p, slow), false);
    assert.equal(restored(p, slow), undefined);
    const conflict = book().resolve(p, p.cursor, slow);
    assert.equal(conflict.conflictReason, 'distance');
    assert.equal(conflict.agreedWinner, side);
  }
});
