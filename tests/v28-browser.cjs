'use strict';
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');

// Isolated branches share a live proof but never a persisted measurement.
module.exports = async function temporaryEvidence(browser, base, reportShot) {
  const ctx = await browser.newContext({ locale: 'zh-CN', reducedMotion: 'reduce',
    viewport: { width: 1440, height: 1000 } });
  const errors = [];
  ctx.on('weberror', err => errors.push(err.error().message));
  try {
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { value: 1 }));
    const prefix = '7.0.A1.C1.G1.E1.A2.F2.B3.A3.C4.G5.G4.A6.F5.B6.E6.F6.A7.B7.E7.C7.F7.';
    const worker = await readFile(require.resolve('../src/worker.js'), 'utf8');
    await ctx.route('**/src/worker.js', route => route.fulfill({ contentType: 'text/javascript',
      body: worker.replace('const result = search', `
        let clock = 0;
        const step = options.timeMs === 350 ? 2 : .1;
        Object.defineProperty(performance, 'now', { configurable: true, value: () => clock += step });
        const result = search`) }));
    async function visit(page, move, live = false) {
      await page.goto(base + '#pos=' + prefix + move);
      await page.waitForFunction(() => document.querySelectorAll('#board .taken').length === 22);
      if (live) {
        await page.click('#prev');
        await page.click('#prev');
      } else await page.click('#first');
      await page.click('#study');
      await page.waitForSelector('#choices button');
      if (live) await page.waitForFunction(() => /红方必胜/.test(document.querySelector('#searchInfo').textContent));
    }
    const counts = async page => {
      await page.waitForSelector('#exportReport:enabled');
      await page.waitForSelector('.audit [data-group=confirmed]');
      return (await page.locator('.audit [data-group] b').allTextContents()).map(Number);
    };
    async function report(page) {
      await page.click('#reportOpen');
      return counts(page);
    }
    async function html(page) {
      const file = page.waitForEvent('download');
      await page.click('#exportReport');
      return readFile(await (await file).path(), 'utf8');
    }
    const quick = await ctx.newPage();
    await visit(quick, 'G2');
    const before = await report(quick);
    await quick.keyboard.press('Escape');
    await visit(quick, 'B1', true);
    await visit(quick, 'G2');
    const updated = await report(quick);
    assert.ok(updated[0] > before[0] && updated[4] > before[4]);
    assert.match(await quick.locator('#evidence21').textContent(), /胜局转败/);
    assert.match(await html(quick), /胜局转败/);
    await quick.close();

    const scan = await ctx.newPage();
    await visit(scan, 'G2');
    await report(scan);
    await scan.selectOption('#scanLimit', '350');
    await scan.uncheck('#verifyTurns');
    await scan.click('#runScan');
    await scan.waitForFunction(() => document.querySelector('#scanStatus').textContent.includes('深算完成') &&
      document.querySelector('#archiveInfo').textContent.includes('已保存'), null, { timeout: 45000 });
    const batch = await counts(scan);
    await scan.close();
    const live = await ctx.newPage();
    await visit(live, 'G2', true);
    const shown = await report(live);
    assert.ok(shown[0] > batch[0] && shown[4] > batch[4]);
    assert.match(await live.locator('#archiveInfo').textContent(), /批次已证 \d+.*本页补证 \+[1-9].*当前分析 800 ms/);
    assert.match(await live.locator('#evidence21').textContent(), /临时依据.*当前分析 800 ms.*报告所用分析 350 ms/);
    assert.match(await live.locator('#evidence22').textContent(), /临时依据.*当前分析 800 ms.*报告所用分析 350 ms/);
    assert.match(await html(live), /未写入批次的更新.*当前分析 800 ms/);
    await live.click('.audit-turns [data-turn="21"]');
    await live.waitForSelector('#evidence21');
    await reportShot(live, 'temporary');
    await live.keyboard.press('Escape');
    await live.click('#lang');
    assert.deepEqual(await report(live), shown);
    assert.match(await live.locator('#archiveInfo').textContent(), /Updates outside the batch.*Live analysis 800 ms/);
    assert.match(await html(live), /Page-only evidence.*Live analysis 800 ms.*Report search 350 ms/);
    await live.click('.audit-turns [data-turn="21"]');
    await live.waitForSelector('#evidence21');
    await reportShot(live, 'temporary-en');
    await live.close();

    const restored = await ctx.newPage();
    await visit(restored, 'G2');
    assert.deepEqual(await report(restored), batch);
    assert.doesNotMatch(await restored.locator('#archiveInfo').textContent(), /未写入批次|Updates outside the batch/);
    assert.deepEqual(errors, []);
    console.log('PASS cross-branch refresh, temporary budget attribution and isolated deep review', { before, updated, batch, shown });
  } finally { await ctx.close(); }
};
