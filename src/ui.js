(() => {
  'use strict';
  // Paths share a 24 × 24 view box.
  const paths = {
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
    title: ['HexAxis · 纵横 | 海克斯棋', 'HexAxis · Play Hex'],
    rules: ['玩法', 'Rules'], files: ['棋谱', 'Records'], lang: ['Switch to English', '切换到中文'],
    theme: ['切换明暗主题', 'Toggle theme'], numbers: ['显示手数', 'Move numbers'],
    focus: ['专注模式', 'Focus mode'], close: ['关闭', 'Close'], board: ['海克斯棋盘', 'Hex board'],
    moves: ['落子记录', 'Move history'], empty: ['落子后，棋谱将在这里显示', 'Your moves will appear here'],
    goal1: ['连接上下', 'Top–bottom'], goal2: ['连接左右', 'Left–right'],
    undo: ['悔棋', 'Undo'], hint: ['提示', 'Hint'], swap: ['交换颜色', 'Swap'], swapped: ['已交换执子颜色', 'Players swapped colors'],
    first: ['回到开局', 'First position'], last: ['跳至最新一手', 'Last position'],
    prev: ['上一手', 'Previous move'], next: ['下一手', 'Next move'], play: ['播放棋谱', 'Replay moves'], pause: ['暂停', 'Pause'],
    branch: ['从这里续下', 'Play from here'], branchText: ['续下会舍弃这一步之后的记录。你可以先导出完整棋谱，保留原来的走法。', 'Continuing will discard later moves. Export the complete record first to keep the original line.'],
    live: ['返回最新', 'Go to end'], new: ['新对局', 'New game'], again: ['再来一局', 'Rematch'],
    mode: ['对弈模式', 'Opponent'], ai: ['人机对弈', 'Play vs AI'], local: ['双人对弈', 'Two players'],
    size: ['棋盘大小', 'Board size'], level: ['AI 难度', 'AI level'], side: ['你的执子', 'Your color'],
    red: ['红方先手', 'Red · First'], blue: ['蓝方后手', 'Blue · Second'],
    easy: ['入门', 'Easy'], normal: ['进阶', 'Standard'], hard: ['挑战', 'Hard'],
    pie: ['交换规则', 'Swap rule'], pieText: ['红方落下第一子后，后手可选择交换颜色。首子留在原位，接下来仍由蓝方落子。', 'After the first move, the second player may trade colors. The red stone stays put and blue plays next.'],
    replace: ['开启新棋局会替换当前记录，想保留时请先导出。', 'A new game replaces your current record. Export it first to keep it.'],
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
    victory: ['你赢了', 'You win'], defeat: ['电脑获胜', 'AI wins'],
    advice: ['建议落子', 'Try'], adviceSwap: ['建议交换颜色', 'Consider swapping'], vacant: ['空位', 'Empty'],
    name1: ['红方', 'Red'], name2: ['蓝方', 'Blue'], failed: ['引擎暂不可用，可切换至双人模式', 'AI unavailable. Try two-player mode.']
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
