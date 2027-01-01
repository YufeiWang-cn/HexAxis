'use strict';
// node tests/strength23.cjs [--compare]
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { validAnalysis } = require('../src/engine.js');
const { positions27 } = require('./corpus22.cjs');
const { audit, interruptions, holdout, widePositions } = require('./corpus23.cjs');

// Use matching contexts for both revisions in the optional local comparison.
// The ordinary benchmark reads only the working tree, including on shallow CI.
function loadScripts(commit) {
  const { execFileSync } = require('node:child_process');
  const vm = require('node:vm');
  const context = vm.createContext({ performance });
  function read(file) {
    if (!commit) return require('node:fs').readFileSync(require.resolve('../' + file), 'utf8');
    try {
      return execFileSync('git', ['show', commit + ':' + file],
        { cwd: __dirname, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_NO_LAZY_FETCH: '1' } });
    } catch (error) {
      throw new Error('--compare needs Git and the local v2.2.0 commit (1bd92e4). ' +
        'Omit --compare to run the current version alone.', { cause: error });
    }
  }
  const modules = ['rules', 'search', 'resistance', 'virtual'];
  if (read('src/worker.js').includes("'schedule.js'")) modules.push('schedule');
  for (const name of [...modules, 'ai']) {
    const filename = 'src/' + name + '.js';
    vm.runInContext(read(filename), context, { filename });
  }
  return context.HexAI;
}

// Every call starts cold. A known winner after one move is not necessarily
// the root winner, so check both statements against their respective labels.
function search(engine, position, analysis, { timeMs = 350, cap, step = .1 }) {
  const { size, cells, side, seed, wins } = position;
  const played = analysis ? position.played : undefined;
  const label = [seed, analysis ? 'analysis' : 'play', timeMs, cap, step].join('/');
  const before = cells.slice();
  const original = Object.getOwnPropertyDescriptor(performance, 'now');
  let elapsed = 0;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => (elapsed += step) });
  let result;
  try {
    result = engine.chooseMove(cells, size, side,
      { level: 'hard', timeMs, analysis, played, frontierNodeLimit: cap });
  } finally {
    if (original) Object.defineProperty(performance, 'now', original);
    else delete performance.now;
  }
  assert.deepEqual(cells, before, label);
  assert.equal(cells[result.index], 0, label);
  assert.equal(result.budgetMs, timeMs, label);
  if (analysis) assert.ok(validAnalysis(result, cells, side, played), label);
  if (cap != null) assert.ok(result.stats.bitNodes <= cap, label);
  if (position.must) {
    assert.equal(result.stats.mustPlay, position.must.length, label);
    for (const index of position.must) {
      assert.ok(result.proofs?.some(p => p.index === index && p.proven === 3 - side), label);
    }
  }
  if (result.proven) assert.equal(result.proven, wins.length ? side : 3 - side, label);
  for (const line of [result, result.played, ...result.candidates, ...(result.proofs || [])]) {
    if (!line?.proven) continue;
    assert.equal(cells[line.index], 0, label);
    assert.equal(line.proven, wins.includes(line.index) ? side : 3 - side, label);
  }
  return result;
}

function measure(engine = ai) {
  const rows = [];
  function run(group, positions, profiles, modes = [false, true]) {
    for (const analysis of modes) {
      let previous;
      for (const profile of profiles) {
        const { timeMs = 350, cap = '-', step = .1 } = profile;
        const row = { group, mode: analysis ? 'analysis' : 'play', timeMs, cap, step,
          positions: positions.length, winnable: 0, winningPicks: 0, gains: 0, regressions: 0,
          rootProofs: 0, requested: 0, playedProofs: 0, childProofs: 0, bitNodes: 0, elapsedMs: 0, missed: [] };
        const picked = new Set();
        const start = process.hrtime.bigint();
        for (const board of positions) {
          const { seed, wins } = board;
          const result = search(engine, board, analysis, profile);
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
          if (analysis && board.played !== undefined) row.requested++;
          if (result.played?.proven) row.playedProofs++;
          row.childProofs += result.proofs?.length || 0;
          row.bitNodes += result.stats.bitNodes;
        }
        row.elapsedMs = Math.round(Number(process.hrtime.bigint() - start) / 1e6);
        rows.push(row);
        previous = picked;
      }
    }
  }
  // Change one variable at a time. Compare time budgets, clock read costs
  // and shared frontier caps in separate groups, from less to more work.
  run('audit28', audit(), [350, 800, 2000].map(timeMs => ({ timeMs })));
  const known = [...positions27('regressions')];
  run('clock27', known, [1, .5, .25].map(step => ({ step })));
  const work = [{ cap: 4096 }, { cap: 131072 }];
  run('known27', known, work);
  for (const empty of [28, 29, 30]) run('holdout' + empty, holdout(empty), work);
  run('wide', widePositions(), work);
  for (const board of interruptions()) run('stop' + board.empty, [board], [board.profile], [true]);
  return rows;
}

// Counts are across calls, including repeated positions with other budgets.
function totals(rows) {
  const counts = { calls: 0, winnable: 0, winningPicks: 0, gains: 0, regressions: 0,
    rootProofs: 0, requested: 0, playedProofs: 0, childProofs: 0 };
  for (const row of rows) {
    for (const key of Object.keys(counts)) counts[key] += key === 'calls' ? row.positions : row[key];
  }
  return counts;
}

module.exports = { search, measure, totals };
if (require.main === module) {
  const show = (name, engine) => {
    const rows = measure(engine);
    console.log(name, totals(rows));
    console.table(rows);
  };
  const compare = process.argv.includes('--compare');
  if (compare) show('v2.2.0', loadScripts('1bd92e4041cff6f967a598b103392391b2ce5109'));
  show('current', compare ? loadScripts() : ai);
}
