(() => {
  'use strict';
  const { t, icon, label, id, read, save, toggleLanguage } = HexUI;
  const { coord, decodeRecord, encodeRecord } = HexRules;
  const { Match, puzzle } = HexMatch;
  const draw = buildBoard(id('board'), playMove);
  const numberButton = id('numbers');
  const form = id('settings');
  let sample = new URLSearchParams(location.search).has('puzzle');
  function restore() {
    try { return new Match(JSON.parse(read('game') || '{}')); }
    catch { return new Match(); }
  }
  let match = sample ? new Match(puzzle()) : restore();
  let numbers = false, hint = null, playback = 0, worker, delay, token = 0;
  let toastTimer, turnTime = 0, started = null, pendingHint = false;
  const modal = () => document.querySelector('dialog[open]');
  const interactive = () => match.running && !match.computer && !modal();
  const persist = () => { if (!sample) save('game', match.serialize()); };

  function toast(text) {
    clearTimeout(toastTimer);
    id('toast').textContent = text;
    id('toast').hidden = false;
    toastTimer = setTimeout(() => id('toast').hidden = true, 2800);
  }
  function timeForTurn() {
    return turnTime + (started === null ? 0 : performance.now() - started);
  }
  function syncClock() {
    if (match.running && !modal() && !document.hidden) {
      if (started === null) started = performance.now();
    } else {
      turnTime = timeForTurn();
      started = null;
    }
    clocks();
  }
  function clocks() {
    const totals = match.elapsed();
    if (match.running) totals[match.seat(match.state.side)] += timeForTurn();
    for (const side of [1, 2]) {
      const seconds = Math.floor(totals[match.seat(side)] / 1000);
      const time = [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
      const el = id('player' + side).querySelector('time');
      if (el.textContent !== time) el.textContent = time;
    }
  }
  document.addEventListener('visibilitychange', syncClock);
  setInterval(clocks, 500);

  function status() {
    const { winner, side } = match.state;
    const ai = match.options.mode === 'ai';
    const color = winner || side;
    const busy = match.running && (match.computer || pendingHint);
    let title = ai ? t(match.computer ? 'thinking' : 'turn') : t('turn' + side);
    let detail = t('goal' + color);
    if (!match.live) {
      title = t('review');
      detail = match.cursor + ' / ' + match.moves.length;
    } else if (winner) {
      title = ai ? t(match.seat(winner) === match.options.human ? 'victory' : 'defeat') : t('win' + winner);
      detail = t('name' + winner) + ' · ' + t('goal' + winner);
    } else if (pendingHint) {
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
    id('mode').textContent = t(mode);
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
      const button = '<button class="entry s' + color + state + '" data-step="' + (i + 1)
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
    draw(match.state, match.options.size, {
      moves: match.moves.slice(0, match.cursor), hint, numbers, fresh,
      playable: match.running && !match.computer,
      describe: (i, stone) => coord(i, match.options.size) + ' ' + t(stone ? 'name' + stone : 'vacant')
    });
    id('undo').hidden = !match.live;
    id('undo').disabled = !match.canUndo;
    id('hint').hidden = !match.live || !!match.state.winner;
    id('hint').disabled = match.computer || pendingHint;
    id('swap').hidden = !match.live || !match.state.canSwap || match.computer;
    id('branch').hidden = id('live').hidden = match.live;
    id('again').hidden = !match.state.winner;
    id('again').querySelector('span').textContent = t(sample ? 'retry' : 'again');
    id('exitDemo').hidden = !sample || !match.live;
    history();
    syncClock();
  }

  // Every navigation invalidates the search. Even a queued worker result must
  // match its original generation before it can modify the position.
  function cancel() {
    ++token;
    clearTimeout(delay);
    worker?.terminate();
    worker = null;
    pendingHint = false;
    hint = null;
    clearInterval(playback);
    playback = 0;
  }
  function search(advice = false) {
    if (!match.running || modal()) return;
    const generation = ++token;
    const { cells, side, canSwap } = match.state;
    const { size, level, pieRule } = match.options;
    const options = { level: advice ? 'normal' : level, pieRule };
    pendingHint = advice;
    status();
    id('hint').disabled = true;
    function done(move) {
      if (generation !== token) return;
      worker?.terminate();
      worker = null;
      pendingHint = false;
      if (advice) { hint = move; render(); }
      else commit(move);
    }
    function fallback() {
      if (generation !== token) return;
      worker?.terminate();
      worker = null;
      try {
        done(HexAI.chooseMove(cells, size, side, { ...options, timeMs: options.level === 'hard' ? 650 : undefined }).index);
      } catch {
        pendingHint = false;
        render();
        toast(t('failed'));
      }
    }
    delay = setTimeout(() => {
      if (generation !== token) return;
      if (canSwap && HexAI.shouldSwap(cells, size)) return done('swap');
      // Local file URLs typically disallow workers. The engine is also loaded
      // as a classic script so a downloaded copy still works without a server.
      if (location.protocol === 'file:' || !window.Worker) return fallback();
      try {
        worker = new Worker('src/worker.js');
        worker.onmessage = event => done(event.data.index);
        worker.onerror = event => { event.preventDefault(); fallback(); };
        worker.postMessage({ cells, size, side, options });
      } catch { fallback(); }
    }, advice ? 50 : 300);
  }

  function update(fresh = false) {
    turnTime = 0;
    started = null;
    persist();
    render(fresh);
    if (match.running && match.computer) search();
  }
  function commit(move) {
    cancel();
    match.commit(move, Math.round(timeForTurn()));
    update(true);
    if (move === 'swap') toast(t('swapped'));
  }
  function playMove(i) {
    if (interactive() && !match.state.cells[i]) commit(i);
  }
  function seek(n, playing = false) {
    if (!playing || n === match.moves.length) cancel();
    match.seek(n);
    render();
    if (match.running && match.computer) search();
  }
  function replace(config, asSample = false) {
    const next = new Match(config);
    cancel();
    match = next;
    sample = asSample;
    const url = new URL(location.href);
    if (sample) url.searchParams.set('puzzle', '1');
    else url.searchParams.delete('puzzle');
    try { window.history.replaceState(null, '', url.href); } catch { /* local file */ }
    update();
  }
  function openDialog(name) {
    cancel();
    document.querySelectorAll('.warning').forEach(el => el.hidden = !match.moves.length);
    id(name).showModal();
    render();
  }
  document.querySelectorAll('dialog').forEach(dialog => {
    dialog.querySelectorAll('.close').forEach(button => button.onclick = () => dialog.close());
    dialog.addEventListener('close', () => {
      cancel();
      render();
      if (match.running && match.computer) search();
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
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !modal()) focusMode(false);
  });
  id('focus').onclick = () => focusMode(!document.body.classList.contains('focus'));
  numberButton.onclick = () => {
    numbers = !numbers;
    numberButton.setAttribute('aria-pressed', String(numbers));
    render();
  };
  id('lang').onclick = () => { toggleLanguage(); render(); };
  id('help').onclick = () => openDialog('helpDialog');
  id('files').onclick = () => openDialog('filesDialog');
  id('hint').onclick = () => {
    if (!interactive()) return;
    if (hint !== null) { hint = null; render(); }
    else search(true);
  };
  id('undo').onclick = () => {
    if (!match.canUndo) return;
    cancel();
    match.undo();
    update();
  };
  id('swap').onclick = () => { if (interactive() && match.state.canSwap) commit('swap'); };
  id('first').onclick = () => seek(0);
  id('prev').onclick = () => seek(match.cursor - 1);
  id('next').onclick = () => seek(match.cursor + 1);
  id('last').onclick = id('live').onclick = () => seek(match.moves.length);
  id('play').onclick = () => {
    if (playback) return seek(match.cursor);
    seek(match.live ? 0 : match.cursor);
    playback = setInterval(() => seek(match.cursor + 1, true), 850);
    history();
  };
  id('list').onclick = e => {
    const button = e.target.closest('[data-step]');
    if (button) seek(Number(button.dataset.step));
  };
  id('branch').onclick = () => openDialog('branchDialog');
  id('confirmBranch').onclick = () => {
    match.truncate();
    id('branchDialog').close();
    update();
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
    replace({ ...data, size: Number(data.size), human: Number(data.human), pieRule: !!data.pieRule });
  };
  id('again').onclick = () => sample ? replace(puzzle(), true) : replace(match.options);
  id('exitDemo').onclick = () => {
    const original = restore();
    replace({ ...original.options, moves: original.moves, times: original.times });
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
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > 65536) throw new Error('Oversized record');
      const config = decodeRecord(await file.text());
      if (!id('filesDialog').open) return;
      id('filesDialog').close();
      replace({ ...config, mode: 'local' });
      toast(t('loaded'));
    } catch {
      id('filesDialog').close();
      toast(t('bad'));
    }
  };
  id('demo').onclick = () => {
    id('filesDialog').close();
    replace(puzzle(), true);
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
  render();
  if (match.computer && match.running) search();
})();
