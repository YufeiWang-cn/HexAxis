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
const report = require('../src/report.js');

const data = { size: 7, moves: [24, 23, 17], pieRule: false };
const tick = () => new Promise(resolve => setImmediate(resolve));
function estimate(index, budgetMs = 350) {
  const best = { index, score: 9, pv: [index] };
  return { ...best, candidates: [best], nodes: 42, ms: 12, depth: 2, budgetMs };
}
function proof(index, side, winner) {
  return { index, score: side === winner ? 750000 : -750000, pv: [index], proven: winner, proofType: 'search' };
}
function reject(snapshot) {
  assert.equal(archive.validate(data, structuredClone(snapshot)), null);
  assert.throws(() => deep.create(data, [], () => {}, { resume: snapshot }), /recheck/i);
}

async function scan({ auto = true, pause = false, budget = 350, limited = false, game = data } = {}) {
  const job = deep.create(game, [2], s => {
    if (pause && s.status === 'running' && s.count === 2) job.pause();
  }, { lanes: 1, createEngine: () => ({
    close() {},
    run(cells, size, side, options) {
      const ms = limited ? Math.min(650, options.timeMs) : options.timeMs;
      const r = estimate(cells.indexOf(0), ms);
      if (limited) r.limited = true;
      if (options.independentReview) r.depth++;
      if (options.played != null) r.played = { index: options.played, score: 2, pv: [options.played] };
      return r;
    }
  }) });
  job.start(budget, auto);
  await tick();
  const saved = structuredClone(job.snapshot());
  assert.equal(saved.status, pause ? 'paused' : 'complete');
  assert.deepEqual(archive.validate(game, saved), saved);
  return saved;
}

test('first-pass receipts bind the played move including its origin, line and later recheck', async () => {
  const state = await scan();
  assert.ok(state.checked.includes(1) && !state.checked.includes(0));
  for (const k of [0, 1]) {
    const bad = structuredClone(state);
    bad.results[k].played = proof(data.moves[k], k ? 2 : 1, 1);
    assert.ok(!bad.firstPass[k].played.proven);
    reject(bad);
    const changed = structuredClone(state);
    changed.results[k].played.pv.push(5);
    reject(changed);
    const relabeled = structuredClone(state);
    relabeled.results[k].reusedPosition = true;
    reject(relabeled);
  }
  const cloned = structuredClone(state);
  cloned.firstPass[1].played = proof(23, 2, 1);
  reject(cloned);
  // A later independent proof remains displayable without becoming the
  // original worker's played-move receipt.
  const amended = structuredClone(state);
  amended.results[0] = engine.promote(amended.results[0], { ...estimate(0), played: proof(24, 1, 1) });
  assert.equal(amended.results[0].played.proven, 1);
  assert.equal(engine.measurement(amended.results[0]).played.proven, undefined);
  assert.ok(archive.validate(data, amended));
  const detached = structuredClone(amended);
  detached.results[0].raw.played = proof(24, 1, 1);
  reject(detached);
  amended.results[0] = engine.promote(amended.results[0], { ...estimate(3, 5000), depth: 6 }, true);
  assert.ok(archive.validate(data, amended));
  assert.equal(deep.create(data, [], () => {}, { resume: amended }).snapshot().firstPass[0].played.proven, undefined);
});

test('changing a cached certificate to a direct one invalidates the frozen first pass', async () => {
  const original = await scan({ limited: true });
  for (const row of [original.firstPass[0], original.results[0]]) {
    row.played = { ...proof(24, 1, 1), reusedProof: true };
  }
  assert.ok(archive.validate(data, original));
  delete original.results[0].played.reusedProof;
  reject(original);
});

test('resume verifies each budget before a shortlist exists and when no automatic checks run', async () => {
  for (const auto of [false, true]) {
    for (const pause of [false, true]) {
      const saved = await scan({ auto, pause });
      if (pause) {
        assert.equal(saved.checks, null);
        assert.equal(saved.count, 2);
      }
      reject({ ...saved, budgetMs: 800 });
      const bad = structuredClone(saved);
      bad.results[0].budgetMs = 800;
      reject(bad);
      const limited = await scan({ auto, pause, budget: 800, limited: true });
      assert.equal(limited.results[0].budgetMs, 650);
      delete limited.results[0].limited;
      reject(limited);
    }
  }
  const manual = await scan({ auto: false });
  manual.results[1] = engine.promote(manual.results[1], { ...estimate(6, 5000), depth: 6 }, true);
  assert.ok(archive.validate(data, manual));
  manual.results[1].history[0].budgetMs = 800;
  reject(manual);
});

