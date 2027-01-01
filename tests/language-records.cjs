'use strict';
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { encodeRecord } = require('../src/rules.js');
const { version } = require('../package.json');

module.exports = async function records(browser, base) {
  const ctx = await browser.newContext({ locale: 'zh-CN', reducedMotion: 'reduce' });
  const errors = [];
  ctx.on('weberror', err => errors.push(err.error().message));
  ctx.setDefaultTimeout(20000);
  try {
    const page = await ctx.newPage();
    const el = selector => page.locator(selector);
    const click = selector => el(selector).click();
    const lang = () => el('html').getAttribute('lang');
    const change = () => click('dialog[open] [data-language]');
    const close = () => page.keyboard.press('Escape');
    const read = text => el('#import').setInputFiles({
      name: 'example.json', mimeType: 'application/json', buffer: Buffer.from(text)
    });
    const download = async () => {
      const file = page.waitForEvent('download');
      await click('#download');
      return readFile(await (await file).path(), 'utf8');
    };

    // Language links from the two READMEs should never replace a saved choice.
    await page.goto(base + '?lang=en&puzzle=1');
    assert.equal(await lang(), 'en');
    assert.equal(await el('meta[name=application-version]').getAttribute('content'), version);
    assert.equal(await page.evaluate(() => localStorage.getItem('hexaxis.language')), null);
    await click('#hint');
    await el('#board .suggestion').waitFor();
    const advice = () => el('#board .suggestion').evaluate(n => n.closest('[data-index]').dataset.index);
    const suggested = await advice();
    assert.match(await el('#detail').textContent(), /^Try /);
    await click('#lang');
    assert.match(await el('#detail').textContent(), /^建议落子 /);
    assert.equal(await advice(), suggested);
    assert.equal(new URL(page.url()).searchParams.get('puzzle'), '1');
    assert.equal(new URL(page.url()).searchParams.has('lang'), false);
    await click('#board [data-index="40"]');
    await el('#board .chain polyline').waitFor();
    assert.equal(await el('#status').textContent(), '红方获胜');
    await click('#lang');
    assert.equal(await el('#status').textContent(), 'Red wins');
    await click('#files');
    const record = await download();
    await change();
    assert.equal(await download(), record);
    await click('#share');
    const shared = await el('#positionLink').inputValue();
    assert.ok(new URL(shared).hash.startsWith('#pos='));
    assert.equal(new URL(shared).search, '');
    await change();
    assert.equal(await el('#positionLink').inputValue(), shared);
    assert.equal(await el('#copy').textContent(), 'Copy link');
    await close();
    await page.goto(base + '?lang=zh-CN' + new URL(shared).hash);
    assert.equal(await lang(), 'zh-CN');
    assert.equal(await el('#board .taken').count(), 27);
    assert.equal(await el('#status').textContent(), '红方获胜');
    await click('#lang');
    assert.equal(new URL(page.url()).hash, new URL(shared).hash);
    assert.equal(await el('#mode').textContent(), 'Shared position');
    await click('#files');
    await read('{');
    await el('#toast:not([hidden])').waitFor();
    assert.match(await el('#toast').textContent(), /^Invalid record/);
    await click('#lang');
    assert.match(await el('#toast').textContent(), /^棋谱无效/);
    assert.equal(await el('#board .taken').count(), 27);

    // JSON contains only the existing record format, including the swap token.
    const swap = encodeRecord(5, [12, 'swap', 7, 3], true);
    await click('#files');
    await read(swap);
    // Both records have a fourth move. The previous 27-move shared board
    // stays visible while File.text() is pending, until the importer closes.
    await el('#filesDialog').waitFor({ state: 'hidden' });
    await el('#list [data-step="4"]').waitFor();
    assert.equal(await el('#list [data-step]').count(), 4);
    assert.equal(await el('#board .taken').count(), 3);
    assert.equal(await el('#mode').textContent(), '双人对弈');
    assert.match(await el('[data-step="2"]').textContent(), /交换颜色/);
    await click('#lang');
    assert.match(await el('[data-step="2"]').textContent(), /Swap/);
    assert.equal(await el('#mode').textContent(), 'Two players');
    await click('#files');
    assert.equal(await download(), swap);
    assert.match(await el('#library').textContent(), /Current/);
    await change();
    assert.match(await el('#library').textContent(), /当前/);
    await close();
    await page.goto(base + '?lang=en');
    assert.equal(await lang(), 'en');
    await page.goto(base);
    assert.equal(await lang(), 'zh-CN');
    assert.equal(await el('#list [data-step]').count(), 4);
    assert.deepEqual(errors, []);
    console.log('PASS language links, hint, winner, shared board, import errors, swap and JSON round trip');
  } finally { await ctx.close(); }
};
