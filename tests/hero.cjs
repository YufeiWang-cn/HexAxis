'use strict';
const assert = require('node:assert/strict');
const { join } = require('node:path');

// Render the actual focus view at 2×, with the same winning move in both languages.
module.exports = async function heroes(browser, local) {
  for (const lang of ['zh-CN', 'en']) {
    const en = lang === 'en';
    const page = await browser.newPage({
      locale: lang, reducedMotion: 'reduce', deviceScaleFactor: 2, viewport: { width: 640, height: 554 }
    });
    try {
      await page.goto(local + '?puzzle=1&lang=' + lang);
      await page.waitForFunction(() => document.querySelectorAll('#board .taken').length === 26);
      await page.click('#theme');
      await page.click('#board [data-index="40"]');
      await page.waitForSelector('#board .chain polyline');
      await page.click('#focus');
      await page.mouse.move(0, 0);
      assert.equal(await page.locator('#board .taken').count(), 27);
      assert.equal(await page.locator('#status').innerText(), en ? 'Red wins' : '红方获胜');
      const board = await page.screenshot({ animations: 'disabled' });

      await page.setViewportSize({ width: 1040, height: 526 });
      await page.setContent(`<!doctype html><html lang="${lang}"><style>
        html { background:#0b1522 }
        body { margin:0; min-height:100vh; background:linear-gradient(112deg,#0b1522,#112b40); color:#fff;
          font:16px "Segoe UI","Microsoft YaHei",sans-serif }
        main { position:absolute; inset:28px; border:1px solid #2b4a65; border-radius:25px }
        section { position:absolute; left:37px; top:36px; width:440px }
        header, nav, footer { display:flex; align-items:center }
        header { gap:11px; color:#74dcd3; font-weight:700; font-size:14px; letter-spacing:1px }
        header img { width:32px; margin-left:-3px }
        h1 { margin:15px 0; font-size:55px; line-height:1.2; letter-spacing:-2px; font-weight:750 }
        h1 span { font-size:44px; margin-left:6px; letter-spacing:2px }
        h2 { font-size:26px; line-height:1.4; font-weight:600; margin:0; color:#e7f2ff }
        p { color:#cfdfef; margin:18px 0 0; font-size:16.5px; font-weight:500; line-height:1.6 }
        nav { gap:10px; margin-top:31px }
        b { padding:9px 15px; border-radius:9px; font-size:16px; font-weight:600; background:#243f69; color:#c2dcff }
        b:first-child { background:#4d2b37; color:#ffb5ad }
        b:last-child { background:#134644; color:#99e5d7 }
        footer { gap:9px; margin-top:40px; font-size:15px; font-weight:500; color:#bdd5ec }
        footer i { width:22px; height:3px; background:#ff594e; box-shadow:25px 0 #5088ff; margin-right:25px }
        figure { margin:0; position:absolute; right:14px; top:12px; width:468px; height:442px;
          border-radius:22px; border:1px solid #364d63; overflow:hidden; background:#101f30 }
        figure img { width:100%; display:block }
        figcaption { text-align:center; line-height:36px; color:#cee3f7; font-size:14px; font-weight:600 }
        section > * { white-space:nowrap; width:fit-content }
      </style><main>
        <section>
          <header><img src="assets/mark.svg">${en ? 'HEX　/　BROWSER GAME' : '海克斯棋　/　浏览器游戏'}</header>
          <h1>HexAxis${en ? '' : ' <span>纵横</span>'}</h1>
          <h2>${en ? 'Review any move. Try a new line.' : '复盘每一步，试走另一条路。'}</h2>
          <p>${en ? 'Red connects top to bottom. Blue connects left to right.' : '红方连接上下两边，蓝方连接左右两边。'}</p>
          <nav>${(en ? ['Play vs AI', 'Two players', 'Deep review'] : ['人机对弈', '双人同屏', '深度复盘']).map(t => '<b>' + t + '</b>').join('')}</nav>
          <p>${en ? '5 board sizes　·　3 AI levels　·　Offline play' : '5 种棋盘尺寸　·　3 档 AI 难度　·　离线可玩'}</p>
          <footer><i></i>${en ? 'English and Chinese　/　No sign-up' : '中英文切换　/　无需注册'}</footer>
        </section>
        <figure><img src="data:image/png;base64,${board.toString('base64')}">
          <figcaption>${en ? '9 × 9　·　Move 27　·　E5 wins for Red' : '9 × 9　·　第 27 手　·　红方落在 E5 获胜'}</figcaption>
        </figure>
      </main></html>`);
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await page.evaluate(() => document.body.offsetHeight === innerHeight &&
        [...document.images].every(img => img.naturalWidth) &&
        [...document.querySelectorAll('section > *')].every(el => el.offsetWidth <= el.parentElement.offsetWidth)));
      await page.screenshot({ path: join(__dirname, '..', 'docs', en ? 'hero-en.png' : 'hero.png') });
    } finally { await page.close(); }
  }
};
