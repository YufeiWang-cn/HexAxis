(() => {
  'use strict';
  const { t, icon, label, id, toggleLanguage } = HexUI;
  const { coord, decodeRecord, encodeRecord } = HexRules;
  const { puzzle } = HexMatch;
  const draw = buildBoard(id('board'), playMove);
  const numberButton = id('numbers');
  const form = id('settings');
  const library = new HexLibrary.Library();
  // A read-only visit to an older line shouldn't rewrite it just to make
  // refresh restore the correct game in this particular tab.
  const activeKey = 'hexaxis.active';
  try {
    const active = sessionStorage.getItem(activeKey);
    if (active && active !== library.current?.id) library.open(active);
  } catch { /* Tab storage is optional. */ }
  const session = new HexSession.Session(library, () => performance.now(), notice);
  const engine = HexEngine.create();
  const studio = HexStudio.create(n => seek(n), () => render());
  const modal = () => document.querySelector('dialog[open]');
  let match = session.match;
  let numbers = false, hint = null, playback = 0, delay, token = 0;
  let toastTimer, pending = '', failure = '', studying = false, insight = null;
  let warned = false, reading = 0, sharedPosition = null;
  const interactive = () => match.running && !match.computer && !modal() && !studying;

  function notice(result) {
    if (!result.ok && !warned) {
      warned = true;
      toast(t('memory'));
    } else if (result.conflict) toast(t('conflict'));
    id('temporary').hidden = library.available;
  }

  function toast(text) {
    clearTimeout(toastTimer);
    id('toast').textContent = text;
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
    cancel();
    session.runClock(false);
    session.checkpoint();
    try {
      if (library.current) sessionStorage.setItem(activeKey, library.current.id);
    } catch { /* Fall back to the most recent save. */ }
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

  function history() {
    const { moves, cursor, options } = match;
    const list = id('list');
    const focused = list.contains(document.activeElement);
    id('count').textContent = moves.length ? cursor + ' / ' + moves.length : '';
    id('empty').hidden = moves.length > 0;
    let color = 1;
    list.innerHTML = moves.map((move, i) => {
      const value = move === 'swap' ? t('swap') : coord(move, options.size);
      const state = cursor === i + 1 ? ' selected' : cursor < i + 1 ? ' later' : '';
      const selected = cursor === i + 1 ? ' aria-current="step"' : '';
      const description = (i + 1) + ' ' + t('name' + color) + ' ' + value;
      const button = '<button aria-label="' + description + '"' + selected + ' class="entry s' + color + state + '" data-step="' + (i + 1)
        + '"><small>' + (i + 1) + '</small><i></i>' + value + '</button>';
      if (move !== 'swap') color = HexRules.other(color);
      return button;
    }).join('');
    if (focused) list.querySelector('.selected')?.focus({ preventScroll: true });
    scrollToCurrent();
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
    id('panel').classList.toggle('studying', studying);
    id('study').setAttribute('aria-pressed', String(studying));
    id('back').hidden = !studying;
    id('parent').hidden = studying || !!session.kind || !source?.parentId;
    if (!id('parent').hidden) {
      id('parent').innerHTML = icon('branch') + t('origin') + ' · ' + source.branchAt;
    }
    const overlay = studying ? studio.render(match, insight, { pending, failure, playback }) : null;
    draw(match.state, match.options.size, {
      moves: match.moves.slice(0, match.cursor), hint, numbers, fresh, overlay,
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
      session.kind === 'shared' && match.moves.length === sharedPosition.moves.length;
    id('again').querySelector('span').textContent = t(session.kind ? 'retry' : 'again');
    id('exitDemo').hidden = !session.kind || review || studying;
    id('exitDemo').querySelector('span').textContent = t(session.kind === 'shared' ? 'exitShare' : 'exitDemo');
    history();
    syncClock();
  }

  function cancel() {
    token++;
    clearTimeout(delay);
    engine.cancel();
    clearInterval(playback);
    playback = 0;
    pending = '';
    hint = insight = null;
  }

  function search(kind) {
    if (pending || modal() || document.hidden || match.state.winner) return;
    const generation = ++token;
    const { cells, side, canSwap } = match.state;
    const { size, level, pieRule } = match.options;
    const analysis = kind === 'analysis';
    pending = kind;
    failure = '';
    render();
    delay = setTimeout(async () => {
      if (generation !== token) return;
      try {
        const swap = canSwap && HexAI.shouldSwap(cells, size);
        const options = { pieRule, level: analysis ? 'hard' : kind === 'hint' ? 'normal' : level,
          analysis, timeMs: analysis ? 800 : undefined };
        const result = swap && !analysis ? { index: 'swap' } : await engine.run(cells, size, side, options);
        if (!result || generation !== token) return;
        pending = '';
        if (analysis) insight = { ...result, swap };
        else if (kind === 'hint') hint = result.index;
        else {
          id('announcement').textContent = result.index === 'swap' ? t('swapped') :
            t('aiPlayed') + ' ' + coord(result.index, size);
          commit(result.index);
          return;
        }
      } catch {
        if (generation !== token) return;
        pending = '';
        failure = kind;
        toast(t('failed'));
      }
      render();
    }, kind === 'move' ? 240 : 70);
  }

  function resume(fresh = false) {
    render(fresh);
    if (pending || failure || modal() || document.hidden || playback || match.state.winner) return;
    if (studying && !insight) search('analysis');
    else if (!studying && match.running && match.computer) search('move');
  }

  function commit(move) {
    cancel();
    failure = '';
    session.commit(move);
    resume(true);
    if (move === 'swap') toast(t('swapped'));
  }
  function playMove(i) {
    if (interactive() && !match.state.cells[i]) commit(i);
  }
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
    if (!studying) url.searchParams.delete('analysis');
    try { window.history.replaceState(null, '', url.href); } catch { /* local file */ }
  }
  function change(action, hash = '') {
    cancel();
    failure = '';
    studying = false;
    const changed = action() !== false;
    match = session.match;
    if (changed) updateUrl(session.kind, hash);
    resume();
  }
  function visit(config, kind, hash) {
    if (kind === 'shared') sharedPosition = config;
    change(() => session.visit(config, kind), hash);
  }
  function openDialog(name) {
    cancel();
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
    if (document.body.classList.contains('focus')) focusMode(false);
    else if (studying) toggleStudy();
  });
  id('study').onclick = id('back').onclick = toggleStudy;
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
  id('lang').onclick = () => { toggleLanguage(); render(); };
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

  function openGame(key) {
    if (!key) return;
    if (id('filesDialog').open) id('filesDialog').close();
    change(() => {
      if (session.open(key)) return true;
      toast(t('missing'));
      return false;
    });
  }
  id('parent').onclick = () => openGame(library.current?.parentId);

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
    const base = location.protocol === 'file:' ? 'https://yufeiwang-cn.github.io/HexAxis/' :
      location.origin + location.pathname;
    id('positionLink').value = base + HexReview.share(match);
    if (id('filesDialog').open) id('filesDialog').close();
    id('copy').textContent = t('copy');
    openDialog('shareDialog');
  };
  id('copy').onclick = async () => {
    const input = id('positionLink');
    try {
      await navigator.clipboard.writeText(input.value);
      id('copy').textContent = t('copied');
    } catch {
      input.select();
      id('copy').textContent = t('select');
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
      toast(t('loaded'));
    } catch {
      if (request !== reading || !id('filesDialog').open) return;
      id('filesDialog').close();
      toast(t('bad'));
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
      } catch { toast(t('bad')); }
    }
    const params = new URLSearchParams(location.search);
    if (params.has('puzzle')) {
      change(() => {
        session.visit(puzzle(), 'demo');
        const step = params.get('analysis');
        if (/^\d{1,2}$/.test(step) && Number(step) <= session.match.moves.length) {
          session.match.seek(Number(step));
          studying = true;
        }
      });
    } else if (session.kind) change(() => session.leave());
    else resume();
  }
  window.addEventListener('hashchange', readLocation);
  readLocation();
  if (!library.available) notice({ ok: false });
  else if (library.damaged) toast(t('damaged'));
})();
