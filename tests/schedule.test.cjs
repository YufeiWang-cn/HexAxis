'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { SearchBudget, settings, probePlan, replyPlan } = require('../src/schedule.js');

test('ranking leaves time to resume probes without changing the root deadline', () => {
  const budget = new SearchBudget(100, { timeMs: 400 }, settings.hard, 81, 31);
  assert.equal(budget.rankingDeadline(1, false), 280);
  assert.equal(budget.rankingDeadline(2, false), 244);
  assert.equal(budget.rankingDeadline(2, true), 340);
  assert.equal(budget.rankingDeadline(3, true), null);
  assert.equal(budget.deadline, 500);
  const short = new SearchBudget(0, { timeMs: 120 }, settings.hard, 81, 31);
  assert.equal(short.rankingDeadline(1, true), null);
});

const ranked = (...moves) => Object.freeze(moves.map(index => Object.freeze({ index })));

test('a narrow static review reserves a place for a played move outside the leading pair', () => {
  const leaders = ranked(4, 7, 9);
  const request = {
    result: { index: 4, depth: 0, pv: [4], candidates: leaders },
    fallback: leaders, previousLeaders: [], leaders, challenger: -1, tactical: -1,
    mustPlay: Object.freeze([4, 9, 12]), played: 12, remaining: 29, restriction: true,
    extended: true, early: false, frontierCap: 32768
  };
  const plan = probePlan(request);
  assert.deepEqual(plan.queue, [4, 7, 12, 9]);
  assert.equal(plan.limit, 4);
  assert.equal(plan.share, .85);
  assert.equal(plan.split, false);
  plan.queue.shift();
  assert.equal(probePlan(request).queue[0], 4);
  const wide = probePlan({ ...request, early: true, tactical: 6, mustPlay: [...Array(12).keys()] });
  assert.equal(wide.split, true);
  assert.equal(wide.share, .9);
  assert.deepEqual(wide.queue.slice(0, 4), [6, 12, 4, 4]);
});

test('one forced block takes priority and smaller forced sets keep every defense', () => {
  const leaders = ranked(8, 3, 5);
  assert.deepEqual(replyPlan(0, [1, 5], leaders), { forced: [0], replies: [0] });
  assert.deepEqual(replyPlan(-1, [1, 5, 3], leaders), { forced: [1, 5, 3], replies: [3, 5, 1] });
  assert.deepEqual(replyPlan(-1, [...Array(10).keys()], leaders), { forced: [], replies: [8, 3] });
});
