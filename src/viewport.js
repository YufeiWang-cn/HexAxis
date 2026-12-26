// Scroll the board itself. Focusing a cell or scrolling its ancestors would
// pull the page away from the history and analysis controls on phones.
(() => {
  'use strict';

  function reveal(viewport, spot) {
    if (!spot) return;
    const box = viewport.getBoundingClientRect();
    const cell = spot.getBoundingClientRect();
    function shift(start, end, origin, length) {
      const gap = Math.min(32, length / 10);
      if (start < origin) return start - origin - gap;
      if (end > origin + length) return end - origin - length + gap;
      return 0;
    }
    const dx = shift(cell.left, cell.right, box.left + viewport.clientLeft, viewport.clientWidth);
    const dy = shift(cell.top, cell.bottom, box.top + viewport.clientTop, viewport.clientHeight);
    if (dx) viewport.scrollLeft += dx;
    if (dy) viewport.scrollTop += dy;
  }

  function create(viewport, svg) {
    let enabled = false, minWidth = 0, lastState, lastTarget, lastLayer;
    let touching = false, wheelUntil = 0;
    viewport.addEventListener('touchstart', () => { touching = true; }, { passive: true });
    const release = event => { touching = event.touches.length > 0; };
    viewport.addEventListener('touchend', release);
    viewport.addEventListener('touchcancel', release);
    viewport.addEventListener('wheel', () => { wheelUntil = performance.now() + 180; }, { passive: true });

    function fit(center) {
      // Start the oversized SVG at the scroll origin. A centered grid item
      // would put the left half of its overflow at negative scroll offsets.
      const width = Math.ceil(Math.max(minWidth, viewport.getBoundingClientRect().width));
      viewport.style.setProperty('--board-width', width + 'px');
      const inset = Math.max(0, (viewport.clientHeight - svg.getBoundingClientRect().height) / 2);
      viewport.style.setProperty('--board-inset', inset + 'px');
      if (center) {
        viewport.scrollLeft = (viewport.scrollWidth - viewport.clientWidth) / 2;
        viewport.scrollTop = (viewport.scrollHeight - viewport.clientHeight) / 2;
      }
    }

    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(() => { if (enabled) fit(false); }).observe(viewport);
    }

    function setZoom(on, size) {
      enabled = on;
      lastState = lastTarget = lastLayer = undefined;
      viewport.classList.toggle('zoomed', on);
      if (on) {
        // The SVG spans 1.5 pitches per row plus both label margins.
        minWidth = (1.5 * (size - 1) + 3.32) * 44;
        fit(true);
      } else {
        viewport.style.removeProperty('--board-width');
        viewport.style.removeProperty('--board-inset');
      }
    }

    function follow(state, hint, overlay) {
      if (!enabled) return;
      const layer = overlay?.layer;
      const target = Number.isInteger(hint) ? hint :
        layer === 'pv' ? overlay.pv[0] : layer === 'heat' ? overlay.candidates[overlay.selected]?.index : undefined;
      // Never undo a manual pan on an unrelated render. On initial zoom keep
      // the board centered unless there is already an explicit suggestion.
      const changed = state !== lastState;
      const focus = target !== undefined && (changed || target !== lastTarget || layer !== lastLayer);
      const index = focus ? target : changed && lastState ? state.last : -1;
      lastState = state;
      lastTarget = target;
      lastLayer = layer;
      if (index < 0 || touching || performance.now() < wheelUntil) return;
      reveal(viewport, svg.querySelector('[data-index="' + index + '"]'));
    }
    return { setZoom, follow };
  }

  globalThis.HexViewport = Object.freeze({ create, reveal });
})();
