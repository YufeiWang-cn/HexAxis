'use strict';
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { readFile } = require('node:fs/promises');

// Exercise the two public entry points from a clean profile. Capture only
// the built-in demo. No browser profile, user game or clipboard is read.
module.exports = async function gallery(browser, base, capture) {
  const local = pathToFileURL(join(__dirname, '..', 'index.html')).href;
  for (const [url, locale] of [[base, 'en-US'], [local, 'zh-CN']]) {
    const ctx = await browser.newContext({ locale, reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
    const errors = [];
    ctx.on('weberror', err => errors.push(err.error().message));
    try {
      const page = await ctx.newPage();
      const shot = async name => {
        if (!capture || url === local) return;
        await page.mouse.move(0, 0);
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: join(__dirname, '..', 'docs', name + '-en.png'), animations: 'disabled', fullPage: true });
      };
      await page.goto(url + '?puzzle=1');
      await page.waitForFunction(() => document.querySelectorAll('#board .taken').length === 26);
      assert.equal(await page.locator('html').getAttribute('lang'), url === local ? 'zh-CN' : 'en');
      await shot('puzzle');
      await page.setViewportSize({ width: 390, height: 844 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await shot('phone');
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.click('#theme');
      await page.click('#board [data-index="40"]');
      await page.waitForSelector('#board .chain polyline');
      await shot('night');
      await page.click('#theme');
      await page.click('[data-step="11"]');
      await page.click('#study');
      await page.waitForSelector('#choices [data-rank="1"]');
      assert.equal(await page.locator('#trend').getAttribute('aria-valuenow'), '11');
      await shot('analysis');
      await page.click('[data-layer="flow"]');
      await page.waitForSelector('#board .current-dot.s1');
      await shot('flow');
      await page.click('#compareOpen');
      await page.waitForSelector('#trialBoard1 .taken');
      assert.equal(await page.locator('.explorer').count(), 2);
      await shot('compare');
      await page.keyboard.press('Escape');
      await page.click('#reportOpen');
      await page.waitForSelector('#exportReport:enabled');
      const saved = page.waitForEvent('download');
      await page.click('#exportReport');
      const html = await readFile(await (await saved).path(), 'utf8');
      assert.ok(html.includes('HexAxis v' + require('../package.json').version));
      assert.deepEqual(errors, []);
      console.log('PASS', url === local ? 'offline' : 'HTTP', locale, 'demo, analysis, comparison and HTML');
    } finally { await ctx.close(); }
  }
};
