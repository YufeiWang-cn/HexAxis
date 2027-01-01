'use strict';
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');

module.exports = async function tabEvidence(browser, base) {
  const ctx = await browser.newContext({ locale: 'zh-CN', reducedMotion: 'reduce',
    viewport: { width: 1440, height: 1000 } });
  const errors = [];
  ctx.on('weberror', err => errors.push(err.error().message));
  ctx.setDefaultTimeout(20000);
  try {
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { value: 1 }));
    // A single, reproducible shared prefix. Only the recorded reply differs.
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
      await page.waitForFunction(index => document.querySelectorAll('#board .taken').length === 22 &&
        !!document.querySelector('#board .taken[data-index="' + index + '"]'), move === 'G2' ? 13 : 1);
      await page.click(live ? '#prev' : '#first');
      await page.click('#study');
      await page.waitForSelector('#choices button');
      if (live) await page.waitForFunction(() => document.querySelector('#searchInfo').textContent.includes('蓝方必胜'));
    }
    const info = page => page.locator('#archiveInfo').textContent();
    async function counts(page) {
      await page.waitForSelector('#exportReport:enabled');
      await page.waitForSelector('.audit [data-group=confirmed]');
      return (await page.locator('.audit [data-group] b').allTextContents()).map(Number);
    }
    async function report(page) {
      await page.click('#reportOpen');
      return counts(page);
    }
    async function save(page, move, ms) {
      await visit(page, move);
      await report(page);
      await page.selectOption('#scanLimit', ms);
      await page.uncheck('#verifyTurns');
      await page.click('#runScan');
      await page.waitForFunction(() => document.querySelector('#scanStatus').textContent.includes('深算完成') &&
        document.querySelector('#archiveInfo').textContent.includes('已保存'), null, { timeout: 50000 });
      return counts(page);
    }
    async function download(page) {
      const file = page.waitForEvent('download');
      await page.click('#exportReport');
      return readFile(await (await file).path(), 'utf8');
    }
    async function clear(page) {
      await page.click('#forgetScan');
      await page.waitForFunction(() => document.querySelector('#scanStatus').textContent.includes('整局快评'));
    }

    const a = await ctx.newPage(), b = await ctx.newPage();
    const baseline = await save(a, 'G2', '350');
    await save(b, 'B1', '800');

    const x = await ctx.newPage();
    await visit(x, 'B1');
    await report(x);
    await x.keyboard.press('Escape');
    await visit(x, 'G2');
    const borrowed = await report(x);
    assert.ok(borrowed[0] > baseline[0] && borrowed[4] > baseline[4]);
    assert.match(await info(x), /其他分支 800 ms/);
    await clear(b);
    await x.waitForFunction(n => document.querySelector('#archiveInfo').textContent.includes('已保存') &&
      !document.querySelector('#archiveInfo').textContent.includes('本页补证') &&
      Number(document.querySelector('.audit [data-group=confirmed] b')?.textContent) === n, baseline[0]);
    assert.deepEqual(await counts(x), baseline);
    assert.doesNotMatch(await download(x), /其他分支 800 ms/);
    await x.close();

    // A search at the divergent reply can lend a proof for the common
    // board. Its independently measured 800 ms should survive the fork.
    const live = await ctx.newPage();
    await visit(live, 'B1', true);
    await visit(live, 'G2');
    const updated = await report(live);
    assert.ok(updated[0] > baseline[0] && updated[4] > baseline[4]);
    for (const k of [21, 22]) assert.match(await live.locator('#evidence' + k).textContent(),
      /临时依据.*当前分析 800 ms.*报告所用分析 350 ms/);
    assert.match(await download(live), /当前分析 800 ms.*报告所用分析 350 ms/);

    // Reopening must also detect a cleared copy without BroadcastChannel.
    const offline = await ctx.newPage();
    await offline.addInitScript(() => Object.defineProperty(window, 'BroadcastChannel', { value: undefined }));
    await visit(offline, 'G2');
    assert.deepEqual(await report(offline), baseline);
    await offline.keyboard.press('Escape');
    await clear(a);
    await live.waitForFunction(() => document.querySelector('#scanStatus').textContent.includes('整局快评'));
    await report(offline);
    assert.match(await offline.locator('#scanStatus').textContent(), /整局快评/);
    assert.doesNotMatch(await info(offline), /已保存|已核验末局/);
    assert.doesNotMatch(await download(offline), /报告所用分析 350 ms/);
    assert.deepEqual(errors, []);
    console.log('PASS cross-tab clear, sibling invalidation and live fork attribution', { baseline, borrowed, updated });
  } finally { await ctx.close(); }
};
