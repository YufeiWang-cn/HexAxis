'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

function setup(overrides = {}) {
  const elements = new Map(), reports = [];
  function id(name) {
    if (!elements.has(name)) elements.set(name, { setAttribute() {}, addEventListener() {},
      querySelector() { return {}; }, parentElement: {} });
    return elements.get(name);
  }
  const page = {
    HexUI: { id, t: key => key },
    HexRules: require('../src/rules.js'),
    HexEngine: require('../src/engine.js'),
    HexReview: require('../src/review.js'),
    HexArchive: { create: () => ({ read: async () => ({}) }) },
    HexReport: { run: data => { reports.push(data); } },
    document: { addEventListener() {} }, window: { addEventListener() {} }, ...overrides
  };
  runInNewContext(readFileSync(require.resolve('../src/desk.js'), 'utf8'), page);
  const match = { options: { size: 5, pieRule: false }, moves: [1, 2, 4], times: [], cursor: 2, state: {} };
  let insight;
  const desk = page.HexDesk.create({ session: { match, notes: {} }, insight: () => insight,
    openDialog: name => { id(name).open = true; } });
  return { desk, match, id, remember(result) { insight = result; desk.update({}); },
    async report() {
      id('reportOpen').onclick();
      await new Promise(resolve => setImmediate(resolve));
      return reports.at(-1).analyses[match.cursor];
    } };
}

test('switching directly from a completed or restored scan uses its fresh assessment', async () => {
  for (const restored of [false, true]) {
    const old = { depth: 1, index: 4, score: 1, budgetMs: 800, candidates: [{ index: 4, score: 1 }] };
    const fresh = { ...old, depth: 5, score: 17, budgetMs: 350, candidates: [{ index: 4, score: 17 }] };
    const batch = { status: 'complete', total: 3, count: 3, checked: [],
      results: [null, null, fresh], budgetMs: 350 };
    let seen;
    const { id, remember } = setup({
      HexArchive: { create: () => ({ read: async () => restored ? { complete: batch } : {}, write: async () => true }) },
      HexReport: { run(data, update, done) { done({ keys: [] }); } },
      HexDashboard: { show() {} },
      HexCompare: { show(view, match, r) { seen = r; } },
      HexDeep: { create(data, priorities, notify, { resume }) {
        return { snapshot: () => resume || { ...batch, status: 'idle', results: [] },
          start: () => notify(batch), pause() {} };
      } }
    });
    remember(old);
    id('reportOpen').onclick();
    await new Promise(resolve => setImmediate(resolve));
    if (!restored) id('runScan').onclick();
    id('compareTab').onclick();
    assert.equal(seen.depth, 5);
    assert.equal(seen.budgetMs, 350);
    assert.equal(seen.score, 17);
  }
});

test('report ranking persists on entry, previewing another budget never changes the saved assessment', async () => {
  function estimate(index, depth, budgetMs) {
    return { index, depth, budgetMs, score: 5, candidates: [{ index, score: 5, pv: [index] }] };
  }
  const batch = { status: 'complete', total: 3, count: 3, checked: [],
    results: [null, null, estimate(4, 2, 350)], budgetMs: 350 };
  const initial = structuredClone(batch), seen = [];
  const { id, remember } = setup({
    HexArchive: { create: () => ({ read: async () => ({ complete: batch }) }) },
    HexReport: { run(data, update, done) { done({ keys: [] }); } },
    HexDashboard: { show() {} },
    HexCompare: { show(view, match, r) { seen.push(r.index); } },
    HexDeep: { create(data, priorities, notify, { resume }) {
      return { snapshot: () => resume, pause() {} };
    } }
  });
  remember(estimate(5, 3, 800));
  id('reportOpen').onclick();
  await new Promise(resolve => setImmediate(resolve));
  id('compareTab').onclick();
  assert.equal(id('searchSources').hidden, false);
  assert.match(id('batchPick').textContent, /E1.*350 ms/);
  assert.match(id('livePick').textContent, /A2.*800 ms/);
  assert.match(id('sourceMessage').textContent, /pickChanged/);
  id('useBatch').onclick();
  id('useLive').onclick();
  id('useLive').onclick();
  id('reportTab').onclick();
  assert.equal(id('searchSources').hidden, true);
  id('compareTab').onclick();
  assert.deepEqual(seen, [4, 5, 4]);
  assert.deepEqual(batch, initial);
});

