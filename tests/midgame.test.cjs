'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseMove } = require('../src/ai.js');
const { wide, verifyPlan } = require('./midgame.cjs');

test('independent middlegames have one winning move and a verified counterattack on each recorded error', t => {
  let tick = 0, responses = 0;
  t.mock.method(performance, 'now', () => ++tick);
  for (const size of [9, 11, 13]) for (const side of [1, 2]) {
    const cases = wide.filter(p => p.size === size && p.side === side);
    assert.equal(cases.length, 2);
    for (const { cells, played, wins: [key] } of cases) {
      const before = cells.slice();
      const play = chooseMove(cells, size, side, { level: 'hard', timeMs: 350 });
      const scan = chooseMove(cells, size, side, { level: 'hard', timeMs: 350, analysis: true, played });
      for (const answer of [play, scan]) {
        assert.equal(answer.index, key);
        assert.equal(answer.proven, side);
      }
      assert.equal(scan.played.index, played);
      assert.equal(scan.played.proven, 3 - side);
      const after = cells.slice();
      after[played] = side;
      for (const [board, player, first, pairs] of [
        [cells, side, key, scan.pairs],
        [after, 3 - side, scan.played.pv[1], scan.played.pairs]
      ]) {
        assert.ok(pairs.every(pair => pair.length === 2));
        verifyPlan(board, size, player, [first, ...pairs.flat()]);
        responses += 2 ** pairs.length;
      }
      assert.deepEqual(cells, before);
    }
  }
  t.diagnostic(JSON.stringify({ positions: wide.length, verifiedPairSelections: responses }));
});
