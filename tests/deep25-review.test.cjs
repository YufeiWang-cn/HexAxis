'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../src/rules.js');
const ai = require('../src/ai.js');
const { promote } = require('../src/engine.js');
const { create } = require('../src/deep.js');
const { validate } = require('../src/archive.js');
const { build } = require('../src/report.js');
const { html } = require('../src/export.js');

const game = { size: 7, pieRule: false, moves: [24, 23, 17] };
const midgame = { ...game, moves: 'C1 A1 A2 E1 B2 G2 E2 B3 F2 E3 A3 F3 D3 A5 A7 C6 C7 D7 B1'
  .split(' ').map(m => rules.parseCoord(m, 7)) };
function report(data, results = []) {
  const task = build(data, results);
  while (task.advance()) {}
  return task.result();
}
function reading(index, depth, budgetMs, proven) {
  const line = { index, score: -252, pv: [index] };
  if (proven) Object.assign(line, { proven, proofType: 'search', score: 750000 });
  return { ...line, candidates: [line], depth, budgetMs, ms: 14, nodes: 100 };
}
async function scan(data, auto, run) {
  const job = create(data, report(data).keys, () => {}, {
    lanes: 1, createEngine: () => ({ close() {}, run })
  });
  job.start(350, auto);
  await new Promise(resolve => setImmediate(resolve));
  const result = job.snapshot();
  assert.equal(result.status, 'complete');
  assert.deepEqual(validate(data, structuredClone(result)), result);
  return result;
}

test('one unknown before a proven loss outranks earlier key moves without expanding the queue', async () => {
  const s = await scan(midgame, true, (cells, size, side, o) => {
    const k = cells.filter(Boolean).length;
    if (k === 18 || k === 19) return reading(k === 18 ? 24 : 29, 1, o.timeMs, side);
    if (k === 17) return o.timeMs > 350 ? reading(29, 1, o.timeMs, side) : reading(30, 1, o.timeMs);
    return reading(cells.indexOf(0), 1, o.timeMs);
  });
  assert.equal(s.checks.length, 4);
  assert.equal(s.checked[0], 17);
  assert.equal(s.checkPlan[0].reason, 'critical');
  assert.equal(s.checkPlan[0].childWinner, 1);
  assert.equal(s.checkPlan[0].receipt.attempt.budgetMs, 1050);
  assert.equal(report(midgame, s.results).rows[17].lostWin, true);
});

function controlledScan(data) {
  const choose = ai.createSearch();
  return scan(data, true, (cells, size, side, o) => {
    let ms = 0;
    const original = Object.getOwnPropertyDescriptor(performance, 'now');
    Object.defineProperty(performance, 'now', { configurable: true, value: () => ms += .5 });
    try { return { ...choose(cells, size, side, o), ms: Math.round(ms) }; }
    finally {
      if (original) Object.defineProperty(performance, 'now', original);
      else delete performance.now;
    }
  });
}

test('a complete controlled-clock review catches D7 and distinguishes direct and paired outcomes', async () => {
  const s = await controlledScan(midgame);
  assert.ok(s.checked.length <= 4);
  const r = report(midgame, s.results), row = r.rows[17];
  assert.deepEqual([row.move, row.best, row.beforeWinner, row.afterWinner, row.lostWin], [45, 29, 2, 1, true]);
  assert.ok(row.bothKnown);
  assert.ok(r.verification.directPlayed && r.verification.bothKnown);
  for (const key of ['directPlayed', 'bothKnown']) {
    const rows = r.rows.filter(row => row[key]);
    assert.equal(rows.length, r.verification[key]);
    assert.ok(rows.every(row => row.moveStatus === 'confirmed'));
  }
  const en = html({ ...midgame, report: r, deep: true, lang: 'en' });
  assert.ok(en.includes('Direct proof ' + r.verification.directPlayed));
  assert.ok(en.includes('Both positions proven ' + r.verification.bothKnown));
});

const plain = (cells, size, side, o) => o.timeMs === 350 ? reading(1, 2, o.timeMs) : reading(0, 1, o.timeMs);
test('a later proof after the move never inflates the measured played-move count', () => {
  const first = reading(1, 2, 350, 2), child = reading(2, 2, 350, 1);
  const played = { index: game.moves[1], score: -750000, proven: 1, proofType: 'search', pv: [game.moves[1]] };
  for (const [result, direct] of [[first, false], [{ ...first, played, raw: first }, false], [{ ...first, played }, true]]) {
    const r = report(game, [null, result, child]);
    assert.equal(r.rows[1].moveStatus, 'confirmed');
    assert.equal(r.rows[1].directPlayed, direct);
    assert.equal(r.rows[1].bothKnown, true);
    assert.equal(r.verification.directPlayed, Number(direct));
  }
  const disputed = report(game, [null, { ...first, played }, { conflict: true }]);
  assert.equal(disputed.rows[1].moveStatus, 'disputed');
  assert.equal(disputed.verification.directPlayed, 0);
  assert.equal(disputed.verification.bothKnown, 0);
});

