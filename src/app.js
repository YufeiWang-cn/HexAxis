(() => {
  'use strict';
  const { t, setText, icon, label, id, toggleLanguage } = HexUI;
  const { coord, decodeRecord, encodeRecord } = HexRules;
  const { puzzle } = HexMatch;
  const draw = buildBoard(id('board'), playMove);
  const numberButton = id('numbers');
  const form = id('settings');
  const library = new HexLibrary.Library();
  const session = new HexSession.Session(library, () => performance.now(), notice);
  session.restoreTab();
  const boardView = HexViewport.create(id('viewport'), id('board'));
  const engine = HexEngine.create();
  const studio = HexStudio.create(n => seek(n), () => render());
  const modal = () => document.querySelector('dialog[open]');
  let match = session.match;
  let numbers = false, hint = null, playback = 0, delay, token = 0;
  let toastTimer, pending = '', failure = '', studying = false, insight = null;
  let deepScan = false;
  let warned = false, reading = 0, sharedPosition = null, copyVersion = 0;
  // Only keep completed analyses in this tab. The swap right is part of the position.
  const recentAnalysis = new Map();
  const narrow = matchMedia('(max-width: 600px)');
  let zoomed = false, picked = null;
  const desk = HexDesk.create({ session, library, openDialog, insight: () => insight,
    liveAnalysis: () => cachedAnalysis(analysisKey()),
    onClear() {
      // Both the displayed choice and the trend may include the old scan.
      // Re-render from independent sources before observing another point.
      insight = cachedAnalysis(analysisKey()) || null;
      studio.resetTimeline();
      render();
    },
    requestAnalysis() {
      if (!insight && !pending && !failure && studying) search('analysis');
    },
    navigate(line, step) {
      if (!line || line.current) return seek(step);
      change(() => {
        const valid = data => data.size === match.options.size && data.pieRule === match.options.pieRule &&
          data.moves.length >= step && line.moves.slice(0, step).every((m, i) => data.moves[i] === m);
        if (!session.open(line.id, valid)) { toast('parentMissing'); return false; }
        session.match.seek(step);
      }, '', true);
    },
    tryMove(move) {
      const moves = Array.isArray(move) ? move : [move];
      if (match.state.winner || !moves.length) return;
      const prefix = match.moves.slice(0, match.cursor);
      try { HexRules.replay(match.options.size, [...prefix, ...moves], match.options.pieRule); }
      catch { toast('bad'); return; }
      change(() => {
        session.branch({ variation: true });
        for (const i of moves) session.match.commit(i);
        session.persist();
      }, '', true);
    }
  });
  function analysisKey() {
    const { cells, side, canSwap } = match.state;
    return [match.options.size, +match.options.pieRule, side, +canSwap, cells.join(''),
      match.moves[match.cursor] ?? '-'].join('/');
  }
  // A transposition can reuse search work, but proof dependencies, conflicts
  // and review history belong to the exact prefix where they were observed.
  function cachedAnalysis(key) {
    const entry = recentAnalysis.get(key);
    if (!entry || entry.prefix === match.moves.slice(0, match.cursor).join('.')) return entry?.result;
    const raw = HexEngine.measurement(entry.result);
    if (!raw || entry.result.conflict) return;
    return { ...raw, deep: entry.result.deep, swap: entry.result.swap,
      attemptBudget: raw.budgetMs, reusedPosition: true };
  }
  const interactive = () => match.running && !match.computer && !modal() && !studying;

  function notice(result) {
    if (!result.ok && !warned) {
      warned = true;
      toast('memory');
    } else if (result.conflict) toast('conflict');
    id('temporary').hidden = library.available;
  }

  function toast(key) {
    clearTimeout(toastTimer);
    setText(id('toast'), key);
    id('toast').hidden = false;
    toastTimer = setTimeout(() => id('toast').hidden = true, 2800);
  }
  function syncClock() {
    session.runClock(!modal() && !document.hidden && !studying && failure !== 'move');
    clocks();
  }
  function clocks() {
    const totals = match.elapsed();
    if (match.running) totals[match.seat(match.state.side)] += session.elapsed();
    for (const side of [1, 2]) {
      const seconds = Math.floor(totals[match.seat(side)] / 1000);
      const time = [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
      const el = id('player' + side).querySelector('time');
      if (el.textContent !== time) el.textContent = time;
    }
  }
  function pause() {
    cancel(true);
    session.runClock(false);
    session.checkpoint();
    session.saveTab();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    else resume();
  });
  window.addEventListener('pagehide', pause);
  window.addEventListener('pageshow', event => { if (event.persisted) resume(); });
  setInterval(clocks, 500);

  function status() {
    const { winner, side } = match.state;
    const ai = match.options.mode === 'ai';
    const color = winner || side;
    const busy = !!pending;
    let title = ai ? t(match.computer ? 'thinking' : 'turn') : t('turn' + side);
    let detail = t('goal' + color);
    if (failure === 'move') {
      title = t('failed');
      detail = t('retry');
    } else if (studying) {
      title = t('analysis');
      detail = winner ? t('win' + winner) : t('turn' + side);
    } else if (!match.live) {
      title = t('review');
      detail = match.cursor + ' / ' + match.moves.length;
    } else if (winner) {
      title = ai ? t(match.seat(winner) === match.options.human ? 'victory' : 'defeat') : t('win' + winner);
      detail = t('name' + winner) + ' · ' + t('goal' + winner);
    } else if (pending === 'hint') {
      detail = t('searching');
    } else if (zoomed && !match.computer && hint === null) {
      detail = picked === null ? t('pan') : coord(picked, match.options.size);
    } else if (hint !== null) {
      detail = hint === 'swap' ? t('adviceSwap') : t('advice') + ' ' + coord(hint, match.options.size);
    }
    id('signal').className = 'signal s' + color + (busy ? ' busy' : '');
    id('status').textContent = title;
    id('detail').textContent = detail;
  }

  function players() {
    const { size, mode, level, human } = match.options;
    id('mode').textContent = session.kind === 'shared' ? t('shared') : t(mode);
    id('dimensions').textContent = size + ' × ' + size;
    for (const side of [1, 2]) {
      const seat = match.seat(side);
      const bot = mode === 'ai' && seat !== human;
      const name = bot ? t('bot') + ' · ' + t(level) : t(mode === 'ai' ? 'you' : 'p' + seat);
      const player = id('player' + side);
      player.querySelector('b').textContent = name;
      player.querySelector('.avatar').innerHTML = icon(bot ? 'robot' : 'human');
      player.classList.toggle('current', (match.state.winner || match.state.side) === side);
    }
  }

  let historyKey, lastCursor;
  function history() {
    const { moves, cursor, options } = match;
    const list = id('list');
    id('count').textContent = moves.length ? cursor + ' / ' + moves.length : '';
    id('empty').hidden = moves.length > 0;
    if (!studying) {
      const key = [document.documentElement.lang, options.size, ...moves].join('.');
      const rebuild = key !== historyKey;
      const focused = list.contains(document.activeElement);
      if (rebuild) {
        historyKey = key;
        let color = 1;
        list.innerHTML = moves.map((move, i) => {
          const value = move === 'swap' ? t('swap') : coord(move, options.size);
          const description = (i + 1) + ' ' + t('name' + color) + ' ' + value;
          const button = '<button aria-label="' + description + '" class="entry s' + color +
            '" data-step="' + (i + 1) + '"><small>' + (i + 1) + '</small><i></i>' + value + '</button>';
          if (move !== 'swap') color = HexRules.other(color);
          return button;
        }).join('');
      }
      if (rebuild || lastCursor !== cursor) {
        const first = rebuild ? 1 : Math.max(1, Math.min(lastCursor, cursor));
        const end = rebuild ? moves.length : Math.max(lastCursor, cursor);
        for (let i = first; i <= end; i++) {
          const entry = list.children[i - 1];
          entry.classList.toggle('selected', i === cursor);
          entry.classList.toggle('later', i > cursor);
          if (i === cursor) entry.setAttribute('aria-current', 'step');
          else entry.removeAttribute('aria-current');
        }
        lastCursor = cursor;
        if (focused) list.children[cursor - 1]?.focus({ preventScroll: true });
        scrollToCurrent();
      }
    }
    id('prev').disabled = id('first').disabled = cursor === 0;
    id('next').disabled = id('last').disabled = match.live;
    id('play').disabled = id('export').disabled = id('download').disabled = !moves.length;
    id('play').innerHTML = icon(playback ? 'pause' : 'play');
    label(id('play'), playback ? 'pause' : 'play');
  }
  function scrollToCurrent() {
    const list = id('list');
    const scroll = list.parentElement;
    const tail = Math.max(0, (scroll.clientHeight + 3) % 39);
    list.style.setProperty('--tail', tail + 'px');
    const selected = list.querySelector('.selected');
    if (!selected) scroll.scrollTop = 0;
    else if (selected.offsetTop < scroll.scrollTop) scroll.scrollTop = selected.offsetTop;
    else if (selected.offsetTop + selected.offsetHeight + tail > scroll.scrollTop + scroll.clientHeight)
      scroll.scrollTop = selected.offsetTop + selected.offsetHeight + tail - scroll.clientHeight;
  }
  window.addEventListener('resize', scrollToCurrent);

  function render(fresh = false) {
    status();
    players();
    const review = !match.live;
    const source = library.current;
    id('temporary').hidden = library.available;
    id('analysis').hidden = !studying;
    if (studying) desk.update({ pending, playback, failure, deepScan });
    id('panel').classList.toggle('studying', studying);
    id('study').setAttribute('aria-pressed', String(studying));
    id('back').hidden = !studying;
    id('parent').hidden = studying || !!session.kind || !source?.parentId;
    if (!id('parent').hidden) {
      id('parent').innerHTML = icon('branch') + t('origin') + ' · ' + source.branchAt;
    }
    const overlay = studying ? studio.render(match, insight,
      { pending, failure, playback, evidence: desk.evidence(match), observe: desk.observe }) : null;
    draw(match.state, match.options.size, {
      moves: match.moves.slice(0, match.cursor), hint: picked ?? hint, numbers, fresh, overlay,
      playable: match.running && !match.computer && !studying,
      describe: (i, stone) => coord(i, match.options.size) + ' ' + t(stone ? 'name' + stone : 'vacant')
    });
    id('undo').hidden = review || studying;
    id('undo').disabled = !match.canUndo;
    id('hint').hidden = review || studying || !!match.state.winner || !!failure;
    id('hint').disabled = match.computer || pending === 'hint';
    id('swap').hidden = review || studying || !match.state.canSwap || match.computer;
    id('retryAI').hidden = !failure;
    id('manual').hidden = failure !== 'move';
    id('branch').hidden = !review;
    id('live').hidden = !review || studying;
    id('again').hidden = !match.state.winner || studying ||
      session.kind === 'shared' && match.moves.length === sharedPosition.moves.length &&
        match.moves.every((move, i) => move === sharedPosition.moves[i]);
    id('again').querySelector('span').textContent = t(session.kind ? 'retry' : 'again');
    id('exitDemo').hidden = !session.kind || review || studying;
    id('exitDemo').querySelector('span').textContent = t(session.kind === 'shared' ? 'exitShare' : 'exitDemo');
    id('place').hidden = id('cancelPlace').hidden = picked === null;
    if (picked !== null) {
      id('place').textContent = t('place') + ' ' + coord(picked, match.options.size);
      for (const key of ['undo', 'hint', 'swap', 'exitDemo', 'retryAI']) id(key).hidden = true;
    }
    history();
    syncClock();
    boardView.follow(match.state, picked ?? hint, overlay);
  }

  function cancel(keepPosition = false) {
    token++;
    clearTimeout(delay);
    engine.cancel();
    clearInterval(playback);
    playback = 0;
    pending = '';
    if (!keepPosition) picked = hint = insight = null;
  }

  function search(kind, fresh = false, analysisMs = 800) {
    const exploring = kind === 'analysis' && id('deskDialog').open && id('reportView').hidden;
    if (pending || (modal() && !exploring) || document.hidden || match.state.winner) return;
    const generation = ++token;
    const { cells, side, canSwap } = match.state;
    const { size, level, pieRule } = match.options;
    const analysis = kind === 'analysis';
    deepScan = analysis && analysisMs > 800;
    pending = kind;
    failure = '';
    render(fresh);
    delay = setTimeout(async () => {
      if (generation !== token) return;
      try {
        const swap = canSwap && HexAI.shouldSwap(cells, size);
        const options = { pieRule, level: analysis ? 'hard' : kind === 'hint' ? 'normal' : level,
          analysis, timeMs: analysis ? analysisMs : undefined };
        if (analysis && Number.isInteger(match.moves[match.cursor])) options.played = match.moves[match.cursor];
        const result = swap && !analysis ? { index: 'swap' } : await engine.run(cells, size, side, options);
        if (!result || generation !== token) return;
        pending = '';
        if (analysis) {
          // The live ranking belongs to the board worker. A stronger batch
          // may lead on the board without becoming a new live measurement.
          desk.recordSearch(match, result);
          const key = analysisKey(), live = HexEngine.prefer(cachedAnalysis(key), result);
          const describe = chosen => {
            const retained = HexEngine.measurement(chosen)?.candidates !== result.candidates;
            return { ...chosen, swap, retained,
              attemptLimited: !!result.limited, attemptBudget: result.budgetMs,
              deep: deepScan && !result.limited && !retained && result.budgetMs >= analysisMs };
          };
          insight = describe(desk.resolve(match, match.cursor, HexEngine.prefer(desk.lookup(match), live)));
          recentAnalysis.delete(key);
          if (recentAnalysis.size >= 32) recentAnalysis.delete(recentAnalysis.keys().next().value);
          recentAnalysis.set(key, { prefix: match.moves.slice(0, match.cursor).join('.'), result: describe(live) });
        }
        else if (kind === 'hint') hint = desk.move(match, result.index, result);
        else {
          const recommended = desk.move(match, result.index, result);
          id('announcement').textContent = recommended === 'swap' ? t('swapped') :
            t('aiPlayed') + ' ' + coord(recommended, size);
          commit(recommended);
          return;
        }
      } catch {
        if (generation !== token) return;
        pending = '';
        failure = kind;
        toast('failed');
      }
      render();
    }, kind === 'move' ? 240 : 70);
  }

  function resume(fresh = false) {
    const ready = !pending && !failure && !modal() && !document.hidden && !playback && !match.state.winner;
    if (ready && studying) {
      const fromReport = desk.lookup(match);
      insight = desk.resolve(match, match.cursor, HexEngine.prefer(insight || cachedAnalysis(analysisKey()), fromReport));
      if (!HexEngine.measurement(insight)) {
        insight = null;
        return search('analysis');
      }
    }
    if (ready && !studying && match.running && match.computer) return search('move', fresh);
    render(fresh);
  }

  function commit(move) {
    cancel();
    failure = '';
    session.commit(move);
    resume(true);
    if (move === 'swap') toast('swapped');
  }
  function playMove(i) {
    if (!interactive() || match.state.cells[i]) return;
    if (!zoomed) return commit(i);
    cancel();
    picked = i;
    render();
  }
  id('place').onclick = () => {
    if (interactive() && picked !== null && !match.state.cells[picked]) commit(picked);
  };
  id('cancelPlace').onclick = () => { picked = null; render(); };
  function setZoom(on) {
    picked = null;
    zoomed = on;
    boardView.setZoom(on, match.options.size);
    id('zoom').setAttribute('aria-pressed', String(on));
  }
  id('zoom').onclick = () => { setZoom(!zoomed); render(); };
  narrow.addEventListener('change', () => { if (zoomed) { setZoom(false); render(); } });
  function seek(n, playing = false) {
    if (!playing || n === match.moves.length) cancel();
    failure = '';
    match.seek(n);
    resume();
  }
  function updateUrl(kind, hash = '') {
    const url = new URL(location.href);
    url.hash = hash;
    if (kind === 'demo') url.searchParams.set('puzzle', '1');
    else url.searchParams.delete('puzzle');
    if (!studying || kind !== 'demo') url.searchParams.delete('analysis');
    url.searchParams.delete('report');
    try { window.history.replaceState(null, '', url.href); } catch { /* local file */ }
  }
  function change(action, hash = '', analyze = false) {
    if (action() === false) return;
    desk.dismiss();
    cancel();
    setZoom(false);
    failure = '';
    studying = analyze;
    match = session.match;
    updateUrl(session.kind, hash);
    resume();
  }
  function visit(config, kind, hash) {
    if (kind === 'shared') sharedPosition = config;
    change(() => session.visit(config, kind), hash);
  }
  function openDialog(name) {
    if (name !== 'deskDialog' || pending !== 'analysis') cancel(true);
    id(name).showModal();
    render();
  }
  document.querySelectorAll('dialog').forEach(dialog => {
    dialog.querySelectorAll('.close').forEach(button => button.onclick = () => dialog.close());
    dialog.addEventListener('close', () => {
      if (dialog === id('filesDialog')) reading++;
      resume();
    });
    dialog.addEventListener('click', event => {
      const r = dialog.getBoundingClientRect();
      if (event.target === dialog && (event.clientX < r.left || event.clientX > r.right ||
          event.clientY < r.top || event.clientY > r.bottom)) dialog.close();
    });
  });
  function focusMode(active) {
    document.body.classList.toggle('focus', active);
    id('focus').setAttribute('aria-pressed', String(active));
    id('focus').innerHTML = icon(active ? 'shrink' : 'expand');
    if (!active) scrollToCurrent();
  }
  function toggleStudy() {
    cancel();
    failure = '';
    studying = !studying;
    if (studying) focusMode(false);
    resume();
  }
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || modal()) return;
    if (picked !== null) id('cancelPlace').click();
    else if (zoomed) { setZoom(false); render(); }
    else if (document.body.classList.contains('focus')) focusMode(false);
    else if (studying) toggleStudy();
  });
  id('study').onclick = id('back').onclick = toggleStudy;
  id('manualBudget').onchange = () => render();
  id('recheck').onclick = () => {
    if (!studying || pending || playback || match.state.winner) return;
    cancel();
    search('analysis', false, Number(id('manualBudget').value));
  };
  id('retryAI').onclick = () => search(failure);
  id('manual').onclick = () => {
    match.options.mode = 'local';
    failure = '';
    session.persist();
    resume();
  };
  id('focus').onclick = () => focusMode(!document.body.classList.contains('focus'));
  numberButton.onclick = () => {
    numbers = !numbers;
    numberButton.setAttribute('aria-pressed', String(numbers));
    render();
  };
  function switchLanguage() {
    toggleLanguage();
    // The last live announcement has already been read. Do not announce a
    // stale AI move again or restart a pending search, playback or turn.
    id('announcement').textContent = '';
    if (id('filesDialog').open) showLibrary();
    if (id('deskDialog').open) desk.translate();
    render();
  }
  document.querySelectorAll('[data-language]').forEach(button => button.onclick = switchLanguage);
  id('help').onclick = () => openDialog('helpDialog');
  id('files').onclick = id('temporary').onclick = () => {
    openDialog('filesDialog');
    session.checkpoint();
    showLibrary();
  };
  id('hint').onclick = () => {
    if (!interactive()) return;
    if (hint !== null) { hint = null; render(); }
    else search('hint');
  };
  id('undo').onclick = () => {
    if (!match.canUndo) return;
    cancel();
    failure = '';
    session.undo();
    resume();
  };
  id('swap').onclick = () => { if (interactive() && match.state.canSwap) commit('swap'); };
  id('first').onclick = () => seek(0);
  id('prev').onclick = () => seek(match.cursor - 1);
  id('next').onclick = () => seek(match.cursor + 1);
  id('last').onclick = id('live').onclick = () => seek(match.moves.length);
  id('play').onclick = () => {
    if (playback) return seek(match.cursor);
    cancel();
    failure = '';
    match.seek(match.live ? 0 : match.cursor);
    playback = setInterval(() => seek(match.cursor + 1, true), 850);
    render();
  };
  id('list').onclick = e => {
    const button = e.target.closest('[data-step]');
    if (button) seek(Number(button.dataset.step));
  };
  id('branch').onclick = () => openDialog('branchDialog');
  id('confirmBranch').onclick = () => {
    id('branchDialog').close();
    change(() => session.branch());
  };

  function modeFields() {
    form.querySelectorAll('.single').forEach(el => el.hidden = form.elements.mode.value === 'local');
  }
  id('new').onclick = () => {
    for (const [k,v] of Object.entries(match.options)) {
      if (k === 'pieRule') form.elements[k].checked = v;
      else form.elements[k].value = String(v);
    }
    modeFields();
    openDialog('newDialog');
  };
  form.onchange = modeFields;
  form.onsubmit = e => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    id('newDialog').close();
    change(() => session.create({ ...data, size: Number(data.size), human: Number(data.human), pieRule: !!data.pieRule }));
  };
  id('again').onclick = () => {
    if (session.kind === 'demo') visit(puzzle(), 'demo');
    else if (session.kind === 'shared') visit(sharedPosition, 'shared', location.hash);
    else change(() => session.create(match.options));
  };
  id('exitDemo').onclick = () => change(() => session.leave());

  function openGame(key, parent = false) {
    if (!key) return;
    if (id('filesDialog').open) id('filesDialog').close();
    change(() => {
      if (parent ? session.openParent() : session.open(key)) return true;
      toast(parent ? 'parentMissing' : 'missing');
      return false;
    });
  }
  id('parent').onclick = () => openGame(library.current?.parentId, true);

  function showLibrary() {
    const entries = library.list();
    id('storageNotice').textContent = !library.available ? t('memory') :
      library.damaged ? t('damaged') : t('replace');
    const list = id('library');
    list.replaceChildren();
    for (const { id: key, revision, parentId, branchAt, updatedAt, snapshot: data } of entries) {
      const row = document.createElement('button');
      row.dataset.game = key;
      const stamp = new Date(updatedAt).toLocaleString(document.documentElement.lang,
        { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
      const active = !session.kind && library.current?.revision === revision;
      const title = document.createElement('strong');
      title.textContent = data.size + '×' + data.size + ' · ' + t(data.mode) + ' · ' + data.moves.length;
      const meta = document.createElement('small');
      meta.textContent = stamp + (parentId ? ' · ' + t('variation') + ' #' + branchAt : '') +
        (active ? ' · ' + t('current') : '');
      row.innerHTML = icon(parentId ? 'branch' : 'grid');
      const info = document.createElement('span');
      info.append(title, meta);
      row.append(info);
      list.append(row);
    }
    if (!entries.length) list.textContent = t('empty');
  }
  id('library').onclick = event => openGame(event.target.closest('button')?.dataset.game);

  id('share').onclick = id('sharePosition').onclick = () => {
    copyVersion++;
    const base = location.protocol === 'file:' ? 'https://yufeiwang-cn.github.io/HexAxis/' :
      location.origin + location.pathname;
    id('positionLink').value = base + HexReview.share(match);
    if (id('filesDialog').open) id('filesDialog').close();
    setText(id('copy'), 'copy');
    openDialog('shareDialog');
  };
  id('copy').onclick = async () => {
    const request = ++copyVersion;
    const input = id('positionLink');
    try {
      await navigator.clipboard.writeText(input.value);
      if (request !== copyVersion || !id('shareDialog').open) return;
      setText(id('copy'), 'copied');
    } catch {
      if (request !== copyVersion || !id('shareDialog').open) return;
      input.select();
      setText(id('copy'), 'select');
    }
  };

  id('export').onclick = id('download').onclick = () => {
    const { size, pieRule } = match.options;
    const json = encodeRecord(size, match.moves, pieRule);
    const link = document.createElement('a');
    link.download = 'HexAxis-' + size + 'x' + size + '-' + match.moves.length + '.json';
    link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  };
  id('upload').onclick = () => id('import').click();
  id('import').onchange = async e => {
    const request = ++reading;
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > 65536) throw new Error('Oversized record');
      const config = decodeRecord(await file.text());
      if (request !== reading || !id('filesDialog').open) return;
      id('filesDialog').close();
      change(() => session.create({ ...config, mode: 'local' }));
      toast('loaded');
    } catch {
      if (request !== reading || !id('filesDialog').open) return;
      id('filesDialog').close();
      toast('bad');
    }
  };
  id('demo').onclick = () => {
    id('filesDialog').close();
    visit(puzzle(), 'demo');
  };

  const example = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  example.id = 'guideBoard';
  example.style.width = '200px';
  example.setAttribute('inert', '');
  id('example').append(example);
  const moves = [2, 1, 7, 6, 11, 12, 16, 13, 20];
  buildBoard(example, () => {})(HexRules.replay(5, moves), 5, {
    moves, describe: () => '', playable: false
  });
  function readLocation() {
    if (location.hash.startsWith('#pos=')) {
      try {
        visit(HexReview.parse(location.hash), 'shared', location.hash);
        return;
      } catch { toast('bad'); }
    }
    const params = new URLSearchParams(location.search);
    if (params.has('puzzle')) {
      const demo = puzzle(), step = params.get('analysis');
      const analyze = /^\d{1,2}$/.test(step) && Number(step) <= demo.moves.length;
      change(() => {
        session.visit(demo, 'demo');
        if (analyze) session.match.seek(Number(step));
      }, '', analyze);
      if (analyze && params.get('report') === '1') id('reportOpen').click();
    } else if (session.kind) change(() => session.leave());
    else resume();
  }
  window.addEventListener('hashchange', readLocation);
  readLocation();
  if (!library.available) notice({ ok: false });
  else if (library.damaged) toast('damaged');
})();
