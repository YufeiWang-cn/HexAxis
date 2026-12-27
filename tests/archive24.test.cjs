'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const deep = require('../src/deep.js');
const { validate } = require('../src/archive.js');
const { promote } = require('../src/engine.js');

const data = { size: 7, moves: [24, 23, 17], pieRule: false };
function sample(index, depth, budgetMs) {
  const c = { index, score: -252, pv: [index] };
  return { ...c, candidates: [c], depth, budgetMs, ms: 12, nodes: 100 };
}
async function scan(mode) {
  const job = deep.create(data, [], () => {}, { lanes: 1, createEngine: () => ({
    close() {},
    async run(cells, size, side, o) {
      const repeat = o.timeMs > 350;
      return { ...sample(repeat ? 0 : 1, repeat ? mode === 'kept' ? 1 : 3 : 2,
        repeat && mode === 'limited' ? 650 : o.timeMs),
        ...(repeat && mode === 'limited' ? { limited: true } : {}) };
    }
  }) });
  job.start(350, true);
  await new Promise(resolve => setImmediate(resolve));
  return job.snapshot();
}

test('recheck summaries must match both archived searches, including retained and main-thread runs', async () => {
  for (const mode of ['adopted', 'kept', 'limited']) {
    const s = await scan(mode);
    const k = s.checked[0], row = s.results[k];
    assert.equal(s.status, 'complete');
    assert.equal(row.recheck.kept, mode === 'kept');
    assert.ok(validate(data, structuredClone(s)));
    for (const edit of [{ finalBest: 3 }, { finalScore: 750000 }, { finalWinner: 1 },
      { finalDepth: 20 }, { budgetMs: 1967 }, { kept: !row.recheck.kept }]) {
      const bad = structuredClone(s);
      Object.assign(bad.results[k].recheck, edit);
      assert.equal(validate(data, bad), null, mode + JSON.stringify(edit));
      assert.throws(() => deep.create(data, [], () => {}, { resume: bad }), /recheck/i);
    }
    const manual = structuredClone(s);
    manual.results[k] = promote(manual.results[k], sample(6, 8, 5000), true);
    assert.ok(validate(data, manual));
    for (const edit of [{ next: 8 }, { nextScore: 99000 }, { nextWinner: 1 }, { nextDepth: 7 }]) {
      const bad = structuredClone(manual);
      Object.assign(bad.results[k].history[0], edit);
      assert.equal(validate(data, bad), null, JSON.stringify(edit));
      assert.throws(() => deep.create(data, [], () => {}, { resume: bad }), /recheck/i);
    }
    const changed = structuredClone(manual);
    Object.assign(changed.results[k], sample(8, 8, 5000));
    assert.equal(validate(data, changed), null);
    const forged = structuredClone(manual);
    const receipt = forged.checkPlan[forged.checks.indexOf(k)].receipt;
    receipt[receipt.kept ? 'first' : 'attempt'].winner = 1;
    forged.results[k].recheck[receipt.kept ? 'initialWinner' : 'finalWinner'] = 1;
    assert.equal(validate(data, forged), null);
    manual.results[k].recheck.finalBest = 6;
    assert.equal(validate(data, manual), null);
  }
});

test('missing receipts, edited selected measurements or a mismatched first pass cannot restore', async () => {
  const s = await scan('adopted');
  const k = s.checked[0], index = s.checks.indexOf(k);
  const a = structuredClone(s);
  delete a.checkPlan[index].receipt;
  assert.equal(validate(data, a), null);
  const b = structuredClone(s);
  b.results[k].score = b.results[k].candidates[0].score = 999;
  assert.equal(validate(data, b), null);
  const c = structuredClone(s);
  c.results[k].recheck.initialScore = c.checkPlan[index].initialScore = 77;
  assert.equal(validate(data, c), null);
});
