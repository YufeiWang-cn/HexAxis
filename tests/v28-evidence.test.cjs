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

function at(moves, cursor = moves.length) {
  return { options: { size: 5, pieRule: false }, moves, cursor, state: rules.replay(5, moves.slice(0, cursor), false) };
}
function beforeLast(sequence) {
  const moves = sequence.split('.').map(c => rules.parseCoord(c, 5));
  return at(moves, moves.length - 1);
}
function search(m, timeMs = 350, step = .01) {
  const saved = Object.getOwnPropertyDescriptor(performance, 'now');
  let t = 0;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => (t += step) });
  try {
    const { cells, side } = m.state;
    const r = ai.chooseMove(cells, 5, side, { level: 'hard', timeMs, analysis: true, played: m.moves[m.cursor] });
    return { ...r, ms: Math.round(t) };
  } finally {
    if (saved) Object.defineProperty(performance, 'now', saved);
    else delete performance.now;
  }
}
const book = () => engine.createEvidence(review.witness);
const points = (m, r) => review.timeline(ai.evaluate, false)(5, m.moves, m.cursor, r);
const valid = (m, r) => engine.validAnalysis(r, m.state.cells, m.state.side, m.moves[m.cursor]);
const records = (m, r) => Array(m.moves.length + 1).fill(null).with(m.cursor, r);
const restore = (m, r) => archive.validate({ ...m.options, moves: m.moves }, structuredClone({
  status: 'paused', budgetMs: 350, auto: false, checks: null,
  checked: [], checkPlan: null, results: records(m, r)
}));

function collective() {
  const m = beforeLast('B2.D1.D2.B3.E3.D3.A4.B4.D4.C4.E4.C5.A5.A1');
  const sibling = at(m.moves.slice(0, 12).concat(9), 12), prior = at(m.moves, 12);
  const ledger = book(), children = [];
  for (const [i, cell] of m.state.cells.entries()) {
    if (cell) continue;
    const child = at(m.moves.slice(0, 13).concat(i)), proof = search(child, 2000);
    assert.ok(proof.solved && proof.proven === 1 && valid(child, proof));
    ledger.collect(child, 14, proof);
    children.push(child);
  }
  const loss = ledger.known(m, 13);
  assert.ok(loss.allReplies && loss.solved && loss.proofs.length === 12);
  return { m, prior, sibling, children, ledger, loss };
}

test('replaying a merged loss retains the independent root after withdrawing a reply', () => {
  const { m, children, loss } = collective();
  const raw = search(m, 350, .003), merged = engine.prefer(loss, raw);
  assert.ok(raw.proven === 1 && merged.raw === raw && merged.allReplies);
  assert.ok(valid(m, merged) && restore(m, merged));
  const b1 = children.find(c => c.moves[13] === 1);
  const c1 = children.find(c => c.moves[13] === 2);
  for (const order of [[merged], [merged, merged], [loss, raw], [raw, loss], [engine.prefer(raw, loss)]]) {
    const ledger = book();
    for (const r of order) ledger.collect(m, 13, structuredClone(r));
    assert.equal(ledger.known(m, 13).proven, 1);
    ledger.collect(b1, 14, { conflict: true });
    // The raw search supplies its own exact B1. Losing the borrowed B1
    // still permits full coverage. C1 has only a selective fallback.
    const complete = ledger.known(m, 13);
    assert.ok(complete.allReplies && complete.solved && complete.proven === 1);
    assert.ok(!complete.proofs.find(p => p.index === 1).fromChild);
    ledger.collect(c1, 14, { conflict: true });
    const kept = ledger.known(m, 13);
    assert.equal(kept.proven, raw.proven);
    assert.equal(kept.proofType, raw.proofType);
    assert.equal(kept.allReplies, undefined);
    assert.equal(ledger.conflictAt(m, 13), null);
  }
});

