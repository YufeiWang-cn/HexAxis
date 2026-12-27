'use strict';
// node tests/strength21.cjs [--compare]
// Hold out the first 96 unconnected positions without immediate wins,
// beginning with seed 41000. Neither engine participates in selection.
const assert = require('node:assert/strict');
const ai = require('../src/ai.js');
const { validAnalysis } = require('../src/engine.js');
const { holdoutPositions } = require('./corpus.cjs');
const { reference } = require('./strength21-oracle.cjs');

const frontierNodeLimit = 71168;
const timeMs = 350;

// Optional local comparison. Read the five scripts of the published
// v2.0.0 commit directly from this repository, without a checkout.
function baseline() {
  const { execFileSync } = require('node:child_process');
  const vm = require('node:vm');
  const context = vm.createContext({ performance });
  const commit = '1e0e5b77a9345a0401bf21369d6ba3003e1aef6b';
  for (const name of ['rules', 'search', 'resistance', 'virtual', 'ai']) {
    let source;
    try {
      source = execFileSync('git', ['show', commit + ':src/' + name + '.js'],
        { cwd: __dirname, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, GIT_NO_LAZY_FETCH: '1' } });
    } catch (error) {
      console.error('--compare needs Git and the local v2.0.0 commit (1e0e5b7). ' +
        'Omit --compare to run the current version alone.');
      console.error(error.stderr?.trim() || error.message);
      process.exitCode = 1;
      return null;
    }
    vm.runInContext(source, context, { filename: name + '.js' });
    if (name === 'search') {
      // v2.0.0 exposes a deadline callback but has no node limit option.
      const prove = context.HexSearch.proveFrontier;
      context.HexSearch.proveFrontier = (cells, side, played, tick, ...rest) =>
        prove(cells, side, played, visits => tick(visits) && visits < frontierNodeLimit, ...rest);
    }
  }
  return context.HexAI;
}

function measure(engine = ai) {
  const positions = [...holdoutPositions()];
  assert.equal(new Set(positions.map(p => p.cells.join(''))).size, 96);
  const original = Object.getOwnPropertyDescriptor(performance, 'now');
  let elapsed;
  Object.defineProperty(performance, 'now', { configurable: true, value: () => (elapsed += .1) });
  try {
    return [false, true].map(analysis => {
      const stats = { mode: analysis ? 'analysis' : 'play', positions: positions.length,
        winnable: 0, winningPicks: 0, rootProofs: 0, playedProofs: 0, childProofs: 0,
        reachedTime: 0, reachedCap: 0, frontierVisits: 0 };
      for (const position of positions) {
        const { cells, side, size, played, seed } = position;
        const wins = reference(position);
        const before = cells.slice();
        const label = 'seed ' + seed + ', ' + stats.mode;
        elapsed = 0;
        const result = engine.chooseMove(cells, size, side,
          { level: 'hard', timeMs, analysis, played: analysis ? played : undefined, frontierNodeLimit });
        assert.deepEqual(cells, before, label);
        assert.equal(cells[result.index], 0, label);
        assert.equal(result.budgetMs, timeMs, label);
        assert.ok(result.stats.bitNodes <= frontierNodeLimit, label);
        if (analysis) assert.ok(validAnalysis(result, cells, side, played), label);
        for (const item of [result, result.played, ...result.candidates, ...(result.proofs || [])]) {
          if (item?.proven) assert.equal(item.proven, wins.includes(item.index) ? side : 3 - side, label);
        }
        if (result.proven) assert.equal(result.proven, wins.length ? side : 3 - side, label);
        if (wins.length) stats.winnable++;
        if (wins.includes(result.index)) stats.winningPicks++;
        stats.childProofs += result.proofs?.length || 0;
        stats.frontierVisits += result.stats.bitNodes;
        if (result.stats.bitNodes === frontierNodeLimit) stats.reachedCap++;
        if (elapsed >= timeMs) stats.reachedTime++;
        if (result.proven) stats.rootProofs++;
        if (result.played?.proven) stats.playedProofs++;
      }
      return stats;
    });
  } finally {
    if (original) Object.defineProperty(performance, 'now', original);
    else delete performance.now;
  }
}

module.exports = { measure };
if (require.main === module) {
  console.log({ timeMs, frontierNodeLimit });
  const release = process.argv.includes('--compare') && baseline();
  if (release) console.log('v2.0.0', measure(release));
  console.log('current', measure());
}
