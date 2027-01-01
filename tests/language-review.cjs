'use strict';
const assert = require('node:assert/strict');

module.exports = async function reviewLanguages(browser, base) {
  const ctx = await browser.newContext({ locale: 'zh-CN', reducedMotion: 'reduce',
    viewport: { width: 1440, height: 1000 } });
  const errors = [];
  ctx.on('weberror', err => errors.push(err.error().message));
  ctx.setDefaultTimeout(20000);
  try {
    const page = await ctx.newPage();
    const el = selector => page.locator(selector);
    const change = () => page.click('#deskDialog [data-language]');
    await page.goto(base + '#pos=5.0.C2.A4.D4.C5.D5.A1.C4.A2.B5.A3.C1.E2.B1.E5.E4');
    await page.waitForFunction(() => document.querySelectorAll('#board .taken').length === 15);
    await page.click('#first');
    await page.click('#study');
    await el('#choices button').first().waitFor();
    await page.click('#treeOpen');
    await page.fill('#annotation', 'Opening · 开局');
    await el('#annotation').evaluate(field => field.setSelectionRange(2, 5));
    await page.click('#pin');
    await change();
    assert.equal(await el('#annotation').inputValue(), 'Opening · 开局');
    assert.deepEqual(await el('#annotation').evaluate(f => [f.selectionStart, f.selectionEnd]), [2, 5]);
    assert.match(await el('#annotation').getAttribute('placeholder'), /Record/);
    assert.equal(await el('#pin').getAttribute('aria-pressed'), 'true');
    assert.match(await el('#pin').innerText(), /Bookmark/);

    await page.click('#compareTab');
    const left = el('#compareView select').first();
    await left.selectOption({ index: await left.locator('option').count() - 1 });
    await page.click('#trialBoard0 .spot[data-index="0"] .face');
    await page.click('#trialBoard0 .spot[data-index="1"] .face');
    await el('#compareView [data-dir="-1"]').first().click();
    const cursors = await el('.compare-steps b').allTextContents();
    assert.equal(cursors[0], '1 / 2');
    await change();
    assert.deepEqual(await el('.compare-steps b').allTextContents(), cursors);
    assert.equal(await left.getAttribute('aria-label'), '左侧路线');
    assert.equal(await left.locator('option:checked').innerText(), '自由推演');
    await el('#compareView [data-dir="1"]').first().click();
    assert.equal(await el('#trialBoard0 .taken').count(), 2);

    await page.click('#reportTab');
    await el('#runScan:enabled').waitFor();
    await page.check('#includeNotes');
    await page.selectOption('#scanLimit', '350');
    await page.uncheck('#verifyTurns');
    // Switch before even the fastest worker can post a completed result.
    const running = await page.evaluate(() => {
      document.querySelector('#runScan').click();
      document.querySelector('#deskDialog [data-language]').click();
      return document.querySelector('#runScan').innerText;
    });
    assert.equal(running, 'Pause');
    await page.waitForFunction(() => document.querySelector('#scanStatus').textContent.includes('Review complete'),
      null, { timeout: 50000 });
    await el('#exportReport:enabled').waitFor();
    await page.click('[data-group=confirmed]');
    const row = el('[data-detail]').first();
    const step = await row.getAttribute('data-detail');
    await row.click();
    await page.click('[data-curve=staticCurve]');
    await el('.review-plot input').fill('0');
    await change();
    assert.match(await el('#scanStatus').innerText(), /深算完成/);
    assert.equal(await el('#includeNotes').isChecked(), true);
    assert.equal(await el('#verifyTurns').isChecked(), false);
    assert.equal(await el('#scanLimit').inputValue(), '350');
    assert.equal(await el('[data-group=confirmed]').getAttribute('aria-pressed'), 'true');
    assert.equal(await el('#evidence' + step).isVisible(), true);
    assert.equal(await el('.review-plot').getAttribute('data-visible'), 'staticCurve');
    assert.equal(await el('.review-plot input').inputValue(), '0');
    await change();
    assert.match(await el('#scanStatus').innerText(), /Review complete/);
    assert.doesNotMatch(await el('#reportView').innerText(), /[\u4e00-\u9fff]/);
    assert.equal(await el('#evidence' + step).isVisible(), true);
    assert.deepEqual(errors, []);
    console.log('PASS bilingual notes, trial histories, running review, filters and chart position');
  } finally { await ctx.close(); }
};
