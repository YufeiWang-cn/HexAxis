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

  function create({ session, library, openDialog, insight, requestAnalysis, navigate, tryMove }) {
    const dialog = id('deskDialog'), notes = new HexNotes.Notes();
    const name = i => i === 'swap' ? t('swap') : HexRules.coord(i, session.match.options.size);
    const note = step => notes.get(session.match, step);
    let cancelReport, cachedKey, cached, page, lastInsight, searchFailed;

    function stop() {
      cancelReport?.();
      cancelReport = null;
    }
    function go(line, step) {
      stop();
      dialog.close();
      navigate(line, step);
    }
    function save(step, edit) {
      const stored = notes.set(session.match, step, { ...note(step), ...edit });
      id('noteStatus').textContent = t(stored ? 'recorded' : 'unsaved');
    }
    const toggle = step => save(step, { star: !note(step).star });

    function report() {
      const { options: { size, pieRule }, moves, times } = session.match;
      const data = { size, pieRule, moves: moves.slice(), times: times.slice() };
      const key = JSON.stringify(data);
      const view = id('reportView');
      function display(result) {
        if (!dialog.open || page !== 'report') return;
        cancelReport = null;
        cachedKey = key;
        cached = result;
        HexDashboard.show(result, { name, jump: step => go(null, step), note, toggle });
      }
      if (key === cachedKey) return display(cached);
      view.innerHTML = '<div class="processing" role="status">' + t('searching') +
        '<progress max="' + moves.length + '" value="0"></progress></div>';
      const bar = view.querySelector('progress');
      cancelReport = HexReport.run(data, step => { bar.value = step; }, display, () => {
        view.textContent = t('failed');
        cancelReport = null;
      });
    }

    function tree() {
      const { match } = session, step = match.cursor;
      const family = HexLines.build(library.list(), session.kind ? null : library.current?.id, match);
      const view = id('treeView');
      view.innerHTML = '<div class="panel-top"><h3>' + family.lines.length + ' ' + t('lineCount') +
        '</h3><small>' + t('chooseNode') + '</small></div><div id="lineGraph"></div><div id="lines"></div>' +
        '<div class="tree-tools"><section><div class="heading"><h3>' + t('variations') + '</h3><small>' +
        t(match.state.winner ? 'win' + match.state.winner : 'turn' + match.state.side) +
        '</small></div><div id="trials"></div><p id="trialInfo" role="status"></p></section>' +
        '<section><div class="heading"><h3><label for="annotation">' + t('annotation') + ' · #' +
        step + '</label></h3><button id="pin"></button></div><textarea id="annotation"></textarea>' +
        '<p>' + t('noteHelp') + '</p><div id="markedSteps"></div></section></div>';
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
      requestAnalysis();
      trials();
      const pin = id('pin'), field = id('annotation');
      function marks() {
        const active = note(step).star;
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
      field.value = note(step).text;
      field.oninput = () => { save(step, { text: field.value }); marks(); };
      pin.onclick = () => { toggle(step); marks(); };
      marks();
    }

    // A search may complete while a note is being edited. Only update the
    // suggestions, preserving the textarea, its caret and the graph scroll.
    function trials() {
      lastInsight = insight();
      const items = lastInsight?.candidates?.slice(0, 5) || [];
      id('trials').replaceChildren();
      id('trialInfo').textContent = t(items.length ? 'tryHelp' :
        session.match.state.winner ? 'terminal' : searchFailed ? 'waitLine' : 'searching');
      items.forEach(({ index, pv }, i) => {
        const button = document.createElement('button');
        button.dataset.trial = i;
        button.innerHTML = '<small>' + (i + 1) + '</small><b>' + name(index) + '</b><span>' +
          (pv || []).slice(1, 5).map(move => '→ ' + name(move)).join(' ') + '</span>' +
          '<strong>' + t('tryMove') + '</strong>' + icon('next');
        button.onclick = () => { dialog.close(); tryMove(index); };
        id('trials').append(button);
      });
    }

    function open(which) {
      stop();
      if (!dialog.open) openDialog('deskDialog');
      page = which;
      const { moves, options } = session.match;
      id('deskMeta').textContent = options.size + '×' + options.size + ' · ' + t('moves') + ' ' + moves.length;
      id('noteStatus').textContent = notes.available ? '' : t('unsaved');
      for (const key of ['tree', 'report']) {
        id(key + 'View').hidden = page !== key;
        id(key + 'Tab').setAttribute('aria-pressed', String(page === key));
      }
      dialog.scrollTop = 0;
      if (page === 'report') report();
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
      else if (dialog.open && page === 'report' && id('reportView').querySelector('progress')) report();
      else if (dialog.open && page === 'tree') requestAnalysis();
    });
    for (const key of ['tree', 'report']) {
      id(key + 'Tab').onclick = id(key + 'Open').onclick = () => open(key);
    }
    function update({ pending, playback, failure, deepScan }) {
      searchFailed = !!failure;
      if (dialog.open && page === 'tree' && id('trials') && (lastInsight !== insight() || searchFailed)) trials();
      id('reportTab').disabled = id('reportOpen').disabled = !session.match.moves.length;
      id('recheck').disabled = !!(pending || playback || session.match.state.winner || insight()?.deep || insight()?.solved);
      id('recheck').textContent = t(pending && deepScan ? 'scanning' : insight()?.deep ? 'scanned' : 'deeper');
    }
    return { update, dismiss };
  }

  globalThis.HexDesk = { create };
})();
