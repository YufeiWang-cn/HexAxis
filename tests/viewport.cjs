'use strict';
const assert = require('node:assert/strict');

// Run on a separate page. A private store and fixed suggestions keep this
// independent of other browser tests, search timing and saved records.
module.exports = async function verifyViewport(page, base) {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', { value: window.sessionStorage });
    window.Worker = class {
      postMessage({ id, options }) {
        const index = options.analysis ? 1 : 167;
        const result = { index, score: 10, depth: 1, nodes: 2, pv: [index], candidates: [
          { index: 1, score: 10, pv: [1] }, { index: 167, score: 8, pv: [167] }
        ] };
        queueMicrotask(() => this.onmessage?.({ data: { id, result } }));
      }
      terminate() {}
    };
  });
  const spot = i => page.locator('#board .spot[data-index="' + i + '"]');
  async function panTo(i) {
    await spot(i).evaluate(cell => {
      const pane = document.getElementById('viewport');
      const box = pane.getBoundingClientRect(), rect = cell.getBoundingClientRect();
      pane.scrollLeft += rect.left + rect.width / 2 - box.left - pane.clientLeft - pane.clientWidth / 2;
      pane.scrollTop += rect.top + rect.height / 2 - box.top - pane.clientTop - pane.clientHeight / 2;
    });
  }
  async function visible(i) {
    const fits = await spot(i).evaluate(cell => {
      const pane = document.getElementById('viewport');
      const box = pane.getBoundingClientRect(), rect = cell.getBoundingClientRect();
      const x = box.left + pane.clientLeft, y = box.top + pane.clientTop;
      return rect.width > 39 && rect.left >= x - 1 && rect.right <= x + pane.clientWidth + 1 &&
        rect.top >= y - 1 && rect.bottom <= y + pane.clientHeight + 1;
    });
    assert.ok(fits, 'Zoomed cell ' + i + ' must fit entirely inside the board viewport');
  }
  async function centered() {
    const offsets = await page.locator('#viewport').evaluate(pane => {
      const box = pane.getBoundingClientRect(), board = pane.querySelector('svg').getBoundingClientRect();
      return [board.left + board.width / 2 - box.left - pane.clientLeft - pane.clientWidth / 2,
        board.top + board.height / 2 - box.top - pane.clientTop - pane.clientHeight / 2];
    });
    assert.ok(offsets.every(n => Math.abs(n) <= 1.5), 'Unexpected board offset ' + offsets);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base + '?viewport=large#pos=13.0.A1.M13.A13.M1');
  await page.locator('#zoom').click();
  await centered();
  for (const i of [0, 12, 156, 168]) {
    await panTo(i);
    await visible(i);
  }

  // Avoid Playwright's own auto-scroll when checking page position and focus.
  for (const [step, index] of [[1, 0], [2, 168]]) {
    const stable = await page.locator('[data-step="' + step + '"]').evaluate(button => {
      button.focus({ preventScroll: true });
      const y = window.scrollY;
      button.click();
      return y === window.scrollY && button === document.activeElement;
    });
    assert.ok(stable, 'Review should scroll only the board');
    await visible(index);
  }
  await panTo(0);
  await page.locator('#numbers').click();
  await visible(0);
  await page.locator('#last').click();
  await visible(12);
  await panTo(0);
  await page.locator('#hint').click();
  await spot(167).locator('.suggestion').waitFor();
  await visible(167);
  await page.locator('#study').click();
  await page.locator('[data-rank="1"]').waitFor();
  await visible(1);
  await page.locator('[data-rank="1"]').click();
  await visible(167);
  await panTo(0);
  await page.locator('[data-layer="pv"]').click();
  await visible(167);

  await page.setViewportSize({ width: 560, height: 900 });
  await page.goto(base + '?viewport=small#pos=5.0');
  const width = (await page.locator('#board').boundingBox()).width;
  await page.locator('#zoom').click();
  assert.ok((await page.locator('#board').boundingBox()).width >= width, 'Zoom must not shrink a small board');
  await centered();
};
