'use strict';
// node tests/strength27.cjs [--compare] uses a cold search per request.
// Only --compare needs the v2.6.0 commit locally. No network or game files.
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { search } = require('./strength23.cjs');
const { scripts } = require('./strength24.cjs');
const { baseline } = require('./corpus25.cjs');
const { audit } = require('./corpus23.cjs');
const { corpus } = require('./corpus27.cjs');

const revision = '38d66dd0ef86c72cccd4b6f279cbd4bd446fbb65';
const known = p => p.wins !== null;

function totals(boards) {
  const count = { boards: boards.filter(known).length, unknown: boards.filter(p => !known(p)).length,
    requests: 0, winnable: 0, wins: 0, unique: 0, only: 0, roots: 0, played: 0, both: 0,
    attempts: 0, resolved: 0, childNodes: 0, bits: 0 };
  return { count, check(p, r) {
    count.requests++;
    if (p.wins.length) {
      count.winnable++;
      if (p.wins.includes(r.index)) count.wins++;
      if (p.wins.length === 1) {
        count.unique++;
        if (r.index === p.wins[0]) count.only++;
      }
    }
    if (r.proven) count.roots++;
    if (r.played?.proven) count.played++;
    if (r.played?.proven && r.proven) count.both++;
    count.bits += r.stats.bitNodes;
    const c = r.stats.childReview;
    if (!c) return;
    assert.equal(c.remaining, p.empty - 1);
    assert.equal(c.index, p.played);
    assert.ok(c.nodes <= r.nodes && c.bitNodes <= r.stats.bitNodes);
    assert.ok(c.bitNodes <= (c.limit ?? 8192) && c.budgetMs <= Math.min(90, r.budgetMs / 2));
    if (c.proven) {
      assert.equal(c.proven, r.played.proven);
      count.resolved++;
    }
    count.attempts++;
    count.childNodes += c.nodes;
  } };
}

function wide(engine, boards) {
  const { count, check } = totals(boards);
  for (const p of boards.filter(known)) {
    for (let played = 0; played < p.cells.length; played++) {
      if (p.cells[played]) continue;
      const request = { ...p, played };
      check(request, search(engine, request, true, { timeMs: 350 }));
    }
  }
  return count;
}

function middle(engine, boards) {
  const { count, check } = totals(boards);
  for (const p of boards.filter(known)) {
    for (const analysis of [false, true]) for (const timeMs of [350, 800, 2000]) {
      check(p, search(engine, p, analysis, { timeMs, step: 1 }));
    }
  }
  return count;
}

function challenges(engine) {
  const pool = [...baseline(), ...audit()];
  const boards = [61359, 82152, 61215].map(seed => pool.find(p => p.seed === seed));
  const [a, b, c] = boards;
  const { count, check } = totals(boards);
  for (const analysis of [false, true]) {
    const p = { ...a, played: 0 }, q = { ...b, played: 1 };
    for (const step of [1, 1.3]) for (const timeMs of [350, 700, 800, 2000]) {
      check(p, search(engine, p, analysis, { step, timeMs }));
    }
    check(q, search(engine, q, analysis, { step: 1, timeMs: analysis ? 1600 : 1170 }));
  }
  const must = [23, 27, 32, 33, 34, 39, 42];
  for (let i = 0; i < c.cells.length; i++) {
    if (c.cells[i] || must.includes(i)) continue;
    const request = { ...c, played: i };
    for (const timeMs of [350, 800]) check(request, search(engine, request, true, { timeMs, step: 1 }));
  }
  return count;
}

function measure(engine = ai) {
  const { audit33, audit34, holdout34, mid27, mid28 } = corpus();
  return { challenges: challenges(engine), middle: middle(engine, mid27.concat(mid28)),
    audit33: wide(engine, audit33), audit34: wide(engine, audit34), holdout34: wide(engine, holdout34) };
}
module.exports = { measure, wide, middle };

if (require.main === module) {
  if (process.argv.includes('--compare')) console.log('v2.6.0', JSON.stringify(measure(scripts(revision))));
  console.log('current', JSON.stringify(measure()));
}
