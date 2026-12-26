// Both sandboxes start from the same immutable prefix. Only an explicit
// save copies the visible continuation into a new local variation.
((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./rules.js'), require('./review.js'));
  else root.HexCompare = factory(root.HexRules, root.HexReview);
})(globalThis, (rules, review) => {
  'use strict';
  function repaired(cells, size, side, index) {
    const adj = rules.neighbors(size);
    const anchors = adj[index].filter(i => cells[i] === side);
    for (const a of anchors) for (const b of anchors) {
      if (a >= b || adj[a].includes(b)) continue;
      if (adj[a].some(j => cells[j] === 3 - side && adj[b].includes(j))) return [a, b];
    }
    return [];
  }

  function explain(state, size, index) {
    const { cells, side } = state, foe = 3 - side;
    if (cells[index] !== 0 || state.winner) return [];
    const own = review.route(cells, size, side), threats = review.route(cells, size, foe);
    if (own.wins.includes(index)) return [['forced', [index]]];
    const after = cells.slice();
    after[index] = side;
    const us = review.route(after, size, side), opponent = review.route(after, size, foe);
    const ideas = [];
    if (opponent.wins.length) return [['leavesWin', opponent.wins]];
    if (threats.wins.length === 1 && threats.wins[0] === index) ideas.push(['stoppedWin', [index]]);
    if (us.wins.length > 1) ideas.push(['buildsFork', us.wins]);
    const bridge = repaired(cells, size, side, index);
    if (bridge.length) ideas.push(['bridgeFix', bridge]);
    if (us.missing < own.missing) ideas.push(['strengthened', [], [own.missing, us.missing]]);
    if (opponent.missing > threats.missing) ideas.push(['cutRoute', [], [threats.missing, opponent.missing]]);
    return ideas;
  }

  function sandbox(match) {
    const { size, pieRule } = match.options, prefix = match.moves.slice(0, match.cursor);
    let line = [], cursor = 0, board = match.state;
    const current = () => ({ board, cursor, total: line.length, moves: line.slice(0, cursor) });
    function seek(n) {
      if (!Number.isInteger(n) || n < 0 || n > line.length) return current();
      board = rules.replay(size, prefix.concat(line.slice(0, n)), pieRule);
      cursor = n;
      return current();
    }
    function load(moves) {
      line = [];
      board = match.state;
      for (const i of moves) {
        if (board.winner || board.cells[i] !== 0) break;
        line.push(i);
        board = rules.replay(size, prefix.concat(line), pieRule);
      }
      return seek(Math.min(5, line.length));
    }
    function play(i) {
      if (board.winner || board.cells[i] !== 0) return current();
      line = line.slice(0, cursor).concat(i);
      return seek(line.length);
    }
    return { current, seek, load, play };
  }

  function show(view, match, result, name, save) {
    const { t, icon } = HexUI;
    const { size } = match.options, { side } = match.state;
    const actual = match.moves[match.cursor];
    const options = result.candidates.map((choice, rank) => ({ ...choice,
      label: '#' + (rank + 1) + '  ' + name(choice.index), pv: choice.pv || [choice.index] }));
    if (Number.isInteger(actual)) {
      const matchScore = options.find(o => o.index === actual) ??
        (result.played?.index === actual ? result.played : null);
      options.push({ index: actual, pv: match.moves.slice(match.cursor, match.cursor + 10),
        score: matchScore?.score, actual: true, label: t('played') + '  ' + name(actual) });
    }
    options.push({ label: t('manualLine'), pv: [] });
    view.innerHTML = '<div class="compare-head"><b>' + t('position') + ' #' + match.cursor +
      ' · ' + t('turn' + side) + '</b><small>' + t('depth') + ' ' + result.depth +
      ' · ' + t('budget') + ' ' + result.budgetMs + ' ms</small></div>' +
      '<div class="boards"></div><p>' + t('compareHint') + '</p>';
    for (const n of [0, 1]) {
      const section = document.createElement('section');
      const aria = t(n ? 'rightLabel' : 'leftLabel');
      section.className = 'explorer s' + side;
      section.innerHTML = '<div class="compare-head"><select aria-label="' + aria + '">' +
        options.map(o => '<option>' + o.label + '</option>').join('') + '</select><b class="valuation"></b></div>' +
        '<svg class="trial-board" id="trialBoard' + n + '" role="group" aria-label="' + aria + '"></svg>' +
        '<div class="compare-steps"><button data-dir="-1" aria-label="' + t('prev') + '">' + icon('prev') +
        '</button><b></b><button data-dir="1" aria-label="' + t('next') + '">' + icon('next') + '</button>' +
        '<button class="save-line">' + icon('branch') + t('keepLine') + '</button></div>' +
        '<div class="moves-preview"></div><div class="tactic-copy"></div>';
      view.querySelector('.boards').append(section);
      const get = selector => section.querySelector(selector);
      const select = get('select'), model = sandbox(match);
      const draw = buildBoard(get('svg'), i => {
        if (model.current().board.cells[i] !== 0 || model.current().board.winner) return;
        select.selectedIndex = options.length - 1;
        render(model.play(i));
      });
      function render({ board, cursor, total, moves }) {
        const first = moves[0], candidate = options[select.selectedIndex];
        draw(board, size, { moves, numbers: true, playable: !board.winner,
          describe: (i, stone) => name(i) + ' ' + t(stone ? 'name' + stone : 'vacant') });
        get('[data-dir="-1"]').disabled = cursor === 0;
        get('[data-dir="1"]').disabled = cursor >= total;
        get('.compare-steps b').textContent = cursor + ' / ' + total;
        get('.save-line').disabled = !cursor;
        const text = get('.valuation');
        text.textContent = '';
        if (board.winner) text.textContent = t('win' + board.winner);
        else if (first === result.index && result.proven) {
          text.textContent = t('firstMove') + ' · ' + t('proven' + result.proven);
        } else if (cursor && result.solved && Number.isFinite(candidate.score)) {
          text.textContent = t('firstMove') + ' · ' + t('proven' + (candidate.score > 0 ? side : 3 - side));
        } else if (cursor && result.depth > 0 && !result.proven && Number.isFinite(candidate.score) &&
            Math.max(Math.abs(result.score), Math.abs(candidate.score)) < 250000) {
          text.textContent = t('localScore') + ' ' + candidate.score + ' · Δ' + (result.score - candidate.score);
        } else if (cursor) text.textContent = t('noScore');
        get('.moves-preview').textContent = moves.length ? moves.map(name).join(' → ') : t('branchTail');
        const copy = get('.tactic-copy');
        copy.replaceChildren();
        const ideas = moves.length ? explain(match.state, size, first) : [];
        const messages = ideas.map(([key, indices, values]) =>
          t(key) + ' ' + (values ? values.join(' → ') : indices.map(name).join(' / ')));
        if (first === result.index && result.proofType === 'virtual' && result.proven === side) {
          messages.unshift(t('virtualKey'));
        }
        if (moves.length && !messages.length) messages.push(t('lineValue'));
        copy.textContent = (cursor ? t('firstMove') + ' ' + name(first) + ' · ' : '') + messages.slice(0, 2).join(' · ');
      }
      for (const step of section.querySelectorAll('[data-dir]')) {
        step.onclick = () => render(model.seek(model.current().cursor + Number(step.dataset.dir)));
      }
      get('.save-line').onclick = () => save(model.current().moves);
      select.onchange = () => render(model.load(options[select.selectedIndex].pv));
      select.selectedIndex = n && Number.isInteger(actual) && actual !== result.index ? options.length - 2 : n;
      select.onchange();
    }
  }
  return { show, sandbox, explain };
});
