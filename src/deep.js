// Analyse existing decisions only. Each lane owns its own engine and never
// plays a move. A pause keeps completed positions and abandons partial depths.
((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./rules.js'), require('./engine.js'));
  else root.HexDeep = factory(root.HexRules, root.HexEngine);
})(globalThis, (rules, engine) => {
  'use strict';
  function create(data, priorities, notify, {
    createEngine = engine.create, lanes = (globalThis.navigator?.hardwareConcurrency || 1) >= 4 ? 2 : 1
  } = {}) {
    const { size, pieRule } = data, moves = data.moves.slice();
    const cache = rules.replayCache(size, moves, pieRule);
    const order = Array.from(new Set([...priorities.map(step => step - 1), ...moves.keys()]))
      .filter(k => Number.isInteger(k) && k >= 0 && k < moves.length && !(pieRule && k < 2));
    const results = Array(moves.length).fill(null);
    const pool = new Set();
    let status = 'idle', budgetMs = 800, generation = 0, count = 0;

    function snapshot() { return { status, budgetMs, count, total: order.length, results: results.slice() }; }
    function emit() { notify(snapshot()); }
    function halt(next) {
      generation++;
      for (const worker of pool) worker.close();
      pool.clear();
      status = next;
    }
    function pause() {
      if (status !== 'running') return;
      halt('paused');
      emit();
    }
    function start(ms = budgetMs) {
      if (status === 'running') return;
      if (!Number.isFinite(ms) || ms < 1 || ms > 2000) throw RangeError('Invalid review budget');
      if (budgetMs !== ms || status === 'complete') {
        results.fill(null);
        count = 0;
      }
      budgetMs = ms;
      const token = ++generation;
      const queue = order.filter(k => !results[k]);
      status = queue.length ? 'running' : 'complete';
      emit();
      if (!queue.length || token !== generation) return;
      async function scan() {
        try {
          const worker = createEngine();
          pool.add(worker);
          while (queue.length && generation === token) {
            const k = queue.shift(), { cells, side } = cache.at(k);
            const result = await worker.run(cells, size, side, {
              level: 'hard', timeMs: budgetMs, analysis: true, pieRule, played: moves[k]
            });
            if (generation !== token) return;
            if (!result) throw Error('Interrupted search');
            results[k] = result;
            if (++count === order.length) halt('complete');
            emit();
          }
        } catch {
          if (token !== generation) return;
          halt('failed');
          emit();
        }
      }
      const width = Math.min(2, Math.max(1, lanes), queue.length);
      for (let i = 0; i < width && token === generation; i++) scan();
    }
    return Object.freeze({ start, pause, snapshot, dispose: () => halt('disposed') });
  }
  return { create };
});
