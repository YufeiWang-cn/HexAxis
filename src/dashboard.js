// Report views only interpolate controlled numbers, coordinates and UI labels.
// Free-form annotations live in the desk and are always assigned as text.
(() => {
  'use strict';
  const { t, icon, id } = HexUI;
  const { grades } = HexReport;
  const accuracy = stats => stats.n ? (stats.points / stats.n).toFixed(1) : '–';
  const duration = ms => !ms ? '–' : ms < 1000 ? Math.round(ms) + ' ms' :
    ms < 60000 ? (ms / 1000).toFixed(1) + ' s' :
    Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');
  const label = row => Number.isInteger(row.estimateGrade) ?
    (row.estimateGrade === 0 ? t('topPick') : t('forecast') + '·' + t(grades[row.estimateGrade])) :
    t(row.grade === null ? row.reason : grades[row.grade]);
  const gradeBadge = row => '<span class="grade g' + row.grade + '">' + label(row) + '</span>';

  function evaluation(view, report, name, state) {
    const root = view.querySelector('.review-plot');
    const { staticScores, searchScores, proofScores, rows } = report, end = rows.length;
    const x = i => (8 + 434 * i / Math.max(1, end)).toFixed(2);
    const y = v => (52 - v * .44).toFixed(2);
    function series(values, type) {
      let path = '', dots = '';
      for (let i = 0; i <= end; i++) {
        const v = values[i];
        if (!Number.isFinite(v)) continue;
        const xy = x(i) + ' ' + y(v);
        path += (Number.isFinite(values[i - 1]) ? ' L' : ' M') + xy;
        dots += '<circle cx="' + x(i) + '" cy="' + y(v) + '" r="' + (end > 65 ? 1.4 : 2.4) +
          '"><title>#' + i + ' · ' + (i ? name(rows[i - 1].move) : t('opening')) + ' · ' + v + '</title></circle>';
      }
      return '<g class="' + type + '"><path d="' + path + '"/>' + dots + '</g>';
    }
    const modes = ['bothCurves', 'staticCurve', 'searchCurve'];
    const marks = proofScores.map((v, i) => Number.isFinite(v) ?
      '<path transform="translate(' + x(i) + ' ' + y(v) + ')" class="diamond s' + (v > 0 ? 1 : 2) +
      '" d="M0 -4L4 0L0 4L-4 0Z"><title>#' + i + ' · ' + t('proofMarks') + ' ' + v + '</title></path>' : '').join('');
    root.innerHTML = '<div class="curve-head"><h3>' + t('curveHeading') + '</h3><div class="switcher">' +
      modes.map(key => '<button data-curve="' + key + '">' + t(key) + '</button>').join('') +
      '</div></div><svg viewBox="0 0 450 104" role="img" aria-label="' + t('curveGuide') + '">' +
      '<defs><linearGradient id="depthColors" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="104">' +
      '<stop offset=".5" stop-color="var(--red)"/><stop offset=".5" stop-color="var(--blue)"/></linearGradient></defs>' +
      '<path stroke="var(--stroke)" d="M8 52H442"/>' + series(staticScores, 'staticCurve') +
      series(searchScores, 'searchCurve') + '<g class="proofMarks">' + marks + '</g>' +
      '<path class="probe" d="M0 5V99"/></svg><small>' + t('curveGuide') + '</small>' +
      '<div class="readout"><b></b><span></span><button type="button">' + t('openPly') + '</button></div>' +
      '<input type="range" min="0" max="' + end + '" step="1" aria-label="' + t('reviewPoint') + '">';
    const range = root.querySelector('input'), plot = root.querySelector('svg');
    const readout = root.querySelector('.readout'), button = readout.querySelector('button');
    function inspect(i) {
      range.value = i;
      const move = i ? '#' + i + ' ' + name(rows[i - 1].move) : t('opening');
      const values = [staticScores[i], searchScores[i], proofScores[i]];
      const text = ['staticCurve', 'searchCurve', 'proofMarks'].map((key, j) =>
        t(key) + ' ' + (Number.isFinite(values[j]) ? values[j] : '–')).join(' · ');
      root.querySelector('.probe').setAttribute('transform', 'translate(' + x(i) + ' 0)');
      readout.querySelector('b').textContent = move;
      readout.querySelector('span').textContent = text;
      range.setAttribute('aria-valuetext', move + ' · ' + text);
      button.disabled = !i;
      button.dataset.inspect = i;
    }
    range.oninput = () => inspect(+range.value);
    plot.onclick = e => {
      const box = plot.getBoundingClientRect();
      inspect(Math.min(end, Math.max(0, Math.round(((e.clientX - box.left) * 450 / box.width - 8) * end / 434))));
    };
    inspect(state.point ?? (report.highlight || end));
    function show(key) {
      root.dataset.visible = key;
      for (const button of root.querySelectorAll('[data-curve]')) {
        button.setAttribute('aria-pressed', String(button.dataset.curve === key));
      }
    }
    show(state.curve || 'bothCurves');
    root.onclick = e => { if (e.target.dataset.curve) show(e.target.dataset.curve); };
  }

  function proofLine(p, name, row) {
    const distance = p.proofType === 'exact' ? ' · ' + p.pv.length + ' ' + t('plies') : '';
    return '<strong>' + name(p.index) + ' · ' + t('proven' + p.proven) + '</strong> · ' +
      t('proof_' + p.proofType) + distance + ' · ' + t(row.origins[p.index]) +
      (p.childType && p.pv?.length > 1 ? ' · ' + t('childReply') + ' ' + name(p.pv[1]) + ' · ' + t('proof_' + p.childType) : '') +
      '<span>' + (p.pv || [p.index]).map(name).join(' → ') + '</span>' +
      (p.virtualWitness ? '<span class="virtual-example">' + t('virtualExample') + ' · ' +
        p.virtualWitness.pv.map(name).join(' → ') + '</span>' : '');
  }

  function ledger(row, name) {
    if (row.conflict) {
      const sides = { before: 'beforeProof', after: 'afterProof', relation: 'conflictRelation' };
      const issues = row.conflicts?.length ? row.conflicts : [{ reason: row.conflictReason, agreedWinner: row.agreedWinner }];
      return issues.map(c => '<p class="proof-alert">' + (sides[c.side] ? t(sides[c.side]) + ' · ' : '') +
        (c.reason === 'distance' && c.agreedWinner ? t('agreedOutcome') + ' · ' + t('proven' + c.agreedWinner) + ' · ' : '') +
        t(c.reason === 'distance' ? 'distanceConflict' : 'proofConflict') + '</p>').join('');
    }
    const lines = [];
    const result = (winner, type, from) => t('proven' + winner) + (type ? ' · ' + t('proof_' + type) : '') +
      (Number.isInteger(from) ? ' · ' + t('fromPosition') + ' #' + from : '');
    const entry = (key, value) => lines.push('<div><dt>' + t(key) + '</dt><dd>' + value + '</dd></div>');
    if (Number.isInteger(row.rawBest)) {
      entry('rawDecision', name(row.rawBest) + ' · ' + t('depth') + ' ' + row.depth +
        ' · ' + (row.nodes ?? '–').toLocaleString(document.documentElement.lang) + ' ' +
        t(row.nodes === 1 ? 'oneNode' : 'nodes') + ' · ' + (row.searchMs ?? '–') + ' ms' +
        (row.reusedPosition ? ' · ' + t('reusedPosition') : ''));
    }
    if (row.refuted?.includes(row.rawBest)) entry('refutedLeader', row.refuted.map(name).join(' · '));
    if (row.fallback && Number.isInteger(row.best)) entry('outsidePick', name(row.best) + ' · ' + t('unverified'));
    if (row.moveStatus && (row.moveStatus !== 'unsettled' || row.beforeWinner)) {
      entry('playedAudit', t('confidence_' + row.moveStatus));
    }
    const child = row.childReview;
    if (child) entry('childReview', name(child.index) + ' · ' + (child.remaining + 1) + ' → ' +
      child.remaining + ' ' + t('childWindow') + ' · ' +
      t(child.proven ? 'proven' + child.proven : child.stop ? 'child_' + child.stop : 'unverified') + ' · ' +
      child.nodes.toLocaleString(document.documentElement.lang) + ' ' + t(child.nodes === 1 ? 'oneNode' : 'nodes') +
      (child.replies ? (child.replies.checked ? ' · ' + t('repliesProven') + ' ' +
        child.replies.solved + '/' + child.replies.checked : '') +
        (child.replies.required ? ' · ' + t('repliesRequired') + ' ' + child.replies.required : '') +
        (child.replies.entries?.length > child.replies.checked ? ' · ' + t('repliesSkipped') + ' ' +
          (child.replies.entries.length - child.replies.checked) : '') +
        (child.replies.probes ? ' · ' + t('replyLimit') + ' ' + child.replies.limit : '') : ''));
    if (Number.isFinite(row.rawPlayedScore) && row.proofs.some(p => p.index === row.move)) {
      entry('rawPlayed', name(row.move) + ' · ' + (row.rawPlayedScore > 0 ? '+' : '') + row.rawPlayedScore);
    }
    if (row.beforeWinner) entry('beforeProof', result(row.beforeWinner, row.beforeProofType, row.beforeFrom));
    if (row.afterWinner) entry('afterProof', result(row.afterWinner, row.afterProofType, row.afterFrom));
    if (row.winner) entry('finalBoard', result(row.winner, row.proofType, row.inferredFrom));
    if (!row.fallback && Number.isInteger(row.best) && (row.shared || row.rawBest !== row.best && Number.isInteger(row.rawBest))) {
      entry('finalDecision', name(row.best) + (row.shared ? ' · ' + t('sharedProof') : ''));
    }
    const proofs = row.proofs || [];
    const focus = proofs.find(p => p.index === row.move) || proofs.find(p => p.index === row.best) || proofs[0];
    if (proofs.length) {
      for (const winner of [1, 2]) {
        const choices = proofs.filter(p => p.proven === winner).sort((a, b) => a.index - b.index);
        if (!choices.length) continue;
        entry('proven' + winner, choices.map(p => '<button class="proof-choice s' + winner +
          '" aria-pressed="' + (p === focus) + '" data-proof="' + p.index + '" title="' + t('proof_' + p.proofType) +
          '">' + name(p.index) + (p.index === row.move ? ' ✓' : '') + '</button>').join(''));
      }
    }
    if (!lines.length) return '';
    return '<section class="proof-ledger" data-record="' + (row.move == null ? 'tail' : row.step) +
      '"><dl>' + lines.join('') + '</dl>' + (focus ? '<div class="proof-inspector">' +
      '<small>' + t('proofChoices') + ' · ' + proofs.length +
      (row.added || row.cachedProofs ? '　' + t('proofDirect') + ' ' + (proofs.length - row.added - row.cachedProofs) +
        (row.cachedProofs ? ' · ' + t('proofCached') + ' ' + row.cachedProofs : '') +
        (row.added ? ' · ' + t('addedProofs') + ' ' + row.added : '') : '') + '</small><div aria-live="polite">' +
      proofLine(focus, name, row) + '</div></div>' : '') + '</section>';
  }

  function changes(row, name) {
    const check = row.recheck;
    const time = ms => ms ? ms + ' ms' : t('sharedProof');
    const verdict = w => w ? t('proven' + w) : t('unverified');
    const temporary = row.temporary ? '<p class="revision-note">' + t('tempSource') + ' · ' +
      (row.temporary.map(item => t(item.kind) + ' ' + time(item.budgetMs)).join(' · ') || t('linkedSource')) +
      (row.budgetMs ? ' · ' + t('reportSource') + ' ' + time(row.budgetMs) : '') + '</p>' : '';
    const pick = (h, index, ms) => name(index) +
      (row.temporary && !h.manual && h.budgetMs === h.nextBudgetMs ? '' : ' (' + time(ms) + ')');
    const revisions = (row.history || []).map(h => '<p class="revision-note">' +
      t(h.manual ? 'manualReview' : 'proofUpdate') + (h.reusedPosition ? ' · ' + t('reusedPosition') : '') +
      ' · ' + pick(h, h.index, h.budgetMs) + ' → ' + pick(h, h.next, h.nextBudgetMs) +
      (h.winner !== h.nextWinner ? ' · ' + verdict(h.winner) + ' → ' + verdict(h.nextWinner) : '') + '</p>').join('');
    return (check ? '<p class="check-note">' + t('verifiedExtra') + ' · ' + t('extra_' + check.reason) +
      ' · ' + check.budgetMs + ' ms · ' + name(check.initialBest) + ' → ' + name(check.finalBest) +
      (Number.isInteger(check.initialDepth) ? ' · ' + t('depth') + ' ' + check.initialDepth + ' → ' + check.finalDepth : '') +
      (check.initialWinner !== check.finalWinner ? ' · ' + verdict(check.initialWinner) + ' → ' + verdict(check.finalWinner) : '') +
      (check.kept ? ' · ' + t('retained') : '') + '</p>' : '') + temporary + revisions;
  }
  function research(row, name) {
    if (!row.depth && row.budgetMs == null) return ledger(row, name);
    if (!row.depth && row.budgetMs === 0) return ledger(row, name) || '<p>' + t('sharedProof') + '</p>';
    const leaders = row.iterations.map(it => '<span title="' + t('depth') + ' ' + it.depth + '">' +
      '<small>' + it.depth + '</small> ' + name(it.index) + '</span>').join('');
    const list = row.candidates.slice(0, 5).map((c, i) => {
      const first = row.candidates[0];
      const metric = row.refuted.includes(c.index) ? t('rejectedChoices') : row.source === 'deep' && Math.max(Math.abs(c.score), Math.abs(first.score)) < 250000 ?
        'Δ' + (first.score - c.score) : c.proven ? t('proven' + c.proven) : '';
      return '<div><b>' + (i + 1) + '</b><span>' + (c.pv || [c.index]).slice(0, 6).map(name).join(' → ') +
        (c.index === row.move ? ' ✓' : '') + '</span><strong>' + metric + '</strong></div>';
    }).join('');
    const tags = [t('confidence_' + row.confidence), t('depth') + ' ' + row.depth];
    if (row.proofType && ['proof', 'exact'].includes(row.confidence)) tags.push(t('proof_' + row.proofType));
    if (row.budgetMs != null) tags.push(t('budget') + ' ' + row.budgetMs + ' ms');
    if (row.limited) tags.push(t('limited'));
    return ledger(row, name) + '<p class="rank-meta">' + tags.join(' · ') + '</p>' +
      (row.iterations.length > 1 ? '<div class="leaders">' + t('pickHistory') + leaders + '</div>' : '') +
      (row.candidates.length > 1 ? '<div class="rank-lines"><small>' + t('rankedPV') + '</small>' + list + '</div>' : '') +
      (row.mustPlay.length ? '<p>' + t('mustDefend') + '　' + row.mustPlay.map(name).join(' ') + '</p>' : '') +
      (row.carrier.length ? '<p>' + t('routeProof') + '　' + row.carrier.map(name).join(' ') + '</p>' : '');
  }

  function card(stats, side, total) {
    const hit = stats.n ? Math.round(stats.hits * 100 / stats.n) + '%' : '–';
    const bar = stats.distribution.map((count, i) => count ?
      '<span class="g' + i + '" style="flex:' + count + '" title="' + t(grades[i]) + ' × ' + count + '"></span>' : '').join('');
    const details = [['agree', hit], ['missedNow', stats.misses], ['ms', duration(stats.ms)]];
    return '<div class="summary-card s' + side + '"><div class="summary-name"><b>' + t('name' + side) +
      '</b><small>' + t('rated') + ' ' + stats.n + ' / ' + total + '</small></div><div class="accuracy"><strong>' +
      accuracy(stats) + '</strong> ' + t('accuracy') + '</div><div class="distribution">' + bar + '</div>' +
      '<div class="metrics">' + details.map(([key, value]) => '<span>' + t(key) + '<b>' + value +
        '</b></span>').join('') + '</div><div class="turning">' + t('lostWins') + ' ' + stats.lostWins +
        '　·　' + t('missedBlocks') + ' ' + stats.missedBlocks + '</div></div>';
  }

  const categories = ['exact', 'proof', 'stable', 'estimate', 'uncertain', 'opening', 'noChoice'];
  const category = row => row.reason === 'alreadyLost' ? 'noChoice' : row.confidence;

  function coverage(c, added) {
    const rate = Math.round(100 * c.rated / (c.total || 1));
    const active = categories.filter(k => c[k]);
    return '<section class="coverage"><div><b>' + t('coverage') + '</b><small>' + t('coverageRate') +
      '　' + c.rated + '/' + c.total + ' · ' + rate + '%</small></div><div class="coverage-bar">' +
      active.map(k => '<i class="cat-' + k + '" style="flex:' + c[k] + '"></i>').join('') +
      '</div><div class="coverage-filters" role="group" aria-label="' + t('coverageHint') + '">' +
      active.map(k => '<button class="cat-' + k + '" data-group="' + k + '">' +
        t('confidence_' + k) + ' <b>' + c[k] + '</b></button>').join('') +
      (c.preserved ? '<button data-group="preserved">' + t('confidence_preserved') +
        ' <b>' + c.preserved + '</b></button>' : '') +
      (added ? '<button data-group="added">' + t('confidence_added') + ' <b>' + added + '</b></button>' : '') +
      '</div></section>';
  }
  const auditGroups = ['confirmed', 'unsettled', 'disputed'];
  const proofGroups = ['directPlayed', 'bothKnown'];
  function auditPanel(a, verification, rows, name) {
    if (!a?.total) return '';
    const sequence = rows.filter(row => row.moveStatus).map(row => {
      const status = t('confidence_' + row.moveStatus);
      const label = ['#' + row.step, name(row.move), status, row.directPlayed && t('confidence_directPlayed'),
        row.bothKnown && t('confidence_bothKnown'), row.childReview && t('childReview')].filter(Boolean).join(' · ');
      return '<button class="cat-' + row.moveStatus + '" data-turn="' + row.step +
        '" title="' + label + '" aria-label="' + label + '">' + row.step + '</button>';
    }).join('');
    return '<section class="coverage audit"><div><b>' + t('playedAudit') + '</b><small>' +
      t('confidence_confirmed') + '　' + a.confirmed + '/' + a.total + '</small></div>' +
      '<div class="coverage-filters" role="group" aria-label="' + t('playedAudit') + '">' +
      auditGroups.map(k => '<button class="cat-' + k + '" data-group="' + k + '"' +
        (a[k] ? '' : ' disabled') + '>' + t('confidence_' + k) + ' <b>' + a[k] + '</b></button>').join('') +
      (verification ? proofGroups.map(k => '<button class="cat-proof" data-group="' + k + '"' +
        (verification[k] ? '' : ' disabled') + '>' + t('confidence_' + k) + ' <b>' + verification[k] + '</b></button>').join('') : '') +
      '</div><div class="audit-turns" role="group" aria-label="' + t('auditSequence') + '">' +
      sequence + '</div><small>' + t('auditHelp') + '</small></section>';
  }
  function finalBoard(tail, name) {
    if (!tail) return '';
    const verdict = tail.winner ? t('proven' + tail.winner) : t('confidence_' + tail.confidence);
    const line = tail.pv?.length ? tail.pv.slice(0, 7).map(name).join(' → ') : '–';
    const withdrawn = !tail.winner && tail.refuted?.includes(tail.rawBest);
    const score = tail.winner || withdrawn ? tail.score : tail.searchScore ?? tail.score;
    return '<section class="final-board"><div><b>' + t('finalBoard') + ' · #' + tail.step +
      '</b><button data-after="' + tail.step + '">' + t('turn' + tail.side) + icon('next') +
      '</button></div><p>' + verdict + ' · ' + (withdrawn ? t('staticCurve') + ' · ' : '') + t('redView') + ' ' + (score > 0 ? '+' : '') + score +
      '</p><p><strong>' + t(tail.fallback ? 'outsidePick' : 'nextPlay') + '</strong>　' + line + '</p>' + changes(tail, name) +
      '<details><summary>' + t('showDecision') + '</summary>' + research(tail, name) + '</details></section>';
  }
  function overview(report, name, deep) {
    const { rows, players, phases, highlight } = report;
    const hist = grades.map((key, i) => '<span class="g' + i + '">' + t(key) + ' ' +
      (players[1].distribution[i] + players[2].distribution[i]) + '</span>').join('');
    const phaseRows = phases.map((pair, i) => '<div><span>' + t('phase' + i) + '</span>' +
      [1, 2].map(side => '<span class="s' + side + '"><i style="width:' +
        (pair[side].points / (pair[side].n || 1)) + '%"></i><b>' + accuracy(pair[side]) + '</b></span>').join('') + '</div>');
    const peak = Math.max(0, ...rows.map(r => r.ms));
    const clock = peak ? '<div class="time-bars">' + rows.map(row => {
      const title = '#' + row.step + ' · ' + name(row.move) + ' · ' + duration(row.ms);
      return '<button class="s' + row.color + '" data-before="' + row.step + '" title="' +
        title + '" aria-label="' + title + '"><i style="height:' + 100 * row.ms / peak + '%"></i></button>';
    }).join('') + '</div>' : '<small>' + t('noTimes') + '</small>';
    const key = rows[highlight - 1];
    let callout = '';
    if (key) {
      const alt = key.best !== undefined && key.best !== key.move ? ' → ' + name(key.best) : '';
      const issue = key.lostWin ? 'lostWin' : key.flag || key.reason;
      callout = '<button class="callout" data-before="' + highlight + '">' + icon('flag') + t('priority') +
        ' #' + highlight + ' · ' + t('name' + key.side) + ' ' + name(key.move) + alt + '<b>' + t(issue) +
        '</b>' + icon('next') + '</button>';
    }
    const red = rows.filter(r => r.color === 1).length;
    return '<div class="summary-pair">' + card(players[1], 1, red) + card(players[2], 2, rows.length - red) +
      '</div><div class="grade-key">' + hist + '</div>' + coverage(report.coverage, rows.filter(r => r.added).length) +
      auditPanel(report.audit, report.verification, rows, name) + callout +
      (deep ? '<section class="review-plot"></section>' : '') +
      finalBoard(report.tail, name) +
      '<h3>' + t('byPhase') + '</h3><div class="phase-table">' + phaseRows.join('') +
      '</div><h3>' + t('clockChart') + '</h3>' + clock +
      (report.swap ? '<p>' + t('swappedStats') + '</p>' : '') +
      '<details><summary>' + t('method') + '</summary><p>' + t('formula') + ' ' + t('thirds') +
      ' ' + t('deepScale') + '</p></details>';
  }

  function show(report, options, state = {}) {
    const { name, jump, note, toggle, deep } = options;
    const view = id('reportView');
    view.innerHTML = '<div class="overview">' + overview(report, name, deep) +
      '</div><div class="move-grades"><div class="heading"><h3>' + t('grading') +
      '</h3><div class="switcher">' + ['allMoves', 'keyMoves', 'stars'].map(key =>
        '<button data-filter="' + key + '">' + t(key) + '</button>').join('') +
      '</div></div><small id="jumpNote"></small><div class="row-head">' +
      ['#', t('played'), t('best'), t('gradeTitle'), t('ms')].map(a => '<span>' + a + '</span>').join('') +
      '</div><div id="ratedRows"></div></div>';
    if (deep) evaluation(view, report, name, state);
    view.querySelector('.overview').insertAdjacentHTML('beforeend', '<p>' + t('countHint') + '</p>');
    let filter = state.filter || 'allMoves';
    const list = id('ratedRows');
    function evidence(row) {
      const events = [row.missedWin && 'missedWin', row.missedBlock && 'missedBlock', row.lostWin && 'lostWin'].filter(Boolean);
      const history = t('lineScore') + ' ' + row.before + ' → ' + row.after;
      const title = events.length ? events.map(t).join(' · ') : t(row.reason);
      const hint = row.fasterDistance ? 'fasterHint' :
        row.reason === 'proven' ? 'keptWinHint' : row.reason === 'alreadyLost' ? 'noChoiceHint' : '';
      const score = row.source === 'deep' ? '<p>' + t('depth') + ' ' + row.depth + ' · ' +
        t('played') + ' ' + row.playedScore + ' · ' + t('best') + ' ' + row.bestScore + ' · Δ' + row.gap +
        ' ' + t('searchUnits') + '</p>' : '';
      const recheck = changes(row, name);
      const distance = row.fasterDistance ?
        '<p class="distance-note">' + t('fasterLine') + ' ' + name(row.best) + ' · ' + row.fasterDistance +
        ' ' + t('plies') + '　' + t('played') + ' ' + name(row.move) + ' · ' + (row.afterDistance + 1) +
        ' ' + t('plies') + '</p>' :
        Number.isInteger(row.beforeDistance) && Number.isInteger(row.afterDistance) ?
        '<p class="distance-note">' + t('distanceBest') + ' ' + row.beforeDistance + ' · ' +
        t('distancePlayed') + ' ' + (row.afterDistance + 1) + (row.lossOfTempo > 0 ?
          ' · ' + t(row.afterDistance + 1 > row.beforeDistance ? 'winDelayed' : 'defenseLost') +
          ' ' + row.lossOfTempo + ' ' + t('plies') : '') + '</p>' : '';
      return '<div class="evidence" id="evidence' + row.step + '" hidden><b>' + title + '</b>' +
        (hint ? '<p>' + t(hint) + '</p>' : '') +
        '<p>' + history + '</p>' + score + distance + recheck + (row.pv.length ? '<p>' + t('best') + '　' +
          row.pv.slice(0, 9).map(name).join(' → ') + '</p>' : '') +
        (row.playedPv?.length && row.move !== row.best ? '<p>' + t('played') + '　' +
          row.playedPv.slice(0, 9).map(name).join(' → ') + '</p>' : '') + research(row, name) + '</div>';
    }
    function selectTurn(step) {
      for (const cell of view.querySelectorAll('[data-turn]')) {
        if (cell.dataset.turn === step) cell.setAttribute('aria-current', 'step');
        else cell.removeAttribute('aria-current');
      }
    }
    function redraw() {
      selectTurn(null);
      for (const button of view.querySelectorAll('[data-filter]')) {
        button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
      }
      const stars = filter === 'stars';
      const audit = auditGroups.includes(filter);
      const proofGroup = proofGroups.includes(filter);
      const group = audit || proofGroup || categories.includes(filter) || filter === 'preserved' || filter === 'added';
      for (const button of view.querySelectorAll('[data-group]')) {
        button.setAttribute('aria-pressed', String(button.dataset.group === filter));
      }
      id('jumpNote').textContent = (group ? t('confidence_' + filter) + ' · ' : '') + t(stars ? 'goAfter' : 'jumpBack');
      const items = report.rows.filter(row => stars ? note(row.step).star :
        audit ? row.moveStatus === filter : proofGroup ? row[filter] : filter === 'added' ? row.added :
        filter === 'preserved' ? row.reason === 'proven' : group ? category(row) === filter :
        filter === 'allMoves' || report.keys.includes(row.step));
      list.innerHTML = items.map(row => {
        const { step, move, best, side, ms, reason, gap } = row;
        const memo = note(step);
        const title = '#' + step + ' · ' + t('name' + side) + ' · ' + t(reason) + ' · ' + t('confidence_' + row.confidence) +
          (gap === null || gap === undefined ? '' : ' Δ' + gap) + (memo.text ? ' · ' + t('marked') : '');
        return '<div class="rated-row"><button class="rating s' + side + '" data-' +
          (stars ? 'after' : 'before') + '="' + step + '" title="' + title +
          '"><small>' + step + (memo.text ? ' •' : '') + '</small><b>' + name(move) + '</b><span>' +
          (best === undefined ? '–' : name(best)) + '</span><span class="rank-grade">' + gradeBadge(row) +
          '<small>' + t('confidence_' + row.confidence) + (gap != null ? ' Δ' + gap : '') + '</small></span>' +
          '<small>' + duration(ms) + '</small></button><button class="explain" data-detail="' + step +
          '" aria-label="' + t('showDecision') + ' #' + step + '" aria-controls="evidence' + step +
          '" aria-expanded="false">' + icon('next') + '</button><button class="bookmark" data-star="' + step +
          '" aria-pressed="' + memo.star + '" aria-label="' + t('star') + ' #' + step + '">' +
          (memo.star ? '★' : '☆') + '</button></div>' + evidence(row);
      }).join('');
      if (!items.length) list.textContent = t(stars ? 'noStars' : 'noKeys');
      if (stars && note(0).star) {
        if (!items.length) list.textContent = '';
        list.insertAdjacentHTML('afterbegin', '<button data-after="0">★ ' + t('startNode') + '</button>');
      }
    }
    function inspectProof(button) {
      const panel = button.closest('.proof-ledger');
      const record = panel.dataset.record;
      const row = record === 'tail' ? report.tail : report.rows[Number(record) - 1];
      const proof = row.proofs.find(p => p.index === Number(button.dataset.proof));
      for (const option of panel.querySelectorAll('[data-proof]')) {
        option.setAttribute('aria-pressed', String(option === button));
      }
      panel.querySelector('.proof-inspector div').innerHTML = proofLine(proof, name, row);
    }
    view.onclick = e => {
      const button = e.target.closest('button');
      if (!button) return;
      if (button.dataset.proof != null) return inspectProof(button);
      const { before, after, star, filter: next, detail = button.dataset.inspect || button.dataset.turn } = button.dataset;
      if (before) jump(+before - 1);
      else if (after) jump(+after);
      else if (detail) {
        const navigate = !!button.dataset.inspect || !!button.dataset.turn;
        if (navigate && !id('evidence' + detail)) {
          filter = 'allMoves';
          redraw();
        }
        const panel = id('evidence' + detail);
        if (!panel) return;
        panel.hidden = !navigate && !panel.hidden;
        const control = list.querySelector('[data-detail="' + detail + '"]');
        control.setAttribute('aria-expanded', String(!panel.hidden));
        selectTurn(panel.hidden ? null : detail);
        if (navigate) {
          control.focus({ preventScroll: true });
          control.closest('.rated-row').scrollIntoView({ block: 'start', behavior: 'instant' });
        }
        if (deep && !button.dataset.inspect && !panel.hidden) {
          const slider = view.querySelector('.review-plot input');
          slider.value = detail;
          slider.oninput();
        }
      }
      else if (star) {
        const top = list.scrollTop;
        toggle(+star);
        redraw();
        list.scrollTop = top;
        if (filter !== 'stars') list.querySelector('[data-star="' + star + '"]').focus({ preventScroll: true });
        else view.querySelector('[data-filter=stars]').focus({ preventScroll: true });
      } else if (next || button.dataset.group) {
        filter = next || (filter === button.dataset.group ? 'allMoves' : button.dataset.group);
        redraw();
        list.scrollTop = 0;
        if (button.dataset.group && matchMedia('(max-width: 840px)').matches) {
          list.closest('.move-grades').scrollIntoView({ block: 'start' });
        }
      }
    };
    redraw();
    const summary = view.querySelector('.overview');
    if (state.filter) {
      for (const control of list.querySelectorAll('[data-detail]')) {
        if (!state.expanded.has(control.dataset.detail)) continue;
        id('evidence' + control.dataset.detail).hidden = false;
        control.setAttribute('aria-expanded', 'true');
      }
      selectTurn(state.turn);
      for (const panel of view.querySelectorAll('.proof-ledger')) {
        const index = state.proofs.get(panel.dataset.record);
        const choice = index && panel.querySelector('[data-proof="' + index + '"]');
        if (choice && choice.getAttribute('aria-pressed') !== 'true') inspectProof(choice);
      }
      summary.querySelectorAll('details').forEach((item, i) => { item.open = state.details[i]; });
      summary.scrollTop = state.top;
      list.scrollTop = state.scroll;
    }
    // Keep view choices separate from the report and its active scan.
    // Restoring them directly avoids synthetic clicks, jumps or fresh searches.
    return () => {
      const plot = summary.querySelector('.review-plot');
      const proofs = new Map();
      for (const button of view.querySelectorAll('[data-proof][aria-pressed=true]')) {
        proofs.set(button.closest('.proof-ledger').dataset.record, button.dataset.proof);
      }
      return show(report, options, {
        filter, proofs, top: summary.scrollTop, scroll: list.scrollTop,
        curve: plot?.dataset.visible, point: plot?.querySelector('input').valueAsNumber,
        turn: view.querySelector('[data-turn][aria-current]')?.dataset.turn,
        details: [...summary.querySelectorAll('details')].map(item => item.open),
        expanded: new Set([...list.querySelectorAll('[data-detail][aria-expanded=true]')].map(b => b.dataset.detail))
      });
    };
  }
  globalThis.HexDashboard = { show };
})();
