'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { create, prefer } = require('../src/engine.js');
const board = () => new Uint8Array(25);
const move = { index: 12, depth: 2, nodes: 42, score: -11 };
const analysis = { ...move, pv: [12, 14], candidates: [{ index: 12, score: -11 }, { index: 14, score: -20 }] };

function setup(deps) {
  const workers = [];
  class Worker {
    constructor() { workers.push(this); }
    postMessage(data) { this.request = data; }
    reply(result, id = this.request.id) { this.onmessage({ data: { id, result } }); }
    terminate() { this.stopped = true; }
  }
  return { workers, engine: create({ Worker, ...deps }) };
}

test('classic engine and worker scripts agree on the message format', async () => {
  const HexAI = require('../src/ai.js');
  class Worker {
    constructor(url) {
      this.port = { postMessage: data => this.onmessage({ data }) };
      runInNewContext(readFileSync(require.resolve('../' + url), 'utf8'), {
        self: this.port, HexAI,
        importScripts(...sources) {
          assert.deepEqual(sources, ['rules.js', 'search.js', 'resistance.js', 'virtual.js', 'schedule.js', 'ai.js']);
        }
      });
    }
    postMessage(data) { this.port.onmessage({ data }); }
  }
  const page = { HexAI, Worker, performance, setTimeout, clearTimeout };
  runInNewContext(readFileSync(require.resolve('../src/engine.js'), 'utf8'), page);
  const engine = page.HexEngine.create({ chooseMove() { assert.fail('Unexpected fallback'); } });
  const result = await engine.run(board(), 5, 1, { timeMs: 0, analysis: true });
  assert.equal(result.index, 12);
  assert.equal(result.candidates.length, 5);
  assert.deepEqual(result.pv, [12]);
});

test('idle worker is reused, preserving analysis and ignoring older replies', async () => {
  const { engine, workers } = setup();
  const options = { level: 'hard', pieRule: true, analysis: true, timeMs: 200 };
  const first = engine.run(board(), 5, 1, options);
  const worker = workers[0], old = worker.request;
  assert.deepEqual(old.options, options);
  worker.reply(analysis);
  const { ms, ...details } = await first;
  assert.ok(Number.isFinite(ms) && ms >= 0);
  assert.deepEqual(details, analysis);
  engine.cancel();
  const second = engine.run(board(), 5, 2);
  assert.equal(workers.length, 1);
  assert.ok(!worker.stopped);
  worker.reply(null, old.id);
  worker.reply({ ...move, index: 3 });
  assert.equal((await second).index, 3);
});

test('superseding and cancelling a busy worker settle once, even with late events', async () => {
  const { engine, workers } = setup();
  const first = engine.run(board(), 5, 1);
  const { onmessage, onerror, request } = workers[0];
  const second = engine.run(board(), 5, 2);
  assert.equal(await first, null);
  assert.ok(workers[0].stopped);
  onerror({});
  onmessage({ data: { id: request.id, result: move } });
  assert.ok(!workers[1].stopped);
  engine.cancel();
  assert.ok(workers[1].stopped);
  assert.equal(await second, null);
});

test('file URLs bypass workers and cancellation skips queued local computation', async () => {
  const { engine, workers } = setup({ protocol: 'file:' });
  const pending = engine.run(board(), 5, 1);
  engine.cancel();
  assert.equal(await pending, null);
  const result = await engine.run(board(), 5, 1, { timeMs: 0 });
  assert.equal(result.index, 12);
  assert.equal(result.budgetMs, 0);
  assert.equal(result.budgetReason, 'fixed');
  assert.equal(workers.length, 0);
});

test('local automatic search remains adaptive below the 650 ms ceiling', async t => {
  let time = 0;
  t.mock.method(performance, 'now', () => time += 1000);
  const engine = create({ protocol: 'file:' });
  const cells = board();
  const opening = await engine.run(cells, 5, 1, { level: 'hard' });
  assert.equal(opening.budgetMs, 400);
  assert.equal(opening.budgetReason, 'opening');
  cells[3] = cells[21] = 1;
  const defense = await engine.run(cells, 5, 2, { level: 'hard' });
  assert.equal(defense.budgetMs, 650);
  assert.equal(defense.budgetReason, 'contested');
});

