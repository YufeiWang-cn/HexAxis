(() => {
  'use strict';
  const { id, t, icon } = HexUI;
  const { coord } = HexRules;

  function chart(points, cursor) {
    const n = points.length - 1;
    const x = i => (5 + 300 * i / Math.max(1, n)).toFixed(2);
    const y = i => (54 - points[i].score * .46).toFixed(2);
    const line = points.map((_, i) => x(i) + ',' + y(i)).join(' ');
    const dots = points.map((point, i) => point.flag ?
      '<circle class="marker" data-move="' + i + '" cx="' + x(i) + '" cy="' + y(i) + '" r="3"/>' : '').join('');
    const plot = id('trend');
    plot.setAttribute('aria-valuemax', n);
    plot.setAttribute('aria-valuenow', cursor);
    plot.setAttribute('aria-valuetext', cursor + ' / ' + n + ' · ' + points[cursor].score);
    plot.innerHTML = '<svg aria-hidden="true" viewBox="0 0 310 108" preserveAspectRatio="none">' +
      '<defs><linearGradient id="split" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="0" y2="108">' +
      '<stop offset=".5" stop-color="var(--red)"/><stop offset=".5" stop-color="var(--blue)"/></linearGradient></defs>' +
      '<path d="M5 31H305 M5 77H305" stroke="var(--stroke)" stroke-dasharray="3 4"/>' +
      '<path d="M5 54H305" stroke="var(--fade)" opacity=".6"/>' +
      '<polygon points="5,54 ' + line + ' ' + x(n) + ',54" fill="url(#split)" opacity=".19"/>' +
      '<polyline points="' + line + '" stroke="url(#split)" fill="none" stroke-width="2.2" stroke-linejoin="round"/>' +
      '<path d="M' + x(cursor) + ' 4V104" stroke="var(--ink)" opacity=".55" stroke-dasharray="3 3"/>' +
      '<circle cx="' + x(cursor) + '" cy="' + y(cursor) + '" r="4.3" stroke="var(--card)" stroke-width="2" fill="var(--ink)"/>' +
      dots + '</svg>';
  }

  function create(seek, redraw) {
    let timeline = HexReview.timeline();
    const flowCache = new WeakMap();
    function currentMap(cells, size) {
      if (flowCache.has(cells)) return flowCache.get(cells);
      const dots = [];
      for (const side of [1, 2]) {
        const { priority } = HexResistance.analyze(cells, size, side);
        for (let index = 0; index < priority.length; index++) {
          if (priority[index] >= .035) {
            dots.push({ index, side, radius: (8.5 * Math.sqrt(priority[index])).toFixed(2) });
          }
        }
      }
      flowCache.set(cells, dots);
      return dots;
    }
    let layer = 'heat', selected = 0, lastInsight, max = 0, step = 0;
    const plot = id('trend');
    // Both event controls show the position just before the flagged move.
    const reviewMove = move => seek(move - 1);
    plot.onclick = e => {
      const marker = e.target.closest('.marker');
      if (marker) return reviewMove(Number(marker.dataset.move));
      const box = plot.getBoundingClientRect();
      const f = ((e.clientX - box.left) * 310 / box.width - 5) / 300;
      seek(Math.min(max, Math.max(0, Math.round(f * max))));
    };
    plot.onkeydown = e => {
      const positions = { ArrowRight: step + 1, ArrowLeft: step - 1, Home: 0, End: max };
      if (!Object.hasOwn(positions, e.key)) return;
      e.preventDefault();
      seek(Math.max(0, Math.min(max, positions[e.key])));
    };
    id('layers').onclick = e => {
      if (!e.target.dataset.layer) return;
      layer = e.target.dataset.layer;
      redraw();
    };
    id('choices').onclick = e => {
      const item = e.target.closest('[data-rank]');
      if (!item) return;
      selected = Number(item.dataset.rank);
      redraw();
      id('choices').querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
    };

    function render(match, result, { failure, playback, evidence, observe }) {
      if (result !== lastInsight) selected = 0;
      lastInsight = result;
      const { state, moves, cursor } = match;
      const { size } = match.options;
      const points = timeline(size, moves, cursor, result, evidence);
      observe(match, points);
      if (match.options.pieRule) {
        for (const point of points.slice(1, 3)) point.flag = null;
      }
      const { score, winner } = points[cursor];
      max = moves.length;
      step = cursor;
      chart(points, cursor);
      const tag = state.winner ? t('win' + state.winner) :
        score === 0 ? t('balance') : t(score > 0 ? 'redPlus' : 'bluePlus');
      id('assessment').className = score > 0 ? 's1' : score < 0 ? 's2' : '';
      id('assessment').textContent = winner && !state.winner ?
        t('proven' + winner) : tag + '  ' + Math.abs(score);
      id('scoreStep').textContent = cursor + ' / ' + max;
      const events = points.flatMap((p, i) => p.flag ? [i] : []);
      const next = events.find(i => i - 1 > cursor) ?? events[0];
      const jump = id('mistake');
      jump.hidden = !events.length;
      if (events.length) {
        jump.innerHTML = icon('flag') + '#' + next + ' · ' + t(points[next].flag) + icon('next');
        jump.onclick = () => reviewMove(next);
      }

      const name = i => i === 'swap' ? t('swap') : coord(i, size);
      const played = moves[cursor];
      const event = points[cursor + 1]?.flag;
      id('comparison').textContent = played === undefined ? '' :
        t('played') + ' ' + name(played) + (event ? ' · ' + t(event) : '');
      const candidates = result?.candidates?.slice(0, 5) || [];
      const picked = candidates[selected];
      const choice = HexEvidence.certified(result, picked?.index) || picked;
      // Older workers supply a continuation only for their first choice.
      const pv = choice ? choice.pv ?? (selected === 0 ? result.pv : [choice.index]) : [];
      const rank = candidates.map(({ index }, i) => {
        const matchMark = played === index ? ' ✓' : '';
        return '<button data-rank="' + i + '" aria-pressed="' + (selected === i) +
          '" class="s' + state.side + '"><small>' + (i + 1) + '</small>' + name(index) + matchMark + '</button>';
      });
      const choices = id('choices');
      if (rank.length) choices.innerHTML = rank.join('');
      else choices.textContent = t(state.winner ? 'terminal' : failure ? 'failed' : playback ? 'review' : 'searching');

      const info = id('prediction');
      const stats = id('statistics');
      const detail = id('searchInfo');
      detail.textContent = '';
      detail.classList.toggle('solved', !!result?.solved);
      stats.innerHTML = '';
      info.textContent = '';
      if (result) {
        const own = HexReview.route(state.cells, size, state.side);
        const threat = HexReview.route(state.cells, size, 3 - state.side);
        const why = own.wins.includes(choice.index) ? 'forced' :
          threat.wins.length === 1 && threat.wins[0] === choice.index ? 'block' : 'searchLine';
        const prediction = t(why) + '  ' + pv.slice(0, 5).map(name).join(' → ');
        info.textContent = result.swap ? t('swapChoice') + '\n' + prediction : prediction;
        const raw = result.raw || result;
        const values = {depth: raw.depth, nodes: raw.nodes,
          speed: raw.ms ? Math.round(1000 * raw.nodes / raw.ms) : '–', ms: raw.ms + ' ms'};
        stats.innerHTML = Object.entries(values).map(([key, n]) =>
          '<div><small>' + t(key) + '</small><b>' + n.toLocaleString(document.documentElement.lang) + '</b></div>').join('');
        if (result.conflict) {
          detail.textContent = t(result.conflictReason === 'distance' ? 'distanceConflict' : 'proofConflict');
        } else if (result.fallback && !result.proven) {
          detail.textContent = t('refutedLeader') + ' · ' + t('outsidePick') + ' ' + name(choice.index) + ' · ' + t('unverified');
        } else if (choice.proofType === 'exact' && choice.proven) {
          detail.textContent = t('exact') + ' · ' + name(choice.index) + ' · ' + t('win' + choice.proven);
        } else if (result.proven || choice.proven) {
          const info = HexCompare.assessment(result, state.side, choice.index);
          detail.textContent = name(choice.index) + ' · ' + (info?.winner ?
            t('proven' + info.winner) + ' · ' + t('proof_' + info.type) : t('unverified'));
        } else if (result.depth === 0) {
          detail.textContent = t(cursor ? 'staticOrder' : 'opening');
        } else if (result.stats?.scouts || result.stats?.hits) {
          detail.textContent = t('cacheHits') + ' ' + result.stats.hits.toLocaleString(document.documentElement.lang) +
            '  ·  ' + t('scout') + ' ' + result.stats.scouts.toLocaleString(document.documentElement.lang);
        } else if (Math.abs(choice.score) > 500000) {
          detail.textContent = t('tactical');
        }
        const infoParts = [detail.textContent];
        if (result.shared) infoParts.push(t('sharedProof'));
        if (choice?.reusedProof) infoParts.push(t('proofCached'));
        if (choice?.virtualWitness) infoParts.push(t('virtualExample') + ' ' +
          choice.virtualWitness.pv.map(name).join(' → '));
        if (raw.reusedPosition) infoParts.push(t('reusedPosition'));
        if (result.raw && !result.fallback && raw.index !== result.index) infoParts.push(t('rawDecision') + ' ' + name(raw.index) + ' → ' + t('finalDecision') + ' ' + name(result.index));
        if (raw.budgetMs) infoParts.push(t('budget') + ' ' + raw.budgetMs + ' ms');
        if (result.attemptLimited || result.limited) infoParts.push(t('limited') + ' ' + (result.attemptBudget ?? result.budgetMs) + ' ms');
        if (!result.conflict && !result.fallback && !result.proven && result.depth > 0) infoParts.push(t(HexReport.stable(result) ? 'confidence_stable' : 'confidence_uncertain'));
        if (result.retained) infoParts.push(t('retained'));
        detail.textContent = infoParts.filter(Boolean).join(' · ');
      }
      for (const button of id('layers').children) {
        button.setAttribute('aria-pressed', String(layer === button.dataset.layer));
      }
      const note = id('layerNote');
      if (layer === 'links') {
        const selectedProof = choice?.index === result?.index ? result : choice;
        const { carrier = [], pairs = [] } = selectedProof || {};
        const mustPlay = result?.mustPlay || [];
        const key = carrier.length && selectedProof.proven === state.side ? selectedProof.index : null;
        const parts = [];
        if (key !== null) parts.push(t('routeProof') + ' ' + name(key) + ' ' +
          (pairs.length ? pairs.map(pair => pair.map(name).join('↔')).join(' · ') : carrier.map(name).join(' ')));
        if (mustPlay.length) parts.push(t('mustDefend') + ' ' + mustPlay.map(name).join(' '));
        note.textContent = parts.length ? parts.join(' / ') + '　' + t('proofHelp') : t('noProof');
        return { layer, side: state.side, carrier: key === null ? [] : carrier, pairs: key === null ? [] : pairs, mustPlay, key };
      }
      if (layer === 'flow') {
        note.textContent = state.winner ? t('terminal') : t('flowInfo');
        return { layer, dots: state.winner ? [] : currentMap(points[cursor].cells, size) };
      }
      if (layer === 'red' || layer === 'blue') {
        const side = layer === 'red' ? 1 : 2;
        const { path, missing } = HexReview.route(state.cells, size, side);
        note.textContent = missing === null ? t('blocked') : t('routeInfo') + ' ' + missing + ' ' + t('cells');
        return { layer: 'route', side, path };
      }
      note.textContent = state.winner ? '' : t(layer + 'Info');
      return { layer, side: state.side, candidates, selected, pv };
    }
    return { render, resetTimeline() { timeline = HexReview.timeline(); } };
  }
  globalThis.HexStudio = { create };
})();
