'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { html } = require('../src/export.js');

// Synthetic report data exercises the file format without running the engine.
function fixture() {
  const red = { n: 1, points: 100, hits: 1, misses: 0, distribution: [1, 0, 0, 0, 0, 0], ms: 1690 };
  const blue = { n: 1, points: 35, hits: 0, misses: 0, distribution: [0, 0, 0, 0, 1, 0], ms: 61900 };
  const rows = [
    { step: 1, move: 2, color: 2, side: 1, grade: null, reason: 'exchange', source: 'unrated', ms: 800 },
    { step: 2, move: 'swap', color: 1, side: 2, grade: null, reason: 'exchange', source: 'unrated', ms: 1100 },
    { step: 3, move: 5, color: 2, side: 2, grade: 4, reason: 'deep', source: 'deep', ms: 61100,
      best: 12, depth: 4, gap: 190, bestScore: 120, playedScore: -70, pv: [12, 7, 0], playedPv: [5, 12, 1] },
    { step: 4, move: 24, color: 1, side: 1, grade: 0, reason: 'onePly', source: 'onePly', ms: 590,
      best: 24, gap: 0, pv: [24] }
  ];
  const empty = { n: 0, points: 0 };
  return { rows, players: [null, red, blue], swap: true, scores: [0, 16, 16, 42, 44],
    phases: [[null, empty, empty], [null, empty, blue], [null, red, empty]], keys: [3], highlight: 3 };
}