test('the watchdog waits for the full adaptive ceiling plus startup allowance', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { engine, workers } = setup({ chooseMove(cells, size, side, options) {
    assert.equal(options.maxTimeMs, 650);
    assert.equal(options.timeMs, undefined);
    return move;
  } });
  const request = engine.run(board(), 5, 2, { level: 'hard' });
  assert.deepEqual(workers[0].request.options, { level: 'hard' });
  t.mock.timers.tick(1550 + 1499);
  assert.ok(!workers[0].stopped);
  t.mock.timers.tick(1);
  assert.ok(workers[0].stopped);
  t.mock.timers.tick(1);
  assert.equal((await request).index, 12);
});

test('worker construction and posting failures use bounded local search', async () => {
  for (const Worker of [
    class { constructor() { throw new Error('unavailable'); } },
    class { postMessage() { throw new Error('post'); } terminate() {} }
  ]) {
    const calls = [];
    const engine = create({ Worker, chooseMove(...args) { calls.push(args); return analysis; } });
    const cells = board();
    const result = engine.run(cells, 5, 2, { timeMs: 1200, analysis: true });
    cells[12] = 2;
    assert.equal((await result).index, 12);
    assert.deepEqual(calls, [[board(), 5, 2, { timeMs: 650, analysis: true }]]);
  }
});

test('errors and hangs trigger one retry that cannot be overwritten by late replies', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0;
  const { engine, workers } = setup({ chooseMove(cells, size, side, options) {
    calls++;
    assert.equal(options.timeMs, 33);
    return move;
  } });
  for (const failure of ['onerror', 'onmessageerror', 'timeout']) {
    const pending = engine.run(board(), 5, 1, { timeMs: 33 });
    const worker = workers.at(-1), { onmessage, onerror, request } = worker;
    if (failure === 'timeout') t.mock.timers.tick(2000);
    else worker[failure]({});
    assert.ok(worker.stopped);
    onmessage({ data: { id: request.id, result: null } });
    onerror({});
    t.mock.timers.tick(1);
    assert.equal((await pending).index, 12);
  }
  assert.equal(calls, 3);
});

test('bad responses and illegal moves reject without blocking later runs', async () => {
  const { engine, workers } = setup();
  const cells = board();
  cells[3] = 1;
  for (const result of [null, { ...move, score: NaN }, { ...move, index: -1 },
    { ...move, index: 25 }, { ...move, index: 3 }, { ...move, index: 1.5 }]) {
    const pending = engine.run(cells, 5, 2);
    workers.at(-1).reply(result);
    await assert.rejects(pending, /Invalid search result|Illegal search move/);
  }
  const pending = engine.run(cells, 5, 2);
  workers.at(-1).reply(move);
  assert.equal((await pending).index, 12);
});

test('malformed rankings and variations reject before display and allow a retry', async () => {
  const { engine, workers } = setup();
  const cells = board();
  cells[3] = 1;
  const [best, other] = analysis.candidates;
  const badRankings = [undefined, [], [other], [best, null], [best, best], [{ ...best, score: 0 }],
    [best, { ...other, score: NaN }], [best, { ...other, score: 1 }],
    [best, { ...other, index: 3 }], [best, { ...other, index: -1 }],
    [best, ...Array.from({ length: 5 }, (_, i) => ({ index: 15 + i, score: -20 }))]];
  const badLines = [undefined, [], [14], [12, 12], [12, 3], [12, 25], [12, 1.5], [12, 'swap']];
  for (const invalid of [...badRankings.map(candidates => ({ candidates })), ...badLines.map(pv => ({ pv }))]) {
    const pending = engine.run(cells, 5, 2, { analysis: true });
    workers.at(-1).reply({ ...analysis, ...invalid });
    await assert.rejects(pending, /Invalid search analysis/);
  }
  const pending = engine.run(cells, 5, 2, { analysis: true });
  workers.at(-1).reply(analysis);
  assert.deepEqual((await pending).pv, analysis.pv);
});

test('each candidate variation must start at its own cell and contain distinct legal moves', async () => {
  const { engine, workers } = setup();
  const cells = board();
  cells[3] = 1;
  const [best, other] = analysis.candidates;
  function request(pv) {
    const pending = engine.run(cells, 5, 2, { analysis: true });
    const candidates = [{ ...best, pv: analysis.pv }, { ...other, pv }];
    workers.at(-1).reply({ ...analysis, candidates });
    return pending;
  }
  for (const pv of [null, '14', [], [12], [14, 14], [14, 3], [14, 25], [14, 1.5], [14, 'swap']]) {
    await assert.rejects(request(pv), /Invalid search analysis/);
  }
  const result = await request([14, 12]);
  assert.deepEqual(result.candidates.map(c => c.pv), [[12, 14], [14, 12]]);
});

