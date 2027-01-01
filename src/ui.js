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
    leadCount: ['各深度首选', 'Led at depths'],
    swapContinue: ['首子保持红色，交换后仍由蓝方落子。', 'The red stone stays put. Blue moves next.'],
    links: ['证明', 'Proof'], routeProof: ['虚连接区域', 'Carrier'], mustDefend: ['必要防守区', 'Mustplay'],
    noProof: ['当前没有可标出的虚连接或防守交集。', 'No virtual connection or mustplay area to show.'],
    proofHelp: ['圆点标出虚连接所需空格，连线两端可互相应对。金框标出需要防守的区域。', 'Dots mark the carrier. Linked cells are paired replies. Gold outlines mark possible defenses.'],
    verifyTurns: ['重点复查', 'Recheck'], revisiting: ['复查关键手', 'Rechecking'],
    verifyHelp: ['最多复查四处，每处最高 2,000 ms。优先核对冲突，同级时优先检查可能丢胜的局面。', 'Recheck up to four positions at up to 2,000 ms each. Conflicts come first. Possible missed wins break priority ties.'],
    verifyingEnd: ['核验末局', 'Checking final board'], tailChecked: ['已核验末局', 'Final board checked'],
    verifiedExtra: ['追加复查', 'Rechecks'], localCopy: ['已保存到本机', 'Saved locally'],
    archiveConflict: ['其他标签页已更改这份复盘，当前结果仅留在本页。刷新可查看最新保存版本。', 'Another tab changed this review. This copy stays in this tab. Reload for the latest saved version.'],
    proof_forcedLoss: ['上一步已证必败', 'Forced loss before this move'],
    rawDecision: ['原始搜索', 'Original search'], finalDecision: ['最终推荐', 'Final choice'],
    beforeProof: ['落子前', 'Before'], afterProof: ['落子后', 'After'],
    distanceConflict: ['精解手数冲突，暂停评级', 'Conflicting distances · grading withheld'],
    fromPosition: ['依据局面', 'From position'], proofChoices: ['已证着法 · 选择落点查看变化', 'Proven moves · Select a move to inspect its line'],
    proofConflict: ['胜负证据冲突，暂停评级', 'Conflicting evidence · grading withheld'],
    proof_continuation: ['后续局面证明', 'Proven continuation'],
    coverage: ['证据分布', 'Evidence'], finalBoard: ['最终局面', 'Final position'],
    coverageHint: ['按证据筛选逐手分析', 'Filter moves by evidence'],
    coverageRate: ['计分覆盖率', 'Graded share'],
    redView: ['红方视角', 'Red perspective'], nextPlay: ['下一手', 'Next move'],
    applyReview: ['将手动深算应用到报告', 'Apply analysis to report'],
    manualReview: ['手动深算', 'Manual review'], proofUpdate: ['证明更新', 'Proof update'],
    reusedPosition: ['复用同局面分析', 'Reused position analysis'],
    batchConfirmed: ['批次已证', 'Verified in batch'], pageConfirmed: ['本页补证', 'Verified on this page'],
    pageOnly: ['未写入批次的更新', 'Updates outside the batch'],
    branchSource: ['其他分支', 'Another branch'], tempSource: ['临时依据', 'Page-only evidence'],
    linkedSource: ['关联局面，预算未知', 'Related position, budget unknown'],
    repliesProven: ['应手已证', 'Replies proven'], repliesRequired: ['必应', 'Required replies'],
    repliesSkipped: ['未检查', 'Unchecked'], replyLimit: ['应手节点上限', 'Reply node limit'],
    rawPlayed: ['实战着原始估分', 'Original move estimate'],
    refutedLeader: ['原首选已被反驳', 'Original pick refuted'],
    outsidePick: ['榜外备选', 'Outside shortlist'],
    rejectedChoices: ['已被反驳', 'Refuted'],
    playedAudit: ['实战着核验', 'Played moves'],
    confidence_confirmed: ['实战已证', 'Verified'],
    confidence_unsettled: ['实战待证', 'Unverified'],
    confidence_disputed: ['证据冲突', 'Conflicts'],
    confidence_directPlayed: ['实战着直接证明', 'Direct proof'],
    confidence_bothKnown: ['前后均已证', 'Both positions proven'],
    auditHelp: ['选择手数查看依据。直接证明只计本轮求证，可与前后均已证重叠。换色期不计。', 'Select a move to inspect its evidence. Direct proofs exclude reuse and may overlap with proof on both sides. Swap decisions are excluded.'],
    auditSequence: ['按手数查看实战着证据', 'Inspect played moves in order'],
    conflictRelation: ['前后推导', 'Between positions'],
    childReview: ['实战着补查', 'Played move check'],
    childWindow: ['空格', 'open cells'],
    child_time: ['时间用尽', 'Time limit'],
    child_limit: ['节点用尽', 'Node limit'],
    child_incomplete: ['尚未解出', 'Unresolved'],
    fasterLine: ['已知更快胜线', 'Known faster win'],
    fasterHint: ['两条胜线的手数已核实。全局最短胜距待定，本手不计分。', 'Both lines have verified lengths. The fastest win is unknown, so this move is ungraded.'],
    childReply: ['子局应手', 'Child reply'],
    proofDirect: ['本轮搜索', 'This search'],
    proofCached: ['复用证明', 'Cached proof'],
    virtualExample: ['虚连接示例', 'Virtual connection example'],
    agreedOutcome: ['胜方一致', 'Winner agreed'],
    reportSource: ['报告所用分析', 'Report search'], liveSource: ['当前分析', 'Live analysis'],
    sourceChoice: ['搜索来源', 'Search source'],
    sourceHelp: ['切换会重置试走，保留原报告。', 'Switching resets the trial lines and keeps your report intact.'],
    pickChanged: ['首选不同', 'Different picks'],
    proofChild: ['子局回推', 'From child'],
    proofExtra: ['合并补证', 'Merged proof'],
    addedProofs: ['补证', 'Added'],
    sharedProof: ['沿用局面证明', 'Shared position proof'],
    confidence_noChoice: ['无选择', 'Forced loss'],
    confidence_added: ['补证记录', 'Moves with added proofs'],
    confidence_preserved: ['已证保胜', 'Win retained'],
    keptWinHint: ['这手能赢，尚未确认是否最快。暂不计入准确度和最佳着率。', 'This move wins. The fastest route is unconfirmed, so it is excluded from accuracy and best moves.'],
    noChoiceHint: ['对手有多个一步胜点，任何应手都会在下一手输棋。本手不计分。', 'The opponent has several immediate wins. Every reply loses next turn, so this move is ungraded.'],
    distanceBest: ['最优手数', 'Optimal plies'], distancePlayed: ['实战手数', 'Played plies'],
    winDelayed: ['延迟获胜', 'Win delayed'], defenseLost: ['缩短防守', 'Defense shortened'],
    plies: ['手', 'plies'], extra_conflict: ['判断冲突', 'Conflict'], extra_missing: ['实战待证', 'Unproven move'],
    extra_critical: ['关键手', 'Key move'], extra_close: ['候选接近', 'Close scores'],
    extra_unstable: ['首选不稳', 'Unstable leader'], proofMarks: ['已证', 'Proof'],
    extra_distance: ['胜距待证', 'Unverified distance'],
    reviewPoint: ['定位手数', 'Inspect turn'], openPly: ['查看此手', 'See move'],
    archiveHint: ['深算在本机保留最近 8 局。重点复查最多追加 4 个局面。', 'Deep reviews stay on this device for up to 8 games. Recheck revisits up to 4 positions.'],
    memoryOnly: ['本机存储不可用，进度仅保留在本页', 'Storage unavailable. Progress stays in this tab.'],
    previousKept: ['仍显示上次完整报告', 'Showing previous report'], savingReview: ['正在保存', 'Saving'],
    forgetScan: ['清除本局深算', 'Clear this review'],
    preferred: ['搜索首选', 'Search pick'], unstable: ['搜索未稳定', 'Unstable'],
    confidence_opening: ['开局策略', 'Opening'], confidence_exact: ['精解', 'Exact'],
    confidence_proof: ['已证', 'Proven'], confidence_stable: ['稳定估算', 'Stable'],
    confidence_estimate: ['快评参考', 'Estimate'], confidence_uncertain: ['待核实', 'Uncertain'],
    forecast: ['参考', 'Est.'], topPick: ['首选', 'Pick'], staticCurve: ['快评', 'Static'],
    searchCurve: ['深算', 'Search'], bothCurves: ['叠加', 'Both'], curveHeading: ['局势走势', 'Evaluation'],
    curveGuide: ['红方视角 · 虚线为快评，实线为搜索，菱形为已证结果', 'Red perspective · Dashed for static, solid for search, diamonds for proof.'],
    pickHistory: ['逐层首选', 'Leaders'], rankedPV: ['本轮候选', 'Candidate lines'], positionsChecked: ['已核验', 'Verified'],
    countHint: ['仅保胜但未知最短胜距、无法兼防和参考评级均不计分。', 'Unranked wins, unavoidable immediate losses and estimates do not affect accuracy.'],
    deep: ['同深度比较', 'Same-depth comparison'], proven: ['已证保胜', 'Win kept'],
    unverified: ['待核实', 'Uncertain'], proof: ['胜负证明', 'Proven'], tacticalGrade: ['攻防', 'Tactics'],
    unrated: ['未评级', 'Unrated'], missedNow: ['漏掉一步胜', 'Missed win'],
    lostWins: ['胜局转败', 'Wins lost'], missedBlocks: ['漏防', 'Missed blocks'],
    source: ['依据', 'Evidence'], gradeTitle: ['评级与依据', 'Grade / basis'],
    depthGrade: ['同深度', 'Search'], staticGrade: ['快评', 'Static'], exactGrade: ['精确', 'Exact'],
    compare: ['候选对比', 'Compare'], compareHint: ['选择两条路线，按箭头逐手推演。点击空格可改写后续，保存为独立分支。', 'Compare two lines. Step through the replies or click a free cell to try your own continuation. Save either line as a branch.'],
    keepLine: ['另存这条变化', 'Save line'], projected: ['预测', 'Forecast'], manualLine: ['自由推演', 'Custom line'],
    firstMove: ['首着', 'First move'], actual: ['实战着法', 'Played move'], tryBoth: ['上棋盘试走', 'Explore on boards'],
    branchTail: ['从这里继续点选空格', 'Select a free cell to continue'], turnEnd: ['已连通', 'Connected'],
    leftLabel: ['左侧路线', 'Left line'], rightLabel: ['右侧路线', 'Right line'],
    localScore: ['首着评分', 'First move score'], noScore: ['未取得可比分数', 'No comparable score'],
    gapLabel: ['与首选相差', 'Behind best by'], searchUnits: ['搜索分', 'search points'],
    needs: ['最短路缺口', 'Shortest route'], threatAt: ['直接胜点', 'Winning cells'],
    stoppedWin: ['挡住对方的唯一胜点', 'Blocks the only immediate threat at'],
    leavesWin: ['对方下一手可在此取胜', 'Opponent can win next at'],
    showDecision: ['展开分析', 'Show analysis'], lineScore: ['局面变化（红方视角）', 'Position change for Red'],
    chooseDeep: ['整局深算逐手核验，已证胜负优先。无同轮可比分时保留快评来源。', 'Deep review checks each decision. Proofs take priority. Static grades remain marked when a comparable score is missing.'],
    deepScale: ['深算分差按 95 × tanh(分差 / 440) 换算后评级。', 'Search gaps are graded on a scale of 95 × tanh(gap / 440).'],
    buildsFork: ['形成多个直接胜点', 'Creates multiple winning threats'],
    strengthened: ['缩短己方最短路', 'Shortens own route'], cutRoute: ['增加对手最短路缺口', 'Lengthens opposing route'],
    bridgeFix: ['补回受攻击的棋桥', 'Repairs an attacked bridge'],
    virtualKey: ['该落点能建立通向两条目标边的虚连接。', 'This move secures a virtual connection between both goals.'],
    lineProven: ['胜负结论针对首着，改走后续时需重新分析。', 'The verdict covers the first move. Reanalyze edited replies.'],
    lineValue: ['这条变化需要继续核验，可在棋盘上尝试其他应对。', 'Try alternative replies on the board to test this line.'],
    batch: ['整局深算', 'Deep review'], perMove: ['每手预算', 'Per move'],
    batchReady: ['整局快评', 'Quick report'], batchDone: ['深算完成', 'Review complete'],
    batchPaused: ['已暂停', 'Paused'], batchRun: ['逐手分析中', 'Analyzing moves'], pauseScan: ['暂停深算', 'Pause'],
    batchFailed: ['计算中断，已保留进度', 'Interrupted, progress saved'],
    resumeScan: ['继续深算', 'Resume'], resetScan: ['取消深算', 'Cancel'], repeatScan: ['重新深算', 'Run again'],
    exportReport: ['导出报告', 'Export HTML'], includeNotes: ['含批注和收藏', 'Include notes & stars'],
    gapInfo: ['实战与推荐取自同一次搜索，分差以搜索分计。', 'Played and suggested moves are compared within one search. Gaps are in search points.'],
    whyGrade: ['查看分差与变化', 'See loss & line'], evidence: ['分析依据', 'Evidence'],
    knownLegacy: ['发现旧版批注，无法确定所属对局', 'Older note with unknown game origin'],
    copyLegacy: ['复制到本局', 'Copy here'], familyNote: ['批注仅本机可见，同一原谱的分支共享分叉前的批注。', 'Notes stay local. Related lines share their notes before the split.'],
    proof_mustplay: ['强制防守', 'Mustplay'], proof_bridge: ['棋桥证明', 'Bridge proof'],
    budget: ['预算', 'Budget'], limited: ['本次回退上限', 'Fallback cap'], retained: ['保留上次结果', 'Kept previous analysis'],
    proof_terminal: ['已经连通', 'Connected'], proof_exact: ['精确求解', 'Exact solution'],
    proof_tactic: ['战术证明', 'Tactical proof'], proof_virtual: ['虚连接证明', 'Virtual connection'],
    proof_dfpn: ['证明数搜索', 'Proof-number search'], proof_search: ['搜索证明', 'Search proof'],
    report: ['整局报告', 'Report'], tree: ['变化树', 'Tree'], deeper: ['深算', 'Deep scan'],
    scanned: ['已深算', 'Scanned'], scanning: ['深算中', 'Scanning'],
    top: ['最佳', 'Best'], excellent: ['优秀', 'Excellent'], sound: ['好棋', 'Good'],
    slow: ['缓手', 'Inaccuracy'], error: ['失误', 'Mistake'], blunder: ['败着', 'Blunder'],
    exchange: ['交换窗口', 'Swap window'], alreadyLost: ['无法兼防', 'Forced loss'],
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
    formula: ['准确度仅统计已证胜负与一步攻防，按六档评分 100、95、85、65、35、0 取平均值。快评和同深度估算仅供参考，均不计分。准确度不代表胜率。', 'Accuracy averages six grades (100, 95, 85, 65, 35, 0) for proven outcomes and immediate tactics only. One-ply and same-depth estimates are excluded. Accuracy cannot predict win probability.'],
    thirds: ['按落子数三等分。交换规则的前两手与无法兼防的未解局面不计分。', 'Phases split stones into thirds. The first two turns under the swap rule and unresolved multiple threats are ungraded.'],
    swappedStats: ['已换色，统计按玩家最终执色归属。', 'Swapped. Totals follow each player’s final color.'],
    lineCount: ['条线路', 'lines'], mainLine: ['主线', 'Main line'], startNode: ['起点', 'Start'],
    chooseNode: ['横向滚动，点击节点切换局面', 'Scroll horizontally and select a position'],
    variations: ['试走候选', 'Try a candidate'], tryMove: ['试走', 'Try'],
    tryHelp: ['试走将首着另存为双人分支，保留原谱。', 'Try saves the first move in a two-player branch and keeps the original.'],
    waitLine: ['搜索未完成，请返回棋盘重试。', 'Search failed. Return to the board to retry.'],
    annotation: ['局面批注', 'Position notes'], noteHint: ['记录连接思路、关键防守或待验证的变化…', 'Record an idea, a defense or a line to explore…'],
    noteHelp: ['仅勾选时将批注和收藏写入 HTML 报告，棋谱与分享链接始终不含批注。', 'Notes and stars only enter HTML reports when selected. Records and shared links exclude them.'],
    recorded: ['已保存到本机', 'Saved locally'], marked: ['已批注', 'Annotated'],
    title: ['HexAxis · 纵横 | 海克斯棋', 'HexAxis · Play Hex'],
    description: ['在浏览器里与 AI 或朋友下海克斯棋。整局深算定位胜负转折，双棋盘对比不同下法，离线保存复盘报告。',
      'Play Hex against the computer or a friend. Review turning points, compare moves side by side and save an offline report.'],
    language: ['English', '中文'],
    clock1: ['红方用时', 'Red elapsed time'], clock2: ['蓝方用时', 'Blue elapsed time'],
    seconds2: ['2 秒', '2 s'], seconds5: ['5 秒', '5 s'], seconds10: ['10 秒', '10 s'],
    millis350: ['350 毫秒', '350 ms'], millis800: ['800 毫秒', '800 ms'], millis2000: ['2,000 毫秒', '2,000 ms'],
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
    chartLabel: ['局面评分，非胜率', 'Position score'], estimate: ['仅供参考', 'Estimate'], move: ['手', 'Move'],
    choices: ['候选落点', 'Candidates'], played: ['实战', 'Played'], best: ['推荐', 'Best'],
    forced: ['直接取胜', 'Win now'], block: ['必须封堵', 'Forced block'], terminal: ['本局已结束，回退一手查看建议。', 'Game over. Step back for a suggestion.'],
    depth: ['深度', 'Depth'], nodes: ['节点', 'Nodes'], oneNode: ['节点', 'node'], speed: ['节点/秒', 'Nodes/s'], ms: ['用时', 'Time'],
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
  // A link may open a particular translation. Only a manual choice changes
  // the browser preference. Neither becomes part of a game or a shared board.
  function language(value) {
    return /^(en|zh)(-|$)/i.exec(value)?.[1].toLowerCase();
  }
  const requested = language(new URLSearchParams(location.search).get('lang'));
  let en = (requested || language(read('language')) || language(navigator.language)) === 'en';
  const t = key => strings[key][+en];
  function setText(element, key) {
    element.dataset.t = key;
    element.textContent = t(key);
  }
  function label(element, key) {
    element.setAttribute('aria-label', t(key));
    element.title = t(key);
  }
  function translate() {
    document.documentElement.lang = en ? 'en' : 'zh-CN';
    document.title = t('title');
    document.querySelector('meta[name="description"]').content = t('description');
    id('brandName').hidden = en;
    document.querySelectorAll('[data-language]').forEach(button => {
      button.lang = en ? 'zh-CN' : 'en';
      button.textContent = t('language');
    });
    document.querySelectorAll('[data-t]').forEach(x => x.textContent = t(x.dataset.t));
    document.querySelectorAll('[data-label]').forEach(x => label(x, x.dataset.label));
    for (const name of ['help','files']) label(id(name), name === 'help' ? 'rules' : name);
  }
  function toggleLanguage() {
    en = !en;
    save('language', en ? 'en' : 'zh');
    if (requested) {
      const url = new URL(location.href);
      url.searchParams.delete('lang');
      try { history.replaceState(history.state, '', url); } catch { /* Local file URLs may be read-only. */ }
    }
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
  // Native modal dialogs make the top bar inert. Give every dialog the same
  // control without closing it, submitting its form or pausing a review.
  document.querySelectorAll('dialog > .heading .close').forEach(close => {
    const button = id('lang').cloneNode(false);
    button.removeAttribute('id');
    close.before(button);
  });
  document.querySelectorAll('[data-icon]').forEach(x =>
    x.insertAdjacentHTML('afterbegin', icon(x.dataset.icon)));
  id('sizes').innerHTML = [5, 7, 9, 11, 13].map(n =>
    '<label><input type="radio" name="size" value="' + n + '"><span>' + n + '×' + n + '</span></label>').join('');
  id('theme').onclick = toggleTheme;
  theme(read('theme') === 'dark');
  translate();
  globalThis.HexUI = { id, t, setText, icon, label, read, save, toggleLanguage };
})();
