'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const deep = require('../src/deep.js');
const engine = require('../src/engine.js');
const archive = require('../src/archive.js');
const report = require('../src/report.js');
const { html } = require('../src/export.js');

const data = { size: 7, moves: [24, 23, 17], pieRule: false };
function estimate(index, played, depth, budgetMs) {
  const best = { index, score: 9, pv: [index] };
  return { ...best, candidates: [best], nodes: 42, ms: 12, depth, budgetMs,
    played: played != null ? { index: played, score: 2, pv: [played] } : undefined };
}

async function scan({ auto = true, pause, resume, game = data, snapshots = [] } = {}) {
  const job = deep.create(game, [2], s => {
    snapshots.push(structuredClone(s));
    if (pause && s.status === 'running' && s.count === 2) job.pause();
  }, { lanes: 1, resume, createEngine: () => ({
    close() {},
    run(cells, size, side, o) {
      return estimate(cells.indexOf(0), o.played, o.independentReview ? 3 : 2, o.timeMs);
    }
  }) });
  job.start(350, auto);
  await new Promise(resolve => setImmediate(resolve));
  const result = structuredClone(job.snapshot());
  assert.equal(result.status, pause ? 'paused' : 'complete');
  assert.deepEqual(archive.validate(game, result), result);
  return result;
}

function reject(snapshot, edit) {
  const s = structuredClone(snapshot);
  edit(s);
  assert.equal(archive.validate(data, s), null);
  assert.throws(() => deep.create(data, [], () => {}, { resume: s }), /recheck|history/i);
}

test('manual adoption binds the measured ranking and proof origin, including checked and unchecked moves', async () => {
  for (const auto of [true, false]) {
    const saved = await scan({ auto });
    for (const k of [0, 1]) for (const reused of [true, false]) {
      const current = structuredClone(saved);
      assert.equal(current.checked.includes(k), k === 1 && auto);
      const accepted = estimate(8, data.moves[k], 6, 2000);
      if (reused) accepted.reusedPosition = true;
      current.results[k] = engine.promote(current.results[k], accepted, true);
      assert.ok(archive.validate(data, current));
      assert.ok(deep.create(data, [], () => {}, { resume: current }));
      reject(current, s => {
        if (reused) delete engine.measurement(s.results[k]).reusedPosition;
        else engine.measurement(s.results[k]).reusedPosition = true;
      });
      reject(current, s => {
        if (reused) delete s.results[k].history.at(-1).reusedPosition;
        else s.results[k].history.at(-1).reusedPosition = true;
      });
      reject(current, s => { engine.measurement(s.results[k]).played.reusedProof = true; });
      reject(current, s => { engine.measurement(s.results[k]).candidates[0].pv.push(9); });
    }
  }
});

test('the last adopted result survives history compaction and later display-only updates', async () => {
  const state = await scan();
  for (let i = 0; i < 10; i++) {
    const item = estimate(4 + i, 23, 5 + i, 2000);
    if (i % 2) item.reusedPosition = true;
    state.results[1] = engine.promote(state.results[1], item, true);
  }
  const line = { index: 18, score: 750000, proven: 2, proofType: 'search', pv: [18] };
  const full = { ...estimate(18, 23, 2, 350), ...line, candidates: [line] };
  state.results[1] = engine.promote(state.results[1], full);
  const updated = state.results[1];
  assert.equal(updated.history.length, 8);
  assert.equal(updated.history.at(-1).manual, false);
  assert.equal(updated.history.at(-2).reusedPosition, true);
  assert.ok(archive.validate(data, state));
  reject(state, s => { delete engine.measurement(s.results[1]).reusedPosition; });
  reject(state, s => { delete s.results[1].history.at(-2).reusedPosition; });
});

test('a pause before planning enforces the same first-pass source as the frozen snapshot', async () => {
  const paused = await scan({ pause: true });
  assert.equal(paused.checks, null);
  assert.equal(paused.count, 2);
  for (const fields of [{ reusedPosition: true }, { history: [] }, { raw: paused.results[0] },
    { adjusted: true }, { fallback: true }]) {
    reject(paused, s => Object.assign(s.results[0], fields));
  }
  const snapshots = [];
  const completed = await scan({ resume: paused, snapshots });
  assert.ok(completed.checked.length);
  assert.ok(snapshots.some(s => s.firstPass) && snapshots.some(s => !s.firstPass));
  for (const snapshot of snapshots) {
    const restored = archive.validate(data, snapshot);
    assert.ok(restored);
    assert.ok(deep.create(data, [], () => {}, { resume: restored }));
  }
});

test('a damaged pending measurement is retried without losing the previous completed report', async () => {
  const pending = await scan({ pause: true }), complete = await scan();
  pending.results[0].reusedPosition = true;
  const reader = archive.create({ openDatabase() {
    const request = { result: { transaction() {
      const tx = { objectStore: () => ({ get: () => ({ result: { pending, complete } }) }) };
      queueMicrotask(() => tx.oncomplete());
      return tx;
    } } };
    queueMicrotask(() => request.onsuccess());
    return request;
  } });
  const restored = await reader.read(data);
  assert.equal(restored.recovered, true);
  assert.deepEqual(restored.complete, complete);
  assert.equal(restored.pending.results[0], null);
  assert.deepEqual(restored.pending.results[1], pending.results[1]);
  const done = await scan({ resume: restored.pending });
  assert.deepEqual(done, complete);
});

test('a 35-empty review gets a recheck before earlier estimates outside the reachable frontier', async () => {
  const moves = 'B2.D1.E2.A3.G2.C3.D5.A4.C6.B4.A7.F4.D7.G4'.split('.').map(c => rules.parseCoord(c, 7));
  const result = await scan({ game: { ...data, moves } });
  assert.deepEqual(result.checks.slice(0, 2), [1, 14]);
  assert.equal(result.checkPlan[1].reason, 'unstable');
});

test('export labels required and sampled replies separately without inventing a required count', () => {
  const job = report.build(data);
  while (job.advance()) {}
  const result = job.result();
  const child = result.rows[1].childReview = { remaining: 34, index: 23, nodes: 40,
    replies: { checked: 3, solved: 2, required: 4 } };
  const render = lang => html({ ...data, report: result, deep: true, lang });
  assert.match(render('zh'), /35 → 34 空格.*应手已证 2\/3 · 必应 4/);
  assert.match(render('en'), /35 → 34 open cells.*Replies proven 2\/3 · Required replies 4/);
  child.replies = { checked: 2, solved: 1, required: 0 };
  assert.match(render('en'), /Replies proven 1\/2/);
  assert.doesNotMatch(render('en'), /Required replies/);
  delete child.replies;
  assert.doesNotMatch(render('en'), /Replies proven/);
});