test('a collective win carries every response across a fork and never restores from the PV alone', () => {
  const { m, prior, sibling, children, ledger, loss } = collective();
  ledger.observe(m, points(m, loss));
  for (const branch of [prior, sibling]) {
    const shared = ledger.known(branch, 12), raw = search(branch, 350, 350);
    assert.equal(shared.inferredFrom, branch === sibling ? undefined : 13);
    assert.ok(!raw.proven && shared.fromChild && shared.childSource.allReplies);
    for (const result of [shared, engine.promote(raw, shared)]) {
      const restored = restore(branch, result).results[12];
      assert.deepEqual(restored.childSource.proofs.map(p => p.index), loss.proofs.map(p => p.index));
      for (const change of [
        c => c.proofs.splice(1, 1),
        c => { delete c.allReplies; },
        c => { delete c.proofs; },
        c => { c.proofs[1] = c.proofs[0]; }
      ]) {
        const bad = structuredClone(restored);
        change(bad.childSource);
        assert.equal(valid(branch, bad), false);
        assert.equal(restore(branch, bad), null);
      }
      const observed = points(branch, restored);
      for (const observe of [true, false]) {
        const replay = book();
        if (observe) replay.observe(branch, observed);
        else replay.collect(branch, 12, restored);
        assert.equal(replay.move(branch, 9), 20);
        assert.equal(replay.known(sibling, 12).inferredFrom, undefined);
        assert.equal(replay.known(prior, 12).inferredFrom, 13);
        for (const child of children) {
          const copy = replay.fork();
          copy.collect(child, 14, { conflict: true });
          assert.equal(copy.known(branch, 12)?.proven, undefined);
          assert.equal(copy.move(branch, 9, restored), 9);
          copy.observe(branch, observed);
          assert.equal(copy.move(branch, 9), 9);
        }
      }
    }
  }
});

test('capacity eviction retracts a borrowed win and permits an independent replacement', () => {
  const { m, prior, sibling, ledger, loss } = collective();
  ledger.observe(m, points(m, loss));
  const borrowed = ledger.known(sibling, 12);
  function permutations(a) {
    return a.length ? a.flatMap(x => permutations(a.filter(i => i !== x)).map(t => [x, ...t])) : [[]];
  }
  let n = 0;
  outer: for (const red of permutations([0, 5, 10, 15])) for (const blue of permutations([3, 9, 17, 24])) {
    const board = at(red.flatMap((v, i) => [v, blue[i]]));
    const win = search(board, 350, 10);
    assert.equal(win.proven, 1);
    ledger.collect(board, 8, win);
    if (++n === 327) {
      assert.equal(ledger.known(m, 13).proven, 1);
      assert.equal(ledger.move(prior, 9), 20);
    }
    if (n === 328) break outer;
  }
  assert.equal(ledger.known(m, 13)?.proven, undefined);
  for (const branch of [prior, sibling]) {
    assert.equal(ledger.known(branch, 12)?.proven, undefined);
    assert.equal(ledger.move(branch, 9, borrowed), 9);
    assert.equal(ledger.conflictAt(branch, 12), null);
  }
  const independent = search(prior, 2000, .001);
  ledger.collect(prior, 12, independent);
  assert.equal(ledger.known(prior, 12).proven, 1);
  assert.equal(ledger.known(prior, 12).inferredFrom, undefined);
});

function exact(side, pv) {
  const choice = { index: pv[0], pv, score: (side === 1 ? 1 : -1) * (WIN - pv.length), proven: 1, proofType: 'exact' };
  return { ...choice, depth: pv.length, solved: true, candidates: [choice], played: choice,
    proofs: [choice], nodes: 1, ms: 1, budgetMs: 350 };
}

test('a blockable two-ply loss cannot determine the winner, but can describe a fixed blunder', () => {
  const m = beforeLast('A2.D4.A5.B2.A1.C1.C5.C3.C4.E5.C2.E2.D5.B5.E4.B1.D1.E1.A3.D2');
  const good = search(m), bad = exact(2, [8, 15]);
  assert.ok(good.solved && good.proven === 2 && good.index === 15 && valid(m, good));
  assert.equal(valid(m, bad), false);
  assert.equal(restore(m, bad), null);
  const job = report.build({ ...m.options, moves: m.moves }, records(m, bad));
  while (job.advance()) {}
  const row = job.result().rows.at(-1);
  assert.deepEqual([row.conflictReason, row.beforeWinner, row.grade], ['winner', null, null]);
  const ledger = book();
  ledger.collect(m, 19, bad);
  assert.equal(ledger.known(m, 19), undefined);
  assert.equal(ledger.conflictAt(m, 19).conflictReason, 'winner');
  const blunder = { ...good, played: bad.played };
  assert.ok(valid(m, blunder) && restore(m, blunder));
});

test('a fixed move still requires an optimal suffix and a genuine two-threat loss is admitted', () => {
  const root = at([1, 2, 6, 3, 11, 4, 15], 6);
  const slow = exact(1, [15, 16, 20]);
  assert.equal(valid(root, slow), false);
  assert.equal(engine.validExact(slow.played, root.state.cells, 1), false);
  const single = at([...root.moves, 16], 7), bad = exact(2, [16, 20]);
  assert.equal(valid(single, bad), false);
  assert.equal(restore(single, bad), null);
  const dual = at([1, 2, 6, 3, 11, 4, 16, 20], 7), forced = exact(2, [20, 21]);
  assert.ok(valid(dual, forced) && restore(dual, forced));
});
