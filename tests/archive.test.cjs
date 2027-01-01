'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const ai = require('../src/ai.js');
const { create } = require('../src/deep.js');
const { validate, keyOf } = require('../src/archive.js');
const archive = require('../src/archive.js');

const data = { size: 5, moves: [2, 'swap', 6, 8, 7], pieRule: true };
const delay = () => new Promise(resolve => setImmediate(resolve));

// Exercise the real interruption path without waiting out every budget.
function interrupted(cells, size, side, options) {
  const original = Object.getOwnPropertyDescriptor(performance, 'now');
  let t = 0;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => (t += 2100) });
  try { return { ...ai.chooseMove(cells, size, side, options), ms: 1 }; }
  finally {
    if (original) Object.defineProperty(performance, 'now', original);
    else delete performance.now;
  }
}

test('2.9.2 keeps 2.9.0 review keys across languages, distinguishing rules and moves', () => {
  const release = require('../package.json').version;
  const format = ['2.9.1', '2.9.2'].includes(release) ? '2.9.0' : release;
  assert.equal(keyOf(data), format + '.5.1.2.swap.6.8.7');
  assert.equal(keyOf({ ...data, lang: 'zh-CN' }), keyOf({ ...data, lang: 'en' }));
  assert.notEqual(keyOf(data), keyOf({ ...data, pieRule: false }));
  assert.notEqual(keyOf(data), keyOf({ ...data, moves: data.moves.slice(0, -1) }));
  assert.equal(keyOf(data), keyOf({ ...data, times: [12], note: 'local' }));
});

test('restore only verified snapshots for positions in this game, including its nonterminal tail', async () => {
  const task = create(data, [], () => {}, { createEngine: () => ({
    close() {}, async run(cells, size, side, options) {
      return interrupted(cells, size, side, options);
    }
  }) });
  task.start(350);
  await delay();
  const saved = task.snapshot();
  assert.equal(validate(data, { ...saved, tail: false }).tail, true);
  const ready = validate(data, { ...saved, count: undefined, total: NaN });
  assert.deepEqual([ready.count, ready.total], [3, 3]);
  const plan = { step: 2, initialBest: 8, initialDepth: 1, initialScore: 0, initialBudgetMs: 350,
    initialWinner: 0, previousWinner: 0, childWinner: 0, reason: 'unstable' };
  const recheck = { ...plan, budgetMs: 1050, finalBest: 6, finalDepth: 2, finalScore: 5, finalWinner: 0, kept: false };
  const receipt = { kept: false,
    first: { index: 8, score: 0, depth: 1, budgetMs: 350, limited: false,
      solved: false, width: 1, plies: 1, support: 0, winner: 0, reusedPosition: false },
    attempt: { index: 6, score: 5, depth: 2, budgetMs: 1050, limited: false,
      solved: false, width: 1, plies: 1, support: 0, winner: 0, reusedPosition: false } };
  // Preserve the actual first pass that selects only the first playable
  // turn. Limited main-thread results at the other steps are ineligible.
  saved.results = saved.results.map((r, k) => {
    if (!r) return null;
    const index = k === 2 ? 8 : r.index;
    const line = { index, score: 0, pv: [index] };
    return { ...line, candidates: [line], depth: 1, nodes: 1, ms: 1, budgetMs: 350, limited: k !== 2 };
  });
  Object.assign(saved, { auto: true, firstPass: saved.results.slice(),
    checks: [2], checkPlan: [{ ...plan, receipt }], checked: [2] });
  const selected = { index: 6, score: 5, pv: [6] };
  saved.results[2] = { ...selected, candidates: [selected], depth: 2, nodes: 1, ms: 1, budgetMs: 1050 };
  saved.results[2].recheck = recheck;
  assert.deepEqual(validate(data, saved).results[2].recheck, recheck);
  const edit = { index: 6, next: 6, depth: 2, nextDepth: 2, budgetMs: 1050, nextBudgetMs: 2000,
    score: 5, nextScore: 5, winner: 0, nextWinner: 0, manual: true };
  saved.results[2].budgetMs = edit.nextBudgetMs;
  saved.results[2].history = [edit];
  assert.deepEqual(validate(data, saved).results[2].history, [edit]);
  for (const change of [{ next: 2 }, { index: -1 }, { nextBudgetMs: Infinity }, { manual: 42 }, { depth: -1 }]) {
    const bad = structuredClone(saved);
    Object.assign(bad.results[2].history[0], change);
    assert.equal(validate(data, bad), null);
  }
  for (const edit of [{ budgetMs: 0 }, { budgetMs: 2200 }, { initialBest: 2 },
    { finalBest: -1 }, { reason: 'invalid' }, { kept: 1 }]) {
    const bad = structuredClone(saved);
    Object.assign(bad.results[2].recheck, edit);
    assert.equal(validate(data, bad), null);
  }
  for (const edit of [s => s.results.pop(), s => s.results[2].index = 2,
    s => s.results[2].pv.push(2), s => s.results[2].pairs = [[33, 99]],
    s => s.results[2].iterations = [{ depth: 9, score: 0, index: 2 }],
    s => s.results[2].carrier = ['bad'], s => s.checks = [15], s => s.budgetMs = 100000]) {
    const bad = structuredClone(saved);
    edit(bad);
    assert.equal(validate(data, bad), null);
  }
  const paused = structuredClone(saved);
  paused.status = 'running';
  assert.equal(validate(data, { ...paused, checks: null, checked: [], checkPlan: null }), null);
  delete paused.results[2].recheck;
  paused.results[2].history[0].budgetMs = paused.budgetMs;
  Object.assign(paused, { auto: false, firstPass: null, checks: null, checked: [], checkPlan: null });
  paused.results[3] = null;
  assert.equal(validate(data, paused).count, 2);
  const calls = [];
  const restored = create(data, [], () => {}, { resume: validate(data, paused), createEngine: () => ({
    close() {}, async run(cells, size, side, options) {
      calls.push(options.played);
      assert.deepEqual(cells, rules.replay(5, data.moves.slice(0, 3), true).cells);
      return saved.results[3];
    }
  }) });
  assert.equal(restored.snapshot().status, 'paused');
  restored.start();
  await delay();
  assert.deepEqual(calls, [8]);
  assert.equal(restored.snapshot().status, 'complete');
});

