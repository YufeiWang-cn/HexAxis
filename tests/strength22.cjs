'use strict';
// node tests/strength22.cjs [--compare]
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { validAnalysis } = require('../src/engine.js');
const { positions27, widePositions } = require('./corpus22.cjs');

// Read the released implementation without checking out files, changing
// branches or fetching history. CI only needs the current source tree.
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
      throw new Error('--compare needs Git and the local v2.1.0 commit (c9065b5). ' +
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

// Preserve Hex connectivity under rotation and transpose. Only transposition
// swaps the two players' target edges. These are variants, not new labels.
function transform(board, variant) {
  const { size, cells, side, wins } = board;
  const place = i => {
    const j = variant & 2 ? i % size * size + Math.floor(i / size) : i;
    return variant & 1 ? cells.length - 1 - j : j;
  };
  const color = x => x && variant & 2 ? 3 - x : x;
  const next = cells.slice();
  cells.forEach((value, i) => { next[place(i)] = color(value); });
  return { ...board, cells: next, side: color(side), wins: wins.map(place), played: next.indexOf(0) };
}

function measure(engine = ai, symmetry = false) {
  const audit = [...positions27('audit')], holdout = [...positions27('holdout')];
  const regressions = [...positions27('regressions')], wide = [...widePositions()];
  const all = audit.concat(holdout, regressions, wide);
  assert.equal(new Set(all.map(p => p.cells.join(''))).size, all.length);
  const original = Object.getOwnPropertyDescriptor(performance, 'now');
  let elapsed;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => (elapsed += .1) });
  const results = [];
  function run(group, positions, budgets, frontierNodeLimit) {
    for (const analysis of symmetry ? [true] : [false, true]) {
      let previous = new Set();
      for (const timeMs of budgets) {
        const stats = { group, mode: analysis ? 'analysis' : 'play', timeMs, positions: positions.length,
          winnable: 0, winningPicks: 0, rootProofs: 0, childProofs: 0, playedProofs: 0, regressions: 0,
          bitNodes: 0, cap: frontierNodeLimit ?? '-', elapsedMs: 0, missed: [] };
        const picked = new Set();
        let duration = 0n;
        for (const { cells, side, size, seed, wins, played } of positions) {
          const label = [group, stats.mode, timeMs, seed].join('/');
          const before = cells.slice();
          const requested = analysis ? played : undefined;
          elapsed = 0;
          const start = process.hrtime.bigint();
          const result = engine.chooseMove(cells, size, side,
            { level: 'hard', timeMs, analysis, played: requested, frontierNodeLimit });
          duration += process.hrtime.bigint() - start;
          assert.deepEqual(cells, before, label);
          assert.equal(cells[result.index], 0, label);
          assert.equal(result.budgetMs, timeMs, label);
          if (analysis) assert.ok(validAnalysis(result, cells, side, requested), label);
          if (frontierNodeLimit) assert.ok(result.stats.bitNodes <= frontierNodeLimit, label);
          for (const item of [result, result.played, ...result.candidates, ...(result.proofs || [])]) {
            if (!item?.proven) continue;
            assert.equal(cells[item.index], 0, label);
            assert.equal(item.proven, wins.includes(item.index) ? side : 3 - side, label);
          }
          if (result.proven) {
            assert.equal(result.proven, wins.length ? side : 3 - side, label);
            stats.rootProofs++;
          }
          if (wins.length) stats.winnable++;
          if (wins.includes(result.index)) {
            stats.winningPicks++;
            picked.add(seed);
          } else if (wins.length) {
            stats.missed.push(seed);
            if (previous.has(seed)) stats.regressions++;
          }
          stats.bitNodes += result.stats.bitNodes;
          stats.childProofs += result.proofs?.length || 0;
          if (result.played?.proven) stats.playedProofs++;
        }
        stats.elapsedMs = Math.round(Number(duration) / 1e6);
        results.push(stats);
        previous = picked;
      }
    }
  }
  try {
    if (symmetry) {
      const boards = audit.concat(holdout, regressions);
      for (let variant = 0; variant < 4; variant++) {
        run('orientation' + variant, boards.map(p => transform(p, variant)), [350]);
      }
      return results;
    }
    // Reproduce the original scan, including the absence of a played
    // move. The disjoint holdout also imposes a per-position visit cap.
    run('audit', audit, [350, 800, 2000]);
    run('regressions', regressions, [350, 800, 2000]);
    run('holdout', holdout, [350], 71168);
    for (const size of [9, 11, 13]) {
      run('wide' + size, wide.filter(p => p.size === size), [350]);
    }
    return results;
  } finally {
    if (original) Object.defineProperty(performance, 'now', original);
    else delete performance.now;
  }
}

module.exports = { measure };
if (require.main === module) {
  // Use matching VM contexts for a local comparison. elapsedMs is an
  // observed total, not the simulated budget or a performance assertion.
  const compare = process.argv.includes('--compare');
  if (compare) {
    console.log('v2.1.0');
    console.table(measure(loadScripts('c9065b54124affab3c7ff47052209999ff5b0b07')));
  }
  console.log('current');
  console.table(measure(compare ? loadScripts() : ai));
}
