// Local, versioned review snapshots. Do not copy annotations or game clocks.
// A running batch and its previous completed report share a single transaction.
((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./rules.js'), require('./engine.js'));
  else root.HexArchive = factory(root.HexRules, root.HexEngine);
})(globalThis, (rules, engine) => {
  'use strict';
  const limit = 8;
  const version = '1.9.0';
  const keyOf = data => [version, data.size, +data.pieRule, ...data.moves].join('.');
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
      const budget = ms => Number.isFinite(ms) && ms >= 0 && ms <= 2000;
      if (r?.history != null && (!Array.isArray(r.history) || r.history.length > 8 ||
          !r.history.every(h => h && empty(h.index) && empty(h.next) &&
            budget(h.budgetMs) && budget(h.nextBudgetMs) && typeof h.manual === 'boolean' &&
            Number.isInteger(h.depth) && h.depth >= 0))) return null;
      if (r?.shared && (!r.proven || r.budgetMs !== 0 || r.depth !== 0 ||
          !['exact', 'continuation'].includes(r.proofType))) return null;
      if (r?.recheck != null) {
        const { budgetMs, initialBest, finalBest, kept, reason } = r.recheck;
        if (!(Number.isFinite(budgetMs) && budgetMs > 0 && budgetMs <= 2000) ||
            !empty(initialBest) || !empty(finalBest) || typeof kept !== 'boolean' ||
            !['conflict', 'missing', 'unstable', 'critical', 'close', 'distance'].includes(reason)) return null;
      }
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
    // A restored report may be promoted by a late proof before the queue
    // is rebuilt. Derive counters from verified decisions, excluding the
    // swap window and the final board, just like HexDeep.snapshot().
    const decisions = results.slice(pieRule ? 2 : 0, moves.length);
    const total = decisions.length, count = decisions.filter(Boolean).length;
    return { status, budgetMs, auto, tail, results, checks, checked, total, count };
  }

  function create({ openDatabase = () => indexedDB.open('HexAxis.reviews', 1) } = {}) {
    const owner = globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36);
    const versions = new WeakMap();
    // Keep rapid progress, pause and cancel events ordered. Advance the
    // local revision only after the transaction actually commits.
    let tail = Promise.resolve(), serial = 0;
    function enqueue(task) {
      const job = tail.then(task);
      tail = job.catch(() => {});
      return job;
    }
    let connection;
    function open() {
      if (!connection) connection = new Promise((resolve, reject) => {
        const req = openDatabase();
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
    function read(data) {
      return enqueue(async () => {
        const key = keyOf(data);
        const record = await access('readonly', store => store.get(key));
        versions.set(data, { key, owner: record?.owner, revision: record?.revision });
        if (!record) return {};
        const complete = validate(data, record.complete), pending = validate(data, record.pending);
        return { complete: complete?.status === 'complete' ? complete : null,
          pending: pending?.status !== 'complete' ? pending : null };
      });
    }
    // Bind each loaded report to its observed revision. The check and the
    // mutation share one read/write transaction, including explicit clears.
    function change(data, action, snapshot) {
      return enqueue(async () => {
        const key = keyOf(data), expected = versions.get(data);
        if (expected?.key !== key) return false;
        let next;
        await access('readwrite', store => {
          const current = store.get(key);
          current.onsuccess = () => {
            const record = current.result;
            if (record?.owner !== expected.owner || record?.revision !== expected.revision) return;
            const complete = action === 'complete' ? snapshot : record?.complete;
            const pending = action === 'pending' ? snapshot : null;
            if (action === 'clear' || !complete && !pending) {
              next = { key };
              store.delete(key);
              return;
            }
            const revision = ++serial;
            next = { key, owner, revision };
            store.put({ updated: Date.now(), owner, revision, complete, pending }, key);
            const age = store.index('age').getAllKeys();
            age.onsuccess = () => {
              const older = age.result.filter(k => typeof k === 'string' && k !== key && k.startsWith(version + '.'));
              for (const old of older.slice(0, -limit + 1)) store.delete(old);
            };
          };
        });
        if (next) versions.set(data, next);
        else versions.delete(data); // Never retry a stale snapshot against a new head.
        return !!next;
      });
    }
    function write(data, snapshot) {
      if (!snapshot) throw new TypeError('Missing review snapshot');
      return change(data, snapshot.status === 'complete' ? 'complete' : 'pending', snapshot);
    }
    return { read, write, cancel: data => change(data, 'cancel'), clear: data => change(data, 'clear') };
  }
  return { create, validate, keyOf };
});
