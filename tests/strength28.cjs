'use strict';
// node tests/strength28.cjs [--compare]. The optional comparison reads
// the local v2.7.0 commit only. All positions are synthetic and start cold.
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { validAnalysis } = require('../src/engine.js');
const { search } = require('./strength23.cjs');
const { scripts } = require('./strength24.cjs');
const { baseline } = require('./corpus25.cjs');
const { audit } = require('./corpus23.cjs');
const { corpus } = require('./corpus28.cjs');

const revision = '263e4c5c933528eb5b9af43ed58216621a8956ba';
function tally() {
  return { calls: 0, winnable: 0, hits: 0, roots: 0, played: 0, both: 0, attempts: 0,
    resolved: 0, nodes: 0, childNodes: 0, bits: 0 };
}

function add(row, p, r) {
  row.calls++;
  if (p.wins.length) row.winnable++;
  if (p.wins.includes(r.index)) row.hits++;
  if (r.proven) row.roots++;
  if (r.played?.proven) row.played++;
  if (r.proven && r.played?.proven) row.both++;
  row.nodes += r.nodes;
  row.bits += r.stats.bitNodes;
  const c = r.stats.childReview;
  if (!c) return;
  assert.equal(c.index, p.played);
  assert.equal(c.remaining, p.empty - 1);
  assert.ok(c.budgetMs <= r.budgetMs / 2 && c.budgetMs <= 90);
  assert.ok(c.nodes <= r.nodes && c.bitNodes <= c.nodes && c.bitNodes <= c.limit && c.limit <= 32768);
  assert.equal(c.bitNodes, r.stats.bitNodes);
  row.attempts++;
  row.childNodes += c.nodes;
  if (c.proven) {
    assert.equal(c.proven, r.played.proven);
    row.resolved++;
  }
}

function wide(engine, boards) {
  const total = tally(), sizes = {}, kinds = {}, misses = {}, incomplete = {};
  const coverage = { winning: 0, winsProven: 0, lossesProven: 0, zeroWins: [], unpaired: {} };
  let unknown = 0;
  for (const p of boards) {
    if (!p.wins) {
      // Unlabelled positions cannot support an accuracy claim. Check the
      // external API and resource envelope without inventing a winner.
      unknown++;
      const before = p.cells.slice();
      const r = engine.chooseMove(p.cells, p.size, p.side, { level: 'hard', timeMs: 20,
        analysis: true, played: p.played, frontierNodeLimit: 8192 });
      assert.deepEqual(p.cells, before);
      assert.ok(validAnalysis(r, p.cells, p.side, p.played));
      assert.ok(r.stats.bitNodes <= 8192 && r.budgetMs === 20);
      assert.ok(!r.stats.childReview || r.stats.childReview.limit <= 8192);
      continue;
    }
    const kind = !p.wins.length ? 'lost' : p.wins.length === p.empty ? 'all' :
      p.wins.length === 1 ? 'unique' : 'mixed';
    const size = sizes[p.size] ??= tally(), group = kinds[kind] ??= tally();
    const before = coverage.winsProven;
    coverage.winning += p.wins.length;
    for (const [played, cell] of p.cells.entries()) {
      if (cell) continue;
      const request = { ...p, played };
      const r = search(engine, request, true, {});
      for (const row of [total, size, group]) add(row, request, r);
      if (!r.played?.proven) (misses[p.seed] ??= []).push(played);
      else if (p.wins.includes(played)) coverage.winsProven++;
      else coverage.lossesProven++;
      if (!r.proven || !r.played?.proven) {
        incomplete[p.seed] = (incomplete[p.seed] || 0) + 1;
        (coverage.unpaired[p.seed] ??= []).push(played);
      }
    }
    if (p.wins.length && before === coverage.winsProven) coverage.zeroWins.push(p.seed);
  }
  return { ...total, unknown, sizes, kinds, misses, incomplete, coverage };
}

function races(engine) {
  const pool = [...baseline(), ...audit()];
  const rows = {};
  for (const seed of [61215, 82255]) for (const [step, timeMs] of [[1, 350], [1.3, 800], [1, 1600]]) {
    const p = pool.find(b => b.seed === seed);
    const row = rows[seed + '/' + timeMs] = tally();
    for (const [played, cell] of p.cells.entries()) {
      if (cell) continue;
      const request = { ...p, played };
      add(row, request, search(engine, request, true, { step, timeMs }));
    }
  }
  return rows;
}

// Separately sweep play without an actual move. Include only positions
// with at least one winning and one losing choice, deduplicated by seed.
function play(engine) {
  const games = new Map();
  for (const p of [...baseline(), ...require('./corpus26.cjs').holdout(),
    ...require('./corpus27.cjs').corpus().mid27]) {
    if (p.size === 7 && p.cells.filter(c => !c).length === 27 && p.wins?.length && p.wins.length < 27) {
      games.set(p.seed, p);
    }
  }
  const total = tally(), missed = [];
  for (const p of games.values()) {
    for (const step of [.5, .7, 1]) for (const timeMs of [350, 800, 1170, 1600, 2000]) {
      const r = search(engine, p, false, { step, timeMs });
      add(total, p, r);
      if (!p.wins.includes(r.index)) missed.push([p.seed, step, timeMs, r.index]);
    }
  }
  return { positions: games.size, ...total, missed };
}

function measure(engine = ai) {
  const out = { races: races(engine) };
  for (const [name, boards] of Object.entries(corpus())) out[name] = wide(engine, boards);
  return out;
}

module.exports = { measure, wide, races, play };
if (require.main === module) {
  const run = process.argv.includes('--play') ? play : measure;
  if (process.argv.includes('--compare')) console.log('v2.7.0', JSON.stringify(run(scripts(revision))));
  console.log('current', JSON.stringify(run(ai)));
}
