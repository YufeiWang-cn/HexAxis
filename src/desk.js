(() => {
  'use strict';
  const { t, id, icon } = HexUI;

  // Lay out a prefix tree with one horizontal lane per leaf. Shared moves
  // stay on the active lane, with the other continuations below it.
  function diagram({ root, lines }, cursor, name, go) {
    const frame = id('lineGraph');
    const chart = document.createElement('div');
    let lanes = 0, paths = '', selected;
    const dx = 63, dy = 62;
    function draw(node, parent, side) {
      const x = 35 + dx * node.step, y = 44 + dy * lanes;
      if (parent) {
        paths += '<path d="M' + parent.x + ' ' + parent.y + 'c34 0 29 ' + (y - parent.y) +
          ' ' + dx + ' ' + (y - parent.y) + '"/>';
      }
      const button = document.createElement('button');
      button.style.left = (x - 22) + 'px';
      button.style.top = (y - 17) + 'px';
      button.textContent = node.step ? name(node.move) : t('startNode');
      button.className = 's' + (node.step ? side : 0);
      button.dataset.ply = node.step;
      button.setAttribute('aria-label', '#' + node.step + ' · ' + button.textContent);
      button.onclick = () => go(lines.find(line => line.id === node.id), node.step);
      if (node.current && node.step === cursor) {
        selected = button;
        button.setAttribute('aria-current', 'step');
      }
      chart.append(button);
      if (node.children.length === 0) lanes++;
      const next = !node.step || node.move === 'swap' ? side : 3 - side;
      for (const child of node.children) draw(child, { x, y }, next);
    }
    draw(root, null, 1);
    const width = Math.max(...lines.map(line => line.moves.length)) * dx + 70;
    chart.style.width = width + 'px';
    chart.style.height = (dy * lanes + 14) + 'px';
    chart.insertAdjacentHTML('afterbegin', '<svg aria-hidden="true" width="100%" height="100%">' + paths + '</svg>');
    frame.replaceChildren(chart);
    frame.scrollLeft = selected.offsetLeft + 22 - frame.clientWidth / 2;
  }

  function create({ session, library, openDialog, insight, liveAnalysis = insight, onClear, requestAnalysis, navigate, tryMove }) {
    const dialog = id('deskDialog'), notes = session.notes;
    const name = i => i === 'swap' ? t('swap') : HexRules.coord(i, session.match.options.size);
    const note = step => notes.get(session.match, step);
    let cancelReport, cachedKey, cached, page, lastInsight, searchFailed, dirty;
    let scan, progress, source, quick, comparing, selection, reportJump;
    let translateReport, translateCompare, reportFailed, noteStatus;
    const archive = HexArchive.create({ onChange: () => syncCopies() });
    let complete = null, available = true, saved = false, conflict = false, revision = 0;
    const identity = match => JSON.stringify([match.options.size, match.options.pieRule, match.moves, match.times]);
    // The live worker is an independent source. Once a batch has joined the
    // timeline, observations from that timeline may depend on the batch.
    // Keep them in a fork so that clearing a scan can also retract its
    // implications, including those learned on another branch.
    const liveBook = HexEngine.createEvidence(HexReview.witness);
    let book = liveBook;
    const known = (match, step) => book.known(match, step);
    const batches = new Map();
    const batchKey = game => [game.size, +game.pieRule, ...game.moves].join('.');
    // A branch ranking belongs to its recorded move. Only an immutable
    // proof signature and the measuring budget may cross that fork.
    const sources = new Map();
    const prefix = (m, k) => [m.options.size, +m.options.pieRule, ...m.moves.slice(0, k)].join('.');
    // Keep only the batch's own searches, rechecks and explicit adoptions.
    // Rebuilding on replacement or eviction retracts derived facts as well.
    function rebuild() {
      book = batches.size ? liveBook.fork() : liveBook;
      for (const { match, results } of batches.values()) {
        results.forEach((result, k) => book.collect(match, k, result));
      }
    }
    function attach(game, batch) {
      const key = batchKey(game), replacing = batches.delete(key);
      const match = { options: { size: game.size, pieRule: game.pieRule }, moves: game.moves };
      batches.set(key, { game, match, results: batch.results });
      const overflow = batches.size > 8;
      if (overflow) batches.delete(batches.keys().next().value);
      if (replacing || overflow) return rebuild();
      if (book === liveBook) book = liveBook.fork();
      batch.results.forEach((result, k) => book.collect(match, k, result));
    }
    function detach(game) {
      if (batches.delete(batchKey(game))) rebuild();
    }
    // An open report may depend on several other tabs' completed scans.
    // Drop every obsolete source before rebuilding the ledger or exporting.
    async function syncCopies(reopen = false) {
      if (!archive.outdated) return false;
      const observed = new Set([...batches.values()].map(item => item.game));
      if (reopen && source && !source.loading) observed.add(source);
      if (!observed.size) return false;
      let stale;
      try { stale = await archive.outdated([...observed]); }
      catch {
        available = saved = false;
        storageInfo();
        return false;
      }
      let changed = false;
      for (const game of stale) {
        const key = batchKey(game);
        if (batches.get(key)?.game === game) {
          batches.delete(key);
          changed = true;
        }
        if (game !== source) continue;
        changed = true;
        complete = null;
        saved = false;
        revision++;
        if (progress && ['running', 'paused', 'failed'].includes(progress.status)) {
          // A different tab cannot cancel the user's own in-flight work.
          // Keep this queue local and prevent a stale commit on resume.
          conflict = true;
          storageInfo();
        } else {
          scan?.dispose();
          cachedKey = quick = scan = progress = source = null;
        }
      }
      if (!changed) return false;
      cancelReport?.();
      cancelReport = cached = null;
      rebuild();
      onClear?.();
      if (dialog.open && page === 'report' && !document.hidden) report();
      return true;
    }
    // A changed prefix can affect another branch's cached report. Exports
    // and the on-screen view must always refer to the same ledger state.
    function invalidate() {
      if (progress?.status === 'running') { dirty = true; return; }
      cached = null;
      cancelReport?.();
      cancelReport = null;
      if (dialog.open && page === 'report' && !document.hidden && cachedKey === identity(session.match)) report();
    }
    function observe(match, points) {
      if (book.observe(match, points)) invalidate();
    }
    // Keep the worker's own evidence even when its ranking loses to a
    // previous search. The displayed, merged result cannot supply a budget.
    function recordSearch(match, raw) {
      if (!raw?.budgetMs || raw.conflict) return;
      const claims = facts(raw, true);
      if (!claims.length) return;
      const key = prefix(match, match.cursor);
      const known = sources.get(key) || new Map();
      const item = { kind: raw.reusedPosition ? 'reusedPosition' : 'liveSource', budgetMs: raw.budgetMs };
      for (const line of claims) known.set(line, item);
      sources.delete(key);
      sources.set(key, known);
      if (sources.size > 170) sources.delete(sources.keys().next().value);
    }
    function remember(result) {
      const { match } = session;
      if (result?.reusedPosition) recordSearch(match, HexEngine.measurement(result));
      if (book !== liveBook) liveBook.remember(match, result);
      if (!book.remember(match, result)) return;
      invalidate();
    }

    function evidence(match) {
      const batch = complete && identity(match) === cachedKey ? complete.results : null;
      if (book.empty()) return batch;
      return Array.from({ length: match.moves.length + 1 }, (_, step) =>
        book.conflictAt(match, step) || book.resolve(match, step, HexEngine.prefer(known(match, step), batch?.[step])));
    }

    // Project the ledger onto a report only. Never write these borrowed
    // proofs back into another branch's snapshot or its resume queue.
    function reportResults(batch, ledger) {
      const match = session.match;
      return batch.results.map((r, k) => r && ledger.resolve(match, k, HexEngine.promote(r, ledger.known(match, k))));
    }

    // Reproduce the report a fresh tab could rebuild from this batch alone.
    // Keep this comparison out of both IndexedDB and the live evidence book.
    const baselines = new WeakMap();
    function isolated(batch) {
      if (!baselines.has(batch)) {
        const ledger = HexEngine.createEvidence(HexReview.witness);
        batch.results.forEach((r, k) => ledger.collect(session.match, k, r));
        baselines.set(batch, { analyses: reportResults(batch, ledger) });
      }
      return baselines.get(batch);
    }
    function facts(r, direct = false) {
      return [r, r?.played, ...(r?.candidates || []), ...(r?.proofs || [])]
        .filter(p => p?.proven && (!direct || !p.fromChild && !p.reusedProof))
        .map(p => JSON.stringify([p.index, p.proven, p.pv, p.proofType, p.carrier, p.pairs, p.virtualWitness]));
    }
    function markTemporary(result, base, analyses) {
      const { match } = session;
      const all = new Map(), perStep = new Map();
      // Only cite a budget when a new certificate matches the actual
      // measured line at the same prefix. Inferences may have no budget.
      for (const [k, r] of analyses.entries()) {
        const prior = new Set(facts(base.analyses[k]));
        const extra = new Set(facts(r).filter(key => !prior.has(key)));
        if (!extra.size) continue;
        const add = item => {
          if (!item) return;
          const key = item.kind + item.budgetMs;
          if (!perStep.has(k)) perStep.set(k, new Map());
          perStep.get(k).set(key, item);
        };
        const live = sources.get(prefix(match, k));
        for (const line of extra) add(live?.get(line));
        for (const { match: other, results } of batches.values()) {
          if (other.options.size === match.options.size && other.options.pieRule === match.options.pieRule &&
              results !== complete.results && results[k] && match.moves.slice(0, k).every((m, j) => m === other.moves[j])) {
            const raw = HexEngine.measurement(results[k]);
            if (raw?.budgetMs && facts(raw, true).some(key => extra.has(key))) {
              add({ kind: raw.reusedPosition ? 'reusedPosition' : 'branchSource', budgetMs: raw.budgetMs });
            }
          }
        }
      }
      let updated = 0, added = 0;
      const signature = r => r && JSON.stringify([r.moveStatus, r.beforeWinner, r.afterWinner, r.winner,
        r.beforeProofType, r.afterProofType, r.proofType, r.beforeDistance, r.afterDistance, r.distance, r.reason,
        r.best, r.grade, r.conflictReason, r.pv, r.playedPv, r.proofs, r.origins, r.history]);
      function annotate(row, saved, k) {
        if (!row || signature(row) === signature(saved)) return;
        const entries = new Map();
        for (const step of [k, k + 1, row.beforeFrom, row.afterFrom, row.inferredFrom]) {
          for (const [key, item] of perStep.get(step) || []) {
            entries.set(key, item);
            all.set(key, item);
          }
        }
        row.temporary = [...entries.values()];
        if (row.moveStatus === 'confirmed' && saved?.moveStatus !== 'confirmed') added++;
        updated++;
      }
      result.rows.forEach((row, k) => annotate(row, base.report.rows[k], k));
      annotate(result.tail, base.report.tail, result.rows.length);
      if (updated) result.temporary = { confirmed: base.report.audit.confirmed, updated, added, sources: [...all.values()] };
    }
    function manualChange() {
      if (!complete || progress?.status !== 'complete' || cachedKey !== identity(session.match)) return;
      const { cursor, moves } = session.match, current = complete.results[cursor], next = liveAnalysis();
      if (!current || !next?.deep || next.played && next.played.index !== moves[cursor]) return;
      const result = HexEngine.promote(current, next, true);
      if (result !== current && HexEngine.measurement(result)?.candidates !==
          HexEngine.measurement(current)?.candidates) return result;
    }

    function stop() {
      cancelReport?.();
      cancelReport = null;
      scan?.pause();
    }
    function go(line, step) {
      stop();
      dialog.close();
      reportJump = page === 'report' ? [identity(session.match), step] : null;
      navigate(line, step);
    }
    function save(step, edit) {
      const stored = notes.set(session.match, step, { ...note(step), ...edit });
      noteStatus = stored ? 'recorded' : 'unsaved';
      id('noteStatus').textContent = t(noteStatus);
    }
    const toggle = step => save(step, { star: !note(step).star });

    function lookup(match) {
      const batch = complete && identity(match) === cachedKey ? complete.results[match.cursor] : null;
      return book.resolve(match, match.cursor, HexEngine.prefer(known(match, match.cursor), batch));
    }

    function storageInfo() {
      if (!progress) return;
      const { checked, status } = progress;
      const active = status === 'running', partial = ['paused', 'failed'].includes(status);
      const change = manualChange(), apply = id('applyReview');
      apply.hidden = !change;
      if (change) {
        const { moves, cursor } = session.match;
        const label = cursor === moves.length ? t('finalBoard') : '#' + (cursor + 1);
        const prior = complete.results[cursor];
        const oldMs = HexEngine.measurement(prior)?.budgetMs;
        apply.textContent = t('applyReview') + ' · ' + label + ' · ' + (change.raw || change).budgetMs + ' ms' +
          ' · ' + name(prior.index) + ' → ' + name(change.index) +
          (HexEngine.measurement(change)?.reusedPosition ? ' · ' + t('reusedPosition') : '');
        apply.title = t('budget') + ' ' + (oldMs || '–') + ' → ' + (change.raw || change).budgetMs + ' ms';
      }
      id('forgetScan').hidden = active || partial || !complete;
      const info = [conflict ? 'archiveConflict' : !available ? 'memoryOnly' : status === 'idle' ? 'archiveHint' :
        saved ? 'localCopy' : 'savingReview'];
      if (partial && source.recovered) info.push('damaged');
      if ((partial || active) && complete) info.push('previousKept');
      if (complete?.tail) info.push('tailChecked');
      id('archiveInfo').textContent = info.map(t).join(' · ') +
        (status === 'complete' && checked.length ? ' · ' + t('verifiedExtra') + ' ' + checked.length : '');
      const temp = cached?.temporary;
      if (temp) id('archiveInfo').textContent += ' · ' + t('batchConfirmed') + ' ' + temp.confirmed +
        ' · ' + t('pageConfirmed') + ' +' + temp.added + ' · ' + t('pageOnly') + ' ' + temp.updated +
        temp.sources.map(item => ' · ' + t(item.kind) + ' ' + item.budgetMs + ' ms').join('');
    }
    function persist(action = 'write') {
      if (conflict || source.storageFailed) return;
      const current = source, stamp = ++revision;
      saved = false;
      archive[action](source, progress).then(ok => finish(ok, !ok), () => finish(false, false));
      function finish(ok, stale) {
        if (stamp !== revision || source !== current) return;
        conflict = stale;
        available = saved = ok;
        storageInfo();
      }
    }
    function scanUI() {
      const { status, count, total, results, checks, checked, tail } = progress;
      const active = status === 'running', partial = status === 'paused' || status === 'failed';
      const label = { idle: 'batchReady', running: 'batchRun', paused: 'batchPaused',
        failed: 'batchFailed', complete: 'batchDone' }[status];
      const extra = active && checks?.length;
      const verifying = active && tail && count === total && !results[source.moves.length];
      id('scanStatus').textContent = extra ? t('revisiting') + ' · ' + checked.length + '/' + checks.length :
        verifying ? t('verifyingEnd') : t(label) + (status === 'idle' ? '' : ' · ' + count + '/' + total) +
        (results.some(r => r?.limited) ? ' · ' + t('limited') + ' 650 ms' : '');
      id('scanProgress').hidden = !active && !partial;
      id('scanProgress').max = total + Number(tail) + (checks?.length || 0) || 1;
      id('scanProgress').value = count + Number(tail && !!results[source.moves.length]) + checked.length;
      id('scanLimit').disabled = active || partial;
      id('verifyTurns').disabled = active || partial || id('scanLimit').value === '2000';
      id('runScan').disabled = !total || (!active && !partial && !cached);
      id('runScan').textContent = t(active ? 'pauseScan' : partial ? 'resumeScan' :
        status === 'complete' ? 'repeatScan' : 'batch');
      id('resetScan').hidden = !active && !partial;
      id('exportReport').disabled = active || partial || !cached;
      storageInfo();
    }

    function resetScan(resume) {
      scan?.dispose();
      scan = HexDeep.create(source, quick.keys, next => {
        progress = next;
        if (next.status === 'complete') {
          attach(source, next);
          complete = next;
          cached = null;
          dirty = false;
          if (dialog.open && page === 'report') report();
        } else if (dirty && next.status !== 'running') invalidate();
        persist();
        scanUI();
      }, { resume });
      progress = scan.snapshot();
      if (resume) {
        id('scanLimit').value = String(progress.budgetMs);
        id('verifyTurns').checked = progress.auto;
      }
    }
    id('scanLimit').onchange = scanUI;
    id('applyReview').onclick = () => {
      const change = manualChange();
      if (!change) return;
      const results = complete.results.slice();
      results[session.match.cursor] = change;
      complete = progress = { ...complete, results };
      attach(source, complete);
      cached = null;
      persist();
      report();
    };
    id('runScan').onclick = () => {
      if (progress.status === 'running') return scan.pause();
      scan.start(Number(id('scanLimit').value), id('verifyTurns').checked && id('scanLimit').value !== '2000');
    };
    id('resetScan').onclick = () => {
      resetScan(complete);
      persist('cancel');
      report();
    };
    id('forgetScan').onclick = () => {
      cancelReport?.();
      scan?.dispose();
      complete = progress = cached = quick = scan = null;
      detach(source);
      persist('clear');
      onClear?.();
      report();
    };
    id('exportReport').onclick = async () => {
      const previous = cached;
      const lang = document.documentElement.lang;
      if (await syncCopies() || cached !== previous || !dialog.open || page !== 'report') return;
      if (!cached || dirty || cachedKey !== identity(session.match)) return;
      const { size, pieRule } = source;
      const html = HexExport.html({ report: cached, size, pieRule, lang,
        note, includeNotes: id('includeNotes').checked, deep: !!complete });
      const link = document.createElement('a');
      link.download = 'HexAxis-review-' + size + 'x' + size + '-' + cached.rows.length + '.html';
      link.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    };
    function report() {
      translateReport = null;
      reportFailed = false;
      const { options: { size, pieRule }, moves, times } = session.match;
      const key = identity(session.match);
      if (key !== cachedKey) {
        scan?.dispose();
        dirty = false;
        cachedKey = key;
        cached = quick = scan = progress = complete = null;
        source = { size, pieRule, moves: moves.slice(), times: times.slice() };
        saved = conflict = false;
        available = true;
        const current = source;
        const load = archive.read(source).catch(() => {
          current.storageFailed = true;
          if (current === source) available = false;
          return {};
        });
        current.loading = load;
        id('reportView').textContent = t('searching');
        load.then(restored => {
          if (source !== current) return;
          delete current.loading;
          complete = restored.complete || null;
          if (complete) attach(current, complete);
          else if (!current.storageFailed) detach(current);
          current.restore = restored.pending || complete;
          current.recovered = restored.recovered;
          saved = !!current.restore;
          if (dialog.open && page === 'report' && identity(session.match) === key) report();
        });
        return;
      }
      if (source.loading) {
        id('reportView').textContent = t('searching');
        return;
      }
      const view = id('reportView');
      function display(result) {
        if (!dialog.open || page !== 'report' || cachedKey !== key) return;
        cancelReport = null;
        if (!quick) {
          quick = result;
          resetScan(source.restore);
          delete source.restore;
        }
        else if (progress.status === 'idle') quick = result;
        cached = result;
        id('archiveBar').hidden = id('scanBar').hidden = false;
        scanUI();
        translateReport = HexDashboard.show(result, { name, jump: step => go(null, step), note, toggle,
          deep: !!complete });
      }
      if (cached && !dirty) return display(cached);
      dirty = false;
      id('archiveBar').hidden = id('scanBar').hidden = true;
      const analyses = complete ? reportResults(complete, book) : evidence(session.match) || [];
      const data = { size, pieRule, moves: source.moves, times: source.times, analyses };
      view.innerHTML = '<div class="processing" role="status">' + t('searching') +
        '<progress max="' + moves.length + '" value="0"></progress></div>';
      const bar = view.querySelector('progress');
      const base = complete && (batches.size > 1 || !liveBook.empty()) ? isolated(complete) : null;
      function failed() {
        reportFailed = true;
        view.textContent = t('failed');
        cancelReport = null;
      }
      function render(offset = 0) {
        cancelReport = HexReport.run(data, step => { bar.value = step + offset; }, result => {
          if (base?.report && result.rows) markTemporary(result, base, analyses);
          else if (base) base.report = result;
          display(result);
        }, failed);
      }
      if (base && !base.report && analyses.some((r, k) => r !== base.analyses[k])) {
        bar.max = moves.length * 2;
        cancelReport = HexReport.run({ ...data, analyses: base.analyses }, step => { bar.value = step; },
          result => { base.report = result; render(moves.length); }, failed);
      } else render();
    }

    function tree(restore = false) {
      const { match } = session, step = match.cursor;
      const draft = restore && id('annotation');
      const scroll = restore && { left: id('lineGraph').scrollLeft, top: id('lineGraph').scrollTop,
        marked: id('markedSteps').scrollTop, field: draft.scrollTop };
      const family = HexLines.build(library.list(), session.kind ? null : library.current?.id, match);
      const view = id('treeView');
      view.innerHTML = '<div class="panel-top"><h3>' + family.lines.length + ' ' + t('lineCount') +
        '</h3><small>' + t('chooseNode') + '</small></div><div id="lineGraph"></div><div id="lines"></div>' +
        '<div class="tree-tools"><section><div class="heading"><h3>' + t('variations') + '</h3><small>' +
        t(match.state.winner ? 'win' + match.state.winner : 'turn' + match.state.side) +
        '</small></div><div id="trials"></div><p id="trialInfo" role="status"></p></section>' +
        '<section><div class="heading"><h3><label for="annotation">' + t('annotation') + ' · #' +
        step + '</label></h3><button id="pin"></button></div><textarea id="annotation"></textarea>' +
        '<p>' + t('familyNote') + '</p><div id="oldNote" hidden></div><div id="markedSteps"></div></section></div>';
      diagram(family, step, name, go);
      for (const line of family.lines) {
        const button = document.createElement('button');
        const branch = line.parentId ? t('variation') + ' #' + line.branchAt : t('mainLine');
        button.textContent = (line.current ? t('current') + ' · ' : '') + branch + ' · ' +
          line.moves.length + (line.moves.length ? ' ' + name(line.moves.at(-1)) : '');
        button.setAttribute('aria-pressed', String(line.current));
        button.onclick = () => go(line, line.moves.length);
        id('lines').append(button);
      }
      if (!restore) requestAnalysis();
      trials();
      const pin = id('pin'), field = id('annotation');
      function marks() {
        const active = note(step).star;
        const legacy = notes.legacy(match, step);
        const old = id('oldNote');
        old.hidden = !legacy || active || !!field.value.trim();
        if (!old.hidden) {
          const button = document.createElement('button');
          button.textContent = t('copyLegacy');
          button.onclick = () => {
            if (note(step).text || note(step).star) return;
            save(step, legacy);
            field.value = legacy.text;
            marks();
          };
          old.replaceChildren(t('knownLegacy') + ' · ' + (legacy.star ? '★ ' : '') + legacy.text, button);
        }
        pin.setAttribute('aria-pressed', String(active));
        pin.textContent = (active ? '★ ' : '☆ ') + t('star');
        const list = id('markedSteps');
        list.replaceChildren();
        for (let n = 0; n <= match.moves.length; n++) {
          const item = note(n);
          if (!item.text && !item.star) continue;
          const link = document.createElement('button');
          link.textContent = (item.star ? '★ ' : '') + '#' + n + ' · ' +
            (item.text || (n ? name(match.moves[n - 1]) : t('startNode')));
          link.onclick = () => go(null, n);
          list.append(link);
        }
      }
      field.placeholder = t('noteHint');
      field.maxLength = HexNotes.LIMIT;
      field.value = draft ? draft.value : note(step).text;
      field.oninput = () => { save(step, { text: field.value }); marks(); };
      pin.onclick = () => { toggle(step); marks(); };
      marks();
      if (draft) {
        field.setSelectionRange(draft.selectionStart, draft.selectionEnd, draft.selectionDirection);
        id('lineGraph').scrollTo(scroll.left, scroll.top);
        id('markedSteps').scrollTop = scroll.marked;
        field.scrollTop = scroll.field;
      }
    }

    // A search may complete while a note is being edited. Only update the
    // suggestions, preserving the textarea, its caret and the graph scroll.
    // A scan, restore or manual review can finish while the dialog is open.
    // Resolve once on entering each view. Keep the live reference separately
    // so unrelated redraws do not reset an edited comparison.
    function current(effective) {
      const match = session.match, k = match.cursor;
      const best = book.resolve(match, k, HexEngine.prefer(effective, lookup(match)));
      const batch = complete && cachedKey === identity(match) && complete.results[k];
      const bar = id('searchSources');
      bar.hidden = true;
      if (!HexEngine.measurement(best)) return null;
      const live = liveAnalysis();
      if (!batch || !HexEngine.measurement(batch) || !HexEngine.measurement(live) || best.conflict) return best;

      // Keep each ranking tied to its own search. Both views must still
      // respect the same proven replies, refutations and withdrawals.
      const resolve = r => book.resolve(match, k, HexEngine.promote(r, best));
      const a = resolve(batch), b = resolve(live);
      const left = HexEngine.measurement(a), right = HexEngine.measurement(b);
      if (!left || !right || a.conflict || b.conflict || left === right) return best;
      if (left.budgetMs === right.budgetMs && left.depth === right.depth &&
          JSON.stringify(a.candidates) === JSON.stringify(b.candidates)) return best;
      const useBatch = selection ? selection === 'batch' :
        HexEngine.measurement(best).candidates === left.candidates;
      for (const [key, result, raw, active] of [['Batch', a, left, useBatch], ['Live', b, right, !useBatch]]) {
        const button = id('use' + key);
        button.setAttribute('aria-pressed', String(active));
        button.onclick = () => {
          if (active) return;
          selection = key.toLowerCase();
          if (page === 'compare') compare();
          else trials();
        };
        id(key.toLowerCase() + 'Pick').textContent = name(result.index) + ' · ' + raw.budgetMs + ' ms · ' + t('depth') + ' ' + raw.depth;
      }
      id('sourceMessage').textContent = (a.index !== b.index ? t('pickChanged') + ' · ' : '') + t('sourceHelp');
      bar.hidden = false;
      return useBatch ? a : b;
    }
    function trials() {
      lastInsight = insight();
      const result = current(lastInsight);
      const items = result?.candidates?.slice(0, 5) || [];
      id('trials').replaceChildren();
      id('trialInfo').textContent = result?.fallback ? t('outsidePick') + ' · ' + t('unverified') : t(items.length ? 'tryHelp' :
        session.match.state.winner ? 'terminal' : searchFailed ? 'waitLine' : 'searching');
      items.forEach(({ index, pv }, i) => {
        const button = document.createElement('button');
        button.dataset.trial = i;
        button.innerHTML = '<small>' + (i + 1) + '</small><b>' + name(index) + '</b><span>' +
          (HexEngine.certified(result, index)?.pv || pv || []).slice(1, 5).map(move => '→ ' + name(move)).join(' ') + '</span>' +
          '<strong>' + t('tryMove') + '</strong>' + icon('next');
        button.onclick = () => { dialog.close(); tryMove(index); };
        id('trials').append(button);
      });
    }

    function compare() {
      comparing = insight();
      translateCompare = null;
      const view = id('compareView');
      const result = current(comparing);
      if (!result) {
        view.textContent = t(searchFailed ? 'waitLine' : 'searching');
        if (!searchFailed) requestAnalysis();
        return;
      }
      translateCompare = HexCompare.show(view, session.match, result, name, moves => { dialog.close(); tryMove(moves); });
    }
    async function refreshReport(reopen = true) {
      if (await syncCopies(reopen)) return;
      if (dialog.open && page === 'report' && !document.hidden) report();
    }
    function captions() {
      id('verifyTurns').parentElement.title = t('verifyHelp');
      id('includeNotes').parentElement.title = t('noteHelp');
      const { moves, options } = session.match;
      id('deskMeta').textContent = options.size + '×' + options.size + ' · ' + t('moves') + ' ' + moves.length;
      id('noteStatus').textContent = noteStatus ? t(noteStatus) : '';
    }
    // Choosing another tab pauses a scan. Changing language only updates the
    // current view, leaving pending workers, notes and report options alone.
    function translate() {
      if (!dialog.open) return;
      const top = dialog.scrollTop;
      captions();
      if (page === 'tree') tree(true);
      else if (page === 'compare') {
        if (translateCompare) {
          current(comparing);
          translateCompare = translateCompare();
        } else id('compareView').textContent = t(searchFailed ? 'waitLine' : 'searching');
      } else {
        if (progress && !id('scanBar').hidden) scanUI();
        const view = id('reportView'), processing = view.querySelector('.processing');
        if (translateReport) translateReport = translateReport();
        else if (processing) processing.firstChild.textContent = t('searching');
        else view.textContent = t(reportFailed ? 'failed' : 'searching');
      }
      dialog.scrollTop = top;
    }
    function open(which) {
      stop();
      if (!dialog.open) {
        selection = reportJump?.[0] === identity(session.match) && reportJump[1] === session.match.cursor ? 'batch' : null;
        reportJump = null;
      } else if (page === 'report') selection = 'batch';
      id('searchSources').hidden = true;
      page = which;
      if (!dialog.open) {
        id('includeNotes').checked = false;
        openDialog('deskDialog');
      }
      noteStatus = notes.available ? '' : 'unsaved';
      captions();
      id('archiveBar').hidden = id('scanBar').hidden = true;
      for (const key of ['tree', 'report', 'compare']) {
        id(key + 'View').hidden = page !== key;
        id(key + 'Tab').setAttribute('aria-pressed', String(page === key));
      }
      dialog.scrollTop = 0;
      if (page === 'report') refreshReport();
      else if (page === 'compare') compare();
      else tree();
    }
    function dismiss() {
      stop();
      if (dialog.open) dialog.close();
    }
    dialog.addEventListener('close', () => { if (!dialog.open) stop(); });
    window.addEventListener('pagehide', stop);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stop();
      else if (dialog.open && page === 'report') refreshReport(false);
      else {
        syncCopies();
        if (dialog.open) requestAnalysis();
      }
    });
    for (const key of ['tree', 'report', 'compare']) {
      id(key + 'Tab').onclick = id(key + 'Open').onclick = () => open(key);
    }
    function update({ pending, playback, failure, deepScan }) {
      searchFailed = !!failure;
      remember(liveAnalysis());
      // The board worker may finish while the completed report is open.
      // A stronger estimate is opt-in and does not invalidate the report.
      if (dialog.open && page === 'report' && progress?.status === 'complete' &&
          cachedKey === identity(session.match)) storageInfo();
      if (dialog.open && page === 'tree' && id('trials') && (lastInsight !== insight() || searchFailed)) trials();
      if (dialog.open && page === 'compare' && (comparing !== insight() || searchFailed)) compare();
      id('compareTab').disabled = id('compareOpen').disabled = !!session.match.state.winner;
      id('reportTab').disabled = id('reportOpen').disabled = !session.match.moves.length;
      const done = insight()?.deep && insight().attemptBudget >= Number(id('manualBudget').value);
      id('manualBudget').disabled = !!(pending || playback || session.match.state.winner || insight()?.solved);
      id('recheck').disabled = id('manualBudget').disabled || !!done;
      id('recheck').textContent = t(pending && deepScan ? 'scanning' : done ? 'scanned' : 'deeper');
    }
    return { update, translate, dismiss, lookup, evidence, observe, recordSearch,
      resolve: (match, step, result) => book.resolve(match, step, result),
      move: (match, proposed, fresh) => book.move(match, proposed, lookup(match), fresh) };
  }

  globalThis.HexDesk = { create };
})();
