'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const { version } = require('../package.json');

test('offline archive, page and package lock refer to the current release', () => {
  const lock = require('../package-lock.json');
  assert.equal(lock.version, version);
  assert.equal(lock.packages[''].version, version);
  const page = readFileSync(join(root, 'index.html'), 'utf8');
  assert.ok(page.includes('<meta name="application-version" content="' + version + '">'));
});

const desktop = ['puzzle', 'night', 'analysis', 'compare', 'flow', 'review36'];
const mobile = ['phone', 'detail'];

for (const [file, other, lang, suffix] of [
  ['README.md', 'README.en.md', 'zh-CN', ''],
  ['README.en.md', 'README.md', 'en', '-en']
]) {
  const doc = readFileSync(join(root, file), 'utf8').replaceAll('&amp;', '&');
  const home = 'https://yufeiwang-cn.github.io/HexAxis/?lang=' + lang;
  test(file + ' starts with localized navigation and a full-size poster, retaining the playable cover', () => {
    const en = lang === 'en';
    const nav = doc.match(/^<p align="center">([\s\S]*?)<\/p>/)?.[1].replaceAll('&nbsp;', ' ').replaceAll('&NoBreak;', '');
    assert.ok(nav);
    const text = nav.replace(/<[^>]+>/g, '').trim().replace(/\s+/g, ' ');
    assert.equal(text, en
      ? '简体中文 · English ｜ Play online ↗ · How to play · Preview · Feedback'
      : '简体中文 · English ｜ 在线试玩 ↗ · 玩法指南 · 界面展示 · 问题反馈');
    assert.ok(nav.includes('<strong>' + (en ? 'English' : '简体中文') + '</strong>'));
    assert.ok(nav.includes('<a href="' + home + '"><strong>'));
    const anchors = Array.from(doc.matchAll(/^## (.+)$/gm), m => '#' + m[1].toLowerCase().replaceAll(' ', '-'));
    assert.deepEqual(Array.from(nav.matchAll(/href="([^"]+)"/g), m => m[1]),
      [other, home, anchors[0], anchors[1], 'https://github.com/YufeiWang-cn/HexAxis/issues']);

    const hero = 'docs/hero' + suffix + '.png';
    const link = '<a href="' + hero + '"><img src="' + hero + '"';
    assert.ok(doc.slice(doc.indexOf('</p>') + 4).trimStart().startsWith(link));
    const png = readFileSync(join(root, hero));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [2280, 1108]);
    const cover = '<a href="' + home + '"><img src="docs/cover.svg"';
    assert.ok(doc.indexOf(cover) > doc.indexOf('src="docs/puzzle' + suffix + '.png"'));
  });

  test(file + ' keeps the localized play, puzzle, replay, download and report links', () => {
    const puzzle = home + '&puzzle=1';
    const header = doc.split('## ')[0];
    const links = Array.from(header.matchAll(/<a href="([^"]+)">(?!<img)/g), m => m[1]);
    for (const href of [home, puzzle, puzzle + '&analysis=11', other]) {
      assert.ok(links.includes(href), 'missing header link to ' + href);
    }
    const archive = 'https://github.com/YufeiWang-cn/HexAxis/archive/refs/tags/v' + version + '.zip';
    assert.deepEqual(links.filter(link => link.endsWith('.zip')), [archive]);
    assert.ok(header.includes('href="' + archive + '"') && header.includes('&nbsp;v' + version + '</a>'));
    for (const name of ['architecture', 'benchmarks']) {
      const guide = 'docs/' + name + (lang === 'en' ? '.en' : '') + '.md';
      assert.ok(doc.includes('](' + guide + ')'));
      assert.ok(existsSync(join(root, guide)), guide);
    }
    assert.ok(doc.includes('](' + puzzle + ')'), 'continue from the pictured position');
    assert.ok(doc.includes('](' + puzzle + '&analysis=23&report=1)'));
  });

  test(file + ' embeds each localized scene with a full-size link', () => {
    const panel = doc.match(/<details>[\s\S]*?<\/details>/g)?.find(block => block.includes('docs/phone'));
    assert.ok(panel, 'mobile instructions');
    for (const [section, scenes] of [[doc.replace(panel, ''), desktop], [panel, mobile]]) {
      const images = section.match(/<img [^>]*src="docs\/[^"]+\.png"[^>]*>/g) ?? [];
      for (const scene of scenes) {
        const path = 'docs/' + scene + suffix + '.png';
        assert.ok(existsSync(join(root, path)), path);
        const image = images.find(tag => tag.includes('src="' + path + '"'));
        assert.ok(image && section.includes('<a href="' + path + '">' + image + '</a>'), path);
      }
      for (const image of images) {
        assert.equal(image.includes('-en.png"'), lang === 'en', image);
        const alt = image.match(/alt="([^"]+)"/)?.[1];
        assert.ok(alt?.trim(), image);
        assert.equal(/\p{Script=Han}/u.test(alt), lang === 'zh-CN', alt);
      }
    }
  });
}
