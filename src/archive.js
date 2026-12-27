// Local, versioned review snapshots. Do not copy annotations or game clocks.
// A running batch and its previous completed report share a single transaction.
((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./rules.js'), require('./engine.js'));
  else root.HexArchive = factory(root.HexRules, root.HexEngine);
})(globalThis, (rules, engine) => {
  'use strict';
  const limit = 8;
  const keyOf = data => ['1.7.0', data.size, +data.pieRule, ...data.moves].join('.');
  function validate(data, snapshot) {
    if (!snapshot) return null;
    const { moves, size, pieRule } = data;
    const { results, checks, checked, status, budgetMs, auto } = snapshot;
    if (!['paused', 'running', 'complete', 'failed'].includes(status) ||
        ![350, 800, 2000].includes(budgetMs) || typeof auto !== 'boolean') return null;
    const positions = rules.replayCache(size, moves, pieRule);
    const tail = !positions.at(moves.length).winner && moves.length > (pieRule ? 2 : 0);
    if (!Array.isArray(results) || results.length !== moves.length + Number(tail)) return null;
    const list = a => Array.isArray(a) && a.length <= 4 && a.every(i =>
      Number.isInteger(i) && i >= 0 && i < results.length && results[i]);
    if ((checks !== null && !list(checks)) || !list(checked) || checked.some(i => !checks?.includes(i))) return null;
    if (status === 'complete' && (!checks || checks.some(i => !checked.includes(i)))) return null;
    for (const [k, r] of results.entries()) {
      if (!r && (status !== 'complete' || pieRule && k < 2)) continue;
      const { cells, side } = positions.at(k);
      const empty = i => Number.isInteger(i) && cells[i] === 0;
      const points = a => !a || Array.isArray(a) && a.length <= cells.length && a.every(empty);
      if (r?.pairs && (!Array.isArray(r.pairs) || r.pairs.length > cells.length / 2 ||
          !r.pairs.every(p => Array.isArray(p) && p.length === 2 && p.every(empty)))) return null;
      if (!r || !Number.isInteger(r.depth) || r.depth < 0 || !Number.isInteger(r.nodes) ||
          !Number.isFinite(r.ms) || !Number.isFinite(r.budgetMs) || !Number.isFinite(r.score) ||
          !points(r.carrier) || !points(r.mustPlay) || !engine.validAnalysis(r, cells, side, moves[k])) return null;
      if (r.iterations && (!Array.isArray(r.iterations) || r.iterations.length > cells.length ||
          !r.iterations.every(v => Number.isInteger(v?.depth) && empty(v.index) && Number.isFinite(v.score)))) return null;
      if (r.played && (!points(r.played.carrier) ||
          r.played.proven && ![1, 2].includes(r.played.proven))) return null;
      if (r.stats && !['scouts', 'hits'].every(name => Number.isInteger(r.stats[name]))) return null;
    }
    return { status, budgetMs, auto, tail, results, checks, checked };
  }

  function create() {
    let connection;
    function open() {
      if (!connection) connection = new Promise((resolve, reject) => {
        const req = indexedDB.open('HexAxis.reviews', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('studies').createIndex('age', 'updated');
        req.onerror = req.onblocked = () => reject(Error('Storage unavailable'));
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => { db.close(); connection = null; };
          resolve(db);
        };
      });
      return connection;
    }
    async function access(mode, run) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('studies', mode);
        const request = run(tx.objectStore('studies'));
        tx.oncomplete = () => resolve(request?.result);
        tx.onabort = tx.onerror = () => reject(Error('Review transaction failed'));
      });
    }
    async function read(data) {
      const record = await access('readonly', store => store.get(keyOf(data)));
      if (!record) return {};
      const complete = validate(data, record.complete), pending = validate(data, record.pending);
      return { complete: complete?.status === 'complete' ? complete : null,
        pending: pending?.status !== 'complete' ? pending : null };
    }
    function write(data, complete, pending) {
      return access('readwrite', store => {
        const key = keyOf(data);
        if (!complete && !pending) return store.delete(key);
        store.put({ updated: Date.now(), complete, pending }, key);
        const age = store.index('age').getAllKeys();
        age.onsuccess = () => {
          for (const old of age.result.filter(k => k !== key).slice(0, -limit + 1)) store.delete(old);
        };
      });
    }
    return { read, write };
  }
  return { create, validate, keyOf };
});