test('a late position proof cannot disable pause and resume on a batch', async () => {
  let emit, paused = false;
  const idle = { status: 'idle', results: [], checked: [], total: 3, count: 0 };
  const { desk, match, id } = setup({
    HexArchive: { create: () => ({ read: async () => ({}), write: async () => true }) },
    HexDashboard: { show() {} },
    HexReport: { run(data, update, done) { done({ keys: [] }); } },
    HexDeep: { create(data, priorities, notify) {
      emit = status => notify({ ...idle, status });
      return { snapshot: () => idle, start: () => emit('running'), pause() { paused = true; emit('paused'); } };
    } }
  });
  id('reportOpen').onclick();
  await new Promise(resolve => setImmediate(resolve));
  id('runScan').onclick();
  desk.observe(match, [{ winner: 1, side: 1, best: 4, pv: [4] }]);
  emit('running');
  assert.equal(id('runScan').disabled, false);
  id('runScan').onclick();
  assert.ok(paused);
  assert.equal(id('runScan').disabled, false);
});

test('proofs at a fork follow the actual move, including a tail without one', async () => {
  const { desk, match, remember, report } = setup();
  const a = { index: 12, depth: 1, proven: 1, played: { index: 4, proven: 2 } };
  const b = { ...a, played: { index: 5, proven: 1 } };
  remember(a);
  match.moves[2] = 5;
  assert.ok(!desk.lookup(match));
  remember(a); // a late result for the previous branch
  assert.ok(!desk.lookup(match));
  remember(b);
  assert.equal(desk.evidence(match)[2], b);
  assert.equal(await report(), b);
  match.moves.pop();
  assert.ok(!desk.lookup(match));
  match.moves.push(4);
  assert.equal(desk.lookup(match), a);
  assert.equal(await report(), a);
  match.options.pieRule = true;
  assert.ok(!desk.lookup(match));
});

test('an independent actual-move proof and a fuller same-winner proof reach the panel and report', async () => {
  const { desk, match, remember, report } = setup();
  const played = { index: 4, proven: 2 };
  remember({ index: 12, depth: 3, played });
  assert.equal(desk.lookup(match).played, played);
  remember({ index: 12, depth: 1, proven: 1 });
  remember({ index: 12, depth: 1, proven: 1, pairs: [[8, 9]] });
  const result = await report();
  assert.equal(result, desk.lookup(match));
  assert.equal(result, desk.evidence(match)[2]);
  assert.equal(result.played, played);
  assert.deepEqual(result.pairs, [[8, 9]]);
});

test('a winning continuation follows its prefix, without borrowing the sibling played move or its depth', async () => {
  const { desk, match } = setup();
  const review = require('../src/review.js'), report = require('../src/report.js');
  const prefix = [5,6,24,14,19,16,8,10,7,15,1,23,0,2];
  match.moves = [...prefix, 13];
  match.cursor = 15;
  const timeline = review.timeline(undefined, 0);
  const points = timeline(5, match.moves, 15, { index: 4, pv: [4], proven: 1 });
  desk.observe(match, points);
  match.moves = [...prefix, 3];
  const data = desk.evidence(match);
  assert.equal(data[14].proven, 1);
  assert.equal(data[14].index, 13);
  assert.equal(data[14].depth, 0);
  assert.equal(data[14].played, undefined);
  match.cursor = 14;
  assert.equal(desk.lookup(match).index, 13);
  match.state = require('../src/rules.js').replay(5, prefix, false);
  assert.equal(desk.move(match, 3), 13);
  match.cursor = 15;
  assert.ok(!data[15]);
  data[15] = { index: 4, pv: [4], proven: 2 };
  const job = report.build({ size: 5, moves: match.moves }, data);
  while (job.advance()) {}
  const result = job.result();
  const row = result.rows[14];
  assert.deepEqual([row.reason, row.before, row.after, row.best], ['lostWin', 98, -98, 13]);
  assert.equal(result.searchScores[14], null);
  assert.equal(result.proofScores[14], 98);
  match.options.pieRule = true;
  assert.ok(!desk.evidence(match)[14]);
});

test('promoted searches retain automatic checks and isolated, bounded revision history', () => {
  const { promote } = require('../src/engine.js');
  const recheck = { reason: 'unstable', budgetMs: 1050, initialBest: 4, finalBest: 12, kept: false };
  const base = { index: 12, budgetMs: 1050, depth: 3, candidates: [{ index: 12 }], recheck };
  const update = { index: 8, budgetMs: 2000, depth: 4, candidates: [{ index: 8 }], played: { index: 4, score: -11 } };
  const result = promote(base, update, true);
  assert.equal(result.recheck, recheck);
  assert.deepEqual(result.history, [{ index: 12, next: 8, depth: 3, budgetMs: 1050, nextBudgetMs: 2000, manual: true }]);
  assert.equal(base.history, undefined);
  assert.equal(result.candidates, update.candidates);
  assert.equal(promote(result, base), result);
  const proof = { ...base, proven: 1 };
  assert.equal(promote(proof, update, true), proof);
  let latest = result;
  for (let depth = 5; depth < 16; depth++) {
    const candidate = { ...update, depth, candidates: [...update.candidates] };
    assert.equal(promote(latest, candidate), latest);
    latest = promote(latest, candidate, true);
  }
  assert.ok(latest.history.every(h => h.manual));
  assert.equal(latest.history.length, 8);
});
