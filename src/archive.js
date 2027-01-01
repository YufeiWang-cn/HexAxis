// Local, versioned review snapshots. Do not copy annotations or game clocks.
// A running batch and its previous completed report share a single transaction.
((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./rules.js'), require('./engine.js'), require('./review.js'), require('./deep.js'));
  else root.HexArchive = factory(root.HexRules, root.HexEngine, root.HexReview, root.HexDeep);
})(globalThis, (rules, engine, review, deep) => {
  'use strict';
  const limit = 8;
  // The 2.9.1 and 2.9.2 patches retain the 2.9.0 evidence format, keys and
  // change notifications, including when different versions are open at once.
  const version = '2.9.0';
  const keyOf = data => [version, data.size, +data.pieRule, ...data.moves].join('.');

  // Only unfinished, independent first-pass searches can be salvaged.
  // Dropping a measurement from a frozen plan would change its shortlist.
  function recover(data, snapshot) {
    if (snapshot?.checks !== null || snapshot.checkPlan !== null || snapshot.firstPass ||
        !Array.isArray(snapshot.results) || snapshot.results.some(r =>
          r && (r.recheck || r.shared || r.raw || r.history || r.conflict || r.adjusted))) return null;
    const results = snapshot.results.map(r =>
      r && (r.reusedPosition || !deep.matchesBudget(r, snapshot.budgetMs)) ? null : r);
    if (!results.some(Boolean) || results.every((r, k) => r === snapshot.results[k])) return null;
    return validate(data, { ...snapshot, results });
  }
  function validate(data, snapshot) {
    if (!snapshot) return null;
    const { moves, size, pieRule } = data;
    const { results, checks, checkPlan, checked, status, budgetMs, auto, priorities = [], firstPass = null } = snapshot;
    if (!['paused', 'running', 'complete', 'failed'].includes(status) ||
        ![350, 800, 2000].includes(budgetMs) || typeof auto !== 'boolean') return null;
    const positions = rules.replayCache(size, moves, pieRule);
    const tail = !positions.at(moves.length).winner && moves.length > (pieRule ? 2 : 0);
    if (!Array.isArray(results) || results.length !== moves.length + Number(tail)) return null;
    const list = a => Array.isArray(a) && a.length <= 4 && [...a].every(i =>
      Number.isInteger(i) && i >= 0 && i < results.length && results[i]);
    if ((checks !== null && !list(checks)) || !list(checked) || checked.some(i => !checks?.includes(i))) return null;
    if (checks?.length && (!auto || budgetMs >= 2000)) return null;
    if (checks && (new Set(checks).size !== checks.length || !Array.isArray(checkPlan) ||
        checks.length !== checkPlan.length || new Set(checked).size !== checked.length)) return null;
    if (!checks && checkPlan !== null && !(Array.isArray(checkPlan) && !checkPlan.length)) return null;
    const winner = w => [0, 1, 2].includes(w);
    const depth = d => Number.isInteger(d) && d >= 0 && d <= size * size;
    const score = n => n === null || Number.isFinite(n);
    const fields = ['step', 'reason', 'initialBest', 'initialDepth', 'initialScore', 'initialBudgetMs',
      'initialWinner', 'previousWinner', 'childWinner'];
    for (const [j, k] of (checks || []).entries()) {
      if (!k || pieRule && k < 2) return null;
      const p = checkPlan[j], r = results[k].recheck;
      if (p?.step !== k || !Number.isInteger(p.initialBest) || positions.at(k).cells[p.initialBest] !== 0 ||
          !['conflict', 'missing', 'unstable', 'critical', 'close', 'distance'].includes(p.reason) ||
          !depth(p.initialDepth) || !score(p.initialScore) || !Number.isFinite(p.initialBudgetMs) ||
          p.initialBudgetMs < 0 || p.initialBudgetMs > 2000 ||
          ![p.initialWinner, p.previousWinner, p.childWinner].every(winner) ||
          !r && !deep.matchesPending(p, results, k, budgetMs) ||
          checked.includes(k) !== !!r || r && (fields.some(key => p[key] !== r[key]) ||
          !depth(r.finalDepth) || !score(r.finalScore) || !winner(r.finalWinner) ||
          !deep.matchesCompleted(p, results[k], k, budgetMs, positions.at(k)))) return null;
    }
    if (status === 'complete' && (!checks || checks.some(i => !checked.includes(i)))) return null;
    for (const [k, r] of results.entries()) {
      if (!r && (status !== 'complete' || pieRule && k < 2)) continue;
      if (r?.recheck != null && !checked.includes(k)) return null;
      const position = positions.at(k), { cells, side } = position;
      if (!r?.recheck && !deep.matchesHistory(r, null, position)) return null;
      const empty = i => Number.isInteger(i) && cells[i] === 0;
      const budget = ms => Number.isFinite(ms) && ms >= 0 && ms <= 10000;
      if (r?.shared && (!r.proven || r.budgetMs !== 0 || r.depth !== 0 ||
          !['exact', 'continuation', 'search', 'dfpn', 'tactic', 'virtual'].includes(r.proofType))) return null;
      if (r?.recheck != null) {
        const { budgetMs, initialBest, finalBest, kept, reason } = r.recheck;
        if (!(Number.isFinite(budgetMs) && budgetMs > 0 && budgetMs <= 2000) ||
            !empty(initialBest) || !empty(finalBest) || typeof kept !== 'boolean' ||
            !['conflict', 'missing', 'unstable', 'critical', 'close', 'distance'].includes(reason)) return null;
      }
      const points = a => a == null || Array.isArray(a) && a.length <= cells.length && a.every(empty);
      function valid(item) {
        if (!item || item.reusedPosition !== undefined && item.reusedPosition !== true ||
            !depth(item.depth) || !Number.isSafeInteger(item.nodes) || item.nodes < 0 ||
            !Number.isFinite(item.ms) || item.ms < 0 || !budget(item.budgetMs) || !Number.isFinite(item.score) ||
            !points(item.carrier) || !points(item.mustPlay) || !engine.validAnalysis(item, cells, side, moves[k])) return false;
        if (item.inferredFrom != null && (!item.shared || !Number.isInteger(item.inferredFrom) ||
            Math.abs(k - item.inferredFrom) !== 1 || item.inferredFrom < 0 ||
            item.inferredFrom > moves.length)) return false;
        if (item.iterations && (!Array.isArray(item.iterations) || item.iterations.length > cells.length ||
            !item.iterations.every(v => depth(v?.depth) && empty(v.index) && Number.isFinite(v.score)))) return false;
        for (const line of [item, item.played, ...item.candidates, ...(item.proofs || [])]) {
          if (!line) continue;
          if (!points(line.carrier) || line.pairs && (!Array.isArray(line.pairs) ||
              line.pairs.length > cells.length / 2 || !line.pairs.every(p =>
                Array.isArray(p) && p.length === 2 && p.every(empty)))) return false;
        }
        return !item.stats || ['scouts', 'hits'].every(name => Number.isInteger(item.stats[name]));
      }
      if (!valid(r) || r.raw && (r.raw.raw || r.raw.shared || r.raw.adjusted || r.raw.fallback ||
          r.raw.conflict || !valid(r.raw) ||
          !r.shared && !r.adjusted && (r.raw.index !== r.index || r.raw.score !== r.score ||
            r.raw.depth !== r.depth || r.raw.budgetMs !== r.budgetMs || r.raw.proven !== r.proven) ||
          r.raw.proven && r.raw.proven !== r.proven)) return null;
      // Changing the displayed choice requires evidence against the old
      // leader. A reserve is outside the entire refuted ranking and owns
      // neither a measured score nor a multi-ply principal variation.
      if (r.adjusted !== undefined || r.fallback !== undefined) {
        if (r.adjusted !== true || !r.raw || r.proven || r.shared || r.conflict ||
            r.depth !== r.raw.depth || r.budgetMs !== r.raw.budgetMs) return null;
        const lost = new Set([r.played, ...(r.proofs || []), ...r.raw.candidates]
          .filter(p => p?.proven === 3 - side).map(p => p.index));
        if (!lost.has(r.raw.index) || lost.has(r.index)) return null;
        if (r.fallback !== undefined) {
          if (r.fallback !== true || r.score !== 0 || r.candidates.length !== 1 || r.pv.length !== 1 ||
              r.candidates[0].pv?.length !== 1 || !r.raw.candidates.every(c => lost.has(c.index))) return null;
        } else if (!r.raw.candidates.some(c => c.index === r.index && c.score === r.score)) return null;
      }
    }
    if (!deep.matchesPlan(data, snapshot, positions) || !review.validSources(size, moves, results)) return null;
    // Rebuild claims without imported references or a fresh search. A child
    // can justify its parent only through the actual move. A played proof
    // may justify a child even when its parent has no winning root.
    if (results.some(r => r?.inferredFrom != null)) {
      const points = review.timeline(undefined, false)(size, moves, 0, null, results);
      for (const [k, r] of results.entries()) {
        if (r?.inferredFrom == null) continue;
        const from = r.inferredFrom, source = points[from], point = points[k];
        if (point.winner !== r.proven || r.solved && point.distance !== r.pv.length ||
            !Number.isInteger(moves[Math.min(k, from)]) || source.conflict ||
            (from > k ? r.index !== moves[k] || point.side !== r.proven || source.winner !== r.proven :
              point.inferredFrom !== from && !(source.winner === r.proven &&
              (source.winner !== source.side || source.best === moves[from])))) return null;
      }
    }
    // A restored report may be promoted by a late proof before the queue
    // is rebuilt. Derive counters from verified decisions, excluding the
    // swap window and the final board, just like HexDeep.snapshot().
    const decisions = results.slice(pieRule ? 2 : 0, moves.length);
    const total = decisions.length, count = decisions.filter(Boolean).length;
    return { status, budgetMs, auto, tail, results, checks, checkPlan, checked, total, count, priorities, firstPass };
  }

  function create({ openDatabase = () => indexedDB.open('HexAxis.reviews', 1), onChange } = {}) {
    const owner = globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36);
    const versions = new WeakMap();
    // Send only a wake-up signal. Each tab rechecks its own revisions
    // against IndexedDB, even when notifications are unavailable or delayed.
    let updates;
    if (onChange && globalThis.window?.BroadcastChannel) {
      try {
        updates = new BroadcastChannel('HexAxis.reviews.' + version);
        updates.onmessage = onChange;
      } catch { /* An offline tab can still check on entry and export. */ }
    }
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
        const recovered = !pending && recover(data, record.pending);
        return { complete: complete?.status === 'complete' ? complete : null,
          pending: recovered || (pending?.status !== 'complete' ? pending : null),
          ...(recovered ? { recovered: true } : {}) };
      });
    }
    // Check all branches supporting a report in one read-only transaction.
    // A check never adopts a new revision or authorizes a stale write.
    function outdated(games) {
      return enqueue(async () => {
        const observed = games.map(data => [data, versions.get(data)]).filter(([, v]) => v);
        if (!observed.length) return [];
        const stale = [];
        await access('readonly', store => {
          for (const [data, expected] of observed) {
            const request = store.get(expected.key);
            request.onsuccess = () => {
              const record = request.result;
              if (record?.owner !== expected.owner || record?.revision !== expected.revision) stale.push(data);
            };
          }
        });
        return stale;
      });
    }
    // Bind each loaded report to its observed revision. The check and the
    // mutation share one read/write transaction, including explicit clears.
    function change(data, action, snapshot) {
      return enqueue(async () => {
        const key = keyOf(data), expected = versions.get(data);
        if (expected?.key !== key) return false;
        let next, evicted = false;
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
              for (const old of older.slice(0, -limit + 1)) {
                evicted = true;
                store.delete(old);
              }
            };
          };
        });
        if (next) {
          versions.set(data, next);
          if (evicted || action === 'clear' || action === 'complete') updates?.postMessage(null);
          if (evicted) onChange?.();
        } else versions.delete(data); // Never retry a stale snapshot against a new head.
        return !!next;
      });
    }
    function write(data, snapshot) {
      if (!snapshot) throw new TypeError('Missing review snapshot');
      return change(data, snapshot.status === 'complete' ? 'complete' : 'pending', snapshot);
    }
    return { read, outdated, write, cancel: data => change(data, 'cancel'), clear: data => change(data, 'clear') };
  }
  return { create, validate, keyOf };
});
