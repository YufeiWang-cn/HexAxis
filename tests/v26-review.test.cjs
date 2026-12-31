'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const archive = require('../src/archive.js');
const deep = require('../src/deep.js');
const rules = require('../src/rules.js');
const engine = require('../src/engine.js');
const review = require('../src/review.js');
const { build } = require('../src/report.js');

const game = { size: 7, moves: [24, 23, 17], pieRule: false };
const tick = () => new Promise(resolve => setImmediate(resolve));
function report(data, results) {
  const job = build(data, results);
  while (job.advance()) {}
  return job.result();
}
function estimate(index, budgetMs = 350) {
  const line = { index, score: 9, pv: [index] };
  return { ...line, depth: 2, ms: 12, nodes: 100, budgetMs, candidates: [line] };
}
function proof(index, side, winner) {
  return { index, pv: [index], score: side === winner ? 750000 : -750000, proven: winner, proofType: 'search' };
}
function root(index, side, winner) {
  const line = proof(index, side, winner);
  return { ...estimate(index), ...line, candidates: [line] };
}
async function scan(auto, options = {}) {
  const controller = deep.create(game, [2], () => {}, { lanes: 1, createEngine: () => ({
    close() {}, run(cells, size, side, o) {
      assert.equal(o.independentReview, o.timeMs > 350);
      return { ...estimate(cells.indexOf(0), o.timeMs), depth: o.timeMs === 350 ? 2 : 3, ...options };
    }
  }) });
  controller.start(350, auto);
  await tick();
  const state = controller.snapshot();
  assert.equal(state.status, 'complete');
  assert.deepEqual(archive.validate(game, structuredClone(state)), state);
  return state;
}
function reject(bad) {
  assert.equal(archive.validate(game, structuredClone(bad)), null);
  assert.throws(() => deep.create(game, [], () => {}, { resume: bad }), /recheck/i);
}

test('clear a scan without retaining its direct, inferred or observed claims, while preserving the live worker', async () => {
  for (const restored of [false, true]) {
    const elements = new Map(), reports = [];
    function id(key) {
      if (!elements.has(key)) elements.set(key, { setAttribute() {}, addEventListener() {},
        querySelector() { return {}; }, parentElement: {} });
      return elements.get(key);
    }
    const match = { options: game, moves: game.moves, times: [], cursor: 0, state: {} };
    const live = root(4, 1, 1);
    const batch = { status: 'complete', total: 3, count: 3, checked: [], budgetMs: 350,
      results: [estimate(0), { ...root(1, 2, 2), played: proof(23, 2, 1) }, root(2, 1, 1), estimate(5)] };
    let deleted = 0, reset = 0;
    const page = {
      HexUI: { id, t: key => key },
      HexRules: rules, HexReview: review, HexEngine: engine,
      HexArchive: { create: () => ({ read: async () => restored ? { complete: batch } : {},
        write: async () => true, clear: async () => { deleted++; return true; } }) },
      HexReport: { run(data, update, done) { done(report(game, data.analyses)); } },
      HexDashboard: { show(data) { reports.push(data); } },
      HexDeep: { create(data, priorities, notify, { resume }) {
        return { snapshot: () => resume || { ...batch, status: 'idle', results: [] },
          start: () => notify(batch), dispose() {}, pause() {} };
      } },
      document: { addEventListener() {} }, window: { addEventListener() {} }
    };
    runInNewContext(readFileSync(require.resolve('../src/desk.js'), 'utf8'), page);
    const desk = page.HexDesk.create({ session: { match, notes: {} }, insight: () => desk.lookup(match),
      liveAnalysis: () => live, onClear: () => reset++, openDialog: name => { id(name).open = true; } });
    desk.update({});
    const initial = report(game, desk.evidence(match));
    id('reportOpen').onclick();
    await tick();
    if (!restored) id('runScan').onclick();
    assert.ok(reports.at(-1).audit.confirmed > initial.audit.confirmed);
    assert.ok(reports.at(-1).rows[1].lostWin);
    // Feed the batch's timeline back into the book just as the board does.
    desk.observe(match, review.timeline()(7, game.moves, 0, live, desk.evidence(match)));
    desk.update({});
    id('forgetScan').onclick();
    assert.equal(reset, 1);
    assert.equal(deleted, 1);
    for (let i = 0; i < 2; i++) {
      if (i) id('reportOpen').onclick();
      assert.deepEqual(reports.at(-1).verification, initial.verification);
      assert.deepEqual(reports.at(-1).audit, initial.audit);
      assert.equal(reports.at(-1).rows[1].lostWin, false);
      assert.equal(desk.lookup(match).proven, 1);
      assert.equal(desk.evidence(match)[1], undefined);
    }
  }
});

test('the most serious conflict is shown in either order without leaking another position’s agreed winner', () => {
  const distance = { conflict: true, conflictReason: 'distance', agreedWinner: 1 };
  const winner = { conflict: true, conflictReason: 'winner' };
  for (const [left, right, side] of [[distance, winner, 'after'], [winner, distance, 'before'],
    [winner, winner, 'both'], [distance, { ...distance, agreedWinner: 2 }, 'both']]) {
    const row = report(game, [null, left, right]).rows[1];
    assert.equal(row.grade, null);
    assert.equal(row.moveStatus, 'disputed');
    assert.equal(row.conflictSide, side);
    assert.equal(row.conflictReason, left === winner || right === winner ? 'winner' : 'distance');
    assert.equal(row.agreedWinner, null);
    const expected = [
      ['before', left.conflictReason, left.agreedWinner || null],
      ['after', right.conflictReason, right.agreedWinner || null]
    ];
    if (side === 'after') expected.reverse();
    assert.deepEqual(row.conflicts.map(c => [c.side, c.reason, c.agreedWinner]), expected);
  }
  const row = report(game, [null, distance]).rows[1];
  assert.equal(row.agreedWinner, 1);
  assert.equal(row.conflictSide, 'before');
});

