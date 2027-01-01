'use strict';
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

// Start with the opposite browser locale so a reload cannot pass on defaults.
async function play(browser, base, en) {
  const ctx = await browser.newContext({ locale: en ? 'zh-CN' : 'en-US',
    reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
  const errors = [];
  ctx.on('weberror', err => errors.push(err.error().message));
  ctx.setDefaultTimeout(20000);
  try {
    const page = await ctx.newPage();
    const el = selector => page.locator(selector);
    const click = selector => el(selector).click();
    const language = async english => {
      assert.equal(await el('html').getAttribute('lang'), english ? 'en' : 'zh-CN');
      assert.equal(await el('#new').textContent(), english ? 'New game' : '新对局');
      assert.equal(await el('#hint').textContent(), english ? 'Hint' : '提示');
    };
    const checkScreen = async () => {
      const failures = await page.evaluate(() => {
        const issues = [];
        if (document.documentElement.scrollWidth > innerWidth + 1) issues.push('page overflow');
        const modal = document.querySelector('dialog[open]');
        if (modal && modal.scrollWidth > modal.clientWidth + 1) issues.push('dialog overflow');
        for (const node of (modal || document.body).querySelectorAll('*')) {
          if (!node.getClientRects().length || node.closest('#lang, [data-language]')) continue;
          if (node.matches('button, .choices span, #status, .who b') &&
              node.scrollWidth > node.clientWidth + 1) issues.push('clipped: ' + node.textContent);
          if (document.documentElement.lang !== 'en') continue;
          const text = [...node.childNodes].filter(n => n.nodeType === Node.TEXT_NODE)
            .map(n => n.textContent).join('');
          for (const value of [text, ...['aria-label', 'title', 'placeholder'].map(k => node.getAttribute(k))]) {
            if (/\p{Script=Han}/u.test(value)) issues.push((node.id || node.tagName) + ': ' + value);
          }
        }
        return issues;
      });
      assert.deepEqual(failures, []);
    };
    const position = () => el('#board .taken').evaluateAll(nodes =>
      nodes.map(n => [n.dataset.index, n.querySelector('.s1') ? 1 : 2]));
    const clock = async () => {
      const [min, sec] = (await el('#player1 time').textContent()).split(':').map(Number);
      return min * 60 + sec;
    };
    const options = () => el('#settings').evaluate(form => Object.fromEntries(new FormData(form)));
    await page.goto(base);
    await language(!en);
    await click('#lang');
    await language(en);
    await page.setViewportSize({ width: 360, height: 800 });
    await checkScreen();
    await click('#help');
    assert.equal(await el('#rulesTitle').textContent(), en ? 'Rules' : '玩法');
    await checkScreen();
    await click('.language-guide summary');
    for (const [step, english] of [en, !en, en].entries()) {
      if (step) await click('#helpDialog [data-language]');
      await language(english);
      assert.equal(await el('.language-guide').evaluate(section => section.open), true);
      assert.match(await el('.language-guide p').textContent(), english ? /browser remembers/ : /浏览器会记住/);
      const preview = el('#helpDialog img');
      assert.equal(await preview.count(), 1);
      const file = english ? 'docs/puzzle-en.png' : 'docs/puzzle.png';
      await preview.evaluate(image => image.decode());
      assert.deepEqual(await preview.evaluate(image => [
        image.currentSrc, image.closest('a').href, image.naturalWidth >= 1200, image.naturalHeight >= 750
      ]), [new URL(file, base).href, new URL(file, base).href, true, true]);
      assert.match(await preview.getAttribute('alt'), english ? /English.*move 26/ : /简体中文.*26 手/);
      await checkScreen();
    }
    await page.keyboard.press('Escape');
    await click('#new');
    await click('#settings [name=size][value="7"]');
    await click('#settings [name=level][value=easy]');
    const chosen = await options();
    assert.equal(chosen.mode, 'ai');
    assert.equal(chosen.human, '1');
    for (const english of [!en, en]) {
      await click('#newDialog [data-language]');
      await language(english);
      assert.equal(await el('#settings [type=submit]').textContent(), english ? 'Start game' : '开始对弈');
      assert.deepEqual(await options(), chosen);
      await checkScreen();
    }
    await click('#settings [type=submit]');
    await page.setViewportSize({ width: 1440, height: 900 });
    assert.equal(await el('#board .spot').count(), 49);
    assert.equal(await el('#status').textContent(), en ? 'Your turn' : '轮到你落子');
    await page.waitForFunction(() => document.querySelector('#player1 time').textContent !== '00:00');
    const before = await clock();
    await click('#lang');
    assert.ok(await clock() >= before);
    await click('#lang');
    assert.ok(await clock() >= before);
    // Both switches happen inside the same click event, before even an
    // instant AI can reply. Leave the actual search and clocks untouched.
    await page.evaluate(() => {
      window.pendingLabels = [];
      document.querySelector('#board').addEventListener('click', () => {
        for (let i = 0; i < 2; i++) {
          document.querySelector('#lang').click();
          window.pendingLabels.push(document.querySelector('#status').textContent);
        }
      }, { once: true });
    });
    await click('#board [data-index="24"]');
    assert.deepEqual(await page.evaluate(() => window.pendingLabels),
      en ? ['电脑思考中', 'AI thinking'] : ['AI thinking', '电脑思考中']);
    await el('#board .taken .piece.s2').waitFor();
    const played = await position();
    assert.equal(played.length, 2);
    assert.ok(played.some(([index, side]) => index === '24' && side === 1));
    assert.equal(await el('#status').textContent(), en ? 'Your turn' : '轮到你落子');
    assert.match(await el('#announcement').textContent(), en ? /AI played/ : /电脑落子/);
    await checkScreen();
    await click('#lang');
    assert.deepEqual(await position(), played);
    assert.ok(await clock() >= before);
    await checkScreen();
    await click('#lang');
    await click('#prev');
    assert.equal(await el('#status').textContent(), en ? 'Review' : '棋局复盘');
    await click('#study');
    await el('#choices button').first().waitFor();
    await click('[data-layer=flow]');
    const choices = await el('#choices button').allTextContents();
    for (const english of [!en, en]) {
      await click('#lang');
      await language(english);
      assert.equal(await el('#analysisTitle').textContent(), english ? 'Analysis' : '局面分析');
      assert.equal(await el('#trend').getAttribute('aria-valuenow'), '1');
      assert.equal(await el('#scoreStep').textContent(), '1 / 2');
      assert.equal(await el('[data-layer=flow]').getAttribute('aria-pressed'), 'true');
      assert.deepEqual(await el('#choices button').allTextContents(), choices);
      assert.deepEqual(await position(), [['24', 1]]);
      await checkScreen();
    }
    await click('#back');
    await click('#last');
    await page.reload();
    await language(en);
    assert.deepEqual(await position(), played);
    await click('#files');
    assert.equal(await el('#filesTitle').textContent(), en ? 'Records' : '棋谱');
    await checkScreen();
    assert.deepEqual(errors, []);
    console.log('PASS', en ? 'en' : 'zh-CN', 'settings, clock, AI reply, review, reload and records');
  } finally {
    await ctx.close();
  }
}

async function languageChecks(browser, base) {
  for (const en of [false, true]) await play(browser, base, en);
  await require('./language-records.cjs')(browser, base);
  await require('./language-review.cjs')(browser, base);
}
module.exports = languageChecks;

async function main() {
  const base = process.env.HEXAXIS_URL || pathToFileURL(require.resolve('../index.html')).href;
  const browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
  try { await languageChecks(browser, base); }
  finally { await browser.close(); }
}
if (require.main === module) main().catch(err => { console.error(err); process.exitCode = 1; });
