// SVG coordinates use the same (row, column) axes as the rules engine.
(() => {
  'use strict';
  const unit = 50;
  const pitch = unit * Math.sqrt(3) / 2;
  const center = (i, n) => [
    unit * (i % n + Math.floor(i / n) / 2), pitch * Math.floor(i / n)
  ];

  function tilePath() {
    const radius = (unit - 2.8) / Math.sqrt(3);
    const v = Array.from({ length: 6 }, (_, i) =>
      [radius * Math.sin(i * Math.PI / 3), -radius * Math.cos(i * Math.PI / 3)]);
    const inset = (a, b) => a.map((x, i) => (0.887 * x + 0.113 * b[i]).toFixed(2));
    return v.map((p, i) => (i ? 'L' : 'M') + inset(p, v[(i + 5) % 6])
      + 'Q' + p + ' ' + inset(p, v[(i + 1) % 6])).join('') + 'Z';
  }

  function borders(n) {
    const w = (n - 1) * unit, h = (n - 1) * pitch;
    const dx = 36 / Math.sqrt(3), d = 6, dy = Math.sqrt(3) * d;
    const l = -3 * dx, r = w + dx, b = h + 36;
    const rail = (x, y, u, v, side) =>
      '<path class="rail s' + side + '" d="M' + x + ' ' + y + ' L' + u + ' ' + v + '"/>';
    return rail(l + 10, -36, r - 9, -36, 1)
      + rail(l + d, -36 + dy, w / 2 - dx - d, b - dy, 2)
      + rail(w / 2 - dx + 9, b, w - l + w / 2 - 10, b, 1)
      + rail(r + d, -36 + dy, 1.5 * w - l - d, b - dy, 2);
  }

  function labels(n) {
    const text = (x, y, value) => '<text x="' + x + '" y="' + (y + 5) + '">' + value + '</text>';
    let result = '';
    for (let k = 0; k < n; k++) {
      const col = String.fromCharCode(65 + k);
      const x = unit * k, y = pitch * k, w = unit * (n - 1);
      result += text(x, -56, col) + text(x + w * .5, (n - 1) * pitch + 56, col)
        + text(x / 2 - 64, y, k + 1) + text(x / 2 + w + 64, y, k + 1);
    }
    return '<g class="labels">' + result + '</g>';
  }

  const defs = '<defs><path id="tile" d="' + tilePath() + '"/>' +
    '<linearGradient id="surface" x2="0" y2="1"><stop stop-color="var(--top)"/>' +
    '<stop offset="1" stop-color="var(--base)"/></linearGradient>' +
    [[1,'#ff8368','#f25643','#d33326'],[2,'#759fff','#4073ed','#2851c1']].map(([s,a,b,c]) =>
      '<radialGradient id="stone' + s + '" cx="35%" cy="20%" r="80%">' +
      '<stop stop-color="' + a + '"/><stop offset=".55" stop-color="' + b +
      '"/><stop offset="1" stop-color="' + c + '"/></radialGradient>').join('') + '</defs>';

  function buildBoard(svg, onMove) {
    const prefix = svg.id + '-';
    let size, spots, focusIndex;
    function setFocus(i, focus = false) {
      if (!spots[i]) return;
      if (spots[focusIndex]) spots[focusIndex].tabIndex = -1;
      focusIndex = i;
      spots[i].tabIndex = 0;
      if (focus) {
        spots[i].focus({ preventScroll: true });
        if (svg.parentElement.classList.contains('zoomed')) {
          HexViewport.reveal(svg.parentElement, spots[i]);
        }
      }
    }

    svg.addEventListener('focusin', e => {
      if (e.target.classList.contains('spot')) setFocus(Number(e.target.dataset.index));
    });
    svg.addEventListener('keydown', e => {
      if (!e.target.classList.contains('spot')) return;
      const i = Number(e.target.dataset.index);
      const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -size, ArrowDown: size };
      if (Object.hasOwn(offsets, e.key)) {
        e.preventDefault();
        if (e.key === 'ArrowLeft' && i % size === 0 ||
            e.key === 'ArrowRight' && i % size === size - 1) return;
        setFocus(i + offsets[e.key], true);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (!e.repeat) onMove(i);
      }
    });
    svg.addEventListener('click', e => {
      const target = e.target.closest('.spot');
      if (!target) return;
      const index = Number(target.dataset.index);
      setFocus(index);
      onMove(index);
    });

    function layout(n) {
      size = n;
      const [x, y] = center(n * n - 1, n);
      svg.setAttribute('viewBox', [-83, -73, x + 166, y + 146].join(' '));
      const cells = Array.from({ length: n * n }, (_, i) =>
        '<g class="spot" data-index="' + i + '" transform="translate(' + center(i, n) +
        ')" tabindex="-1" role="button"><use class="base" href="#' + prefix + 'tile" y="2"/>' +
        '<use class="face" fill="url(#' + prefix + 'surface)" href="#' + prefix + 'tile"/><g class="contents"></g></g>');
      svg.innerHTML = defs.replaceAll('id="', 'id="' + prefix) + borders(n) + labels(n) +
        cells.join('') + '<g class="chain"></g><g class="overlay" aria-hidden="true"></g>';
      spots = [...svg.querySelectorAll('.spot')];
      setFocus((n * n - 1) / 2);
    }

    return function draw(state, n, options) {
      if (size !== n) layout(n);
      const { numbers, hint, moves, playable, describe, fresh } = options;
      const order = new Map(moves.map((m, j) => [m, j + 1]));
      const { cells, path, last, side } = state;
      const { overlay } = options;
      const ranks = new Map(overlay?.layer === 'heat' ?
        overlay.candidates.map(({ index }, i) => [index, i + 1]) : []);
      svg.dataset.turn = side;
      svg.classList.toggle('playable', playable);
      for (let i = 0; i < spots.length; i++) {
        const spot = spots[i], stone = cells[i];
        const latest = last === i;
        spot.classList.toggle('taken', !!stone);
        spot.classList.toggle('muted', !!path.length && !!stone && !path.includes(i));
        spot.setAttribute('aria-label', describe(i, stone) + (ranks.has(i) ? ' #' + ranks.get(i) : ''));
        spot.setAttribute('aria-disabled', String(!!stone || !playable));
        const contents = spot.lastElementChild;
        const key = [stone, latest, numbers && order.get(i), hint === i, !!path.length].join('/');
        if (key === contents.dataset.key) continue;
        contents.dataset.key = key;
        if (!stone) {
          contents.innerHTML = i === hint ? '<circle class="suggestion" r="15"/><circle class="pip" r="4"/>' : '';
          continue;
        }
        let marker = '';
        if (numbers && order.has(i)) marker = '<text class="move-number" y="5">' + order.get(i) + '</text>';
        if (latest && !path.length) marker += numbers ? '<circle class="rim" r="17"/>'
          : '<circle class="rim" r="6"/>';
        contents.innerHTML = '<g class="piece s' + stone + (latest && fresh ? ' drop' : '') +
          '"><circle r="20" cy="2.1" class="under"/><circle r="20" fill="url(#' + prefix + 'stone' + stone +
          ')"/><circle r="19.3" class="shine"/>' + marker + '</g>';
      }
      const chain = svg.querySelector('.chain');
      chain.innerHTML = path.length && !numbers ?
        '<polyline points="' + path.map(i => center(i, n)).join(' ') + '"/>' +
        path.map(i => '<circle transform="translate(' + center(i, n) + ')" r="4"/>').join('') : '';
      const layer = svg.querySelector('.overlay');
      layer.replaceChildren();
      if (!overlay || path.length) return;
      const at = i => ' transform="translate(' + center(i, n) + ')"';
      if (overlay.layer === 'links') {
        const { carrier, mustPlay, pairs, key } = overlay;
        layer.innerHTML = '<g class="proof-map s' + side + '">' +
          pairs.map(([a, b]) => '<polyline class="mate-pair" points="' + center(a, n) + ' ' + center(b, n) + '"/>').join('') +
          carrier.map(i => '<circle class="carrier"' + at(i) + ' r="8"/>').join('') +
          mustPlay.map(i => '<circle class="must-play"' + at(i) + ' r="17"/>').join('') +
          (key == null ? '' : '<g class="proof-key"' + at(key) + '><circle r="13"/><text y="5">1</text></g>') +
          '</g>';
      } else if (overlay.layer === 'flow') {
        layer.innerHTML = overlay.dots.map(({ index, side, radius }) =>
          '<circle class="current-dot s' + side + '"' + at(index) + ' cx="' +
          (side === 1 ? -9 : 9) + '" r="' + radius + '"/>').join('');
      } else if (overlay.layer === 'route') {
        layer.innerHTML = '<g class="s' + overlay.side + '"><polyline class="road" points="' +
          overlay.path.map(i => center(i, n)).join(' ') + '"/>' + overlay.path.filter(i => !cells[i])
          .map(i => '<circle class="gap"' + at(i) + ' r="11"/>').join('') + '</g>';
      } else if (overlay.layer === 'pv') {
        layer.innerHTML = overlay.pv.map((i, k) =>
          '<g class="ghost s' + (k % 2 ? 3 - side : side) + '"' + at(i) +
          '><circle r="17"/><text y="5">' + (k + 1) + '</text></g>').join('');
      } else {
        layer.innerHTML = [...ranks].map(([i, rank]) =>
          '<g class="rank s' + side + (rank === overlay.selected + 1 ? ' highlighted' : '') + '"' + at(i) +
          '><use href="#' + prefix + 'tile" fill-opacity="' + [0,.82,.53,.36,.25,.16][rank] +
          '"/><text y="6" fill="' + (rank === 1 ? 'white' : 'var(--ink)') + '">' + rank + '</text></g>').join('');
      }
    };
  }
  globalThis.buildBoard = buildBoard;
})();