test('reject a premature or truncated shortlist even when an empty plan would skip every automatic check', async () => {
  const plain = await scan(false);
  for (const k of [1, game.moves.length]) {
    const bad = structuredClone(plain);
    bad.status = 'paused';
    bad.auto = true;
    bad.results[k] = null;
    reject(bad);
    bad.firstPass = plain.results;
    reject(bad);
    bad.checks = bad.checkPlan = bad.firstPass = null;
    assert.ok(archive.validate(game, bad));
  }
  const complete = await scan(true);
  assert.deepEqual(complete.checks, [1, 2, 3]);
  const skipped = { ...plain, auto: true, firstPass: complete.firstPass };
  reject(skipped);
  const empty = await scan(true, { limited: true });
  assert.deepEqual(empty.checks, []);
  assert.ok(archive.validate(game, empty));
});

test('the frozen measurements independently determine shortlist order, reasons and neighbouring winners', async () => {
  const state = await scan(true);
  assert.equal(state.checkPlan[0].reason, 'critical');
  for (const edit of [{ reason: 'conflict' }, { reason: 'close' }, { previousWinner: 2 },
    { childWinner: 1 }, { reason: 'conflict', childWinner: 1, previousWinner: 2 }]) {
    const bad = structuredClone(state);
    Object.assign(bad.checkPlan[0], edit);
    Object.assign(bad.results[1].recheck, edit);
    reject(bad);
  }
  const swapped = structuredClone(state);
  swapped.checkPlan.reverse();
  swapped.checks.reverse();
  reject(swapped);
  const missing = structuredClone(state);
  missing.firstPass[1] = null;
  reject(missing);
  const adopted = structuredClone(state);
  adopted.results[2] = engine.promote(adopted.results[2], { ...estimate(5, 5000), depth: 7 }, true);
  assert.ok(archive.validate(game, adopted));
  assert.deepEqual(deep.create(game, [], () => {}, { resume: adopted }).snapshot().checkPlan, state.checkPlan);
});

test('deleting a supplemental record’s measurement cannot convert it to a direct proof', async () => {
  const state = await scan(false);
  const added = proof(23, 2, 1);
  state.results[1] = engine.promote(state.results[1], { ...estimate(0, 2000), played: added, proofs: [added] });
  assert.ok(archive.validate(game, state));
  assert.equal(report(game, state.results).rows[1].origins[23], 'proofExtra');
  assert.equal(report(game, state.results).verification.directPlayed, 0);
  delete state.results[1].raw;
  assert.equal(archive.validate(game, state), null);
  const summary = report(game, state.results);
  assert.notEqual(summary.rows[1].origins[23], 'proofDirect');
  assert.equal(summary.verification.directPlayed, 0);
});

test('33-space diagnostics describe only the current measured move and never raise coverage on their own', () => {
  const moves = 'C1 A1 A2 E1 B2 G2 E2 B3 F2 E3 A3 F3 D3 A5 A7 C6 C7'
    .split(' ').map(m => rules.parseCoord(m, 7));
  const childReview = { index: moves[16], remaining: 32, budgetMs: 42, nodes: 63, bitNodes: 9,
    proven: 2, proofType: 'search' };
  const raw = { ...root(1, 1, 1), played: proof(moves[16], 1, 2), stats: { childReview, bitNodes: 9 } };
  const last = (r, next) => report({ ...game, moves }, [...Array(16), r, next]).rows[16];
  const row = last(raw);
  assert.deepEqual(row.childReview, childReview);
  assert.notEqual(row.childReview, childReview);
  assert.equal(row.directPlayed, true);
  for (const patch of [{ reusedPosition: true }, { played: { ...raw.played, reusedProof: true } }]) {
    const cached = last({ ...raw, ...patch });
    assert.equal(cached.childReview, null);
    assert.equal(cached.origins[moves[16]], 'proofCached');
    assert.equal(cached.moveStatus, 'confirmed');
    assert.equal(cached.directPlayed, false);
  }
  for (const edit of [{ remaining: 33 }, { index: 1 }, { proven: 1 }, { proofType: 'other' },
    { nodes: -1 }, { nodes: 101 }, { bitNodes: 64 }, { budgetMs: 51 }, { proofType: 'virtual' }, { budgetMs: 500 }]) {
    const r = last({ ...raw, stats: { ...raw.stats, childReview: { ...childReview, ...edit } } });
    assert.equal(r.childReview, null);
    assert.equal(r.directPlayed, true);
  }
  assert.equal(last(raw, { conflict: true }).childReview, null);
  const unproved = last({ ...estimate(1), played: { index: moves[16], score: 0, pv: [moves[16]] }, stats: raw.stats });
  assert.equal(unproved.childReview, null);
  assert.equal(unproved.directPlayed, false);
});