test('twelve synthetic reviews keep evidence counts and recheck limits across restoration', async () => {
  const { audit, extended } = require('./corpus24.cjs');
  const boards = [...audit(), ...extended(31).filter(p => p.wins !== null).slice(0, 9)];
  let total = 0, direct = 0, both = 0, confirmed = 0, rated = 0, rechecks = 0;
  for (const board of boards) {
    // Construct a legal prefix from the labelled board, alternating by
    // colour in scan order. Only the last decision has an oracle label.
    const moves = [];
    for (let k = 0; k < board.cells.length - board.empty; k++) {
      const i = board.cells.findIndex((v, i) => v === 1 + k % 2 && !moves.includes(i));
      assert.ok(i >= 0);
      moves.push(i);
    }
    const data = { ...game, moves: moves.concat(board.played) };
    const s = await controlledScan(data);
    assert.ok(s.checked.length <= 4);
    const r = report(data, s.results);
    const row = r.rows.at(-1), expected = board.wins.includes(board.played) ? board.side : 3 - board.side;
    if (row.afterWinner) assert.equal(row.afterWinner, expected);
    if (row.beforeWinner) assert.equal(row.beforeWinner, board.wins.length ? board.side : 3 - board.side);
    assert.equal(r.audit.disputed, 0);
    assert.equal(r.verification.directPlayed, r.rows.filter(x => x.directPlayed).length);
    assert.equal(r.verification.bothKnown, r.rows.filter(x => x.bothKnown).length);
    total += r.audit.total;
    confirmed += r.audit.confirmed;
    direct += r.verification.directPlayed;
    both += r.verification.bothKnown;
    rated += r.coverage.rated;
    rechecks += s.checked.length;
  }
  assert.equal(boards.length, 12);
  assert.equal(total, 231);
  assert.ok(rechecks <= 48);
  assert.ok(confirmed >= 82 && direct >= 66 && both >= 57 && rated >= 26,
    JSON.stringify({ confirmed, direct, both, rated }));
});

function reject(s, edit) {
  const bad = structuredClone(s);
  edit(bad);
  assert.equal(validate(game, bad), null);
  assert.throws(() => create(game, [], () => {}, { resume: bad }), /history|recheck/i);
}
test('manual history binds every transition to its successor, even without automatic checks', async () => {
  const s = await scan(game, false, plain);
  s.results[1] = promote(s.results[1], reading(6, 6, 5000), true);
  assert.ok(validate(game, s));
  for (const edit of [{ next: 8 }, { nextDepth: 5 }, { nextScore: 252 },
    { next: 8, nextBudgetMs: 10000, nextWinner: 2, nextScore: 750000 }]) {
    reject(s, bad => Object.assign(bad.results[1].history[0], edit));
  }
  s.results[1] = promote(s.results[1], reading(9, 7, 10000), true);
  s.results[1] = promote(s.results[1], reading(8, 2, 350, 2));
  assert.ok(validate(game, s));
  assert.equal(s.results[1].raw.index, 9);
  assert.equal(s.results[1].history.at(-1).next, 8);
  for (const edit of [{ index: 8 }, { budgetMs: 2000 }, { score: 11 }, { depth: 4 }]) {
    reject(s, bad => Object.assign(bad.results[1].history[1], edit));
  }
  reject(s, bad => { bad.results[1].history.at(-1).next = 9; });
});

test('matching copies of a discarded proof cannot justify keeping an estimate', async () => {
  const s = await scan(game, true, plain);
  const k = 1, j = s.checks.indexOf(k);
  assert.equal(s.results[k].recheck.kept, true);
  reject(s, bad => {
    Object.assign(bad.results[k].recheck, { finalWinner: 2, finalScore: 750000 });
    Object.assign(bad.checkPlan[j].receipt.attempt, { winner: 2, score: 750000 });
  });
  reject(s, bad => {
    bad.results[k].recheck.finalDepth = 4;
    bad.checkPlan[j].receipt.attempt.depth = 4;
  });
  reject(s, bad => { bad.checkPlan[j].receipt.first.width = 3; });
  reject(s, bad => { bad.checkPlan[j].receipt.attempt.plies = 49; });
  reject(s, bad => {
    const { first, attempt } = bad.checkPlan[j].receipt;
    for (const row of [first, attempt]) {
      for (const key of ['solved', 'width', 'plies', 'support']) delete row[key];
    }
  });
  s.results[k] = promote(s.results[k], reading(6, 6, 5000), true);
  assert.ok(validate(game, s));
  reject(s, bad => { bad.results[k].history[0].index = 4; });
});