test('a report rejects mismatched played lines and contradictory outcome claims', async () => {
  const { engine, workers } = setup();
  function reply(extra) {
    const pending = engine.run(board(), 5, 2, { analysis: true, played: 18 });
    workers.at(-1).reply({ ...analysis, ...extra });
    return pending;
  }
  const played = { index: 18, score: -27, pv: [18, 19] };
  for (const bad of [{ played: { ...played, index: 12, pv: [12] } },
    { played: { ...played, pv: [18, 18] } }, { played: { ...played, score: Infinity } },
    { proven: 2, proofType: 'virtual' }, { proven: 1, proofType: 'unknown' },
    { solved: true, proven: 1, proofType: 'dfpn' }]) {
    await assert.rejects(reply(bad), /Invalid search analysis/);
  }
  assert.deepEqual((await reply({ played })).played, played);
  assert.equal((await reply({ proven: 1, proofType: 'dfpn' })).proven, 1);
});

test('a local depth-zero analysis with an occupied cell remains valid', async () => {
  const engine = create({ Worker: null });
  const cells = board();
  cells[12] = 1;
  const result = await engine.run(cells, 5, 2, { analysis: true, timeMs: 0 });
  assert.equal(result.depth, 0);
  assert.equal(result.candidates[0].index, result.index);
  assert.equal(result.pv[0], result.index);
});

test('offline analysis can use the full worker budget and a weaker retry cannot erase a proof', async () => {
  const { engine, workers } = setup({ protocol: 'file:', offline: { create: Worker => new Worker() } });
  const task = engine.run(board(), 5, 1, { timeMs: 2000, analysis: true });
  assert.equal(workers[0].request.options.timeMs, 2000);
  workers[0].reply({ ...analysis, budgetMs: 2000 });
  assert.equal((await task).budgetMs, 2000);
  engine.close();
  assert.ok(workers[0].stopped);
  const proven = { ...analysis, proven: 1, depth: 1 };
  assert.equal(prefer(proven, analysis), proven);
  assert.equal(prefer(analysis, proven), proven);
  assert.equal(prefer(analysis, { ...analysis, depth: 1, budgetMs: 2000 }), analysis);
});

test('a blocked offline worker explicitly reports its local limit', async () => {
  const { engine } = setup({ protocol: 'file:', offline: { create() { throw Error('unavailable'); } },
    chooseMove(cells, size, side, options) { return { ...analysis, budgetMs: options.timeMs }; } });
  const result = await engine.run(board(), 5, 1, { timeMs: 2000, analysis: true });
  assert.equal(result.limited, true);
  assert.equal(result.budgetMs, 650);
});

test('failed local search can be retried', async () => {
  let count = 0;
  const engine = create({ Worker: null, chooseMove() {
    if (!count++) throw new Error('search failed');
    return move;
  } });
  await assert.rejects(engine.run(board(), 5, 1), /search failed/);
  assert.equal((await engine.run(board(), 5, 1)).index, 12);
});

test('root and actual-move proofs improve independently without mixing estimates', () => {
  const played = { index: 14, score: -750000, proven: 2, proofType: 'virtual', pv: [14, 11] };
  const early = { ...analysis, played, proven: 1, proofType: 'virtual', score: 750000 };
  const richer = { ...early, played: undefined, pairs: [[7, 8]], carrier: [7, 8, 12] };
  for (const merged of [prefer(early, richer), prefer(richer, early)]) {
    assert.equal(merged.played, played);
    assert.equal(merged.pairs, richer.pairs);
    assert.equal(merged.candidates, richer.candidates);
  }
  const estimate = { ...analysis, depth: 4 };
  assert.equal(prefer({ ...analysis, played }, estimate).played, played);
  assert.equal(prefer({ ...analysis, played: { index: 14, score: -80 } }, estimate), estimate);
  const other = { ...estimate, played: { index: 15, score: -40 } };
  assert.equal(prefer({ ...analysis, played }, other), other);
  const longer = { ...early, pv: [12, 14, 11], played: { ...played, pv: [14, 11, 12, 16] } };
  assert.equal(prefer(longer, early), longer);
  assert.equal(prefer(early, longer), longer);
  const exact = { ...early, solved: true, proofType: 'exact', played: { ...played, proofType: 'exact' } };
  assert.equal(prefer(early, exact), exact);
  assert.equal(prefer(exact, { ...exact, candidates: exact.candidates.slice(0, 1) }), exact);
});
