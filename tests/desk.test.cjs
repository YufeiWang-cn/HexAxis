'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

function setup() {
  const elements = new Map(), reports = [];
  function id(name) {
    if (!elements.has(name)) elements.set(name, { setAttribute() {}, addEventListener() {},
      querySelector() { return {}; }, parentElement: {} });
    return elements.get(name);
  }
  const page = {
    HexUI: { id, t: key => key },
    HexEngine: require('../src/engine.js'),
    HexArchive: { create: () => ({ read: async () => ({}) }) },
    HexReport: { run: data => { reports.push(data); } },
    document: { addEventListener() {} }, window: { addEventListener() {} }
  };
  runInNewContext(readFileSync(require.resolve('../src/desk.js'), 'utf8'), page);
  const match = { options: { size: 5, pieRule: false }, moves: [1, 2, 4], times: [], cursor: 2, state: {} };
  let insight;
  const desk = page.HexDesk.create({ session: { match, notes: {} }, insight: () => insight,
    openDialog: name => { id(name).open = true; } });
  return { desk, match, remember(result) { insight = result; desk.update({}); },
    async report() {
      id('reportOpen').onclick();
      await new Promise(resolve => setImmediate(resolve));
      return reports.at(-1).analyses[match.cursor];
    } };
}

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
