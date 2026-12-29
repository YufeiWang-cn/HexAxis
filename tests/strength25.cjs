'use strict';
// node tests/strength25.cjs [--compare] [--full]
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { search } = require('./strength23.cjs');
const { scripts } = require('./strength24.cjs');
const { audit, holdout } = require('./corpus23.cjs');
const { baseline, extension } = require('./corpus25.cjs');

const revision = 'b8aebe6121676be11e08e3d2eaee6cb53575ce33';

// Measure direct evidence only. A forced loss at the root or a verdict
// inferred from the next board does not fill the played column here.
function sweep(engine, positions) {
  const count = { boards: positions.length, calls: 0, roots: 0, played: 0, both: 0, complete: 0,
    first: 0, winnable: 0, winningPicks: 0, unique: 0, uniquePicks: 0, nodes: 0 };
  const misses = [];
  for (const board of positions) {
    const { cells, wins, seed } = board;
    assert.ok(Array.isArray(wins), 'Missing labels for ' + seed);
    let missing = 0;
    for (let played = 0; played < cells.length; played++) {
      if (cells[played]) continue;
      const result = search(engine, { ...board, played }, true, { timeMs: 350, step: .1 });
      count.calls++;
      if (wins.length) count.winnable++;
      if (wins.includes(result.index)) count.winningPicks++;
      if (wins.length === 1) {
        count.unique++;
        if (result.index === wins[0]) count.uniquePicks++;
      }
      if (result.proven) count.roots++;
      if (result.played?.proven) {
        count.played++;
        if (result.proven) count.both++;
        if (played === cells.indexOf(0)) count.first++;
      } else missing++;
      count.nodes += result.stats.bitNodes;
    }
    if (missing) misses.push({ seed, missing });
    else count.complete++;
  }
  return { count, misses: misses.sort((a, b) => b.missing - a.missing) };
}

// Only compare adjacent budgets within a fixed board, mode and clock step.
// Use a new instance for each run to expose regressions a warm cache can hide.
function clocks(engine, positions) {
  const result = { calls: 0, wins: 0, regressions: 0, proven: 0, missed: [] };
  for (const [seed, step, analysis] of [[71335, 1, true], [71335, 1, false],
    [259002, .7, true], [259002, 1.3, false]]) {
    const board = positions.find(p => p.seed === seed);
    let previous = false;
    for (const timeMs of [350, 800, 2000, 5000]) {
      const r = search(engine, { ...board, played: board.cells.indexOf(0) }, analysis, { timeMs, step });
      const won = board.wins.includes(r.index);
      result.calls++;
      if (r.proven) result.proven++;
      if (won) result.wins++;
      else result.missed.push({ seed, analysis, timeMs, index: r.index });
      if (previous && !won) result.regressions++;
      previous = won;
    }
  }
  return result;
}

// A zero-budget diagnostic read isolates what was actually retained.
// Do not compare unrelated PVs if the recommendation changed.
function retention(engine, positions) {
  const group = positions.concat(audit(), ...[28, 29, 30].map(e => holdout(e)));
  const stats = { boards: group.length, comparable: 0, withCarrier: 0, shorter: 0, lostCarrier: 0 };
  for (const p of group) {
    const instance = { chooseMove: engine.createSearch() };
    const board = { ...p, played: p.cells.indexOf(0) };
    search(instance, board, false, { timeMs: 350 });
    const rich = search(instance, board, true, { timeMs: 800 });
    if (!rich.proven) continue;
    const cached = search(instance, board, true, { timeMs: 0 });
    if (rich.index !== cached.index || cached.proven !== rich.proven) continue;
    stats.comparable++;
    if (rich.pv.length > cached.pv.length) stats.shorter++;
    if (rich.carrier?.length) {
      stats.withCarrier++;
      if (!cached.carrier?.length) stats.lostCarrier++;
    }
  }
  return stats;
}

function measure(engine = ai, full = false) {
  const positions = baseline();
  const extra = [31, 32].flatMap(extension);
  const known = extra.filter(p => p.wins !== null);
  const report = { clocks: clocks(engine, positions), retention: retention(engine, positions),
    excluded: extra.length - known.length, extension: sweep(engine, known) };
  if (full) report.baseline = sweep(engine, positions);
  return report;
}

module.exports = { sweep, clocks, retention, measure };

if (require.main === module) {
  const compare = process.argv.includes('--compare');
  const full = process.argv.includes('--full');
  const show = (name, engine) => console.log(name, JSON.stringify(measure(engine, full), null, 2));
  if (compare) show('v2.4.0', scripts(revision));
  show('current', compare ? scripts() : ai);
}