test('the first reachable 34-empty position gets priority over earlier equal-urgency estimates', async () => {
  const moves = 'B2.D1.E2.A3.G2.C3.D5.A4.C6.B4.A7.F4.D7.G4.G7'.split('.').map(c => rules.parseCoord(c, 7));
  const s = await scan({ game: { ...data, moves } });
  assert.equal(s.checks.length, 4);
  assert.deepEqual(s.checks.slice(0, 2), [1, 15]);
  assert.equal(s.checkPlan[1].reason, 'unstable');
});

const a = data.moves, b = [24, 23, 16];
function branchRecords() {
  const records = new Map();
  for (const moves of [a, b]) {
    const results = [0, 1, 2, 3].map(index => estimate(index));
    // Each branch contributes one different claim on the shared prefix.
    const k = moves === a ? 1 : 0;
    const line = proof(k, k + 1, k + 1);
    results[k] = { ...results[k], ...line, candidates: [line] };
    const batch = { results, checks: [], checked: [], checkPlan: [], auto: false, status: 'complete', budgetMs: 350 };
    records.set(moves.join('.'), archive.validate({ ...data, moves }, batch));
  }
  return records;
}
function tab(records) {
  const elements = new Map(), match = { options: data, times: [], cursor: 0, state: {} };
  let last, live;
  function id(name) {
    if (!elements.has(name)) elements.set(name, { setAttribute() {}, addEventListener() {},
      querySelector() { return {}; }, parentElement: {} });
    return elements.get(name);
  }
  const key = game => game.moves.join('.');
  const store = {
    read: async game => ({ complete: archive.validate(game, structuredClone(records.get(key(game)))) }),
    write: async (game, batch) => { records.set(key(game), structuredClone(batch)); return true; },
    clear: async game => records.delete(key(game))
  };
  const page = {
    HexUI: { id, t: k => k }, HexRules: rules, HexReview: review, HexEngine: engine, HexDeep: deep,
    HexArchive: { create: () => store },
    HexReport: { run(game, update, done) {
      const job = report.build(game, game.analyses);
      while (job.advance()) {}
      last = { analyses: game.analyses, summary: job.result() };
      done(last.summary);
    } },
    HexDashboard: { show() {} }, document: { addEventListener() {} }, window: { addEventListener() {} }
  };
  runInNewContext(readFileSync(require.resolve('../src/desk.js'), 'utf8'), page);
  page.HexDesk.create({ session: { match, notes: {} }, insight: () => last?.analyses[match.cursor],
    liveAnalysis: () => live,
    openDialog: name => { id(name).open = true; } });
  return {
    async open(moves) {
      match.moves = moves;
      id('reportOpen').onclick();
      await tick();
      return last;
    },
    async clear() {
      id('forgetScan').onclick();
      await tick();
      return last;
    },
    async adopt(cursor, measurement) {
      match.cursor = cursor;
      live = measurement;
      id('applyReview').onclick();
      await tick();
      live = null;
      return last;
    }
  };
}

test('a sibling report can display shared facts without persisting them across clear, revisit and reload', async () => {
  const records = branchRecords(), original = structuredClone(records.get(b.join('.')));
  assert.ok(original);
  const control = tab(new Map([[b.join('.'), original]]));
  await control.open(b);
  const expected = await control.open(a);
  assert.equal(expected.analyses[0].proven, 1);
  assert.ok(!expected.analyses[1]?.proven);
  const first = tab(records);
  await first.open(a);
  const borrowed = await first.open(b);
  assert.equal(borrowed.analyses[1].proven, 2);
  assert.deepEqual(records.get(b.join('.')), original);
  await first.open(a);
  const cleared = await first.clear();
  assert.deepEqual(cleared.summary.audit, expected.summary.audit);
  for (const desk of [first, tab(records)]) {
    const sibling = await desk.open(b);
    assert.ok(!sibling.analyses[1]?.proven);
    const reverted = await desk.open(a);
    assert.equal(reverted.analyses[0].proven, 1);
    assert.ok(!reverted.analyses[1]?.proven);
    assert.deepEqual(reverted.summary.audit, expected.summary.audit);
    assert.deepEqual(reverted.summary.verification, expected.summary.verification);
  }
});

test('adopting a live measurement while viewing a shared proof saves only the independent measurement', async () => {
  const records = branchRecords(), desk = tab(records);
  await desk.open(a);
  await desk.open(b);
  const shown = await desk.adopt(1, { ...estimate(5, 5000), depth: 7, deep: true });
  assert.equal(shown.analyses[1].proven, 2);
  const saved = records.get(b.join('.')).results[1];
  assert.equal(saved.history.at(-1).manual, true);
  assert.deepEqual([saved.index, saved.depth, saved.budgetMs, saved.proven], [5, 7, 5000, undefined]);
  await desk.open(a);
  await desk.clear();
  const restored = await tab(records).open(b);
  assert.equal(restored.analyses[1].proven, undefined);
  assert.equal(restored.analyses[1].budgetMs, 5000);
});
