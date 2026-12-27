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

  function evaluation(view, report, name) {
    const root = view.querySelector('.review-plot');
    const { scores, searchScores, rows } = report, end = rows.length;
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
    root.innerHTML = '<div class="curve-head"><h3>' + t('curveHeading') + '</h3><div class="switcher">' +
      modes.map(key => '<button data-curve="' + key + '">' + t(key) + '</button>').join('') +
      '</div></div><svg viewBox="0 0 450 104" role="img" aria-label="' + t('curveGuide') + '">' +
      '<defs><linearGradient id="depthColors" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="104">' +
      '<stop offset=".5" stop-color="var(--red)"/><stop offset=".5" stop-color="var(--blue)"/></linearGradient></defs>' +
      '<path stroke="var(--stroke)" d="M8 52H442"/>' + series(scores, 'staticCurve') +
      series(searchScores, 'searchCurve') + '</svg><small>' + t('curveGuide') + '</small>';
    function show(key) {
      root.dataset.visible = key;
      for (const button of root.querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(button.dataset.curve === key));
      }
    }
    show('bothCurves');
    root.onclick = e => { if (e.target.dataset.curve) show(e.target.dataset.curve); };
  }

  function research(row, name) {
    if (!row.depth) return '';
    const leaders = row.iterations.map(it => '<span title="' + t('depth') + ' ' + it.depth + '">' +
      '<small>' + it.depth + '</small> ' + name(it.index) + '</span>').join('');
    const list = row.candidates.slice(0, 5).map((c, i) => {
      const first = row.candidates[0];
      const metric = row.source === 'deep' && Math.max(Math.abs(c.score), Math.abs(first.score)) < 250000 ?
        'Δ' + (first.score - c.score) : c.proven ? t('proven' + c.proven) : '';
      return '<div><b>' + (i + 1) + '</b><span>' + (c.pv || [c.index]).slice(0, 6).map(name).join(' → ') +
        (c.index === row.move ? ' ✓' : '') + '</span><strong>' + metric + '</strong></div>';
    }).join('');
    const tags = [t('confidence_' + row.confidence), t('depth') + ' ' + row.depth];
    if (row.budgetMs != null) tags.push(t('budget') + ' ' + row.budgetMs + ' ms');
    if (row.limited) tags.push(t('limited'));
    return '<p class="rank-meta">' + tags.join(' · ') + '</p>' +
      (row.iterations.length > 1 ? '<div class="leaders">' + t('pickHistory') + leaders + '</div>' : '') +
      (row.candidates.length > 1 ? '<div class="rank-lines"><small>' + t('rankedPV') + '</small>' + list + '</div>' : '') +
      (row.mustPlay.length ? '<p>' + t('mustDefend') + '　' + row.mustPlay.map(name).join(' ') + '</p>' : '') +
      (row.carrier.length ? '<p>' + t('routeProof') + '　' + row.carrier.map(name).join(' ') + '</p>' : '');
  }

  function card(stats, side) {
    const hit = stats.n ? Math.round(stats.hits * 100 / stats.n) + '%' : '–';
    const bar = stats.distribution.map((count, i) => count ?
      '<span class="g' + i + '" style="flex:' + count + '" title="' + t(grades[i]) + ' × ' + count + '"></span>' : '').join('');
    const details = [['agree', hit], ['missedNow', stats.misses], ['ms', duration(stats.ms)]];
    return '<div class="summary-card s' + side + '"><div class="summary-name"><b>' + t('name' + side) +
      '</b><small>' + t('rated') + ' ' + stats.n + '</small></div><div class="accuracy"><strong>' +
      accuracy(stats) + '</strong> ' + t('accuracy') + '</div><div class="distribution">' + bar + '</div>' +
      '<div class="metrics">' + details.map(([key, value]) => '<span>' + t(key) + '<b>' + value +
        '</b></span>').join('') + '</div><div class="turning">' + t('lostWins') + ' ' + stats.lostWins +
        '　·　' + t('missedBlocks') + ' ' + stats.missedBlocks + '</div></div>';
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
    return '<div class="summary-pair">' + card(players[1], 1) + card(players[2], 2) +
      '</div><div class="grade-key">' + hist + '</div>' + callout +
      (deep ? '<section class="review-plot"></section>' : '') +
      '<h3>' + t('byPhase') + '</h3><div class="phase-table">' + phaseRows.join('') +
      '</div><h3>' + t('clockChart') + '</h3>' + clock +
      (report.swap ? '<p>' + t('swappedStats') + '</p>' : '') +
      '<details><summary>' + t('method') + '</summary><p>' + t('formula') + ' ' + t('thirds') +
      ' ' + t('deepScale') + '</p></details>';
  }

  function show(report, { name, jump, note, toggle, deep }) {
    const view = id('reportView');
    view.innerHTML = '<div class="overview">' + overview(report, name, deep) +
      '</div><div class="move-grades"><div class="heading"><h3>' + t('grading') +
      '</h3><div class="switcher">' + ['allMoves', 'keyMoves', 'stars'].map(key =>
        '<button data-filter="' + key + '">' + t(key) + '</button>').join('') +
      '</div></div><small id="jumpNote"></small><div class="row-head">' +
      ['#', t('played'), t('best'), t('gradeTitle'), t('ms')].map(a => '<span>' + a + '</span>').join('') +
      '</div><div id="ratedRows"></div></div>';
    if (deep) evaluation(view, report, name);
    view.querySelector('.overview').insertAdjacentHTML('beforeend', '<p>' + t('countHint') + '</p>');
    let filter = 'allMoves';
    const list = id('ratedRows');
    function evidence(row) {
      const events = [row.missedWin && 'missedWin', row.missedBlock && 'missedBlock', row.lostWin && 'lostWin'].filter(Boolean);
      const history = t('lineScore') + ' ' + row.before + ' → ' + row.after;
      const title = events.length ? events.map(t).join(' · ') : t(row.reason);
      const score = row.source === 'deep' ? '<p>' + t('depth') + ' ' + row.depth + ' · ' +
        t('played') + ' ' + row.playedScore + ' · ' + t('best') + ' ' + row.bestScore + ' · Δ' + row.gap +
        ' ' + t('searchUnits') + '</p>' : '';
      return '<div class="evidence" id="evidence' + row.step + '" hidden><b>' + title + '</b>' +
        '<p>' + history + '</p>' + score + (row.pv.length ? '<p>' + t('best') + '　' +
          row.pv.slice(0, 9).map(name).join(' → ') + '</p>' : '') +
        (row.playedPv?.length && row.move !== row.best ? '<p>' + t('played') + '　' +
          row.playedPv.slice(0, 9).map(name).join(' → ') + '</p>' : '') + research(row, name) + '</div>';
    }
    function redraw() {
      for (const button of view.querySelectorAll('[data-filter]')) {
        button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
      }
      const stars = filter === 'stars';
      id('jumpNote').textContent = t(stars ? 'goAfter' : 'jumpBack');
      const items = report.rows.filter(row => stars ? note(row.step).star :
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
    view.onclick = e => {
      const button = e.target.closest('button');
      if (!button) return;
      const { before, after, star, filter: next, detail } = button.dataset;
      if (before) jump(+before - 1);
      else if (after) jump(+after);
      else if (detail) {
        const panel = id('evidence' + detail);
        panel.hidden = !panel.hidden;
        button.setAttribute('aria-expanded', String(!panel.hidden));
      }
      else if (star) {
        const top = list.scrollTop;
        toggle(+star);
        redraw();
        list.scrollTop = top;
        if (filter !== 'stars') list.querySelector('[data-star="' + star + '"]').focus({ preventScroll: true });
        else view.querySelector('[data-filter=stars]').focus({ preventScroll: true });
      } else if (next) {
        filter = next;
        redraw();
        list.scrollTop = 0;
      }
    };
    redraw();
  }
  globalThis.HexDashboard = { show };
})();
