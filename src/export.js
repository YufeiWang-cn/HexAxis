// Standalone, script-free HTML. Only presentation fields are read from a
// report. Neither storage keys nor the report object are embedded in the file.
(() => {
  'use strict';
  const colors = ['#138b76', '#77aa46', '#4899c8', '#dea52a', '#e27b33', '#df4859'];
  const dash = '–';
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
  const number = n => Number.isFinite(n) ? String(n) : dash;
  const accuracy = stats => count(stats.n) && Number.isFinite(stats.points) ?
    (stats.points / stats.n).toFixed(1) : dash;
  const side = n => n === 1 ? 'red' : 'blue';
  const escape = value => value.replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function duration(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return dash;
    if (ms < 1000) return Math.round(ms) + ' ms';
    if (ms < 60000) return (ms / 1000).toFixed(1) + ' s';
    return Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');
  }

  const css = `
*{box-sizing:border-box}
:root{--ink:#17212f;--muted:#58677b;--rule:#dfe5eb;--red:#cf432e;--blue:#285ecc;--gold:#ab6504}
body{margin:0;color:var(--ink);background:#eff2f5;font:14px/1.55 system-ui,"PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1070px;margin:32px auto;background:#fff;padding:42px 5%;box-shadow:0 6px 36px #17212f0c}
h1,h2,p,figure,dl,dd{margin:0}
h1{font-size:clamp(25px,3vw,34px);line-height:1.26;letter-spacing:-.03em}
h2{font-size:18px;line-height:1.3}
p,small,dt,footer{font-size:12px;color:var(--muted)}
a{color:inherit;text-underline-offset:3px}
header,.head,.brand,.rating,.legend,.metrics{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
header,.head,.rating,.metrics{justify-content:space-between}
header{padding-bottom:18px;border-bottom:1px solid var(--ink);align-items:end}
.brand{font-size:18px;letter-spacing:-.04em;margin-bottom:16px;gap:7px}
header p{text-align:right}
.red{--side:var(--red)}.blue{--side:var(--blue)}
.player,.played{color:var(--side);font-weight:700}
.summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:26px;margin-top:24px}
article{border-top:3px solid var(--side);padding:10px 0}
.rating{gap:4px}.rating strong{font-size:35px;line-height:1;font-weight:650;letter-spacing:-.04em;margin-right:6px}
.player{font-size:16px}.strip{display:flex;gap:2px;height:7px;background:#edf0f3;border-radius:4px;overflow:hidden;margin:13px 0}
.metrics{gap:5px}dd{font-weight:650;font-size:15px}
.legend{gap:8px 18px;font-size:12px}
.legend i,.mark{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}
.head{margin:25px 0 10px}
figure svg{width:100%;display:block}
.clock{display:flex;align-items:end;gap:1px;height:45px;border-bottom:1px solid var(--rule);margin:7px 0 6px}
.clock i{flex:1;background:var(--side);opacity:.83;max-width:28px}
.key{border-left:3px solid #df9b32;background:#fff8e9;padding:12px 16px;margin:18px 0 6px}
.key strong,.star{color:var(--gold)}.key a{margin-left:10px}
.details{overflow-x:auto}
.final,.coverage{background:#f2f5f8;padding:12px 16px;margin:16px 0;break-inside:avoid}
.final .head,.coverage .head{margin:0 0 8px}.final small{display:block}
table{width:100%;border-collapse:collapse;font-size:13px;min-width:685px}
th,td{text-align:left;padding:9px 7px;vertical-align:top}
th{font-size:12px;color:var(--muted);background:#f2f5f8;white-space:nowrap}
tbody{border-bottom:1px solid var(--rule)}
td:not(:last-child){white-space:nowrap}td:last-child{width:43%}
td small{display:block;overflow-wrap:anywhere}
.flagged{box-shadow:inset 3px 0 #e5a436}tbody:target{background:#fffae9}
.memo{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;background:#f5f7fb;padding:8px 12px}
footer{padding-top:15px}
@media screen and (max-width:720px){
  main{margin:0;padding:24px 16px}.summary{grid-template-columns:1fr;gap:8px}header p{text-align:left}
}
@page{size:A4;margin:13mm}
@media print{
  *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{background:white}main{margin:0;padding:0;box-shadow:none}
  .details{overflow:visible}table{min-width:0;font-size:9pt}thead{display:table-header-group}
  th,td{padding:5px 4px}small,td small,th,dt,p,footer,.legend{font-size:8pt}
  .head,thead{break-after:avoid}tbody,.summary,figure,.key,footer{break-inside:avoid}
  .head{margin-top:16px}.summary{margin-top:16px}.rating strong{font-size:25px}
  a{text-decoration:none}
}`;

  function chart(scores, keys, title, searches, proofs) {
    const n = scores.length - 1;
    const x = i => +(42 + 850 * i / Math.max(1, n)).toFixed(2);
    const y = i => +(80 - Math.min(100, Math.max(-100, scores[i])) * .68).toFixed(2);
    const line = scores.map((_, i) => x(i) + ',' + y(i)).join(' ');
    // Break the line on missing analysis; a lone result still gets a dot.
    let path = '', dots = '';
    for (let i = 0; i <= n; i++) {
      if (!Number.isFinite(searches[i])) continue;
      const top = +(80 - Math.min(100, Math.max(-100, searches[i])) * .68).toFixed(2);
      path += (Number.isFinite(searches[i - 1]) ? 'L' : 'M') + x(i) + ',' + top;
      dots += `<circle cx="${x(i)}" cy="${top}" r="2.1" fill="#087e75"/>`;
    }
    const marks = scores.map((_, i) => {
      const value = proofs[i];
      if (![98, -98, 100, -100].includes(value)) return '';
      return `<path transform="translate(${x(i)} ${+(80 - value * .68).toFixed(2)})" d="M0 -5L5 0L0 5L-5 0Z" fill="${value > 0 ? '#cf432e' : '#285ecc'}" stroke="white"><title>#${i} · ${value}</title></path>`;
    }).join('');
    const ticks = new Set([0, Math.round(n / 4), Math.round(n / 2), Math.round(3 * n / 4), n]);
    return `<svg viewBox="0 0 914 180" role="img" aria-label="${title}">
      <defs><linearGradient id="split" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="12" y2="148">
        <stop offset=".5" stop-color="#df4c37"/><stop offset=".5" stop-color="#346ad4"/>
      </linearGradient></defs>
      <rect x="42" y="12" width="850" height="136" fill="#f7f9fb"/>
      <path d="M42 46H892 M42 114H892" stroke="#d8dfe8" stroke-dasharray="4 5"/>
      <path d="M42 80H892" stroke="#99a7b9"/>
      <polygon points="42,80 ${line} ${x(n)},80" fill="url(#split)" opacity=".16"/>
      <polyline points="${line}" fill="none" stroke="url(#split)" stroke-width="2.6" stroke-linejoin="round"/>
      ${path ? `<path d="${path}" fill="none" stroke="#087e75" stroke-dasharray="6 3" stroke-width="2"/>${dots}` : ''}
      ${[...keys].map(i => `<circle cx="${x(i)}" cy="${y(i)}" r="4" fill="#e49a22" stroke="white"/>`).join('')}
      ${marks}
      <g fill="#526178" font-size="13" text-anchor="end">
        <text x="35" y="17" fill="#cf432e">+100</text><text x="35" y="85">0</text>
        <text x="35" y="151" fill="#285ecc">−100</text>
      </g>
      <g fill="#526178" font-size="13" text-anchor="middle">
        ${[...ticks].map(i => `<text x="${x(i)}" y="170">${i}</text>`).join('')}
      </g></svg>`;
  }

  function html({ report, size, pieRule, lang, note, includeNotes, deep }) {
    if (!Number.isInteger(size) || size < 1 || size > 26) throw new RangeError('Invalid board size');
    const { rows, players, phases, staticScores: scores = report.scores, highlight, swap,
      searchScores = [], proofScores = [] } = report;
    const en = lang === 'en';
    const t = (zh, english) => en ? english : zh;
    const title = t('整局报告', 'Game report');
    const grades = t(['最佳', '优秀', '好棋', '缓手', '失误', '败着'],
      ['Best', 'Excellent', 'Good', 'Inaccuracy', 'Mistake', 'Blunder']);
    const sources = {
      onePly: t('一步快评', 'One-ply'), deep: t('同深度搜索', 'Same-depth search'),
      exact: t('残局精解', 'Exact'), tactical: t('即时攻防', 'Tactics'),
      proof: t('胜负证明', 'Proof'), unrated: t('未评级', 'Ungraded')
    };
    const proofs = {
      forcedLoss: t('上一步已证必败', 'Forced loss before this move'),
      continuation: t('后续局面证明', 'Proven continuation'),
      tactic: t('战术证明', 'Tactical proof'), virtual: t('虚连接证明', 'Virtual connection'),
      dfpn: t('证明数搜索', 'Proof-number search'), search: t('搜索证明', 'Search proof'),
      exact: t('残局精解', 'Exact solution'), terminal: t('终局', 'Game over')
    };
    const reasons = {
      opening: t('首着采用开局策略', 'Opening policy'),
      estimate: t('仅有一步快评', 'One-ply estimate only'),
      preferred: t('同深度首选，尚无胜负证明', 'Top at this depth, outcome unproved'),
      unstable: t('搜索尚未稳定', 'Unstable search'),
      onePly: t('比较全部合法落点的静态评分', 'Static scores for all legal moves'),
      deep: t('比较同一深度下的推荐与实战评分', 'Recommended and played scores at the same depth'),
      exact: t('比较已解出的胜负和终局距离', 'Solved outcome and distance to the end'),
      proven: t('已证保胜，未确认最短胜距', 'Win retained, shortest win unconfirmed'),
      forced: t('直接连通两边获胜', 'Connects both edges immediately'),
      block: t('封住对手唯一的直接胜点', 'Blocks the only immediate threat'),
      missedWin: t('错过直接胜点', 'Misses an immediate win'),
      missedBlock: t('漏防对手的直接胜点', 'Leaves an immediate win open'),
      lostWin: t('从已证必胜变成必败', 'Turns a proven win into a loss'),
      exchange: t('换边决策阶段不计分', 'Pie-rule decisions are excluded'),
      unverified: t('双方结果尚不能可靠比较', 'Insufficient evidence to compare outcomes'),
      alreadyLost: t('无法同时防住所有直接胜点', 'Cannot block all immediate wins')
    };
    const confidence = {
      exact: t('精解', 'Exact'), proof: t('已证', 'Proven'), stable: t('稳定', 'Stable'),
      estimate: t('估分', 'Estimate'), uncertain: t('待核实', 'Uncertain'), opening: t('开局', 'Opening'),
      noChoice: t('无选择', 'Forced loss')
    };
    const auditLabels = {
      confirmed: t('实战已证', 'Verified'), unsettled: t('实战待证', 'Unverified'), disputed: t('证据冲突', 'Conflicts')
    };
    const reviewReasons = {
      conflict: t('判断冲突', 'Conflict'), missing: t('实战待证', 'Unproven move'),
      critical: t('关键手', 'Key move'), unstable: t('首选不稳', 'Unstable leader'), close: t('候选接近', 'Close scores'),
      distance: t('胜距待证', 'Unverified distance')
    };
    const player = s => s === 1 ? t('红方', 'Red') : t('蓝方', 'Blue');
    const coord = i => i === 'swap' ? t('换边', 'Swap') :
      Number.isInteger(i) && i >= 0 && i < size * size ?
        String.fromCharCode(65 + i % size) + (Math.floor(i / size) + 1) : dash;
    const keys = new Set(report.keys.filter(i => Number.isInteger(i) && i >= 1 && i <= rows.length));
    const key = keys.has(highlight) && rows[highlight - 1];
    const peak = rows.reduce((ms, r) => Number.isFinite(r.ms) ? Math.max(ms, r.ms) : ms, 0);
    const total = (s, i) => count(players[s].distribution[i]);
    const dot = i => `<i class="mark" style="background:${colors[i]}"></i>`;
    const heading = (name, hint) => `<div class="head"><h2>${name}</h2><p>${hint}</p></div>`;
    const metric = (name, value) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;

    function summary(s) {
      const stats = players[s];
      const hit = count(stats.n) ? Math.round(count(stats.hits) * 100 / stats.n) + '%' : dash;
      const strip = grades.map((g, i) => !total(s, i) ? '' :
        `<i style="flex:${total(s, i)};background:${colors[i]}" title="${g} × ${total(s, i)}"></i>`).join('');
      const splits = phases.map(p => accuracy(p[s])).join(' / ');
      return `<article class="${side(s)}">
        <div class="rating"><div><h2 class="player">${player(s)}</h2>
          <small>${t('已评级', 'Rated')} ${count(stats.n)} / ${rows.filter(row => row.color === s).length}</small></div>
          <div><strong>${accuracy(stats)}</strong><small>${t('准确度', 'Accuracy')}</small></div></div>
        <div class="strip">${strip}</div>
        <dl class="metrics">
          ${metric(t('最佳着率', 'Best moves'), hit)}
          ${metric(t('错过胜点', 'Missed wins'), count(stats.misses))}
          ${metric(t('漏防', 'Missed blocks'), count(stats.missedBlocks))}
          ${metric(t('胜局转败', 'Wins lost'), count(stats.lostWins))}
          ${metric(t('用时', 'Time'), duration(stats.ms))}
        </dl>
        <p>${t('前 / 中 / 后段', 'Early / middle / late')}　${splits}</p>
      </article>`;
    }

    function memo(step) {
      if (includeNotes !== true || typeof note !== 'function') return '';
      const entry = note(step);
      const star = entry?.star === true ? `<b class="star" aria-label="${t('收藏', 'Starred')}">★</b> ` : '';
      const text = typeof entry?.text === 'string' ? escape(entry.text) : '';
      if (!star && !text) return '';
      const label = step ? t('批注', 'Note') : t('开局批注', 'Starting position');
      return `<tr><td class="memo" colspan="7">${star}<b>${label}</b>　${text}</td></tr>`;
    }

    function line(label, pv, start) {
      return Array.isArray(pv) && pv.length > 1 && pv[0] === start ?
        `<small>${label}　${pv.map(coord).join(' → ')}</small>` : '';
    }

    function ledger(row) {
      if (row.conflict) {
        const sides = { before: t('落子前', 'Before'), after: t('落子后', 'After'), relation: t('前后推导', 'Between positions') };
        const issues = Array.isArray(row.conflicts) && row.conflicts.length ? row.conflicts :
          [{ reason: row.conflictReason, agreedWinner: row.agreedWinner }];
        return issues.map(c => '<small>' + (Object.hasOwn(sides, c.side) ? sides[c.side] + ' · ' : '') +
          (c.reason === 'distance' && c.agreedWinner ? t('胜方一致 · ', 'Winner agreed · ') + player(c.agreedWinner) + ' · ' : '') +
          (c.reason === 'distance' ? t('精解手数冲突，暂停评级', 'Conflicting distances · grading withheld') :
            t('胜负证据冲突，暂停评级', 'Conflicting evidence · grading withheld')) + '</small>').join('');
      }
      const origin = from => Number.isInteger(from) ? ' · ' + t('依据局面', 'From position') + ' #' + from : '';
      const label = (winner, type) => player(winner) + t('必胜', ' wins with best play') +
        (Object.hasOwn(proofs, type) ? ' · ' + proofs[type] : '');
      const out = [];
      if (Number.isInteger(row.rawBest)) {
        out.push(t('原始搜索', 'Original search') + ' ' + coord(row.rawBest) +
          ' · ' + number(row.nodes) + t(' 节点', row.nodes === 1 ? ' node' : ' nodes') + ' · ' + number(row.searchMs) + ' ms' +
          (row.reusedPosition ? t(' · 复用同局面分析', ' · Reused position analysis') : ''));
      }
      if (Array.isArray(row.refuted) && row.refuted.includes(row.rawBest)) {
        out.push(t('原首选已被反驳', 'Original pick refuted') + ' · ' + row.refuted.map(coord).join(' / '));
      }
      if (row.fallback && Number.isInteger(row.best)) {
        out.push(t('榜外备选', 'Outside shortlist') + ' ' + coord(row.best) + t(' · 待核实', ' · Unverified'));
      }
      const child = row.childReview;
      if (child) out.push(t('实战着补查 ', 'Played move check ') + coord(child.index) +
        ' · ' + (count(child.remaining) + 1) + ' → ' + count(child.remaining) + t(' 空格 · ', ' open cells · ') +
        (child.proven ? label(child.proven, child.proofType) : child.stop === 'limit' ? t('节点用尽', 'Node limit') :
          child.stop === 'time' ? t('时间用尽', 'Time limit') : t('待核实', 'Unverified')) +
        ' · ' + count(child.nodes) + t(' 节点', child.nodes === 1 ? ' node' : ' nodes') +
        (child.replies ? (count(child.replies.checked) ? t(' · 应手已证 ', ' · Replies proven ') +
          count(child.replies.solved) + '/' + count(child.replies.checked) : '') +
          (count(child.replies.required) ? t(' · 必应 ', ' · Required replies ') + count(child.replies.required) : '') +
          (child.replies.entries?.length > child.replies.checked ? t(' · 未检查 ', ' · Unchecked ') +
            count(child.replies.entries.length - child.replies.checked) : '') +
          (child.replies.probes ? t(' · 应手节点上限 ', ' · Reply node limit ') + count(child.replies.limit) : '') : ''));
      if (Number.isFinite(row.rawPlayedScore) && row.proofs?.some(p => p.index === row.move)) {
        out.push(t('实战着原始估分 ', 'Original move estimate ') + coord(row.move) +
          ' · ' + (row.rawPlayedScore > 0 ? '+' : '') + number(row.rawPlayedScore));
      }
      if (row.beforeWinner) out.push(t('落子前', 'Before') + ' · ' + label(row.beforeWinner, row.beforeProofType) + origin(row.beforeFrom));
      if (row.afterWinner) out.push(t('落子后', 'After') + ' · ' + label(row.afterWinner, row.afterProofType) + origin(row.afterFrom));
      if (row.winner) out.push(label(row.winner, row.proofType) + origin(row.inferredFrom));
      if (row.shared && Number.isInteger(row.best)) out.push(t('沿用局面证明', 'Shared position proof') +
        ' · ' + t('最终推荐', 'Final choice') + ' ' + coord(row.best));
      if (Array.isArray(row.proofs) && row.proofs.length) {
        out.push(t('已证着法', 'Proven moves') + ' · ' + row.proofs.length +
          (row.added || row.cachedProofs ? t(' · 本轮搜索 ', ' · This search ') +
            number(row.proofs.length - (row.added || 0) - (row.cachedProofs || 0)) : '') +
          (row.cachedProofs ? t(' · 复用证明 ', ' · Cached proof ') + count(row.cachedProofs) : '') +
          (row.added ? t(' · 补证 ', ' · Added ') + count(row.added) : ''));
        const sources = { proofDirect: t('本轮搜索', 'This search'), proofChild: t('子局回推', 'From child'),
          proofExtra: t('合并补证', 'Merged proof'), proofCached: t('复用证明', 'Cached proof') };
        for (const p of row.proofs) {
          const key = row.origins?.[p.index];
          if (p?.proven && Object.hasOwn(proofs, p.proofType)) out.push(coord(p.index) + ' · ' +
            label(p.proven, p.proofType) +
            (p.proofType === 'exact' && Array.isArray(p.pv) ? ' · ' + p.pv.length + t(' 手', ' plies') : '') +
            (Object.hasOwn(sources, key) ? ' · ' + sources[key] : '') +
            (Object.hasOwn(proofs, p.childType) && p.pv?.length > 1 ?
              t(' · 子局应手 ', ' · Child reply ') + coord(p.pv[1]) + ' · ' + proofs[p.childType] : '') +
            (Array.isArray(p.pv) ? '　' + p.pv.map(coord).join(' → ') : '') +
            (Array.isArray(p.virtualWitness?.pv) ? t(' · 虚连接示例 ', ' · Virtual connection example ') +
              p.virtualWitness.pv.map(coord).join(' → ') : ''));
        }
      }
      return out.map(item => '<small>' + item + '</small>').join('');
    }

    function temporaryOrigins(list) {
      if (!Array.isArray(list) || !list.length) return t('关联局面，预算未知', 'Related position, budget unknown');
      return list.map(item => (item?.kind === 'branchSource' ? t('其他分支', 'Another branch') :
        item?.kind === 'liveSource' ? t('当前分析', 'Live analysis') : t('复用同局面分析', 'Reused position analysis')) +
        ' ' + number(item?.budgetMs) + ' ms').join(' · ');
    }

    function changes(row) {
      const check = row.recheck;
      const verdict = w => [1, 2].includes(w) ? player(w) + t('必胜', ' wins with best play') : t('待核实', 'Unverified');
      const extra = check && Object.hasOwn(reviewReasons, check.reason) ? '<small>' +
        t('追加复查', 'Recheck') + ' · ' + reviewReasons[check.reason] + ' · ' + number(check.budgetMs) + ' ms · ' +
        coord(check.initialBest) + ' → ' + coord(check.finalBest) +
        (Number.isInteger(check.initialDepth) ? ' · ' + t('深度 ', 'Depth ') + number(check.initialDepth) +
          ' → ' + number(check.finalDepth) : '') +
        (check.initialWinner !== check.finalWinner ? ' · ' + verdict(check.initialWinner) + ' → ' + verdict(check.finalWinner) : '') +
        (check.kept ? t(' · 保留原结果', ' · Kept prior result') : '') + '</small>' : '';
      const time = ms => ms === 0 ? t('沿用局面证明', 'Shared position proof') : number(ms) + ' ms';
      const temporary = row.temporary ? '<small>' + t('临时依据', 'Page-only evidence') + ' · ' +
        temporaryOrigins(row.temporary) + (row.budgetMs ? ' · ' + t('报告所用分析 ', 'Report search ') +
          time(row.budgetMs) : '') + '</small>' : '';
      const pick = (h, index, ms) => coord(index) +
        (row.temporary && !h?.manual && h?.budgetMs === h?.nextBudgetMs ? '' : ' (' + time(ms) + ')');
      return ledger(row) + extra + temporary + (Array.isArray(row.history) ? row.history.map(h =>
        '<small>' + (h?.manual ? t('手动深算', 'Manual review') : t('证明更新', 'Proof update')) +
        (h?.reusedPosition ? t(' · 复用同局面分析', ' · Reused position analysis') : '') +
        ' · ' + pick(h, h?.index, h?.budgetMs) + ' → ' + pick(h, h?.next, h?.nextBudgetMs) +
        (h?.winner !== h?.nextWinner ? ' · ' + verdict(h?.winner) + ' → ' + verdict(h?.nextWinner) : '') + '</small>').join('') : '');
    }

    function coverage(c) {
      if (!c) return '';
      const rate = Math.round(100 * count(c.rated) / (count(c.total) || 1));
      const title = t('计分覆盖率', 'Graded share') + ' ' + count(c.rated) + '/' + count(c.total) + ' · ' + rate + '%';
      return '<section class="coverage">' + heading(t('证据分布', 'Evidence'), title) +
        '<dl class="metrics">' + Object.keys(confidence).map(k => metric(confidence[k], count(c[k]))).join('') +
        '</dl><p>' + t('已证中仅确认保胜', 'Wins without a confirmed shortest distance') +
        ' · ' + count(c.preserved) + '</p></section>';
    }

    function auditPanel(a) {
      if (!a?.total) return '';
      const v = report.verification;
      const temp = report.temporary;
      return '<section class="coverage">' + heading(t('实战着核验', 'Played moves'),
        auditLabels.confirmed + ' ' + count(a.confirmed) + '/' + count(a.total)) +
        '<p>' + t('按实战落子后的胜负统计，不含换边决策。', 'Outcomes after actual placements, excluding swap decisions.') + '</p>' +
        (temp ? '<p>' + t('批次已证 ', 'Verified in batch ') + count(temp.confirmed) +
          t(' · 本页补证 +', ' · Verified on this page +') + count(temp.added) +
          t(' · 未写入批次的更新 ', ' · Updates outside the batch ') + count(temp.updated) +
          ' · ' + temporaryOrigins(temp.sources) + '</p>' : '') +
        (v ? '<p>' + t('实战着直接证明 ', 'Direct proof ') + count(v.directPlayed) +
          t(' · 前后均已证 ', ' · Both positions proven ') + count(v.bothKnown) +
          t('。直接证明不含复用，两项可重叠。', '. Direct proofs exclude reuse. A move can count toward both.') + '</p>' : '') +
        ['unsettled', 'disputed'].map(key => '<p>' + auditLabels[key] + ' ' + count(a[key]) + '　' +
          rows.map((r, i) => r.moveStatus === key ? '<a href="#move-' + (i + 1) + '">#' +
            (i + 1) + ' ' + coord(r.move) + '</a>' : '').filter(Boolean).join(' · ') + '</p>').join('') + '</section>';
    }

    function finalBoard(r) {
      if (!r) return '';
      const verdict = r.winner === 1 || r.winner === 2 ? player(r.winner) + t('必胜', ' wins with best play') :
        Object.hasOwn(confidence, r.confidence) ? confidence[r.confidence] : dash;
      const budget = r.shared && !r.budgetMs ? t('沿用局面证明', 'Shared position proof') :
        t('预算 ', 'Budget ') + number(r.budgetMs) + ' ms';
      const best = Array.isArray(r.pv) && r.pv.length ? r.pv.map(coord).join(' → ') : coord(r.best);
      const withdrawn = !r.winner && r.refuted?.includes(r.rawBest);
      return '<section class="final">' + heading(t('最终局面', 'Final position') + ' · #' + count(r.step),
        (withdrawn ? t('快评 · ', 'Static · ') : '') + t('红方视角 ', 'Red perspective ') + number(r.winner || withdrawn ? r.score : r.searchScore ?? r.score)) +
        '<b>' + (r.fallback ? t('榜外备选　', 'Outside shortlist　') : player(r.side) + t('下一手　', ' to play　')) + best + '</b><small>' + verdict +
        ' · ' + budget + (r.budgetMs ? t(' · 深度 ', ' · Depth ') + count(r.depth) : '') +
        (r.limited ? t(' · 主线程降级', ' · Main-thread fallback') : '') + '</small>' +
        changes(r) + '</section>';
    }

    function move(row, i) {
      const step = i + 1;
      const g = row.grade;
      const estimate = row.estimateGrade;
      const label = estimate === 0 ? t('首选', 'Top pick') : grades[estimate];
      const grade = Number.isInteger(g) && grades[g] ? dot(g) + grades[g] :
        Number.isInteger(estimate) && label ? t('参考 · ', 'Est. · ') + label : sources.unrated;
      const source = Object.hasOwn(sources, row.source) ? sources[row.source] : dash;
      const proof = row.source === 'proof' && Object.hasOwn(proofs, row.proofType) ?
        ' · ' + proofs[row.proofType] : '';
      const why = Object.hasOwn(reasons, row.reason) ? reasons[row.reason] : dash;
      const swing = row.flag === 'swing' ? ' · ' + t('评分突变', 'Score swing') : '';
      const checked = Number.isFinite(row.budgetMs) && row.budgetMs >= 0;
      const depth = checked || row.depth > 0 ? ' · ' + t('深度 ', 'Depth ') + count(row.depth) : '';
      const budget = row.budgetMs === 0 && !row.depth ? t(' · 沿用局面证明', ' · Shared position proof') :
        checked ? ' · ' + t('预算 ', 'Budget ') + row.budgetMs + ' ms' : '';
      const limit = row.limited ? ' · ' + t('主线程降级', 'Main-thread fallback') : '';
      const certainty = Object.hasOwn(confidence, row.confidence) ? ' · ' + confidence[row.confidence] : '';
      const events = [row.missedWin && t('漏掉一步胜', 'Missed win'),
        row.missedBlock && t('漏防', 'Missed block'), row.lostWin && t('胜局转败', 'Win lost')].filter(Boolean);
      const history = Number.isFinite(row.before) && Number.isFinite(row.after) ?
        `<small>${t('局势', 'Position')}　${row.before} → ${row.after}</small>` : '';
      const turns = Array.isArray(row.iterations) ? row.iterations.map(it =>
        'd' + count(it?.depth) + ' ' + coord(it?.index) + ' (' + number(it?.score) + ')').join(' → ') : '';
      const connections = (indices, caption) => Array.isArray(indices) && indices.length ?
        `<small>${caption}　${indices.map(coord).join(' / ')}</small>` : '';
      const pair = row.source === 'deep' ? ` (${number(row.bestScore)} / ${number(row.playedScore)})` : '';
      const extra = row.move === row.best ? '' : line(t('实战变化', 'Played line'), row.playedPv, row.move);
      const recheck = changes(row);
      const distance = Number.isInteger(row.fasterDistance) && Number.isInteger(row.afterDistance) ?
        '<small>' + t('已知更快胜线', 'Known faster win') + ' ' + coord(row.best) + ' · ' + count(row.fasterDistance) +
        t(' 手，实战 ', ' plies, played ') + coord(row.move) + ' · ' + count(row.afterDistance + 1) +
        t(' 手。全局最短胜距待定，本手不计分。', ' plies. Fastest win unknown. No grade.') + '</small>' :
        Number.isInteger(row.beforeDistance) && Number.isInteger(row.afterDistance) ?
        '<small>' + t('最优手数', 'Optimal plies') + ' ' + count(row.beforeDistance) + ' · ' +
        t('实战手数', 'Played plies') + ' ' + count(row.afterDistance + 1) +
        (row.lossOfTempo > 0 ? ' · ' + (row.afterDistance + 1 > row.beforeDistance ?
          t('延迟获胜', 'Win delayed') : t('缩短防守', 'Defense shortened')) + ' ' +
          count(row.lossOfTempo) + t(' 手', ' plies') : '') + '</small>' : '';
      return `<tbody id="move-${step}"${keys.has(step) ? ' class="flagged"' : ''}>
        <tr><td>${step}</td><td class="played ${side(row.side)}">${player(row.side)} ${coord(row.move)}${Object.hasOwn(auditLabels, row.moveStatus) ? `<small>${auditLabels[row.moveStatus]}</small>` : ''}</td>
          <td>${coord(row.best)}</td><td>${grade}</td><td>${number(row.gap)}</td><td>${duration(row.ms)}</td>
          <td><b>${source}${depth}${proof}${swing}${certainty}</b><small>${why}${pair}${budget}${limit}</small>
            ${events.length ? '<small>' + events.join(' · ') + '</small>' : ''}${history}${distance}${recheck}
            ${turns ? '<small>' + t('逐层首选', 'Iteration leaders') + '　' + turns + '</small>' : ''}
            ${connections(row.carrier, t('虚连接所需空格', 'Carrier'))}
            ${connections(row.mustPlay, t('防守交集', 'Mustplay'))}
            ${line(t('推荐变化', 'Recommended line'), row.pv, row.best)}${extra}</td></tr>
        ${memo(step)}</tbody>`;
    }

    const rules = swap ? t('已换边', 'Sides swapped') :
      pieRule ? t('启用换边', 'Pie rule on') : t('不换边', 'Pie rule off');
    const legend = grades.map((g, i) => `<span>${dot(i)}${g} ${total(1, i) + total(2, i)}</span>`).join('');
    const plot = Array.from({ length: rows.length + 1 }, (_, i) => Number.isFinite(scores[i]) ? scores[i] : 0);
    const clock = peak ? rows.map((r, i) => {
      const height = Number.isFinite(r.ms) && r.ms > 0 ? Math.max(2, r.ms / peak * 100) : 0;
      return `<i class="${side(r.color)}" style="height:${+height.toFixed(2)}%" title="#${i + 1} · ${duration(r.ms)}"></i>`;
    }).join('') : '';
    const focus = key ? `<strong>${t('优先复盘', 'Review first')}</strong>
      <a href="#move-${highlight}">#${highlight} · ${player(key.side)} ${coord(key.move)}${
      coord(key.best) !== dash && key.best !== key.move ? ' → ' + coord(key.best) : ''}</a>` : '';
    const links = [...keys].filter(i => i !== highlight).map(i => `<a href="#move-${i}">#${i}</a>`).join('');
    const start = memo(0);
    const headers = t(['#', '实战', '推荐', '评级', '分差', '用时', '来源与说明'],
      ['#', 'Played', 'Best', 'Grade', 'Gap', 'Time', 'Basis and explanation']);
    return `<!doctype html>
<html lang="${t('zh-CN', 'en')}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>HexAxis · ${title}</title><style>${css}</style>
</head>
<body><main>
  <header>
    <div><b class="brand"><svg aria-hidden="true" width="31" height="22" viewBox="0 0 31 22">
      <path d="M5 0H14L19 8L14 16H5L0 8Z" fill="#cf432e"/>
      <path d="M17 6H26L31 14L26 22H17L12 14Z" fill="#285ecc"/></svg>HexAxis v2.9.2</b>
      <h1>${title}</h1></div>
    <p>${size} × ${size}　·　${rows.length} ${t('手', 'moves')}　·　${rules}<br>
      ${deep ? t('深度复盘', 'Deep review') : t('快速复盘', 'Quick review')}</p>
  </header>
  <section class="summary">${summary(1)}${summary(2)}</section>
  <div class="legend">${legend}</div>
  ${coverage(report.coverage)}
  ${auditPanel(report.audit)}
  ${swap ? `<p>${t('统计和用时按最终执色归属，实战栏按落子时的颜色显示。',
    'Totals and times use final colors. Played moves show colors at the time.')}</p>` : ''}
  <figure>
    ${heading(t('局势走势', 'Evaluation'), t('正值红优　负值蓝优　金点为关键手',
      'Positive favors Red · Negative favors Blue · Gold marks key moves'))}
    ${chart(plot, keys, t('红方视角的局势评分', 'Evaluation from Red’s perspective'), searchScores, proofScores)}
    <p>${t('红蓝实线为原始快评，青色虚线与圆点为搜索结果。未搜索处留空。菱形标出已证胜负（±98）和实际连通（±100）。',
      'Red and blue show the original static evaluation. Teal dashes and dots show search results, with gaps for missing analysis. Diamonds mark proven outcomes (±98) and connections (±100).')}</p>
  </figure>
  <figure>
    ${heading(t('逐手用时', 'Time per move'), peak ?
      t('最长 ', 'Longest ') + duration(peak) : t('无计时数据', 'No times recorded'))}
    ${clock ? `<div class="clock">${clock}</div>` : ''}
  </figure>
  ${finalBoard(report.tail)}
  ${keys.size ? `<aside class="key">${focus}${links ?
    `　${t('关键手', 'Key moves')}${links}` : ''}</aside>` : ''}
  ${heading(t('逐手分析', 'Move analysis'), t('分差为推荐评分减实战评分',
    'Gap = recommended score − played score'))}
  <div class="details"><table>
    <thead><tr>${headers.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead>
    ${start ? `<tbody>${start}</tbody>` : ''}${rows.map(move).join('')}
  </table></div>
  <footer>
    ${t('准确度只计入精解、明确的胜负变化与一步攻防。仅保胜但未知最短胜距、无法兼防、估算和开局不计分。稳定估算仍可能被后续搜索推翻。',
      'Accuracy includes exact decisions, proven reversals and forced tactics. Estimates, openings and uncertain moves are excluded, as are unranked wins and unavoidable immediate losses. Stable estimates can still change.')}
    ${t('准确度按六档评级取平均值（100、95、85、65、35、0），不含未评级手。按落子数等分前、中、后三段。',
      'Accuracy averages graded moves (100, 95, 85, 65, 35, 0), excluding ungraded moves. Phases divide stone placements into thirds.')}
    ${t('一步快评与搜索分差使用不同尺度，不能直接比较。局势评分不代表胜率。横线表示无数据或不适用。',
      'One-ply and search gaps use different scales. Evaluation is not a win probability. A dash means unavailable or inapplicable.')}
    ${deep ? t('搜索分差按 95 × tanh(分差 / 440) 换算后评级。',
      'Search gaps are graded on a scale of 95 × tanh(gap / 440).') : ''}
  </footer>
</main></body></html>`;
  }

  const api = Object.freeze({ html });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.HexExport = api;
})();
