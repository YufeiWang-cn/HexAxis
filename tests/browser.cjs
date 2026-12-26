'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { once } = require('node:events');

const root = join(__dirname, '..');
const capture = process.argv.includes('--screenshots');
const desktop = { width: 1440, height: 900 };
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };

async function serve(req, res) {
  const name = req.url.split('?')[0].slice(1) || 'index.html';
  if (/^(index\.html|src\/[a-z]+\.(js|css)|assets\/mark\.svg)$/.test(name)) {
    const data = await readFile(join(root, name)).catch(() => null);
    if (data) {
      res.writeHead(200, { 'Content-Type': types[name.split('.').pop()] + '; charset=utf-8' });
      return res.end(data);
    }
  }
  res.writeHead(404).end();
}

async function main() {
  const server = createServer(serve).listen(0, '127.0.0.1');
  let browser;
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/';
    browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
    const ctx = await browser.newContext({ locale: 'zh-CN', reducedMotion: 'reduce', viewport: desktop });
    const errors = [];
    ctx.on('weberror', err => { errors.push(err.error().message); console.error(err.error()); });
    ctx.setDefaultTimeout(15000);
    const page = await ctx.newPage();
    // Keep clipboard tests isolated from the computer's actual clipboard.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: {
        writeText: () => new Promise(resolve => { window.completeCopy = resolve; })
      } });
      const post = Worker.prototype.postMessage;
      window.analysisCalls = 0;
      Worker.prototype.postMessage = function(...args) {
        if (args[0]?.options?.analysis) window.analysisCalls++;
        return post.apply(this, args);
      };
    });
    const el = selector => page.locator(selector);
    const click = selector => el(selector).click();
    const spot = i => '#board [data-index="' + i + '"]';
    const stones = count => page.waitForFunction(n => document.querySelectorAll('#board .taken').length === n, count);
    async function fit(width, height) {
      await page.setViewportSize({ width, height });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(overflow <= 1, 'horizontal overflow at ' + width + ': ' + overflow);
    }
    async function shot(name) {
      if (!capture) return;
      await page.mouse.move(0, 0);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: join(root, 'docs', name + '.png'), animations: 'disabled', fullPage: true });
    }

    await page.goto(base + '?puzzle=1');
    await stones(26);
    await shot('puzzle');
    await fit(390, 844);
    await shot('phone');
    await click('#zoom');
    assert.ok((await el(spot(40)).boundingBox()).width > 39);
    await click(spot(40));
    await stones(26);
    assert.match(await el('#place').textContent(), /E5/);
    await shot('detail');
    await click('#cancelPlace');
    await stones(26);
    await click('#zoom');
    await fit(320, 680);
    await fit(1440, 900);
    await click('#theme');
    await click(spot(40));
    await el('#board .chain polyline').waitFor();
    await shot('night');
    await click('#theme');
    await click('#again');
    await click(spot(0));
    await click(spot(40));
    await click('#prev');
    await click('#prev');
    await click('#numbers');
    await shot('review');
    await click('#numbers');
    await click('[data-step="11"]');
    await click('#study');
    await el('#choices [data-rank="1"]').waitFor();
    assert.equal(await el('#trend').getAttribute('aria-valuenow'), '11');
    assert.equal(await el('#board .rank').count(), await el('#choices button').count());
    assert.equal(await el('#statistics b').count(), 4);
    await shot('analysis');
    await click('[data-rank="1"]');
    assert.equal(await el('#board .highlighted text').textContent(), '2');
    const second = (await el('[data-rank="1"]').textContent()).match(/[A-M]\d+/)[0];
    assert.ok((await el('#prediction').textContent()).includes(second));
    const calls = await page.evaluate(() => window.analysisCalls);
    await click('#help');
    await page.keyboard.press('Escape');
    await el('#board .highlighted').waitFor();
    assert.equal(await el('#board .highlighted text').textContent(), '2');
    assert.equal(await page.evaluate(() => window.analysisCalls), calls);
    await click('[data-layer="pv"]');
    await el('#board .ghost').first().waitFor();
    const actual = await el('#board .ghost').first().getAttribute('transform');
    const expected = await el('#board .spot[aria-label^="' + second + ' "]').getAttribute('transform');
    assert.equal(actual, expected);
    await shot('line');
    await click('[data-layer="flow"]');
    assert.ok(await el('#board .current-dot.s1').count() > 0);
    assert.ok(await el('#board .current-dot.s2').count() > 0);
    await shot('flow');
    await click('[data-layer="blue"]');
    await el('#board .road').waitFor();
    await el('#trend').press('ArrowLeft');
    assert.equal(await el('#trend').getAttribute('aria-valuenow'), '10');
    await click('#sharePosition');
    await click('#copy');
    await page.keyboard.press('Escape');
    await el('#trend').press('ArrowRight');
    await el('#choices [data-rank="0"]').waitFor();
    await click('#sharePosition');
    const beforeCopy = await el('#copy').textContent();
    await page.evaluate(() => window.completeCopy());
    assert.equal(await el('#copy').textContent(), beforeCopy);
    await page.keyboard.press('Escape');
    await el('#trend').press('End');
    assert.match(await el('#assessment').textContent(), /100/);
    await click('#mistake');
    assert.ok(+(await el('#trend').getAttribute('aria-valuenow')) < 28);
    await click('#lang');
    await fit(320, 670);
    await fit(390, 844);
    await click('#lang');
    await fit(1280, 720);
    console.log('PASS puzzle, analysis, keyboard navigation, themes, mobile layout');
    await click('#back');
    await click('[data-step="16"]');
    await click('#branch');
    await click('#confirmBranch');
    await el('#parent').waitFor();
    await stones(16);
    await click(spot(0));
    await stones(17);
    await click('#parent');
    await stones(16);
    await page.reload();
    await stones(16);
    await click('#last');
    await stones(28);
    await click('[data-step="16"]');
    await click('#files');
    assert.equal(await el('#library button').count(), 2);
    await click('#share');
    const link = await el('#positionLink').inputValue();
    assert.equal(new URL(link).hash.split('.').length - 2, 16);
    await page.keyboard.press('Escape');
    await page.goto(link);
    await stones(16);
    await click('#exitDemo');
    await click('#last');
    await stones(28);
    await page.reload();
    await stones(28);
    await page.goto(base + '#pos=5.0.A1.B1.A2.B2.A3.B3.A4.B4.A5');
    await stones(9);
    assert.ok(await el('#again').isHidden());
    await page.goto(base + '#pos=5.0.C1.A1.C2.A2.C3.A3.C4.A4.C5');
    await el(spot(22) + '.taken').waitFor();
    await click('#undo');
    await click(spot(21));
    await el('#again').waitFor();
    await click('#again');
    await el(spot(22) + '.taken').waitFor();
    await click('#exitDemo');
    await stones(28);
    await page.goto(base + '#pos=13.0.A1.B2');
    await stones(2);
    await fit(390, 844);
    await click('#zoom');
    await fit(390, 844);
    assert.ok((await el(spot(84)).boundingBox()).width > 39);
    await click(spot(84));
    await stones(2);
    await click('#place');
    await stones(3);
    await fit(1280, 720);
    await click('#exitDemo');
    await stones(28);
    console.log('PASS branch, parent, recent games, position sharing, reload');

    await click('#new');
    await el('input[name=mode][value=ai]').check();
    await click('#settings [type=submit]');
    await stones(0);
    const workers = [];
    page.on('worker', worker => workers.push(worker));
    await el(spot(0)).focus();
    await page.keyboard.press('Enter');
    await stones(2);
    assert.ok(await el(spot(0) + '.taken').count());
    await click('#hint');
    await el('#board .suggestion').waitFor();
    assert.equal(workers.length, 1);
    await click('#undo');
    await stones(0);
    await click('#files');
    await el('#import').setInputFiles({ name: 'example.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ format: 'hexaxis/1', size: 5, moves: ['B2','swap','A3'], pieRule: true })) });
    await stones(2);
    assert.equal(await el('.entry').count(), 3);
    await click('#files');
    const download = page.waitForEvent('download');
    await click('#download');
    assert.match((await download).suggestedFilename(), /5x5-3\.json/);
    await page.keyboard.press('Escape');
    console.log('PASS keyboard play, Worker reuse, undo, local import and export');

    const isolated = await browser.newContext({ locale: 'zh-CN', viewport: desktop });
    isolated.setDefaultTimeout(10000);
    await isolated.addInitScript(() => {
      Storage.prototype.setItem = () => { throw Error('Storage unavailable'); };
      window.Worker = class {
        postMessage({ id }) { setTimeout(() => this.onmessage?.({ data: { id, result: null } }), 0); }
        terminate() {}
      };
    });
    const fallback = await isolated.newPage();
    fallback.on('pageerror', err => errors.push(err.message));
    await fallback.goto(base);
    await fallback.click(spot(1));
    await fallback.click('#retryAI');
    await fallback.click('#manual');
    await fallback.click(spot(2));
    await fallback.click('#temporary');
    await fallback.click('#demo');
    await fallback.click('#exitDemo');
    assert.equal(await fallback.locator('#board .taken').count(), 2);
    await isolated.close();
    await page.goto(pathToFileURL(join(root, 'index.html')).href + '?puzzle=1');
    await click('#hint');
    await el(spot(40) + ' .suggestion').waitFor();
    await page.goto(base + '?puzzle=1&analysis=11');
    await el('#choices [data-rank="1"]').waitFor();
    assert.equal(await el('#trend').getAttribute('aria-valuenow'), '11');
    await click('#mistake');
    assert.equal(await el('#trend').getAttribute('aria-valuenow'), '23');
    await el('#choices [data-rank="0"]').waitFor();
    assert.match(await el('#comparison').textContent(), /I3/);
    assert.match(await el('#choices').textContent(), /E5/);
    await click('#first');
    await el('#choices [data-rank="0"]').waitFor();
    await el('#trend .marker').first().click();
    assert.equal(await el('#trend').getAttribute('aria-valuenow'), '23');
    assert.match(await el('#comparison').textContent(), /I3/);
    await click('#files');
    const absent = el('#library button').last();
    await absent.evaluate(button => { button.dataset.game = 'evicted'; });
    await absent.click();
    assert.ok(await el('#analysis').isVisible());
    assert.equal(await el('#trend').getAttribute('aria-valuenow'), '23');
    await page.goto(base + '#pos=5.0.A3.C3.C1.A2.E1.E2.A1.B3.E3.D1.E5.D5.B4.A5.C5.C4.D2');
    await stones(17);
    await click('#study');
    await el('#searchInfo.solved').waitFor();
    assert.match(await el('#searchInfo').textContent(), /蓝方获胜/);
    assert.match(await el('#prediction').textContent(), /D3/);
    await click('[data-rank="3"]');
    assert.match(await el('#searchInfo').textContent(), /红方获胜/);
    assert.deepEqual(errors, []);
    console.log('PASS storage errors, AI recovery, isolated demo and offline fallback');
  } finally {
    server.close();
    await browser?.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
