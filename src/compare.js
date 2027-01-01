// Both sandboxes start from the same immutable prefix. Only an explicit
// save copies the visible continuation into a new local variation.
((root, factory) => {
  if (typeof module === 'object') module.exports = factory(require('./rules.js'), require('./review.js'), require('./evidence.js'));
  else root.HexCompare = factory(root.HexRules, root.HexReview, root.HexEvidence);
})(globalThis, (rules, review, evidence) => {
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
    if (index === 'swap' && state.canSwap) return [['swapContinue', []]];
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

  function legal(board, move) {
    if (board.winner) return false;
    return move === 'swap' ? board.canSwap : Number.isInteger(move) && board.cells[move] === 0;
  }

  // Evidence belongs to the first move, even if the player edits its replies.
  // A win for the mover certifies only the witnessed choice. A forced loss
  // for the mover covers every legal placement, but never a swap of seats.
  function assessment(result, side, first) {
    if (result.conflict || !Number.isInteger(first)) return null;
    const choice = result.candidates.find(c => c.index === first) ??
      (result.played?.index === first ? result.played : null);
    const proof = evidence.certified(result, first);
    if (proof) return { winner: proof.proven, type: proof.proofType };
    if (result.proven && (first === result.index || result.proven !== side)) {
      return { winner: result.proven, type: first === result.index || !result.solved ? result.proofType : 'forcedLoss' };
    }
    const info = {};
    if (result.adjusted || result.fallback) return info;
    if (result.depth > 0 && !result.proven && Number.isFinite(choice?.score) &&
        result.score >= choice.score && Math.max(Math.abs(result.score), Math.abs(choice.score)) < 250000) {
      info.score = choice.score;
      info.gap = result.score - choice.score;
    }
    const iterations = result.iterations || [];
    if (iterations.length > 1 && choice) {
      info.leads = iterations.filter(r => r.index === first).length;
      info.total = iterations.length;
    }
    return info;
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
        if (!legal(board, i)) break;
        line.push(i);
        board = rules.replay(size, prefix.concat(line), pieRule);
      }
      return seek(Math.min(5, line.length));
    }
    function play(i) {
      if (!legal(board, i)) return current();
      line = line.slice(0, cursor).concat(i);
      return seek(line.length);
    }
    return { current, seek, load, play };
  }

  function show(view, match, result, name, save, trials = []) {
    const { t, icon } = HexUI;
    const { size } = match.options, { side } = match.state;
    const actual = match.moves[match.cursor];
    const options = result.candidates.map((choice, rank) => ({
      label: (result.fallback ? t('outsidePick') : '#' + (rank + 1)) + '  ' + name(choice.index),
      pv: evidence.certified(result, choice.index)?.pv || choice.pv || [choice.index] }));
    for (const p of result.proofs || []) {
      if (!result.conflict && !result.candidates.some(c => c.index === p.index)) {
        options.push({ label: t('confidence_proof') + '  ' + name(p.index), pv: p.pv });
      }
    }
    const recorded = legal(match.state, actual);
    if (recorded) {
      options.push({ pv: match.moves.slice(match.cursor, match.cursor + 10),
        label: t('played') + '  ' + name(actual) });
    }
    options.push({ label: t('manualLine'), pv: [] });
    const raw = evidence.measurement(result);
    const meta = raw ? t('depth') + ' ' + raw.depth + ' · ' + t('budget') + ' ' + raw.budgetMs + ' ms' : t('sharedProof');
    view.innerHTML = '<div class="compare-head"><b>' + t('position') + ' #' + match.cursor +
      ' · ' + t('turn' + side) + '</b><small>' + meta +
      (result.fallback ? ' · ' + t('refutedLeader') + ' · ' + t('unverified') : '') +
      (raw?.reusedPosition ? ' · ' + t('reusedPosition') : '') + '</small></div>' +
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
        '<div class="trial-note"><span></span><button class="swap-trial" hidden>' +
        icon('swap') + t('swap') + '</button></div>' +
        '<div class="moves-preview"></div><div class="tactic-copy"></div>';
      view.querySelector('.boards').append(section);
      const get = selector => section.querySelector(selector);
      // The visible prefix alone cannot reconstruct a trial after a rewind.
      // Keep each model, including its forward history, on language changes.
      const select = get('select'), model = trials[n]?.model || sandbox(match);
      const play = i => {
        if (!legal(model.current().board, i)) return;
        select.selectedIndex = options.length - 1;
        render(model.play(i));
      };
      const draw = buildBoard(get('svg'), play);
      get('.swap-trial').onclick = () => play('swap');
      function render({ board, cursor, total, moves }) {
        const first = moves[0], info = assessment(result, side, first);
        draw(board, size, { moves, numbers: true, playable: !board.winner,
          describe: (i, stone) => name(i) + ' ' + t(stone ? 'name' + stone : 'vacant') });
        get('[data-dir="-1"]').disabled = cursor === 0;
        get('[data-dir="1"]').disabled = cursor >= total;
        get('.compare-steps b').textContent = cursor + ' / ' + total;
        get('.save-line').disabled = !cursor;
        get('.swap-trial').hidden = !board.canSwap;
        const text = get('.valuation');
        text.textContent = '';
        if (board.winner) text.textContent = t('win' + board.winner);
        else if (result.conflict) text.textContent = t(result.conflictReason === 'distance' ? 'distanceConflict' : 'proofConflict');
        else if (first === 'swap') text.textContent = t('swapped');
        else if (info?.winner) text.textContent = t('firstMove') + ' · ' + t('proven' + info.winner);
        else if (info?.score !== undefined) {
          text.textContent = t('localScore') + ' ' + info.score + ' · Δ' + info.gap;
        } else if (cursor) text.textContent = t(result.proven ? 'unverified' : 'noScore');
        const meta = [];
        if (info?.type) meta.push(t('proof_' + info.type));
        const proof = info?.winner && evidence.certified(result, first);
        if (proof?.reusedProof) meta.push(t('proofCached'));
        if (proof?.virtualWitness) meta.push(t('virtualExample') + ' ' + proof.virtualWitness.pv.map(name).join(' → '));
        if (info?.total) meta.push(t('leadCount') + ' ' + info.leads + '/' + info.total);
        if (result.mustPlay?.includes(first)) meta.push(t('proof_mustplay') + ' ' + name(first));
        if (board.canSwap) meta.push(t('exchange'));
        const note = get('.trial-note');
        note.hidden = !meta.length;
        get('.trial-note span').textContent = meta.join(' · ');
        get('.moves-preview').textContent = moves.length ? moves.map(name).join(' → ') : t('branchTail');
        const copy = get('.tactic-copy');
        copy.replaceChildren();
        const ideas = moves.length ? explain(match.state, size, first) : [];
        const messages = ideas.map(([key, indices, values]) =>
          [t(key), values ? values.join(' → ') : indices.map(name).join(' / ')].filter(Boolean).join(' '));
        if (first === result.index && result.proofType === 'virtual' && result.proven === side) {
          messages.unshift(t('virtualKey'));
        }
        if (moves.length && !messages.length) messages.push(t(info?.winner ? 'lineProven' : 'lineValue'));
        copy.textContent = (cursor ? t('firstMove') + ' ' + name(first) + ' · ' : '') + messages.slice(0, 2).join(' · ');
      }
      for (const step of section.querySelectorAll('[data-dir]')) {
        step.onclick = () => render(model.seek(model.current().cursor + Number(step.dataset.dir)));
      }
      get('.save-line').onclick = () => save(model.current().moves);
      select.onchange = () => render(model.load(options[select.selectedIndex].pv));
      if (trials[n]) {
        select.selectedIndex = trials[n].select.selectedIndex;
        render(model.current());
      } else {
        select.selectedIndex = n && recorded && actual !== result.index ? options.length - 2 : n;
        select.onchange();
      }
      trials[n] = { model, select };
    }
    return () => show(view, match, result, name, save, trials);
  }
  return { show, sandbox, explain, assessment };
});