test('verification is bounded and keeps stronger prior results', async () => {
  const calls = [];
  const game = { size: 5, pieRule: false, moves: [0, 1, 5, 6, 10, 11, 15, 16, 20] };
  const task = create(game, [5], () => {}, { lanes: 1, createEngine: () => ({
    close() {}, async run(cells, size, side, options) {
      calls.push(options);
      return { depth: options.timeMs === 350 ? 2 : 1, index: cells.indexOf(0), candidates: [],
        budgetMs: options.timeMs, proven: options.played === 20 ? side : undefined };
    }
  }) });
  task.start(350, true);
  await delay();
  const state = task.snapshot();
  assert.equal(state.status, 'complete');
  assert.equal(state.checked.length, 4);
  assert.equal(state.checked[0], 4);
  assert.equal(state.results[4].depth, 2);
  assert.ok(!state.checked.includes(8));
  assert.equal(calls.filter(x => x.timeMs === 1050).length, 4);
});

// Each transaction drains its request callbacks before the next one starts.
// Read the current value at that point, not when the request was queued.
function sharedStore() {
  const records = new Map();
  function transaction(name, mode) {
    const queue = [];
    function read(get) {
      const request = {};
      queue.push(() => {
        request.result = structuredClone(get());
        request.onsuccess?.();
      });
      return request;
    }
    const store = {
      get: key => read(() => records.get(key)),
      put(record, key) {
        assert.equal(mode, 'readwrite');
        records.set(key, structuredClone(record));
      },
      delete(key) { assert.equal(mode, 'readwrite'); records.delete(key); },
      index: () => ({ getAllKeys: () => read(() => [...records.keys()]) })
    };
    const tx = { objectStore: () => store };
    queueMicrotask(() => {
      while (queue.length) queue.shift()();
      tx.oncomplete();
    });
    return tx;
  }
  function openDatabase() {
    const request = { result: { transaction } };
    queueMicrotask(() => request.onsuccess());
    return request;
  }
  return { tab: () => archive.create({ openDatabase }), records };
}

function snapshot(budgetMs, status = 'complete') {
  const replay = rules.replayCache(data.size, data.moves, true);
  const results = Array.from({ length: data.moves.length + 1 }, (_, step) => {
    if (step < 2) return null;
    const { cells, side } = replay.at(step);
    return interrupted(cells, data.size, side, { timeMs: budgetMs, analysis: true });
  });
  return { budgetMs, status, auto: false, results, checks: [], checkPlan: [], checked: [] };
}

