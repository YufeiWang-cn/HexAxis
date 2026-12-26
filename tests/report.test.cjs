'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const report = require('../src/report.js');

// Fixed legal positions on a 5x5 board. Red has exactly one winning cell
// after step seven. Blue can either close it or leave it to Red.
const opening = [0, 24, 5, 23, 10, 22, 15];
const finished = { size: 5, moves: [...opening, 12, 20] };

function complete(data) {
  const job = report.build(data);
  for (let k = 0; k < data.moves.length; k++) assert.equal(job.advance(), true);
  assert.equal(job.advance(), false);
  return job.result();
}

test('a complete report grades each turn, ranks key decisions and reconciles the three phases', () => {
  const moves = Object.freeze([...finished.moves]);
  const times = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const job = report.build({ size: 5, moves, times });
  assert.throws(() => job.result(), /incomplete/i);
  while (job.advance()) { /* drain the incremental job */ }
  assert.equal(job.advance(), false);
  const { rows, phases, players, scores, keys, highlight, swap } = job.result();
  assert.equal(swap, false);
  assert.equal(rows.length, 9);
  assert.equal(scores.length, 10);
  assert.equal(scores[0], 0);
  assert.equal(scores.at(-1), 100);
  assert.deepEqual(rows.map(row => row.move), moves);
  assert.deepEqual(rows.map(row => row.phase), [0, 0, 0, 1, 1, 1, 2, 2, 2]);
  assert.equal(rows[0].reason, 'onePly');
  assert.equal(rows[7].reason, 'missedBlock');
  assert.equal(rows[7].best, 20);
  assert.equal(rows[7].grade, 4);
  assert.equal(rows[8].reason, 'forced');
  assert.equal(rows[8].grade, 0);
  assert.equal(rows[8].best, 20);
  assert.ok(keys.includes(8));
  assert.ok(keys.includes(highlight));
  assert.equal(rows[highlight - 1].grade, Math.max(...keys.map(k => rows[k - 1].grade)));
  assert.deepEqual(report.values, [100, 95, 85, 65, 35, 0]);
  for (const color of [1, 2]) {
    const own = rows.filter(row => row.color === color);
    const stats = players[color];
    assert.equal(stats.n, own.length);
    assert.equal(stats.ms, color === 1 ? 25 : 20);
    assert.equal(stats.points, own.reduce((sum, row) => sum + report.values[row.grade], 0));
    assert.equal(stats.hits, own.filter(row => row.grade === 0).length);
    assert.equal(stats.mistakes, own.filter(row => row.grade >= 4).length);
    assert.deepEqual(stats.distribution, report.grades.map((_, grade) =>
      own.filter(row => row.grade === grade).length));
    for (const field of ['n', 'points', 'hits', 'misses', 'mistakes', 'ms', 'timed']) {
      assert.equal(stats[field], phases.reduce((sum, phase) => sum + phase[color][field], 0));
    }
  }
});

test('the only defense is top-rated, while passing up a win is recorded for the right player', () => {
  const defended = complete({ size: 5, moves: [...opening, 20] }).rows.at(-1);
  assert.equal(defended.reason, 'block');
  assert.equal(defended.best, 20);
  assert.equal(defended.grade, 0);
  const miss = complete({ size: 5, moves: [...opening, 12, 6] });
  assert.equal(miss.rows[8].reason, 'missedWin');
  assert.equal(miss.rows[8].grade, 4);
  assert.equal(miss.rows[8].best, 20);
  assert.equal(miss.players[1].misses, 1);
  assert.equal(miss.players[2].misses, 0);
  assert.ok(miss.keys.includes(9));
});

test('swap clocks follow player seats, including the ungraded opening and exchange', () => {
  const data = { size: 5, pieRule: true, moves: [0, 'swap', 24, 5], times: [11, 22, 33, 44] };
  const { rows, scores, players, phases, swap } = complete(data);
  assert.equal(swap, true);
  assert.deepEqual(rows.map(row => row.side), [1, 2, 2, 1]);
  assert.deepEqual(rows.map(row => row.color), [2, 1, 2, 1]);
  assert.deepEqual(rows.map(row => row.phase), [0, 1, 1, 2]);
  assert.equal(scores[1], scores[2]);
  for (const row of rows.slice(0, 2)) {
    assert.equal(row.grade, null);
    assert.equal(row.reason, 'exchange');
  }
  assert.equal(players[1].ms, 22 + 44);
  assert.equal(players[2].ms, 11 + 33);
  assert.equal(phases[0][2].ms, 11);
  assert.equal(phases[1][1].ms, 22);
  for (const color of [1, 2]) {
    const rated = rows.find(row => row.color === color && row.grade !== null);
    assert.equal(players[color].timed, 2);
    assert.equal(players[color].n, 1);
    assert.equal(players[color].points, report.values[rated.grade]);
  }
});

