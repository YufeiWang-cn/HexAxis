'use strict';
// node tests/strength24.cjs [--compare]
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { validAnalysis } = require('../src/engine.js');
const { search } = require('./strength23.cjs');
const { positions27 } = require('./corpus22.cjs');
const { audit, extended, cacheBoard } = require('./corpus24.cjs');

// Same script environment for the published revision and the working tree.
// No history is required by CI. The optional comparison never fetches it.
function scripts(commit) {
  const { execFileSync } = require('node:child_process');
  const vm = require('node:vm');
  // Keep the classic scripts in a private registry. Avoid a context
  // proxy on every global read inside a multi-million-node comparison.
  const context = {};
  function read(file) {
    if (!commit) return require('node:fs').readFileSync(require.resolve('../' + file), 'utf8');
    try {
      return execFileSync('git', ['show', commit + ':' + file], {
        cwd: __dirname, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_NO_LAZY_FETCH: '1' }
      });
    } catch (error) {
      throw new Error('--compare needs Git and the local commit ' + commit.slice(0, 7) + '. ' +
        'Omit --compare to run the current version alone.', { cause: error });
    }
  }
  const modules = ['rules', 'search', 'resistance', 'virtual'];
  if (read('src/worker.js').includes("'schedule.js'")) modules.push('schedule');
  for (const name of [...modules, 'ai']) {
    const filename = 'src/' + name + '.js';
    const load = vm.compileFunction(read(filename), ['globalThis', 'module'], { filename });
    load(context, undefined);
  }
  return context.HexAI;
}

// No reference labels exist for these boards. Check only structure,
// legality, input preservation and the shared cap. Never count claims
// from this run toward correct moves or verified proofs.
function pressure(engine, positions) {
  const timeMs = 350, cap = 32768;
  const stats = { positions: positions.length, timeMs, cap, bitNodes: 0,
    reachedCap: 0, claimedRoots: 0, claimedPlayed: 0 };
  const original = Object.getOwnPropertyDescriptor(performance, 'now');
  let time;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => (time += .1) });
  const durations = [];
  try {
    for (const { seed, size, cells, side, played, wins } of positions) {
      assert.equal(wins, null);
      const before = cells.slice();
      time = 0;
      const start = process.hrtime.bigint();
      const result = engine.chooseMove(cells, size, side,
        { level: 'hard', analysis: true, timeMs, played, frontierNodeLimit: cap });
      durations.push(Number(process.hrtime.bigint() - start) / 1e6);
      const label = 'pressure ' + seed;
      assert.deepEqual(cells, before, label);
      assert.equal(result.budgetMs, timeMs, label);
      assert.ok(validAnalysis(result, cells, side, played), label);
      assert.ok(result.stats.bitNodes >= 0 && result.stats.bitNodes <= cap, label);
      stats.bitNodes += result.stats.bitNodes;
      if (result.stats.bitNodes === cap) stats.reachedCap++;
      if (result.proven) stats.claimedRoots++;
      if (result.played?.proven) stats.claimedPlayed++;
    }
  } finally {
    if (original) Object.defineProperty(performance, 'now', original);
    else delete performance.now;
  }
  return { ...stats, ...timing(durations) };
}

// Observations on this host. The clock read cost is fixed independently
// of CPU speed, so these timings are not real-time search guarantees.
function timing(durations) {
  durations.sort((a, b) => a - b);
  return { elapsedMs: Math.round(durations.reduce((sum, d) => sum + d, 0)),
    p95Ms: Math.ceil(durations[Math.ceil(.95 * durations.length) - 1]) };
}

function warmCache(engine) {
  const board = cacheBoard();
  const shared = { chooseMove: engine.createSearch() };
  function run(instance, timeMs) {
    const result = search(instance, board, true, { timeMs, step: .5 });
    return { timeMs, index: result.index, proven: result.proven ?? null, played: result.played?.proven ?? null,
      bitNodes: result.stats.bitNodes, reusedProofs: result.stats.reusedProofs ?? 0 };
  }
  return { cold: run(engine, 350), long: run(shared, 2000), warm: run(shared, 350) };
}

