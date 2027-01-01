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
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png' };

async function serve(req, res) {
  const name = req.url.split('?')[0].slice(1) || 'index.html';
  if (/^(index\.html|src\/[a-z]+\.(js|css)|assets\/mark\.svg|docs\/puzzle(-en)?\.png)$/.test(name)) {
    const data = await readFile(join(root, name)).catch(() => null);
    if (data) {
      res.writeHead(200, { 'Content-Type': types[name.split('.').pop()] + '; charset=utf-8' });
      return res.end(data);
    }
  }
  res.writeHead(404).end();
}

async function reportShot(page, name) {
  if (!capture) return;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    document.querySelector('#deskDialog').scrollTop = 0;
    document.querySelector('.overview').scrollTop = 0;
  });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(root, 'docs', name + '.png'), animations: 'disabled', fullPage: true });
}

// Isolate the archive, worker tables and page cache from the demo suite.
async function evidenceChecks(browser, base) {
  const ctx = await browser.newContext({ locale: 'zh-CN', reducedMotion: 'reduce', viewport: desktop });
  const errors = [];
  ctx.on('weberror', err => errors.push(err.error().message));
  ctx.setDefaultTimeout(20000);
  const page = await ctx.newPage();
  const el = selector => page.locator(selector);
  const open = async pos => {
    await page.goto(base + '#pos=' + pos);
    await page.waitForFunction(n => document.querySelectorAll('#board .taken').length === n, pos.split('.').length - 2);
  };
  const study = async () => {
    await page.click('#study');
    await el('#choices button').first().waitFor();
  };
  const report = async () => {
    await page.click('#reportOpen');
    await el('#runScan:enabled').waitFor();
  };
  const scan = async (ms = '350') => {
    await page.selectOption('#scanLimit', ms);
    await page.uncheck('#verifyTurns');
    await page.click('#runScan');
    await page.waitForFunction(() => document.querySelector('#scanStatus').textContent.includes('深算完成') &&
      document.querySelector('#archiveInfo').textContent.includes('已保存'), null, { timeout: 45000 });
    await el('#exportReport:enabled').waitFor();
  };
  const close = () => page.keyboard.press('Escape');
  try {
    // A one-ply win at the parent does not settle the other legal choices.
    await open('5.0.C2.A4.D4.C5.D5.A1.C4.A2.B5.A3.C1.E2.B1.E5.E4');
    await page.click('#prev');
    await study();
    const solved = async n => {
      await page.waitForFunction(n => document.querySelectorAll('#board .taken').length === n &&
        document.querySelector('#choices button'), n);
      if (!await el('#searchInfo.solved').count()) {
        await page.selectOption('#manualBudget', '10000');
        await page.click('#recheck');
      }
      await el('#searchInfo.solved').waitFor();
    };
    await solved(14);
    await page.click('#next');
    await solved(15);
    await page.click('#prev');
    await solved(14);
    await report();
    await page.click('[data-group=added]');
    assert.equal(await el('#ratedRows .rating[data-before="15"]').count(), 1);
    await page.click('[data-detail="15"]');
    const ledger = el('#evidence15 .proof-inspector');
    assert.match(await ledger.textContent(), /本轮搜索 1.*补证 1.*E4.*蓝方必胜.*6 手.*子局回推/);
    await page.click('#evidence15 [data-proof="12"]');
    assert.match(await ledger.textContent(), /C3.*红方必胜.*1 手.*本轮搜索/);
    await page.click('#evidence15 [data-proof="19"]');
    const sourceShot = name => reportShot(page, name);
    await sourceShot('sources');
    const download = page.waitForEvent('download');
    await page.click('#exportReport');
    assert.match(await readFile(await (await download).path(), 'utf8'), /E4 · 蓝方必胜 · 残局精解 · 6 手 · 子局回推/);
    await page.click('#compareTab');
    assert.match(await el('.valuation').last().textContent(), /首着 · 蓝方必胜/);
    await close();

    await page.click('#lang');
    await report();
    await page.click('[data-group=added]');
    await page.click('[data-detail="15"]');
    assert.match(await ledger.textContent(), /This search 1.*Added 1.*E4.*Blue wins.*6 plies.*From child/);
    await sourceShot('sources-en');
    await close();
    await page.click('#lang');

    // A cached child wins in five plies, but the new root solves in three.
    const shortWin = '5.0.B5.C3.E4.D5.B3.D4.E2.C1.E1.B2.B4.E3.E5.C2.A5';
    await open(shortWin + '.A1');
    await study();
    await solved(16);
    await open(shortWin);
    await page.click('#hint');
    await el('#board .suggestion').waitFor();
    assert.equal(await el('#board .suggestion').evaluate(n => +n.closest('[data-index]').dataset.index), 5);

    // Cap the first visit to the parent so its raw, stable shortlist
    // survives. Let the engine settle all five replies independently.
    const frontier = '7.0.A1.C1.G1.E1.A2.F2.B3.A3.C4.G5.G4.A6.F5.B6.E6.F6.A7.B7.E7.C7.F7';
    await ctx.route('**/src/worker.js', async route => {
      const worker = await readFile(join(root, 'src', 'worker.js'), 'utf8');
      await route.fulfill({ contentType: 'text/javascript', body: worker.replace('const result = search', `
        if (size === 7) {
          if (cells.filter(x => !x).length === 28) options.frontierNodeLimit = 0;
          let t = 0;
          Object.defineProperty(performance, 'now', { configurable: true, value: () => t += .04 });
        }
        const result = search`) });
    });
    await page.reload();
    await open(frontier);
    await study();
    assert.match(await el('#searchInfo').textContent(), /稳定估算/);
    const rejected = ['G2', 'F4', 'D5', 'G3', 'E5'];
    assert.deepEqual((await el('#choices').textContent()).match(/[A-G][1-7]/g), rejected);
    for (const move of rejected) {
      await open(frontier + '.' + move);
      await study();
      assert.match(await el('#assessment').textContent(), /红方必胜/);
    }
    await open(frontier);
    await study();
    assert.match(await el('#searchInfo').textContent(), /原首选已被反驳.*榜外备选.*待核实/);
    assert.doesNotMatch(await el('#searchInfo').textContent(), /稳定估算/);
    const backup = (await el('#choices').textContent()).match(/[A-G][1-7]/g);
    assert.equal(backup.length, 1);
    assert.ok(!rejected.includes(backup[0]));
    await report();
    const final = el('.final-board');
    assert.match(await final.textContent(), /原始搜索G2.*原首选已被反驳.*榜外备选.*待核实/);
    assert.equal(await final.locator('[data-proof]').count(), 5);
    assert.match(await final.locator('.proof-inspector').textContent(), /子局回推.*子局应手 B2/);
    await page.click('#compareTab');
    assert.match(await el('#compareView > .compare-head').textContent(), /原首选已被反驳.*待核实/);
    await close();
    await ctx.unroute('**/src/worker.js');

    // Change only the worker clock. All moves, scores and proofs are generated
    // by the production engine. Make the first pass shallow and the scan exact.
    await ctx.route('**/src/worker.js', async route => {
      const worker = await readFile(join(root, 'src', 'worker.js'), 'utf8');
      await route.fulfill({ contentType: 'text/javascript', body: worker.replace('const result = search', `
        const step = size === 5 ? (options.timeMs === 800 ? .6 : options.played === 6 ? .001 : .2) :
          size === 7 ? (options.level === 'normal' ? .1 : .03) : .1;
        let t = 0;
        Object.defineProperty(performance, 'now', { configurable: true, value: () => t += step });
        const result = search`) });
    });
    await page.reload();
    await open('5.0.C2.B4.A5.D5.D4.C1.E2.A1.B1.D3.E3.C5.B3.B2');
    await page.click('#prev');
    await study();
    await report();
    assert.match(await el('#evidence14').textContent(), /待核实/);
    await scan();
    assert.match(await el('#evidence14').textContent(), /B2.*红方必胜.*8 手/);
    const check = async selector => {
      await page.click(selector);
      await el('#trialBoard1').waitFor();
      assert.match(await el('#compareView > .compare-head').textContent(), /深度 5.*350 ms/);
      assert.equal(await el('.explorer select').first().locator('option').count(), 14);
      assert.match(await el('.valuation').last().textContent(), /首着 · 红方必胜/);
      assert.match(await el('.trial-note span').last().textContent(), /精确求解/);
    };
    await check('#compareTab');
    await page.click('#treeTab');
    assert.match(await el('#trials button').first().textContent(), /A4.*D1/);
    await close();
    await check('#compareOpen');
    await close();

    // Only F3 preserves Blue's win. The actual G2 hands the win to Red.
    await open(frontier + '.G2');
    await page.click('#prev');
    await study();
    await report();
    await scan();
    for (const en of [false, true]) {
      if (en) await report();
      const verified = el('.audit [data-group=confirmed]'), pending = el('.audit [data-group=unsettled]');
      const yes = +(await verified.locator('b').textContent()), left = +(await pending.locator('b').textContent());
      assert.ok(yes >= 1 && left > 0 && yes + left === 22);
      assert.ok(await el('.audit [data-group=disputed]').isDisabled());
      const verifiedCounts = [];
      for (const key of ['directPlayed', 'bothKnown']) {
        const filter = el('.audit [data-group=' + key + ']');
        const count = +(await filter.locator('b').textContent());
        assert.ok(count >= 1 && count <= yes, 'a subset of verified placements');
        verifiedCounts.push(count);
        await filter.click();
        assert.equal(await el('.rating').count(), count);
        assert.equal(await el('[data-detail="22"]').count(), 1);
      }
      await pending.click();
      assert.equal(await el('.rating').count(), left);
      assert.equal(await el('[data-detail="22"]').count(), 0);
      await verified.click();
      assert.equal(await el('.rating').count(), yes);
      assert.match(await el('.rating[data-before="22"]').textContent(), /G2.*F3/);
      await page.click('[data-detail="22"]');
      const verdict = await el('#evidence22').textContent();
      assert.match(verdict, en ? /Before.*Blue wins.*After.*Red wins/ : /落子前.*蓝方必胜.*落子后.*红方必胜/);
      await el('.rating[data-before="22"]').evaluate(n => {
        const list = n.closest('#ratedRows');
        list.scrollTop += n.getBoundingClientRect().top - list.getBoundingClientRect().top;
      });
      await sourceShot(en ? 'verification-en' : 'verification');
      const saved = page.waitForEvent('download');
      await page.click('#exportReport');
      const html = await readFile(await (await saved).path(), 'utf8');
      assert.ok(html.includes((en ? 'Verified ' : '实战已证 ') + yes + '/22'));
      assert.ok(html.includes((en ? 'Direct proof ' : '实战着直接证明 ') + verifiedCounts[0]));
      assert.ok(html.includes((en ? 'Both positions proven ' : '前后均已证 ') + verifiedCounts[1]));
      assert.equal((html.match(/<a href="#move-\d+">#\d+ [A-G][1-7]<\/a>/g) || []).length, left);
      await close();
      await page.click('#lang');
    }

    const prefix = '7.0.G7.A2.F6.B2.G2.B7.A6.C7.A4.C5.E1.C6.D2.C3.B5.G6.B4.B3.C2.D6.D5.C1';
    await open(prefix + '.F5');
    await study();
    assert.match(await el('#assessment').textContent(), /蓝方必胜/);
    await open(prefix);
    await page.click('#hint');
    await el('#board .suggestion').waitFor();
    const hint = await el('#board .suggestion').evaluate(n => +n.closest('[data-index]').dataset.index);
    assert.ok(hint !== 33 && await el('#board [data-index="' + hint + '"]:not(.taken)').count());

    const visit = async moves => {
      await open('9.0.' + moves);
      await page.click('#prev');
      await study();
    };
    await visit('E5.D5.F5.F4.C3');
    await page.selectOption('#manualBudget', '5000');
    await page.click('#recheck');
    await page.waitForFunction(() => document.querySelector('#searchInfo').textContent.includes('5000 ms'));
    await visit('F5.D5.E5.F4.C3');
    assert.match(await el('#searchInfo').textContent(), /复用同局面分析.*5000 ms/);
    await report();
    await scan();
    assert.match(await el('#applyReview').textContent(), /5000 ms.*复用同局面分析/);
    assert.doesNotMatch(await el('#evidence5').textContent(), /手动深算/);
    await page.click('#applyReview');
    await el('#exportReport:enabled').waitFor();
    assert.match(await el('#evidence5').textContent(), /手动深算.*复用同局面分析/);
    await close();

    // Fix only the clock. Both rankings and the two independent lines for
    // the played move are produced by the real engine in fresh workers.
    const fixture = async (position, step, fromStart = false) => {
      await ctx.unroute('**/src/worker.js');
      await ctx.route('**/src/worker.js', async route => {
        const worker = await readFile(join(root, 'src', 'worker.js'), 'utf8');
        await route.fulfill({ contentType: 'text/javascript', body: worker.replace('const result = search', `
          let t = 0;
          Object.defineProperty(performance, 'now', { configurable: true, value: () => t += ${step} });
          const result = search`) });
      });
      await open(position);
      await page.reload();
      await page.click(fromStart ? '#first' : '#prev');
      await study();
      await report();
      if (!fromStart) await scan();
    };
    await fixture('7.0.E2.A2.A3.C2.E3.F3.A5.F4.E5.G4.B6.B7.G6.F7.D7.A1', .5);
    for (const en of [false, true]) {
      if (en) await report();
      const original = await el('#evidence16').textContent();
      assert.match(original, /E1.*350 ms/);
      await page.click('#compareTab');
      assert.equal(await el('#useBatch').getAttribute('aria-pressed'), 'true');
      assert.match(await el('#sourceMessage').textContent(), en ? /Different picks/ : /首选不同/);
      assert.match(await el('#batchPick').textContent(), /E1.*350 ms/);
      assert.match(await el('#livePick').textContent(), /D6.*800 ms/);
      const first = el('.explorer select').first().locator('option').first();
      assert.match(await first.textContent(), /#1\s+E1/);
      await sourceShot(en ? 'search-source-en' : 'search-source');
      await page.click('#useLive');
      assert.match(await first.textContent(), /#1\s+D6/);
      await page.click('#treeTab');
      assert.match(await el('#trials button').first().textContent(), /D6/);
      await page.click('#useBatch');
      assert.match(await el('#trials button').first().textContent(), /E1/);
      await page.click('#compareTab');
      await page.setViewportSize({ width: 320, height: 730 });
      assert.ok(await el('#searchSources').evaluate(n => n.scrollWidth <= n.clientWidth + 1));
      await page.setViewportSize(desktop);
      await page.click('#reportTab');
      await el('#runScan:enabled').waitFor();
      assert.equal(await el('#evidence16').textContent(), original);
      assert.ok(await el('#searchSources').isHidden());
      await close();
      await page.click('#lang');
    }
    // Let the report outrank the board. Closing the dialog calls resume(),
    // which must not replace the board worker's own ranking with the scan.
    await report();
    await scan('2000');
    await page.click('#compareTab');
    await page.click('#useLive');
    await close();
    for (const en of [false, true]) {
      await page.click('#compareOpen');
      assert.equal(await el('#useBatch').getAttribute('aria-pressed'), 'true');
      assert.match(await el('#batchPick').textContent(), /E1.*2000 ms/);
      assert.match(await el('#livePick').textContent(), /D6.*800 ms/);
      await sourceShot(en ? 'priority-en' : 'priority');
      await page.click('#useLive');
      assert.match(await el('.explorer select').first().locator('option').first().textContent(), /#1\s+D6/);
      await close();
      await page.click('#next');
      await page.click('#prev');
      await page.click('#treeOpen');
      await page.click('#useLive');
      assert.match(await el('#trials button').first().textContent(), /D6/);
      await page.click('#reportTab');
      await el('#runScan:enabled').waitFor();
      assert.match(await el('#evidence16').textContent(), /E1.*2000 ms/);
      await close();
      await page.click('#lang');
    }
    await fixture('7.0.B1.A1.D2.A2.F2.A3.G3.B4.A4.D4.A5.F4.B5.D5.G5.E5.C6.F5.D6.F7.G6.C1', .1);
    const line = 'C1 → D3 → C4 → E4 → B3 → G4 → F3 → G2 → F6 → G7 → F1 → G1';
    for (const en of [false, true]) {
      if (en) await report();
      await page.click('[data-detail="22"]');
      await page.click('#evidence22 [data-proof="2"]');
      const detail = await el('#evidence22 .proof-inspector').textContent();
      const virtual = en ? 'Virtual connection example' : '虚连接示例';
      assert.ok(detail.includes(line) && detail.includes(virtual + ' · C1 → B3'));
      await el('.rating[data-before="22"]').evaluate(n => {
        const list = n.closest('#ratedRows');
        list.scrollTop += n.getBoundingClientRect().top - list.getBoundingClientRect().top;
      });
      await sourceShot(en ? 'dual-proof-en' : 'dual-proof');
      const saved = page.waitForEvent('download');
      await page.click('#exportReport');
      const html = await readFile(await (await saved).path(), 'utf8');
      assert.ok(html.includes(line) && html.includes(virtual) && html.includes('C1 → B3'));
      await close();
      await page.click('#lang');
    }
    // Enter at move zero. This isolates scan-only evidence from independent
    // board analysis and keeps the originally played move out of the cache.
    await fixture('7.0.B2.D1.E2.A3.G2.C3.D5.A4.C6.B4.A7.F4.D7.G4.G7.C5.C4', .1, true);
    await scan();
    for (const en of [false, true]) {
      if (en) await report();
      const turn = el('.audit-turns [data-turn="17"]');
      assert.equal(await el('.audit-turns button').count(), 17);
      assert.match(await turn.getAttribute('aria-label'), en ? /C4.*Played move check/ : /C4.*实战着补查/);
      await el('.audit [data-group=unsettled]').click();
      assert.equal(await el('[data-detail="17"]').count(), 0);
      await turn.click();
      await el('#evidence17').waitFor();
      assert.equal(await el('[data-detail="17"]').getAttribute('aria-expanded'), 'true');
      assert.equal(await el('.review-plot input').inputValue(), '17');
      const detail = await el('#evidence17').textContent();
      assert.match(detail, en ? /Played move checkC4.*33 → 32 open cells.*Red wins/ : /实战着补查C4.*33 → 32 空格.*红方必胜/);
      await sourceShot(en ? 'child-check-en' : 'child-check');
      const saved = page.waitForEvent('download');
      await page.click('#exportReport');
      const html = await readFile(await (await saved).path(), 'utf8');
      assert.match(html, en ? /Played move check C4.*33 → 32 open cells.*Red wins/ : /实战着补查 C4.*33 → 32 空格.*红方必胜/);
      await close();
      await page.click('#lang');
    }

    // Independent 36-cell fixture. B5 is Blue's only win, C1 allows Red to win.
    await fixture('7.0.A1.F2.D3.D4.B4.A5.C4.C5.A6.F6.A7.G6.C7.C1', .1, true);
    await scan();
    for (const en of [false, true]) {
      if (en) await report();
      await el('.audit-turns [data-turn="14"]').click();
      await el('#evidence14').waitFor();
      const detail = await el('#evidence14').textContent();
      assert.match(detail, en ? /Played move checkC1.*36 → 35 open cells.*Red wins/ :
        /实战着补查C1.*36 → 35 空格.*红方必胜/);
      assert.match(detail, en ? /Winning to losing.*B5/ : /胜局转败.*B5/);
      await sourceShot(en ? 'review36-en' : 'review36');
      const saved = page.waitForEvent('download');
      await page.click('#exportReport');
      const html = await readFile(await (await saved).path(), 'utf8');
      assert.match(html, en ? /Played move check C1.*36 → 35 open cells.*Red wins/ :
        /实战着补查 C1.*36 → 35 空格.*红方必胜/);
      assert.ok(html.includes('HexAxis v' + require('../package.json').version));
      await close();
      await page.click('#lang');
    }

    // The 35-cell position has a unique Red win. Check that the played
    // B3 is independently reviewed and survives bilingual report export.
    await fixture('7.0.A3.E1.E3.A2.C4.D2.E4.E2.D5.C3.A7.G3.E7.A4.B3', .1, true);
    await scan();
    for (const en of [false, true]) {
      if (en) await report();
      await el('.audit-turns [data-turn="15"]').click();
      await el('#evidence15').waitFor();
      const detail = await el('#evidence15').textContent();
      assert.match(detail, en ? /Played move checkB3.*35 → 34 open cells.*Blue wins/ :
        /实战着补查B3.*35 → 34 空格.*蓝方必胜/);
      assert.match(detail, en ? /Winning to losing.*F2/ : /胜局转败.*F2/);
      await sourceShot(en ? 'review35-en' : 'review35');
      const saved = page.waitForEvent('download');
      await page.click('#exportReport');
      const html = await readFile(await (await saved).path(), 'utf8');
      assert.match(html, en ? /Played move check B3.*35 → 34 open cells.*Blue wins/ :
        /实战着补查 B3.*35 → 34 空格.*蓝方必胜/);
      await close();
      await page.click('#lang');
    }

    // At 34 open cells Blue can win with D6. The actual E3 instead
    // leaves Red a verified virtual connection on the 33-cell child.
    await fixture('7.0.F1.C1.D2.A3.D3.B3.G3.B4.E4.C5.D5.F5.F6.C6.E7.E3', .1, true);
    await scan();
    for (const en of [false, true]) {
      if (en) await report();
      const turn = el('.audit-turns [data-turn="16"]');
      await turn.click();
      await el('#evidence16').waitFor();
      const detail = await el('#evidence16').textContent();
      assert.match(detail, en ? /Played move checkE3.*34 → 33 open cells.*Red wins/ :
        /实战着补查E3.*34 → 33 空格.*红方必胜/);
      assert.match(detail, en ? /Winning to losing.*D6/ : /胜局转败.*D6/);
      await sourceShot(en ? 'review34-en' : 'review34');
      const saved = page.waitForEvent('download');
      await page.click('#exportReport');
      const html = await readFile(await (await saved).path(), 'utf8');
      assert.match(html, en ? /Played move check E3.*34 → 33 open cells.*Red wins/ :
        /实战着补查 E3.*34 → 33 空格.*红方必胜/);
      await close();
      await page.click('#lang');
    }

    await fixture('7.0.C1.A1.A2.E1.B2.G2.E2.B3.F2.E3.A3.F3.D3.A5.A7.C6.C7.D7.B1', .5, true);
    const counts = async () => {
      await el('#exportReport:enabled').waitFor();
      await el('.audit [data-group=confirmed]').waitFor();
      return (await el('.audit [data-group] b').allTextContents()).map(Number);
    };
    const initial = await counts();
    assert.deepEqual(initial, [0, 19, 0, 0, 0]);
    await page.selectOption('#scanLimit', '350');
    await page.check('#verifyTurns');
    await page.click('#runScan');
    await page.waitForFunction(() => document.querySelector('#scanStatus').textContent.includes('深算完成') &&
      document.querySelector('#archiveInfo').textContent.includes('已保存'), null, { timeout: 45000 });
    assert.ok((await counts())[0] >= 3);
    assert.match(await el('#evidence18').textContent(), /胜局转败.*落子前蓝方必胜.*落子后红方必胜/);
    await page.click('#forgetScan');
    for (const reopen of [false, true]) {
      if (reopen) await report();
      await el('#runScan:enabled').waitFor();
      assert.match(await el('#scanStatus').textContent(), /整局快评/);
      assert.deepEqual(await counts(), initial);
      assert.doesNotMatch(await el('#evidence18').textContent(), /胜局转败|已证败着|红方必胜|蓝方必胜/);
      await close();
    }
    // Reuse a single worker to guarantee warm exact children near the end.
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { value: 1 }));
    await fixture('5.0.B2.D1.D2.B3.E3.D3.A4.B4.D4.C4.E4.C5.A5.B1.E1.A1.C1', .5, true);
    await scan();
    for (const restore of [false, true]) {
      if (restore) {
        await page.reload();
        await page.click('#first');
        await study();
        await report();
        await page.waitForFunction(() => document.querySelector('#scanStatus').textContent.includes('深算完成'));
      }
      for (const step of [16, 17]) {
        const label = await el('.audit-turns [data-turn="' + step + '"]').getAttribute('aria-label');
        assert.match(label, /实战已证/);
        assert.doesNotMatch(label, /实战着直接证明/);
      }
      await close();
    }
    console.log('PASS bilingual 33/34/35/36 child proof navigation, export, exact-cache sources and scan evidence removal');
    console.log('PASS report and live rankings, variation tree, dual proofs, bilingual export and narrow screens');
    assert.deepEqual(errors, []);
    console.log('PASS shortest win, played-move audit, child evidence, source filters, scan-to-compare, hints and position reuse');
  } finally { await ctx.close(); }
}

// Compare a sibling's independently saved report before and after the
// stronger branch is cleared. Each navigation passes through the real UI.
async function branchIsolation(browser, base) {
  const ctx = await browser.newContext({ locale: 'zh-CN', reducedMotion: 'reduce', viewport: desktop });
  try {
    await ctx.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { value: 1 }));
    const prefix = '7.0.A1.C1.G1.E1.A2.F2.B3.A3.C4.G5.G4.A6.F5.B6.E6.F6.A7.B7.E7.C7.F7.';
    const worker = await readFile(join(root, 'src', 'worker.js'), 'utf8');
    await ctx.route('**/src/worker.js', route => route.fulfill({ contentType: 'text/javascript',
      body: worker.replace('const result = search', `
        let clock = 0;
        const step = options.timeMs === 350 ? 1.3 : .1;
        Object.defineProperty(performance, 'now', { configurable: true, value: () => clock += step });
        const result = search`) }));
    const counts = async page => {
      await page.waitForSelector('#exportReport:enabled');
      await page.waitForSelector('.audit [data-group=confirmed]');
      return (await page.locator('.audit [data-group] b').allTextContents()).map(Number);
    };
    async function visit(page, move, saved = true) {
      await page.goto(base + '#pos=' + prefix + move);
      await page.waitForFunction(() => document.querySelectorAll('#board .taken').length === 22);
      await page.click('#first');
      await page.click('#study');
      await page.waitForSelector('#choices button');
      await page.click('#reportOpen');
      await page.waitForSelector('#runScan:enabled');
      if (saved) await page.waitForFunction(() => document.querySelector('#scanStatus').textContent.includes('深算完成'));
      return counts(page);
    }
    async function scan(move, budget) {
      const page = await ctx.newPage();
      await visit(page, move, false);
      await page.selectOption('#scanLimit', budget);
      await page.locator('#verifyTurns').setChecked(budget === '800');
      await page.click('#runScan');
      await page.waitForFunction(() => document.querySelector('#scanStatus').textContent.includes('深算完成') &&
        document.querySelector('#archiveInfo').textContent.includes('已保存'), null, { timeout: 45000 });
      const result = await counts(page);
      await page.close();
      return result;
    }
    const sibling = await scan('B1', '350');
    const page = await ctx.newPage();
    await visit(page, 'B1');
    await page.keyboard.press('Escape');
    const expected = await visit(page, 'G2', false);
    await page.close();
    const stronger = await scan('G2', '800');
    assert.ok(stronger[0] > sibling[0] && stronger[0] > expected[0]);
    const shared = await ctx.newPage();
    await visit(shared, 'G2');
    await shared.keyboard.press('Escape');
    const borrowed = await visit(shared, 'B1');
    assert.ok(borrowed[0] > sibling[0]);
    await shared.keyboard.press('Escape');
    await visit(shared, 'G2');
    await shared.click('#forgetScan');
    await shared.waitForFunction(() => document.querySelector('#scanStatus').textContent.includes('整局快评'));
    assert.deepEqual(await counts(shared), expected);
    await shared.keyboard.press('Escape');
    for (const tab of [shared, await ctx.newPage()]) {
      assert.deepEqual(await visit(tab, 'B1'), sibling);
      await tab.keyboard.press('Escape');
      assert.deepEqual(await visit(tab, 'G2', false), expected);
    }
    console.log('PASS branch evidence is removed on clear, revisit and in a new tab', { sibling, expected, borrowed });
  } finally { await ctx.close(); }
}

// The normal UI recovers from a broken report worker on the main thread.
// Require a real worker reply as well so a missing import cannot pass smoke.
async function checkReportWorker(browser, base) {
  const page = await browser.newPage();
  try {
    await page.goto(base);
    const count = await page.evaluate(async () => {
      const worker = new Worker('src/analyst.js');
      let timer;
      try {
        return await new Promise((resolve, reject) => {
          timer = setTimeout(() => reject(Error('Report worker did not answer')), 10000);
          worker.onerror = event => reject(Error(event.message || 'Report worker failed to load'));
          worker.onmessage = ({ data }) => {
            if (data.report) resolve(data.report.rows.length);
          };
          worker.postMessage({ size: 5, moves: [12, 11], analyses: [] });
        });
      } finally {
        clearTimeout(timer);
        worker.terminate();
      }
    });
    assert.equal(count, 2);
    console.log('PASS HTTP report worker produced both rows directly');
  } finally { await page.close(); }
}

async function main() {
  const server = createServer(serve).listen(0, '127.0.0.1');
  let browser;
  try {
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/';
    browser = await chromium.launch({ channel: 'chrome', headless: true, chromiumSandbox: true });
    if (!capture) await checkReportWorker(browser, base);
    if (capture || process.argv.includes('--smoke')) {
      await require('./gallery.cjs')(browser, base, capture);
      if (!capture) {
        await require('./language.cjs')(browser, base);
        await require('./v29-browser.cjs')(browser, base);
        return;
      }
    }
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
    await click('#compareOpen');
    await el('#trialBoard1 .taken').first().waitFor();
    assert.equal(await el('.explorer').count(), 2);
    await shot('compare');
    const rightBoard = await el('#trialBoard1 .taken').count();
    await el('.explorer select').first().selectOption({ label: '自由推演' });
    await click('#trialBoard0 [data-index="0"]');
    await click('#trialBoard0 [data-index="1"]');
    assert.equal(await el('#trialBoard0 .taken').count(), 13);
    assert.equal(await el('#trialBoard1 .taken').count(), rightBoard);
    await el('.explorer [data-dir="-1"]').first().click();
    assert.equal(await el('#trialBoard0 .taken').count(), 12);
    await page.keyboard.press('Escape');
    await stones(11);
    await click('#reportOpen');
    await el('#ratedRows .rating').first().waitFor();
    assert.equal(await el('#ratedRows .rating').count(), 28);
    await click('[data-filter=keyMoves]');
    assert.match(await el('.rating[data-before="24"]').textContent(), /I3.*E5/);
    await click('[data-star="24"]');
    await click('[data-filter=stars]');
    assert.equal(await el('[data-after="24"]').count(), 1);
    await click('[data-filter=allMoves]');
    await click('[data-star="24"]');
    await page.keyboard.press('Escape');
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
    await click('#reportOpen');
    await el('.summary-card').first().waitFor();
    const deskFits = () => el('#deskDialog').evaluate(d => d.scrollWidth <= d.clientWidth + 1);
    assert.ok(await deskFits(), 'report fits narrow English layout');
    await click('#treeTab');
    assert.ok(await deskFits(), 'tree fits narrow English layout');
    await click('#compareTab');
    await el('#trialBoard0').waitFor();
    assert.ok(await deskFits(), 'comparison fits narrow English layout');
    await page.keyboard.press('Escape');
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

    await fit(1440, 900);
    await click('[data-step="16"]');
    await click('#study');
    await el('#choices button').first().waitFor();
    await click('#recheck');
    await page.waitForFunction(() => document.getElementById('recheck').textContent === '已深算');
    await click('#treeOpen');
    assert.equal(await el('#lines button').count(), 2);
    assert.equal(await el('[data-ply="17"]').count(), 2);
    const memo = '先看中腹的 E5。若改走边路，蓝方能否抢先切断红方的连接？';
    await el('#annotation').fill(memo);
    await click('#pin');
    await click('[data-trial="0"]');
    await stones(17);
    await click('#treeOpen');
    await el('#annotation').fill('保留输入');
    await el('[data-trial="0"]').waitFor();
    assert.equal(await el('#annotation').inputValue(), '保留输入');
    await el('#annotation').fill('');
    assert.equal(await el('#lines button').count(), 3);
    await click('[data-ply="16"]');
    await stones(16);
    await click('#treeOpen');
    assert.equal(await el('#annotation').inputValue(), memo);
    assert.equal(await el('#pin').getAttribute('aria-pressed'), 'true');
    await click('[data-ply="28"]');
    await stones(28);
    await click('#treeOpen');
    await click('[data-ply="11"]');
    await stones(11);
    await el('#choices [data-rank="1"]').waitFor();
    await click('#treeOpen');
    await el('#annotation').fill('蓝方要兼顾两翼。比较 E5 和 B9，看红方下一手如何应对。');
    await shot('tree');
    await click('#reportTab');
    await el('.summary-card').first().waitFor();
    const readExport = async () => {
      const event = page.waitForEvent('download');
      await click('#exportReport');
      const file = await event;
      assert.match(file.suggestedFilename(), /HexAxis-review-9x9-28\.html/);
      return readFile(await file.path(), 'utf8');
    };
    assert.ok(!(await readExport()).includes(memo));
    await el('#includeNotes').check();
    assert.ok((await readExport()).includes(memo));
    await click('[data-filter=stars]');
    await click('[data-after="16"]');
    await stones(16);
    await click('#reportOpen');
    assert.ok(!(await el('#includeNotes').isChecked()));
    await click('[data-filter=keyMoves]');
    await click('[data-before="24"].rating');
    await stones(23);
    await click('#back');
    await page.reload();
    console.log('PASS report, filters, notes, saved variations, trial move and deep scan');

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
    await click('#study');
    await click('#reportOpen');
    await el('.summary-card').first().waitFor();
    assert.equal(await el('.rating').count(), 26);
    assert.match(await el('.overview').textContent(), /没有用时记录/);
    await page.keyboard.press('Escape');
    await click('#prev');
    await el('#choices button').first().waitFor();
    assert.match(await el('#searchInfo').textContent(), /800 ms/);
    await click('#recheck');
    await page.waitForFunction(() => document.getElementById('searchInfo').textContent.includes('2000 ms'));
    assert.equal(await el('#recheck').textContent(), '已深算');
    await page.goto(base + '?puzzle=1&analysis=23&report=1');
    await el('.rating[data-before="24"]').waitFor();
    await click('#treeTab');
    await page.evaluate(() => { location.hash = 'pos=5.0.A1.B2'; });
    await stones(2);
    assert.ok(await el('#deskDialog').isHidden());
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
    await el('#trend .marker[data-move="12"]').click();
    assert.equal(await el('#trend').getAttribute('aria-valuenow'), '11');
    assert.match(await el('#comparison').textContent(), /B6.*胜局转败/);
    await el('#trend .marker[data-move="24"]').click();
    assert.equal(await el('#trend').getAttribute('aria-valuenow'), '23');
    assert.match(await el('#comparison').textContent(), /I3/);
    await click('#files');
    const absent = el('#library button').last();
    await absent.evaluate(button => { button.dataset.game = 'evicted'; });
    await absent.click();
    assert.ok(await el('#analysis').isVisible());
    assert.equal(await el('#trend').getAttribute('aria-valuenow'), '23');
    // At nine empty cells the only winning move is C2. A non-winning
    // alternative must agree across the report, chart and candidate panel.
    await page.goto(base + '#pos=5.0.D3.C3.E4.A2.E2.C5.A5.A4.A1.D4.D2.B2.B4.D1.B5.E5.E1');
    await stones(17);
    await click('#study');
    await el('#searchInfo.solved').waitFor();
    assert.match(await el('#assessment').textContent(), /蓝方必胜/);
    await click('#reportOpen');
    const reversal = el('.rating[data-before="17"]');
    await reversal.waitFor();
    assert.match(await reversal.textContent(), /E1.*C2.*败着/);
    await reversal.click();
    await el('#choices button').first().waitFor();
    assert.match(await el('#assessment').textContent(), /红方必胜/);
    assert.match(await el('#prediction').textContent(), /C2/);
    await page.goto(base + '#pos=5.0.A3.C3.C1.A2.E1.E2.A1.B3.E3.D1.E5.D5.B4.A5.C5.C4.D2');
    await stones(17);
    await click('#study');
    await el('#searchInfo.solved').waitFor();
    assert.match(await el('#searchInfo').textContent(), /蓝方获胜/);
    assert.match(await el('#prediction').textContent(), /D3/);
    await click('[data-rank="3"]');
    assert.match(await el('#searchInfo').textContent(), /红方获胜/);
    assert.match(await el('#assessment').textContent(), /蓝方必胜/);
    await click('#back');
    await click(spot(15));
    await click('#study');
    await el('#searchInfo.solved').waitFor();
    assert.match(await el('#assessment').textContent(), /红方必胜/);
    await el('#trend [data-move="18"]').click();
    assert.match(await el('#comparison').textContent(), /A4.*胜局转败/);
    await click('#reportOpen');
    await el('.rating[data-before="18"]').waitFor();
    assert.match(await el('.rating[data-before="18"]').textContent(), /A4.*D3.*败着/);
    await page.keyboard.press('Escape');
    // At 19 open cells the sole winning choice is B3. The proof should
    // already be available in the normal position analysis.
    await page.goto(base + '#pos=5.0.E5.C1.C3.D4.E4.E3');
    await stones(6);
    await click('#study');
    await el('#choices button').first().waitFor();
    assert.match(await el('#prediction').textContent(), /B3/);
    assert.match(await el('#searchInfo').textContent(), /B3.*红方必胜/);
    await click('[data-layer=pv]');
    await shot('middle');
    await click('[data-layer=heat]');
    await click('#prev');
    await el('#choices button').first().waitFor();
    assert.match(await el('#prediction').textContent(), /D2|B5/);
    assert.match(await el('#searchInfo').textContent(), /蓝方必胜/);
    await click('[data-layer=pv]');
    await shot('frontier');
    await click('[data-layer=heat]');

    // At a fork the previous continuation establishes a winning position
    // for Red. Only the new branch can supply the actual reply to D1.
    const fork = base + '#pos=5.0.A2.B2.E5.E3.E4.B4.D2.A3.C2.A4.B1.D5.A1.C1.';
    for (const move of ['D3', 'D1']) {
      await page.goto(fork + move);
      await el(spot(move === 'D3' ? 13 : 3) + '.taken').waitFor();
      await click('#study');
      await el('#choices button').first().waitFor();
      if (move === 'D1') assert.equal(await el('#trend [data-move="15"]').count(), 1);
      await click('#reportOpen');
      await el('#runScan:enabled').waitFor();
      if (move === 'D1') {
        assert.match(await el('.rating[data-before="15"]').textContent(), /D1.*D3.*败着/);
        assert.match(await el('#evidence15').textContent(), /98 → -98/);
      }
      await page.keyboard.press('Escape');
    }

    // Synthetic 7×7 fork. A known winning prefix survives a switch to
    // the refuted C6 line, a manual search and a quick-report rebuild.
    const frontier = base + '#pos=7.0.D7.D6.E7.F5.E5.E3.G2.G1.D5.E6.B5.B4.A4.B2.F3.G5.A6.G3.A3.A1.F6.E1.D2.F7.B1.C2.';
    for (const move of ['C4', 'C6']) {
      await page.goto(frontier + move);
      await el(spot(move === 'C4' ? 23 : 37) + '.taken').waitFor();
      await click('#study');
      await el('#choices button').first().waitFor();
      await click('#reportOpen');
      await el('#runScan:enabled').waitFor();
      if (move === 'C6') {
        assert.match(await el('.rating[data-before="27"]').textContent(), /C6.*C4.*败着/);
        assert.match(await el('#evidence27').textContent(), /落子前红方必胜.*落子后蓝方必胜/);
      }
      await page.keyboard.press('Escape');
    }
    await click('#prev');
    await el('#choices button').first().waitFor();
    assert.match(await el('#searchInfo').textContent(), /(?:A2|C4|A5).*红方必胜/);
    assert.match(await el('#comparison').textContent(), /C6.*胜局转败/);
    for (const budget of ['2000', '5000', '10000']) {
      await el('#manualBudget').selectOption(budget);
      await click('#recheck');
      await page.waitForFunction(ms => document.getElementById('searchInfo').textContent.includes(ms + ' ms'), budget);
      assert.match(await el('#searchInfo').textContent(), /(?:A2|C4|A5).*红方必胜/);
      assert.equal(await el('#recheck').isDisabled(), true);
    }
    await click('[data-layer=pv]');
    await shot('decision');
    await click('[data-layer=heat]');
    await el('#manualBudget').selectOption('2000');
    await click('#reportOpen');
    await el('#runScan:enabled').waitFor();
    await click('[data-detail="27"]');
    const fact = el('#evidence27 .proof-ledger');
    assert.match(await fact.textContent(), /原始搜索.*节点.*落子前红方必胜.*落子后蓝方必胜/);
    assert.match(await fact.textContent(), /C6/);
    await fact.evaluate(n => n.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await el('#deskDialog').evaluate(d => { d.scrollTop = 0; });
    await shot('ledger');
    const ledgerFile = page.waitForEvent('download');
    await click('#exportReport');
    const ledgerHTML = await readFile(await (await ledgerFile).path(), 'utf8');
    assert.match(ledgerHTML, /原始搜索.*节点.*落子前.*红方必胜.*落子后.*蓝方必胜/);
    assert.match(ledgerHTML, /C6 · 蓝方必胜/);
    assert.ok(!ledgerHTML.includes('<script'));
    await page.keyboard.press('Escape');
    console.log('PASS 23-cell fork, verified decision, 2/5/10 second budgets and evidence ledger export');

    // The full solution at move 13 covers every reply. A branch may
    // inherit those certificates, but never the first branch's played move.
    const allChoices = base + '#pos=5.0.C2.B4.A5.D5.D4.C1.E2.A1.B1.D3.E3.C5.B3';
    await page.goto(allChoices);
    await stones(13);
    await click('#study');
    await el('#choices button').first().waitFor();
    if (!await el('#searchInfo.solved').count()) {
      // A loaded machine may only have time for a virtual proof at 800 ms.
      await el('#manualBudget').selectOption('10000');
      await click('#recheck');
      await el('#searchInfo.solved').waitFor();
    }
    assert.match(await el('#searchInfo').textContent(), /残局已解.*A4/);
    await page.goto(allChoices + '.B2');
    await stones(14);
    await click('#prev');
    await click('#study');
    await el('#choices button').first().waitFor();
    await click('#compareOpen');
    await el('#trialBoard1').waitFor();
    assert.match(await el('.valuation').last().textContent(), /红方必胜/);
    assert.match(await el('.trial-note span').last().textContent(), /精确求解/);
    assert.match(await el('#compareView > .compare-head').textContent(), /800 ms/);
    const chooser = el('.explorer select').first();
    // Five ranked moves at most, plus every other certified line, actual and free play.
    assert.equal(await chooser.locator('option').count(), 14);
    await chooser.selectOption({ index: 10 });
    assert.match(await el('.trial-note span').first().textContent(), /精确求解/);
    await fit(1440, 1040);
    await click('#reportTab');
    await el('#runScan:enabled').waitFor();
    assert.match(await el('.rating[data-before="14"]').textContent(), /B2.*A4.*败着/);
    await click('[data-detail="14"]');
    const proofPanel = '#evidence14 .proof-ledger';
    assert.equal(await el(proofPanel + ' [data-proof]').count(), 12);
    const explanation = el(proofPanel + ' .proof-inspector');
    assert.match(await explanation.textContent(), /B2.*红方必胜.*精确求解.*8 手/);
    await click(proofPanel + ' [data-proof="15"]');
    assert.match(await explanation.textContent(), /A4.*蓝方必胜.*精确求解.*5 手/);
    await click(proofPanel + ' [data-proof="6"]');
    await el('.rating[data-before="14"]').evaluate(n => {
      const list = n.closest('#ratedRows');
      list.scrollTop += n.getBoundingClientRect().top - list.getBoundingClientRect().top;
      n.closest('dialog').scrollTop = 0;
    });
    await shot('certificates');
    const proofDownload = page.waitForEvent('download');
    await click('#exportReport');
    const exactHTML = await readFile(await (await proofDownload).path(), 'utf8');
    assert.match(exactHTML, /B2 · 红方必胜 · 残局精解 · 8 手/);
    assert.match(exactHTML, /A4 · 蓝方必胜 · 残局精解 · 5 手/);
    await page.keyboard.press('Escape');
    await click('#lang');
    await click('#reportOpen');
    await el('#runScan:enabled').waitFor();
    await click('[data-detail="14"]');
    await click(proofPanel + ' [data-proof="15"]');
    assert.match(await explanation.textContent(), /A4.*Blue wins.*Exact solution.*5 plies/);
    await el('.rating[data-before="14"]').evaluate(n => {
      const list = n.closest('#ratedRows');
      list.scrollTop += n.getBoundingClientRect().top - list.getBoundingClientRect().top;
      n.closest('dialog').scrollTop = 0;
    });
    await shot('certificates-en');
    const englishDownload = page.waitForEvent('download');
    await click('#exportReport');
    const englishHTML = await readFile(await (await englishDownload).path(), 'utf8');
    assert.match(englishHTML, /B2 · Red wins with best play · Exact solution · 8 plies/);
    assert.match(englishHTML, /A4 · Blue wins with best play · Exact solution · 5 plies/);
    await fit(360, 788);
    assert.ok(await deskFits(), 'all twelve proof choices fit a narrow English report');
    await fit(1440, 900);
    await page.keyboard.press('Escape');
    await click('#lang');
    console.log('PASS certified choices, fork isolation, interactive outcomes and bilingual export');

    // Compare the on-screen count with the full, script-free download,
    // including the separate nonterminal tail. Then promote a manual pass.
    await page.goto(base + '#pos=9.0.E5.D5.F5');
    await stones(3);
    await click('#prev');
    await click('#study');
    await el('#choices button').first().waitFor();
    await el('#manualBudget').selectOption('2000');
    await click('#reportOpen');
    await el('#runScan:enabled').waitFor();
    await el('#scanLimit').selectOption('350');
    await el('#verifyTurns').check();
    await click('#runScan');
    await el('#exportReport:enabled').waitFor({ timeout: 30000 });
    await page.waitForFunction(() => document.getElementById('archiveInfo').textContent.includes('已保存'));
    await el('.final-board').waitFor();
    assert.equal(await el('.rating').count(), 3);
    const count = +(await el('#archiveInfo').textContent()).match(/追加复查 (\d+)/)?.[1] || 0;
    assert.equal(await el('.check-note').count(), count);
    const save = page.waitForEvent('download');
    await click('#exportReport');
    const file = await readFile(await (await save).path(), 'utf8');
    assert.ok(file.includes('最终局面 · #3'));
    assert.equal((file.match(/追加复查/g) || []).length, count);
    await el('.coverage-filters [data-group]').first().click();
    assert.equal(await el('.rating').count(), +(await el('.coverage-filters [aria-pressed=true] b').textContent()));
    await click('[data-filter=allMoves]');
    await page.keyboard.press('Escape');
    await click('#recheck');
    // Keep the report open while the board worker completes. No reopen
    // or other interaction should be required to expose the new result.
    await click('#reportOpen');
    await el('#applyReview').waitFor();
    assert.match(await el('#applyReview').textContent(), /#3.*2000 ms/);
    await click('#applyReview');
    await el('#evidence3 .revision-note').waitFor({ state: 'attached' });
    await page.waitForFunction(() => document.getElementById('archiveInfo').textContent.includes('已保存'));
    const manual = await el('#evidence3').textContent();
    assert.match(manual, /手动深算.*2000 ms/);
    await click('[data-detail="3"]');
    await el('.final-board details').evaluate(details => { details.open = true; });
    await el('.final-board').evaluate(board => board.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await shot('audit');
    await fit(360, 788);
    assert.ok(await deskFits(), 'deep review history and final board fit a phone');
    await fit(1440, 900);
    await page.reload();
    await stones(3);
    await click('#study');
    await click('#reportOpen');
    await el('#exportReport:enabled').waitFor();
    assert.equal(await el('#evidence3').textContent(), manual);
    await page.keyboard.press('Escape');
    console.log('PASS 20-cell win, fork consistency, evidence filters, tail export and manual analysis persistence');
    // The local exact result already distinguishes a slow win, before a batch.
    await page.goto(base + '#pos=5.0.A1.A4.C4.A2.B2.E4.E3.C3.D3.E2.C2.D4.B1.C1.B3');
    await stones(15);
    await click('#prev');
    await click('#study');
    await el('#searchInfo.solved').waitFor();
    await click('#reportOpen');
    await el('#runScan:enabled').waitFor();
    assert.match(await el('.rating[data-before="15"]').textContent(), /B3.*D2.*优秀/);
    assert.match(await el('#evidence15').textContent(), /最优手数 3.*实战手数 5.*延迟获胜 2 手/);
    await page.keyboard.press('Escape');
    // A branchless proof must not suppress a later analysis of F4.
    const shared = base + '#pos=7.0.E1.B1.C2.A3.E2.A4.F2.D4.B3.B5.D6.B6.E7.B7';
    await page.goto(shared);
    await stones(14);
    await click('#study');
    await el('#choices button').first().waitFor();
    assert.match(await el('#prediction').textContent(), /E4/);
    // Verified virtual connections show the paired replies and the forced defense.
    await page.goto(base + '#pos=7.0.E1.B1.C2.A3.E2.A4.F2.D4.B3.B5.D6.B6.E7.B7.F4');
    await stones(15);
    await click('#prev');
    await click('#study');
    await el('#choices button').first().waitFor();
    await click('[data-layer=links]');
    await el('.proof-map .carrier').first().waitFor();
    assert.ok(await el('.proof-map .mate-pair').first().evaluate(path => path.getTotalLength() > 0 &&
      getComputedStyle(path).stroke !== 'none'));
    assert.equal(await el('.proof-map .mate-pair').count(), 3);
    assert.ok(await el('.proof-map .must-play').count() > 0);
    assert.match(await el('#layerNote').textContent(), /E4/);
    await shot('proof');
    await click('[data-rank="1"]');
    assert.equal(await el('.proof-map .mate-pair').count(), 0);
    await click('[data-rank="0"]');
    await click('#compareOpen');
    await el('#trialBoard1').waitFor();
    assert.match(await el('.valuation').last().textContent(), /蓝方必胜/);
    await page.keyboard.press('Escape');
    await click('#reportOpen');
    await el('#runScan:enabled').waitFor();
    assert.match(await el('.rating[data-before="15"]').textContent(), /F4.*E4.*败着/);
    assert.match(await el('#evidence15').textContent(), /F4 → F3/);
    const stale = await ctx.newPage();
    await stale.goto(shared + '.F4');
    await stale.click('#study');
    await stale.click('#reportOpen');
    await stale.waitForSelector('#runScan:enabled');
    await page.bringToFront();
    await el('#scanLimit').selectOption('350');
    await click('#runScan');
    await page.waitForFunction(() => document.getElementById('scanProgress').value > 0);
    await click('#runScan');
    await page.waitForFunction(() => document.getElementById('archiveInfo').textContent.includes('已保存'));
    const partial = await el('#scanProgress').getAttribute('value');
    await page.reload();
    await stones(15);
    await click('#prev');
    await click('#study');
    await click('#reportOpen');
    await el('#runScan:enabled').waitFor();
    assert.match(await el('#scanStatus').textContent(), /已暂停/);
    assert.equal(await el('#scanProgress').getAttribute('value'), partial);
    await click('#runScan');
    await el('#exportReport:enabled').waitFor({ timeout: 35000 });
    assert.match(await el('#scanStatus').textContent(), /15\/15/);
    assert.match(await el('.rating[data-before="15"]').textContent(), /F4.*E4.*败着/);
    assert.match(await el('#evidence15').textContent(), /F4 → F3/);
    const curveValues = selector => el(selector + ' title').allTextContents().then(xs => xs.slice(-2));
    assert.deepEqual(await curveValues('.staticCurve'), ['#14 · B7 · 23', '#15 · F4 · 55']);
    assert.deepEqual(await curveValues('.proofMarks'), ['#14 · 已证 98', '#15 · 已证 -98']);
    const slider = el('.review-plot input');
    await slider.press('End');
    assert.match(await el('.readout').textContent(), /#15 F4.*快评 55.*已证 -98/);
    await click('.readout button');
    await el('#evidence15').waitFor();
    assert.match(await el('.summary-card.s1 .summary-name').textContent(), /已评级 \d+ \/ 8/);
    await el('.review-plot').evaluate(plot => plot.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await shot('evidence');
    await page.waitForFunction(() => document.getElementById('archiveInfo').textContent.includes('已保存'));
    await page.keyboard.press('Escape');
    await click('#recheck');
    await page.waitForFunction(() => document.getElementById('searchInfo').textContent.includes('2000 ms'));
    await click('#reportOpen');
    await el('#runScan:enabled').waitFor();
    // An identical virtual certificate does not auto-apply a manual budget.
    await el('#applyReview').waitFor();
    assert.doesNotMatch(await el('#evidence15').textContent(), /手动深算.*2000 ms/);
    await click('#applyReview');
    await page.waitForFunction(() => document.getElementById('evidence15')?.textContent.includes('手动深算'));
    assert.match(await el('#evidence15').textContent(), /手动深算.*2000 ms/);
    await page.waitForFunction(() => document.getElementById('archiveInfo').textContent.includes('已保存'));
    // A stale tab cannot replace another tab's completed batch on cancel.
    await stale.bringToFront();
    await stale.click('#runScan');
    await stale.click('#resetScan');
    await stale.waitForFunction(() => document.getElementById('archiveInfo').textContent.includes('其他标签页'));
    await stale.close();
    await page.bringToFront();
    console.log('PASS exact distance, branch proofs, refutations, independent curves and concurrent tabs');
    await page.reload();
    await stones(15);
    await click('#study');
    await click('#reportOpen');
    await el('#runScan:enabled').waitFor();
    await el('#choices button').first().waitFor({ state: 'attached' });
    await el('#evidence15').waitFor({ state: 'attached' });
    assert.match(await el('#scanStatus').textContent(), /深算完成.*15\/15/);
    assert.match(await el('#archiveInfo').textContent(), /已核验末局/);
    const previous = await el('#evidence15').textContent();
    assert.match(previous, /2000 ms/);
    await el('#scanLimit').selectOption('2000');
    await click('#runScan');
    await click('#resetScan');
    assert.match(await el('#scanStatus').textContent(), /深算完成/);
    assert.equal(await el('#evidence15').textContent(), previous);
    await click('#forgetScan');
    await el('#runScan:enabled').waitFor();
    assert.match(await el('#scanStatus').textContent(), /整局快评/);
    await page.keyboard.press('Escape');
    await page.goto(base + '#pos=5.1.C3.s.B3.D3.C2');
    await stones(4);
    await click('#first');
    await click('#study');
    await click('#compareOpen');
    await el('#trialBoard0').waitFor();
    assert.ok((await el('.compare-steps b').allTextContents()).includes('5 / 5'));
    await page.keyboard.press('Escape');
    await click('#next');
    await click('#compareOpen');
    await el('#trialBoard0').waitFor();
    assert.match(await el('.explorer select').first().textContent(), /交换颜色/);
    await page.keyboard.press('Escape');
    await click('#back');
    await click('#next');
    await click('#next');
    await click('#branch');
    await click('#confirmBranch');
    await click(spot(17));
    await click('#undo');
    await click('#undo');
    await click(spot(10));
    await click('#parent');
    await stones(1);
    await click('#last');
    await stones(4);
    console.log('PASS proof pairs, stored resume, rollback, swap and branch ancestry');
    await page.goto(base + '#pos=5.0.D5.A3.C1.E3.A2.D2.B5.A1.D1.B2.E4.D4.C3.A4.B1');
    await stones(15);
    await click('#prev');
    await click('#study');
    await click('#reportOpen');
    await el('#scanLimit').selectOption('350');
    await click('#runScan');
    await el('#exportReport:enabled').waitFor({ timeout: 35000 });
    assert.match(await el('.rating[data-before="15"]').textContent(), /B1.*C2.*败着/);
    assert.match(await el('#archiveInfo').textContent(), /已核验末局/);
    await page.keyboard.press('Escape');
    // A constructed edge race with a missed win, using the test clock.
    // Keep this separate from imports, which legitimately have no time data.
    await click('#back');
    await page.clock.install();
    await click('#new');
    await el('input[name=mode][value=local]').check();
    await el('input[name=size][value="9"]').check();
    await click('#settings [type=submit]');
    await stones(0);
    const example = 'E5 D5 D6 E4 F4 F3 G3 G2 H2 H1 I1 C6 C7 B7 B8 A9 A1 A8 B9';
    const { parseCoord } = require('../src/rules.js');
    for (const [i, move] of example.split(' ').entries()) {
      await page.clock.fastForward(1450 + ((i + 4) ** 2 * 437) % 11500);
      await click(spot(parseCoord(move, 9)));
    }
    await stones(19);
    await click('#study');
    await click('#reportOpen');
    await el('.time-bars').waitFor();
    assert.equal(await el('.time-bars button').count(), 19);
    assert.match(await el('.callout').textContent(), /#17.*A1.*B9/);
    await click('[data-star="17"]');
    await el('#ratedRows').evaluate(list => { list.scrollTop = 0; });
    await shot('report');
    await el('#scanLimit').selectOption('350');
    await click('#runScan');
    await page.waitForFunction(() => document.getElementById('scanProgress').value > 0);
    await click('#runScan');
    assert.match(await el('#scanStatus').textContent(), /已暂停/);
    const progress = await el('#scanProgress').getAttribute('value');
    await page.keyboard.press('Escape');
    await click('#reportOpen');
    assert.equal(await el('#scanProgress').getAttribute('value'), progress);
    await click('#runScan');
    await page.waitForFunction(() => document.getElementById('scanStatus').textContent.includes('深算完成'),
      undefined, { timeout: 35000 });
    await el('#exportReport:enabled').waitFor();
    assert.match(await el('#scanStatus').textContent(), /19\/19/);
    await click('[data-detail="3"]');
    await el('#evidence3').waitFor();
    await el('.searchCurve path').waitFor({ state: 'attached' });
    assert.ok(await el('.check-note').count() > 0);
    assert.equal(await el('.review-plot input').inputValue(), '3');
    await click('[data-curve=staticCurve]');
    assert.equal(await el('.review-plot').getAttribute('data-visible'), 'staticCurve');
    await click('[data-curve=bothCurves]');
    await shot('deep');
    await click('.time-bars [data-before="17"]');
    await stones(16);
    await click('#compareOpen');
    await el('#trialBoard0').waitFor();
    await el('.explorer select').first().selectOption({ label: '自由推演' });
    await click('#trialBoard0 [data-index="0"]');
    await click('#trialBoard0 [data-index="1"]');
    await el('.save-line').first().click();
    await stones(18);
    await click('#back');
    await click('#parent');
    await stones(16);
    await click('#last');
    await stones(19);
    console.log('PASS full review, pause, offline budget, private HTML and editable comparison boards');
    const mobile = await ctx.newPage();
    try { await require('./viewport.cjs')(mobile, base); }
    finally { await mobile.close(); }
    assert.deepEqual(errors, []);
    await evidenceChecks(browser, base);
    await branchIsolation(browser, base);
    await require('./v28-browser.cjs')(browser, base, reportShot);
    await require('./v29-browser.cjs')(browser, base);
    console.log('PASS storage errors, AI recovery, isolated demo and offline fallback');
  } finally {
    server.close();
    await browser?.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
