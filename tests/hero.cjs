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
      await page.click('#board [data-index="40"]');
      await page.waitForSelector('#board .chain polyline');
      await page.click('#focus');
      await page.mouse.move(0, 0);
      assert.equal(await page.locator('#board .taken').count(), 27);
      assert.equal(await page.locator('#status').innerText(), en ? 'Red wins' : '红方获胜');
      const board = await page.screenshot({ animations: 'disabled' });

      await page.setViewportSize({ width: 1140, height: 554 });
      await page.setContent(`<!doctype html><html lang="${lang}"><style>
        body { margin:0; background:#f5f5f2; color:#fffaf0; font:18px "Segoe UI","Microsoft YaHei",sans-serif }
        .board { display:block; width:640px }
        section { position:absolute; inset:0 0 0 640px; overflow:hidden; background:#18203d }
        .art { position:absolute; bottom:0; right:0; width:100% }
        article { position:absolute; left:42px; top:42px }
        header, footer { display:flex; gap:14px; align-items:center; font-weight:650 }
        header img { width:42px; margin-left:-4px }
        header { font-size:17px; letter-spacing:1.6px }
        h1 { margin:26px 0 20px -4px; font-size:94px; line-height:1; letter-spacing:-3px; font-weight:800 }
        h2 { font-size:26px; line-height:1.4; margin:0; font-weight:600 }
        p { margin:20px 0 0; line-height:1.5; font-weight:500; color:#d5e0ff }
        footer { margin-top:34px; font-size:16px }
        i { width:6px; height:6px; border-radius:50%; background:#ff684e }
        article > * { white-space:nowrap; width:fit-content }
      </style>
      <img class="board" src="data:image/png;base64,${board.toString('base64')}">
      <section>
        <svg class="art" viewBox="0 0 500 218" fill="none">
          <defs>
            <path id="hex" d="M0 -46 40 -23V23L0 46 -40 23V-23Z"/>
            <pattern id="grid" width="80" height="138" patternUnits="userSpaceOnUse" x="6" y="12">
              <path d="M40 0V23L0 46V92L40 115V138M40 23 80 46V92L40 115" stroke="#536594" stroke-width="1.2"/>
            </pattern>
          </defs>
          <path d="M0 173 340 30H500V218H0Z" fill="url(#grid)" opacity=".42"/>
          <g fill="#365ffa"><use href="#hex" x="6" y="196"/><use href="#hex" x="86" y="196"/>
            <use href="#hex" x="166" y="196"/><use href="#hex" x="206" y="127"/></g>
          <g fill="#fb503e"><use href="#hex" x="366" y="127"/><use href="#hex" x="406" y="58"/>
            <use href="#hex" x="486" y="58"/></g>
          <use href="#hex" x="286" y="127" fill="#fffaf0"/>
          <text x="286" y="135" fill="#18203d" text-anchor="middle" font-weight="800" font-size="24">E5</text>
        </svg>
        <article>
          <header><img src="assets/mark.svg">${en ? 'HEX　/　MOVE 27' : '纵横　/　海克斯棋　第 27 手'}</header>
          <h1>HexAxis</h1>
          <h2>${en ? 'E5 connects both red edges.' : '红方落在 E5，纵贯全盘。'}</h2>
          <p>${en ? 'Play against the AI or a friend.<br>Revisit any move and try another line.' : '与 AI 或朋友对弈，回到任意一手，<br>试试另一种走法。'}</p>
          <footer>${(en ? ['Deep review', 'Offline play', 'Bilingual'] : ['深度复盘', '离线畅玩', '中英文切换']).join('<i></i>')}</footer>
        </article>
      </section></html>`);
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await page.evaluate(() => document.body.offsetHeight === innerHeight &&
        [...document.images].every(img => img.naturalWidth) &&
        [...document.querySelectorAll('article > *')].every(el => el.getBoundingClientRect().right <= innerWidth - 24)));
      await page.screenshot({ path: join(__dirname, '..', 'docs', en ? 'hero-en.png' : 'hero.png') });
    } finally { await page.close(); }
  }
};