test('a malformed pause does not hide a valid complete report or prevent another scan', async () => {
  const { tab } = sharedStore();
  const writer = tab(), reader = tab();
  await writer.read(data);
  assert.ok(await writer.write(data, snapshot(350)));
  assert.ok(await writer.write(data, { ...snapshot(800, 'paused'), checks: null, checkPlan: {} }));
  const { complete, pending } = await reader.read(data);
  assert.equal(pending, null);
  assert.equal(complete.budgetMs, 350);
  assert.equal(create(data, [], () => {}, { resume: complete }).snapshot().status, 'complete');
  assert.ok(await reader.write(data, snapshot(2000)));
  assert.equal((await tab().read(data)).complete.budgetMs, 2000);
});

test('a mixed-budget pause salvages only independently validated rows before planning', async () => {
  const { tab } = sharedStore();
  const writer = tab(), pending = { ...snapshot(350, 'paused'), checks: null, checkPlan: null };
  await writer.read(data);
  assert.ok(await writer.write(data, snapshot(800)));
  pending.results[2].budgetMs = 800;
  assert.equal(validate(data, pending), null);
  assert.ok(await writer.write(data, pending));
  const copy = await tab().read(data);
  assert.equal(copy.recovered, true);
  assert.equal(copy.complete.budgetMs, 800);
  assert.equal(copy.pending.results[2], null);
  assert.equal(copy.pending.count, 2);
  const calls = [];
  const task = create(data, [], () => {}, { resume: copy.pending, createEngine: () => ({
    close() {}, run(cells, size, side, o) {
      calls.push([o.timeMs, o.played]);
      return interrupted(cells, size, side, o);
    }
  }) });
  task.start();
  await delay();
  assert.deepEqual(calls, [[350, data.moves[2]]]);
  assert.equal(validate(data, task.snapshot()).status, 'complete');
  for (const edit of [s => { s.checks = s.checkPlan = []; }, s => { s.results[3].nodes = -1; },
    s => { s.budgetMs = 2000; }, s => { s.results[2].history = []; }]) {
    const bad = structuredClone(pending);
    edit(bad);
    assert.ok(await writer.write(data, bad));
    const restored = await tab().read(data);
    assert.equal(restored.pending, null);
    assert.equal(restored.complete.budgetMs, 800);
  }
});

test('stale tabs cannot replace, cancel or clear a newer completed report', async () => {
  const { tab } = sharedStore();
  const active = tab(), stale = [tab(), tab(), tab(), tab()];
  await active.read(data);
  await active.write(data, snapshot(350));
  await Promise.all(stale.map(t => t.read(data)));
  assert.equal(await active.write(data, snapshot(800)), true);
  assert.deepEqual(await Promise.all([stale[0].write(data, snapshot(350)), stale[1].cancel(data),
    stale[2].clear(data), stale[3].write(data, snapshot(350, 'paused'))]), [false, false, false, false]);
  assert.equal((await tab().read(data)).complete.budgetMs, 800);
  assert.equal(await stale[0].clear(data), false);
  await stale[0].read(data);
  assert.equal(await stale[0].clear(data), true);
  assert.equal(await active.write(data, snapshot(2000)), false);
  assert.deepEqual(await tab().read(data), {});
});

test('two first saves race atomically, rapid progress and cancel keep the last completed copy', async () => {
  const { tab, records } = sharedStore();
  const tabs = [tab(), tab()];
  await Promise.all(tabs.map(t => t.read(data)));
  const wins = await Promise.all(tabs.map(t => t.write(data, snapshot(350))));
  assert.equal(wins.filter(Boolean).length, 1);
  const writer = tabs[wins.indexOf(true)], other = tab();
  await other.read(data);
  const saved = await Promise.all([writer.write(data, snapshot(800, 'running')),
    writer.write(data, snapshot(800, 'paused')), writer.cancel(data)]);
  assert.deepEqual(saved, [true, true, true]);
  assert.equal(await other.cancel(data), false);
  const restored = await other.read(data);
  assert.equal(restored.complete.budgetMs, 350);
  assert.equal(restored.pending, null);
  assert.equal(await other.write(data, snapshot(800, 'paused')), true);
  assert.equal(await writer.clear(data), false);
  assert.equal((await tab().read(data)).pending.budgetMs, 800);
  assert.equal(await other.clear(data), true);
  assert.equal(records.size, 0);
});

test('equal serial numbers from different writers do not authorize a stale clear', async () => {
  const { tab } = sharedStore(), a = tab(), b = tab();
  await a.read(data);
  assert.equal(await a.write(data, snapshot(350)), true);
  await b.read(data);
  assert.equal(await b.write(data, snapshot(800)), true);
  assert.equal(await a.clear(data), false);
  assert.equal((await tab().read(data)).complete.budgetMs, 800);
});