function measure(engine = ai) {
  const rows = [], trace = [];
  function run(group, positions, profiles, modes = [true]) {
    for (const analysis of modes) {
      let previous;
      for (const profile of profiles) {
        const { timeMs = 350, step = .1, cap = '-' } = profile;
        const row = { group, mode: analysis ? 'analysis' : 'play', timeMs, step, cap,
          calls: positions.length, winnable: 0, winningPicks: 0, gains: 0, regressions: 0,
          rootProofs: 0, requested: 0, playedProofs: 0, bitNodes: 0, childProbes: 0,
          playedProbes: 0, missed: [] };
        const picked = new Set(), durations = [];
        for (const board of positions) {
          const { seed, wins } = board;
          assert.ok(Array.isArray(wins), 'Missing labels for ' + seed);
          const start = process.hrtime.bigint();
          const result = search(engine, board, analysis, profile);
          durations.push(Number(process.hrtime.bigint() - start) / 1e6);
          if (wins.length) row.winnable++;
          if (wins.includes(result.index)) {
            picked.add(seed);
            row.winningPicks++;
            if (previous && !previous.has(seed)) row.gains++;
          } else if (wins.length) {
            row.missed.push(seed);
            if (previous?.has(seed)) row.regressions++;
          }
          if (result.proven) row.rootProofs++;
          if (analysis) row.requested++;
          if (result.played?.proven) row.playedProofs++;
          row.bitNodes += result.stats.bitNodes;
          row.childProbes += result.stats.childProbes;
          row.playedProbes += result.stats.playedProbes ?? 0;
          if (group === 'audit' || seed === 259002) {
            trace.push({ seed, mode: row.mode, timeMs, index: result.index,
              wins: wins.includes(result.index), depth: result.depth,
              probes: result.stats.childProbes, proven: result.proven ?? null });
          }
        }
        rows.push({ ...row, ...timing(durations) });
        previous = picked;
      }
    }
  }
  const previous = ['audit', 'holdout', 'regressions'].flatMap(group => [...positions27(group)]);
  run('played27', previous.map(p => ({ ...p, played: p.cells.indexOf(0) })), [{}]);
  const budgets = [350, 800, 2000];
  run('audit', audit(), budgets.map(timeMs => ({ timeMs, step: .5 })), [false, true]);
  const retried = [28, 29, 30].flatMap(empty => extended(empty));
  const known = board => board.wins !== null;
  run('retried', retried.filter(known), budgets.map(timeMs => ({ timeMs })));
  const wider = extended(31);
  run('holdout31', wider.filter(known), [{ cap: 4096 }, { cap: 131072 }], [false, true]);
  return { rows, trace, excluded31: wider.filter(p => !known(p)).length,
    pressure: pressure(engine, retried.filter(p => !known(p))), cache: warmCache(engine) };
}

function totals(rows) {
  const counts = { calls: 0, winnable: 0, winningPicks: 0, gains: 0, regressions: 0,
    rootProofs: 0, requested: 0, playedProofs: 0, bitNodes: 0, childProbes: 0, playedProbes: 0 };
  for (const row of rows) for (const key of Object.keys(counts)) counts[key] += row[key];
  return counts;
}

module.exports = { measure, totals, warmCache, scripts, pressure };
if (require.main === module) {
  const show = (name, engine) => {
    const { rows, trace, excluded31, pressure, cache } = measure(engine);
    console.log(name, totals(rows));
    console.table(rows);
    console.table(trace);
    console.log({ excluded31, pressure, cache });
  };
  const compare = process.argv.includes('--compare');
  if (compare) show('v2.3.0', scripts('81d71e0865a29d1bdd70017fc00faa0603981d1f'));
  show('current', compare ? scripts() : ai);
}