test('declining swap and facing two immediate losses are ungraded, not mistakes', () => {
  const declined = complete({ size: 5, pieRule: true, moves: [0, 1] });
  assert.equal(declined.swap, false);
  assert.deepEqual(declined.rows.map(row => row.grade), [null, null]);
  assert.equal(declined.players[1].n + declined.players[2].n, 0);
  const lost = complete({ size: 5, moves: [1, 24, 6, 23, 11, 22, 16, 12] });
  assert.equal(lost.rows.at(-1).reason, 'alreadyLost');
  assert.equal(lost.rows.at(-1).grade, null);
  assert.equal(lost.players[2].n, 3);
  assert.equal(lost.players[2].mistakes, lost.rows.slice(0, -1)
    .filter(row => row.color === 2 && row.grade >= 4).length);
});

test('empty, untimed and partially timed records have no invented thinking times', () => {
  const empty = complete({ size: 5, moves: [] });
  assert.deepEqual(empty.scores, [0]);
  assert.deepEqual(empty.keys, []);
  assert.equal(empty.highlight, 0);
  const noTimes = complete(finished);
  for (const stats of noTimes.players.slice(1)) {
    assert.equal(stats.timed, 0);
    assert.equal(stats.ms, 0);
    assert.ok(stats.n > 0);
  }
  assert.ok(noTimes.rows.every(row => row.ms === 0));
  const partial = complete({ size: 5, moves: [0, 1, 2, 3], times: [0, 17] });
  assert.deepEqual(partial.rows.map(row => row.ms), [0, 17, 0, 0]);
  assert.equal(partial.players[2].timed, 1);
  assert.equal(partial.players[2].ms, 17);
});

test('a real solved ending overrides the one-move tactical label', () => {
  const moves = [0, 4, 5, 9, 10, 14, 1, 19, 2, 24, 6, 3, 7, 8, 11, 13, 15, 18, 20];
  const { scores, rows } = complete({ size: 5, moves });
  assert.deepEqual(scores.slice(-2), [98, 100]);
  assert.equal(rows.at(-1).reason, 'exact');
  assert.equal(rows.at(-1).grade, 0);
  assert.equal(rows.at(-1).best, 20);
});

test('exact results distinguish optimal length, delayed wins and a lost forced win', () => {
  const before = { side: 1, winner: 1, best: 7, distance: 5 };
  const grade = after => report.grade([before, after], 5, [3], 0, false);
  assert.deepEqual(grade({ winner: 1, distance: 4 }),
    { grade: 0, best: 3, reason: 'exact', gap: null });
  assert.deepEqual(grade({ winner: 1, distance: 6 }),
    { grade: 1, best: 7, reason: 'exact', gap: null });
  assert.deepEqual(grade({ winner: 2, distance: 3 }),
    { grade: 5, best: 7, reason: 'lostWin', gap: null });
});

test('local execution completes once and a cancelled job calls no callbacks', async () => {
  const events = [];
  const record = () => events.push('unexpected');
  const stop = report.run(finished, record, record, record);
  stop();
  const done = await new Promise((resolve, reject) => {
    report.run(finished, () => {}, result => { events.push('done'); resolve(result); }, reject);
  });
  assert.deepEqual(done, complete(finished));
  assert.deepEqual(events, ['done']);
});

test('a local report that cannot be built signals the error without a partial result', async () => {
  const events = [];
  await new Promise(resolve => {
    report.run({ size: 5, moves: null }, () => events.push('progress'),
      () => { events.push('done'); resolve(); },
      error => { events.push(error instanceof Error ? 'failed' : 'invalid error'); resolve(); });
  });
  assert.deepEqual(events, ['failed']);
});

function fakeWorker(t) {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'Worker', old);
    else delete globalThis.Worker;
  });
  let worker;
  globalThis.Worker = class {
    constructor() { worker = this; }
    postMessage(data) { this.input = data; }
    terminate() { this.stopped = true; }
  };
  return () => worker;
}

test('worker progress stops on cancellation and delayed messages cannot publish a result', t => {
  const current = fakeWorker(t);
  const events = [];
  const stop = report.run(finished, n => events.push(n),
    () => events.push('done'), () => events.push('failed'));
  t.after(stop);
  const worker = current();
  assert.deepEqual(worker.input, finished);
  worker.onmessage({ data: { step: 4 } });
  stop();
  assert.equal(worker.stopped, true);
  worker.onmessage({ data: { step: 8 } });
  worker.onmessage({ data: { report: {} } });
  worker.onerror({});
  assert.deepEqual(events, [4]);
});

test('worker failure restarts locally once and ignores stale worker results', async t => {
  const current = fakeWorker(t);
  const results = [];
  const expected = complete(finished);
  await new Promise((resolve, reject) => {
    const stop = report.run(finished, () => {}, result => { results.push(result); resolve(); }, reject);
    t.after(stop);
    const worker = current();
    worker.onerror({});
    assert.equal(worker.stopped, true);
    worker.onmessageerror({});
    worker.onmessage({ data: { report: { stale: true } } });
  });
  assert.deepEqual(results, [expected]);
});
