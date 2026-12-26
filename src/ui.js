(() => {
  'use strict';
  // Paths share a 24 × 24 view box.
  const paths = {
    zoom: 'M20 20L16 16M18 10.5A7.5 7.5 0 1 1 3 10.5A7.5 7.5 0 1 1 18 10.5M7 10.5H14M10.5 7V14',
    chart: 'M3 3V21H22M6 15L11 9L15 12L21 5M17 5H21V9',
    share: 'M8 11L16 6M8 13L16 18M8 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0M22 5a3 3 0 1 1-6 0a3 3 0 1 1 6 0M22 19a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
    alert: 'M12 3L22 21H2ZM12 10V14M12 17V17.1',
    flag: 'M5 22V4Q9 1 13 4T21 4V14Q17 17 13 14T5 14',
    book: 'M12 6 Q7 3 2 5V20 Q7 18 12 21 Q17 18 22 20V5 Q17 3 12 6V21',
    folder: 'M2 7Q2 4 5 4H9L12 7H20Q22 7 22 9V18Q22 20 20 20H4Q2 20 2 18Z M2 10H22',
    moon: 'M20.5 14A9 9 0 0 1 10 3.5A9 9 0 1 0 20.5 14Z',
    sun: 'M17 12a5 5 0 1 1-10 0a5 5 0 1 1 10 0 M12 1V3M12 21V23M1 12H3M21 12H23M4 4L6 6M18 18L20 20M4 20L6 18M18 6L20 4',
    hash: 'M10 3L6 21M18 3L14 21M4 9H21M3 15H20',
    expand: 'M3 9V3H9M15 3H21V9M21 15V21H15M9 21H3V15',
    shrink: 'M9 3V9H3M15 3V9H21M3 15H9V21M21 15H15V21',
    undo: 'M8 5L3 10L8 15M4 10H15A6 6 0 0 1 15 22H12',
    bulb: 'M9 17V16C9 14 5 13 5 9A7 7 0 0 1 19 9C19 13 15 14 15 16V17Z M10 21H14',
    swap: 'M3 8H21L16 3M21 16H3L8 21',
    branch: 'M6 3V16M9 18A3 3 0 1 0 3 18A3 3 0 1 0 9 18M21 6A3 3 0 1 0 15 6A3 3 0 1 0 21 6M18 9Q18 17 9 18',
    first: 'M5 5V19M18 5L10 12L18 19',
    last: 'M19 5V19M6 5L14 12L6 19',
    prev: 'M15 5L8 12L15 19', next: 'M9 5L16 12L9 19',
    play: 'M6 4L20 12L6 20Z', pause: 'M6 4H9V20H6ZM15 4H18V20H15Z',
    download: 'M12 3V15M7 10L12 15L17 10M4 15V19Q4 21 6 21H18Q20 21 20 19V15',
    upload: 'M12 15V3M7 8L12 3L17 8M4 15V19Q4 21 6 21H18Q20 21 20 19V15',
    plus: 'M12 4V20M4 12H20', x: 'M5 5L19 19M5 19L19 5',
    human: 'M16 8A4 4 0 1 0 8 8A4 4 0 1 0 16 8M4.5 21Q4.5 15 12 15Q19.5 15 19.5 21',
    robot: 'M12 3V6M10 3H14M7 7H17Q20 7 20 10V17Q20 20 17 20H7Q4 20 4 17V10Q4 7 7 7ZM2 12V15M22 12V15M9 12V14M15 12V14',
    grid: 'M12 2L17 5V11L12 14L7 11V5ZM7 11L2 14V20L7 23L12 20V14M17 11L22 14V20L17 23L12 20'
  };
  function icon(name) {
    return '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="' + paths[name] + '"/></svg>';
  }

  const strings = {
    report: ['整局报告', 'Report'], tree: ['变化树', 'Tree'], deeper: ['深算', 'Deep scan'],
    scanned: ['已深算', 'Scanned'], scanning: ['深算中', 'Scanning'],
    top: ['最佳', 'Best'], excellent: ['优秀', 'Excellent'], sound: ['好棋', 'Good'],
    slow: ['缓手', 'Inaccuracy'], error: ['失误', 'Mistake'], blunder: ['败着', 'Blunder'],
    exchange: ['交换窗口', 'Swap window'], alreadyLost: ['无法兼防', 'Undefendable'],
    onePly: ['一步快评', 'One-ply review'], grading: ['逐手评级', 'Move grades'],
    accuracy: ['准确度', 'Accuracy'], agree: ['最佳着率', 'Best moves'], missed: ['错失胜机', 'Wins missed'],
    byPhase: ['分段准确度', 'Accuracy by phase'], rated: ['已评级', 'Graded'],
    phase0: ['前段', 'Early'], phase1: ['中段', 'Middle'], phase2: ['后段', 'Late'],
    clockChart: ['逐手用时', 'Time per turn'], noTimes: ['本局没有用时记录', 'No times recorded'],
    priority: ['建议先看', 'Start here'], allMoves: ['全部', 'All'], keyMoves: ['关键手', 'Key'],
    stars: ['收藏', 'Stars'], star: ['收藏局面', 'Bookmark'], noStars: ['还没有收藏局面', 'No bookmarks yet'],
    noKeys: ['未发现明显转折', 'No clear turning points'],
    jumpBack: ['点击落子，回看落子前的局面', 'Select a move to see the position before it'],
    goAfter: ['转到落子后', 'Go to position after move'],
    method: ['评级方法', 'How grading works'],
    formula: ['准确度是六档评分 100、95、85、65、35、0 的均值，不代表胜率。每手对比全部空格的一步快评，优先使用已解残局与一步攻防。局部深算可能给出不同建议。', 'Accuracy averages the six grades (100, 95, 85, 65, 35, 0). It is not a win probability. One-ply comparisons cover all legal cells, with solved endings and immediate tactics taking priority. Deeper searches can disagree.'],
    thirds: ['按落子数三等分。交换规则的前两手与无法兼防的未解局面不计分。', 'Phases split stones into thirds. The first two turns under the swap rule and unresolved multiple threats are ungraded.'],
    swappedStats: ['已换色，统计按玩家最终执色归属。', 'Swapped. Totals follow each player’s final color.'],
    lineCount: ['条线路', 'lines'], mainLine: ['主线', 'Main line'], startNode: ['起点', 'Start'],
    chooseNode: ['横向滚动，点击节点切换局面', 'Scroll horizontally and select a position'],
    variations: ['试走候选', 'Try a candidate'], tryMove: ['试走', 'Try'],
    tryHelp: ['试走将首着另存为双人分支，保留原谱。', 'Try saves the first move in a two-player branch and keeps the original.'],
    waitLine: ['搜索未完成，请返回棋盘重试。', 'Search failed. Return to the board to retry.'],
    annotation: ['局面批注', 'Position notes'], noteHint: ['记录连接思路、关键防守或待验证的变化…', 'Record an idea, a defense or a line to explore…'],
    noteHelp: ['批注与收藏保存在本机，不随分享链接或棋谱导出。', 'Notes and stars stay in this browser, outside exports and shared links.'],
    recorded: ['已保存到本机', 'Saved locally'], marked: ['已批注', 'Annotated'],
    title: ['HexAxis · 纵横 | 海克斯棋', 'HexAxis · Play Hex'],
    rules: ['玩法', 'Rules'], files: ['棋谱', 'Records'], lang: ['Switch to English', '切换到中文'],
    theme: ['切换明暗主题', 'Toggle theme'], numbers: ['显示手数', 'Move numbers'],
    focus: ['专注模式', 'Focus mode'], close: ['关闭', 'Close'], board: ['海克斯棋盘', 'Hex board'],
    zoom: ['放大棋盘，选点后确认', 'Zoom and confirm moves'],
    place: ['确认落子', 'Place'], cancel: ['取消', 'Cancel'],
    pan: ['拖动棋盘选点', 'Pan and select'],
    moves: ['落子记录', 'Move history'], empty: ['落子后，棋谱将在这里显示', 'Your moves will appear here'],
    goal1: ['连接上下', 'Top–bottom'], goal2: ['连接左右', 'Left–right'],
    undo: ['悔棋', 'Undo'], hint: ['提示', 'Hint'], swap: ['交换颜色', 'Swap'], swapped: ['已交换执子颜色', 'Players swapped colors'],
    first: ['回到开局', 'First position'], last: ['跳至最新一手', 'Last position'],
    prev: ['上一手', 'Previous move'], next: ['下一手', 'Next move'], play: ['播放棋谱', 'Replay moves'], pause: ['暂停', 'Pause'],
    branch: ['从这里续下', 'Branch here'], branchText: ['将当前局面另存为分支。原来的走法会保留在「棋谱」的最近对局中。', 'Save this position as a new branch. The original line stays in your recent games.'],
    live: ['返回最新', 'Go to end'], new: ['新对局', 'New game'], again: ['再来一局', 'Rematch'],
    mode: ['对弈模式', 'Opponent'], ai: ['人机对弈', 'Play vs AI'], local: ['双人对弈', 'Two players'],
    size: ['棋盘大小', 'Board size'], level: ['AI 难度', 'AI level'], side: ['你的执子', 'Your color'],
    red: ['红方先手', 'Red · First'], blue: ['蓝方后手', 'Blue · Second'],
    easy: ['入门', 'Easy'], normal: ['进阶', 'Standard'], hard: ['挑战', 'Hard'],
    pie: ['交换规则', 'Swap rule'], pieText: ['红方落下第一子后，后手可选择交换颜色。首子留在原位，接下来仍由蓝方落子。', 'After the first move, the second player may trade colors. The red stone stays put and blue plays next.'],
    replace: ['最近 20 局保存在此浏览器中。重要棋局请另行导出。', 'Up to 20 recent games are kept in this browser. Export important games.'],
    start: ['开始对弈', 'Start game'], gotIt: ['知道了', 'Got it'],
    how: ['红方先手，双方轮流在空格落子。红连上下，蓝连左右。相邻的同色棋子共用一条边，先连通自己两边的一方获胜。棋子落定后不能移动或吃掉。', 'Red starts. Take turns claiming an empty cell. Red connects top to bottom and blue connects left to right. Stones connect along shared edges. The first unbroken chain wins. Stones cannot be moved or captured.'],
    controls: ['操作与复盘', 'Play & review'],
    keys: ['点击空格落子，或用方向键选格、回车落子。点击记录可回看任意一手。# 显示手数，空心圆标记最近一手，Esc 退出专注模式。', 'Click to place a stone or use arrow keys and Enter. Select a move to review it. # shows move numbers. A ring marks the last stone. Esc exits focus mode.'],
    save: ['导出棋谱', 'Export record'], load: ['导入棋谱', 'Import record'], demo: ['示例棋局 · 中腹争夺', 'Example · Fight for the center'],
    exitDemo: ['退出示例', 'Exit demo'], retry: ['再试一次', 'Retry'],
    fileText: ['棋谱使用 HexAxis JSON 格式。导入后可在双人模式逐手回看或继续对弈。', 'Records use the HexAxis JSON format. Import one to replay or continue in two-player mode.'],
    bad: ['棋谱无效，请检查格式与落子顺序。', 'Invalid record. Check the format and move sequence.'],
    loaded: ['已载入棋谱', 'Record loaded'], review: ['棋局复盘', 'Review'],
    you: ['你', 'You'], bot: ['电脑', 'AI'], p1: ['玩家一', 'Player 1'], p2: ['玩家二', 'Player 2'],
    turn: ['轮到你落子', 'Your turn'], thinking: ['电脑思考中', 'AI thinking'], searching: ['正在分析', 'Analyzing'],
    turn1: ['红方落子', 'Red to play'], turn2: ['蓝方落子', 'Blue to play'],
    win1: ['红方获胜', 'Red wins'], win2: ['蓝方获胜', 'Blue wins'],
    proven1: ['红方必胜', 'Red wins with best play'], proven2: ['蓝方必胜', 'Blue wins with best play'],
    lostWin: ['胜局转败', 'Winning to losing'],
    victory: ['你赢了', 'You win'], defeat: ['电脑获胜', 'AI wins'],
    advice: ['建议落子', 'Try'], adviceSwap: ['建议交换颜色', 'Consider swapping'], vacant: ['空位', 'Empty'],
    name1: ['红方', 'Red'], name2: ['蓝方', 'Blue'], failed: ['搜索未完成', 'Search failed'],
    manual: ['改为双人', 'Two players'], recent: ['最近对局', 'Recent games'],
    memory: ['无法保存到浏览器，当前页面关闭后可能丢失进度。请导出棋谱。', 'Storage unavailable. Export your game before closing this page.'],
    unsaved: ['仅本页', 'Unsaved'], damaged: ['已跳过损坏的存档', 'Skipped damaged records'],
    conflict: ['另一窗口已更新此局，两种走法已分别保存。', 'A different tab updated this game. Both lines were saved.'],
    missing: ['该记录已不在最近对局中', 'Game no longer in recent history'],
    parentMissing: ['原谱已移除或走法已改变，已保留当前分支。', 'The parent game changed or was removed. This branch is still open.'],
    origin: ['返回原谱', 'Parent game'], variation: ['分支', 'Branch'], current: ['当前', 'Current'],
    share: ['分享当前局面', 'Share position'], copy: ['复制链接', 'Copy link'], copied: ['链接已复制', 'Copied'],
    sharing: ['链接包含棋盘大小、换色规则和截至当前手的走法。持有链接的人可以打开局面继续下棋。', 'Anyone with the link can play from this position. It includes the board size, swap rule and moves up to the selected turn.'],
    select: ['已选中链接，请手动复制', 'Link selected. Copy it manually.'],
    exitShare: ['退出分享局', 'Exit shared game'], shared: ['分享局面', 'Shared position'],
    study: ['分析', 'Analyze'], leaveStudy: ['退出分析', 'Exit analysis'], analysis: ['局面分析', 'Analysis'],
    trend: ['局势曲线，左右键切换手数', 'Evaluation graph. Use arrow keys to select a move.'],
    redPlus: ['红优', 'Red'], bluePlus: ['蓝优', 'Blue'], balance: ['均势', 'Even'],
    estimate: ['局面评分，非胜率', 'Position score'], move: ['手', 'Move'],
    choices: ['候选落点', 'Candidates'], played: ['实战', 'Played'], best: ['推荐', 'Best'],
    forced: ['直接取胜', 'Win now'], block: ['必须封堵', 'Forced block'], terminal: ['本局已结束，回退一手查看建议。', 'Game over. Step back for a suggestion.'],
    depth: ['深度', 'Depth'], nodes: ['节点', 'Nodes'], speed: ['节点/秒', 'Nodes/s'], ms: ['用时', 'Time'],
    flow: ['电流', 'Flow'], flowInfo: ['红蓝圆点越大，填入该格对相应一方的连通越重要。', 'Larger dots mark cells carrying more current for that color.'],
    exact: ['残局已解', 'Solved'], cacheHits: ['置换表命中', 'Table hits'], scout: ['窄窗搜索', 'Scout searches'],
    tactical: ['强制变化', 'Forced line'], staticOrder: ['初始排序', 'Initial order'],
    optimal: ['此后最优应对', 'After this move'],
    searchLine: ['预测变化', 'Line'], layers: ['棋盘标记', 'Board overlays'],
    heat: ['热力图', 'Heatmap'], pv: ['变化', 'Line'], route1: ['红路', 'Red'], route2: ['蓝路', 'Blue'],
    heatInfo: ['数字为候选排名，颜色越深，排名越高。', 'Darker cells rank higher. Numbers mark the shortlist.'],
    pvInfo: ['空心棋子为预测走法，不改变实战棋谱。', 'Outlined stones preview the line without changing the game.'],
    routeInfo: ['忽略后续封堵，最短路线还需填', 'Ignoring future blocks, shortest path needs'],
    cells: ['格', 'cells'], blocked: ['已没有可连接的路线', 'No open route remains'],
    missedWin: ['错过一步胜', 'Missed win'], missedBlock: ['漏防', 'Missed block'], swing: ['评分突变', 'Score swing'],
    aiPlayed: ['电脑落子', 'AI played'], opening: ['开局', 'Opening'], swapChoice: ['建议换色。上方为保留原色时的候选。', 'Swap recommended. Alternatives assume no swap.'],
    discovered: ['关键手', 'Key move'], position: ['局面', 'Position']
  };
  const id = name => document.getElementById(name);
  function read(key) {
    try { return localStorage.getItem('hexaxis.' + key); } catch { return null; }
  }
  function save(key, val) {
    try { localStorage.setItem('hexaxis.' + key, val); } catch { /* Storage is optional. */ }
  }
  let en = (read('language') || navigator.language).toLowerCase().startsWith('en');
  const t = key => strings[key][+en];
  function label(element, key) {
    element.setAttribute('aria-label', t(key));
    element.title = t(key);
  }
  function translate() {
    document.documentElement.lang = en ? 'en' : 'zh-CN';
    document.title = t('title');
    id('lang').textContent = en ? '中' : 'EN';
    document.querySelectorAll('[data-t]').forEach(x => x.textContent = t(x.dataset.t));
    document.querySelectorAll('[data-label]').forEach(x => label(x, x.dataset.label));
    for (const name of ['help','files']) label(id(name), name === 'help' ? 'rules' : name);
  }
  function toggleLanguage() {
    en = !en;
    save('language', en ? 'en' : 'zh');
    translate();
  }
  function theme(dark) {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    id('theme').innerHTML = icon(dark ? 'sun' : 'moon');
  }
  function toggleTheme() {
    theme(document.documentElement.dataset.theme !== 'dark');
    save('theme', document.documentElement.dataset.theme);
  }
  document.querySelectorAll('[data-icon]').forEach(x =>
    x.insertAdjacentHTML('afterbegin', icon(x.dataset.icon)));
  id('sizes').innerHTML = [5, 7, 9, 11, 13].map(n =>
    '<label><input type="radio" name="size" value="' + n + '"><span>' + n + '×' + n + '</span></label>').join('');
  id('theme').onclick = toggleTheme;
  theme(read('theme') === 'dark');
  translate();
  globalThis.HexUI = { id, t, icon, label, read, save, toggleLanguage };
})();