test('classic browser and CommonJS exports produce the same offline printable report', () => {
  const sandbox = {};
  runInNewContext(readFileSync(require.resolve('../src/export.js'), 'utf8'), sandbox);
  const options = { report: fixture(), size: 5, pieRule: true, lang: 'zh-CN', deep: true };
  const file = html(options);
  assert.equal(sandbox.HexExport.html(options), file);
  assert.ok(file.includes('HexAxis v' + require('../package.json').version + '</b>'));
  assert.match(file, /^<!doctype html>\s*<html lang="zh-CN">/);
  assert.match(file, /<meta charset="utf-8">/);
  assert.match(file, /default-src 'none'/);
  assert.match(file, /@media print/);
  assert.match(file, /<polyline points="/);
  assert.match(file, /<circle /);
  assert.match(file, /<div class="clock"><i class="blue"/);
  assert.match(file, /class="played red">红方 C1/);
  assert.match(file, /已换边/);
  assert.match(file, /href="#move-3">#3 · 蓝方 A2 → C3/);
  assert.match(file, /id="move-3" class="flagged"/);
  assert.match(file, /同深度搜索 · 深度 4/);
  assert.match(file, /120 \/ -70/);
  assert.match(file, /推荐变化　C3 → C2 → A1/);
  assert.match(file, /实战变化　A2 → C3 → B1/);
  assert.match(file, /<td>190<\/td><td>1:01<\/td>/);
  assert.match(file, /<td>0<\/td><td>590 ms<\/td>/);
  assert.match(file, /一步快评/);
  assert.match(file, /<strong>35\.0<\/strong>/);
  assert.match(file, /失误 1/);
  assert.doesNotMatch(file, /<script|<iframe|<link|<img|https?:|@import|\bsrc=|href="(?!#)|url\((?!#)/i);
});

test('notes and stars require explicit boolean opt-in, including at the starting position', () => {
  const report = fixture();
  report.private = 'private metadata';
  report.rows[0].note = { text: 'private row text', star: true };
  let calls = 0;
  const note = () => { calls++; return { text: 'private memo', star: true }; };
  for (const includeNotes of [undefined, null, false, 1, 'true', {}]) {
    const file = html({ report, size: 5, note, includeNotes });
    assert.doesNotMatch(file, /private|★|批注|收藏/);
  }
  assert.equal(calls, 0);
});

test('opt-in escapes free text, preserves line breaks and omits unrelated data', () => {
  const steps = [];
  const note = step => {
    steps.push(step);
    if (!step) return { text: 'Start & "plan"\n</td><script>alert(1)</script>', star: true };
    if (step === 2) return { text: "it's here", id: 'secret-id' };
    if (step === 4) return { star: true };
  };
  const file = html({ report: fixture(), size: 5, note, includeNotes: true, lang: 'en' });
  assert.deepEqual(steps, [0, 1, 2, 3, 4]);
  assert.equal(file.match(/★/g).length, 2);
  assert.match(file, /Starting position/);
  assert.match(file, /Start &amp; &quot;plan&quot;\n&lt;\/td&gt;&lt;script&gt;/);
  assert.match(file, /it&#39;s here/);
  assert.doesNotMatch(file, /<script|secret-id/i);
  assert.match(file, /id="move-4"[\s\S]*★/);
});

test('only controlled labels and numeric display fields can reach the output', () => {
  const report = fixture();
  const bad = '"><img src=x onerror=alert(1)>';
  report.keys.push(bad);
  report.highlight = bad;
  report.players[1].distribution[0] = bad;
  report.scores[1] = bad;
  Object.assign(report.rows[2], { move: bad, step: bad, best: bad, pv: [bad, bad],
    depth: bad, gap: bad, grade: bad, reason: 'constructor', source: '__proto__', ms: bad,
    iterations: [null, { depth: bad, index: bad, score: bad }], confidence: 'constructor',
    mustPlay: [bad], carrier: [bad], estimateGrade: bad, budgetMs: bad, before: bad, after: bad });
  report.searchScores = [bad, 30, null, bad, -40];
  const file = html({ report, size: 5, lang: bad });
  assert.doesNotMatch(file, /<img|onerror|constructor|__proto__|NaN|undefined|\[object Object\]/);
  assert.throws(() => html({ report, size: bad }), RangeError);
});

test('English report handles missing times, proof and tactical grades, and no key moves', () => {
  const report = fixture();
  report.keys = [];
  report.highlight = 0;
  report.swap = false;
  report.rows.forEach(r => { r.ms = 0; });
  report.players[1].ms = report.players[2].ms = 0;
  Object.assign(report.rows[1], { move: 3, reason: 'unverified', source: 'unrated' });
  Object.assign(report.rows[2], { reason: 'missedBlock', source: 'tactical', gap: null });
  Object.assign(report.rows[3], { reason: 'proven', source: 'proof', gap: null, proofType: 'virtual' });
  const file = html({ report, size: 5, lang: 'en', pieRule: true });
  assert.match(file, /<html lang="en">/);
  assert.match(file, /No times recorded/);
  assert.match(file, /Pie rule on/);
  assert.match(file, /Insufficient evidence/);
  assert.match(file, /Tactics/);
  assert.match(file, /Proof · Virtual connection/);
  assert.doesNotMatch(file, /<aside|<circle|NaN|undefined|[\u4e00-\u9fa5]/);
});

test('a nonzero search gap is not printed as a tie, and exact grades stay distinct', () => {
  const report = fixture();
  Object.assign(report.rows[2], { bestScore: 0.001, playedScore: 0, gap: 0.001, flag: 'swing' });
  Object.assign(report.rows[3], { source: 'exact', reason: 'exact', gap: null });
  const file = html({ report, size: 5, deep: true });
  assert.match(file, /<td>0\.001<\/td>/);
  assert.match(file, /评分突变/);
  assert.match(file, /残局精解/);
  assert.match(file, /95 × tanh/);
});

test('a dual-curve report preserves disjoint search segments and records multiple reasons', () => {
  const report = fixture();
  report.searchScores = [null, 45, -35, null, -98];
  report.players[2].lostWins = 1;
  report.players[2].missedBlocks = 1;
  Object.assign(report.rows[2], { reason: 'lostWin', grade: 5, gap: null, confidence: 'proof',
    source: 'proof', proofType: 'dfpn', before: -98, after: 98, missedBlock: true, lostWin: true,
    limited: true, budgetMs: 650, mustPlay: [12], carrier: [3, 4], iterations: [{ depth: 1, index: 12, score: 45 }] });
  const file = html({ report, size: 5, deep: true });
  assert.ok(file.includes('HexAxis v' + require('../package.json').version));
  assert.match(file, /漏防 · 胜局转败/);
  assert.match(file, /漏防<\/dt><dd>1/);
  assert.match(file, /胜局转败<\/dt><dd>1/);
  assert.match(file, /局势　-98 → 98/);
  assert.match(file, /预算 650 ms · 主线程降级/);
  assert.match(file, /胜负证明 · 深度 4 · 证明数搜索 · 已证/);
  assert.match(file, /逐层首选　d1 C3 \(45\)/);
  assert.match(file, /防守交集　C3/);
  assert.match(file, /虚连接所需空格　D1 \/ E1/);
  assert.match(file, /未搜索处留空/);
  assert.match(file, /<path d="M254\.5,[\d.]+L467,[\d.]+M892,[\d.]+" fill="none" stroke="#087e75"/);
  assert.doesNotMatch(file, /NaN|undefined|<script/);
});

test('raw evaluations and proof markers remain independent of missing search scores', () => {
  const report = fixture();
  report.staticScores = [0, 10, 23, 55, 80];
  report.proofScores = [null, null, 98, -98, -100];
  report.searchScores = [null, null, null, null, null];
  Object.assign(report.rows[2], { beforeDistance: 3, afterDistance: 4, lossOfTempo: 2,
    recheck: { reason: 'conflict', budgetMs: 1050, initialBest: 5, finalBest: 11 } });
  const file = html({ report, size: 5 });
  assert.match(file, /467,64\.36 679\.5,42\.6/);
  assert.match(file, /<title>#3 · -98<\/title>/);
  assert.doesNotMatch(file, /stroke="#087e75"/);
  assert.match(file, /最优手数 3 · 实战手数 5 · 延迟获胜 2 手/);
  assert.match(file, /追加复查 · 判断冲突 · 1050 ms · A2 → B3/);
});

test('an estimated leader is marked as a pick and kept distinct from a graded best move', () => {
  const report = fixture();
  Object.assign(report.rows[2], { grade: null, reason: 'preferred', estimateGrade: 0, confidence: 'stable',
    gap: 0, playedScore: 120, budgetMs: 350 });
  const file = html({ report, size: 5, lang: 'en', deep: true });
  assert.match(file, /Est\. · Top pick/);
  assert.match(file, /Stable/);
  assert.match(file, /Budget 350 ms/);
  assert.match(file, /Estimates, openings and uncertain moves are excluded/);
  assert.doesNotMatch(file, /[\u4e00-\u9fa5]/);
});

test('final position and saved revisions have their own printable evidence, without adding a move', () => {
  const report = fixture();
  report.coverage = { rated: 2, total: 4, proof: 2, opening: 2, preserved: 1 };
  report.tail = { step: 4, side: 2, score: -11, best: 7, pv: [7, 11], depth: 4, budgetMs: 2000,
    confidence: 'stable', recheck: { reason: 'close', budgetMs: 1050, initialBest: 2, finalBest: 7 },
    history: [{ index: 7, next: 7, budgetMs: 1050, nextBudgetMs: 2000, manual: true }] };
  const file = html({ report, size: 5 });
  assert.match(file, /计分覆盖率 2\/4 · 50%/);
  assert.match(file, /最终局面 · #4.*蓝方下一手　C2 → B3/);
  assert.match(file, /追加复查 · 候选接近 · 1050 ms · C1 → C2/);
  assert.match(file, /手动深算 · C2 \(1050 ms\) → C2 \(2000 ms\)/);
  assert.doesNotMatch(file, /id="move-5"|undefined|NaN/);
  const en = html({ report, size: 5, lang: 'en' });
  assert.match(en, /Final position.*Recheck.*Manual review/);
  assert.doesNotMatch(en, /[\u4e00-\u9fa5]/);
  Object.assign(report.tail, { winner: 2, score: -98, searchScore: 33 });
  assert.match(html({ report, size: 5 }), /红方视角 -98.*蓝方必胜/);
});

test('offline evidence keeps the conflict on each side and limits agreement to its own position', () => {
  const report = fixture();
  Object.assign(report.rows[2], { conflict: true, conflictReason: 'winner', conflicts: [
    { side: 'after', reason: 'winner' }, { side: 'before', reason: 'distance', agreedWinner: 1 }
  ] });
  const zh = html({ report, size: 5 });
  assert.match(zh, /落子后 · 胜负证据冲突，暂停评级/);
  assert.match(zh, /落子前 · 胜方一致 · 红方 · 精解手数冲突，暂停评级/);
  const en = html({ report, size: 5, lang: 'en' });
  assert.match(en, /After · Conflicting evidence · grading withheld/);
  assert.match(en, /Before · Winner agreed · Red · Conflicting distances/);
  assert.doesNotMatch(en, /After · Winner agreed/);
});
