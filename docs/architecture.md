# HexAxis 架构与开发指南

[简体中文主页](../README.md) · [English](architecture.en.md) · [English overview](../README.en.md) · [Development](#development) · [基准与样本](benchmarks.md)

## 一步棋如何进入报告

```mermaid
flowchart TD
  A[棋盘与对局] -->|盘面、行棋方、指定着| B[搜索任务]
  B --> C[候选与原始测量]
  C --> D[证明校验与证据账本]
  D --> E[复盘时间线与评分]
  E --> F[界面与 HTML 报告]
  C --> G[独立复查与手动采纳]
  G --> H[本地归档与恢复校验]
  H --> D
```

| 职责 | 代码入口 | 变更时应保持的约束 |
|---|---|---|
| 规则与对局 | [rules](../src/rules.js) · [match](../src/match.js) · [session](../src/session.js) | 回放前缀确定行棋方、交换权和终局。交换颜色不增加棋子数 |
| 时间与调度 | [schedule](../src/schedule.js) | 分配搜索预算，排列候选着和防守应手。排序及未完成的搜索都不能直接确定胜方 |
| 搜索与求证 | [ai](../src/ai.js) · [search](../src/search.js) · [virtual](../src/virtual.js) · [resistance](../src/resistance.js) | 排序、搜索分值与已证明结果分开。搜索结束后调用方的盘面不变 |
| 工作者与回退 | [engine](../src/engine.js) · [worker](../src/worker.js) · [analyst](../src/analyst.js) · [offline](../src/offline.js) | 新任务替换旧任务，丢弃迟到结果。主线程降级预算最多 650 ms |
| 胜负证据 | [evidence](../src/evidence.js) | 一手胜可以证明存在胜着。一手败只反驳该手。要从子局推导整局必败，必须覆盖所有应对 |
| 复盘与批次 | [deep](../src/deep.js) · [archive](../src/archive.js) · [desk](../src/desk.js) | 区分原始测量、手动采纳、分支借证。删除或替换来源时重建依赖。完成态不得缺少必要测量 |
| 呈现 | [review](../src/review.js) · [report](../src/report.js) · [dashboard](../src/dashboard.js) · [export](../src/export.js) | 同一报告驱动页面和导出。无法核实的诊断不进入展示，合法的独立证明保留 |
| 界面语言 | [ui](../src/ui.js) · [app](../src/app.js) · [desk](../src/desk.js) | 切换语言只更新显示。棋钟、搜索任务和复盘批次继续由原有对象管理，界面语言不进入棋谱、存档键或分享链接 |

### 双语界面与兼容性

页面优先采用链接中的 `?lang=zh-CN` 或 `?lang=en`，其次是浏览器保存的手动选择，最后参考浏览器语言。手动切换会移除链接中的语言参数，保留残局、复盘位置和分享片段。未启用本机存储时仍能在当前页面切换。

新增界面文案在 `src/ui.js` 登记中英文，静态元素用 `data-t` 或 `data-label`，临时消息用 `setText` 保存对应的词条名。复盘弹窗在重绘前记录筛选、曲线和试走位置。HTML 导出使用点击时的语言，批注保留用户原文。v2.9.1 和 v2.9.2 沿用 v2.9.0 的证据格式与跨页通知通道。

## 结果契约

- `analyses[k]` 对应第 k 手之后、`moves[k]` 落子之前的盘面。尚未终局时可以在末手后另有一个测量点。
- `index` 是首选，`played.index` 是实战着。两者各自的 `proven` 表示红胜（1）或蓝胜（2）。没有证明时保留未知。只有 `solved` 配合有效的 `exact` 才能声明最优距离。
- `candidates` 是有限的展示列表。完整的 `proofs` 可以包含榜外落点。保留 `fromChild`、`childSource` 和 `allReplies` 依赖，以便撤销。不能只用一条代表性主变化替换完整应手集。
- `stats.childReview` 是指定着的追加检查。子局仍在同一时间和节点预算内，只有完成必要防守全集或找到有效反驳才能据此证明结果。应手诊断逐项保留落点、方法和胜方，未检查的应手不计入分母。
- 版本化复盘归档只存自身测量和采纳结果。临时补证按当前页面重新计算。测量摘要用于发现不一致，无法保证任意外部构造的数据都真实。JSON 棋局导入不会导入外部搜索证明。

## 重构前的回归检查

| 改动位置 | 优先复跑的检查 |
|---|---|
| 候选排序、探测和续搜 | [调度策略](../tests/schedule.test.cjs)和[中盘调度](../tests/v29-middle.test.cjs)覆盖两种行棋方向、跨预算连续性和短时证明回退 |
| 证据来源、精解、证明作用范围 | [证据账本](../tests/v29-evidence.test.cjs)交换入账顺序，撤销非主线子证，重载被容量淘汰的应手 |
| 恢复、临时补证和跨页同步 | [快照校验](../tests/v29-restore.test.cjs)和[浏览器分支](../tests/v29-browser.cjs)同时检查屏幕与导出内容 |
| 34–36 格预算、证明和诊断 | [逐着补查](../tests/v29-wide.test.cjs)和[分组基准](../tests/strength29.cjs)同时限制证明缺口和计算量 |
| 脚本拆分或加载顺序 | [三入口对照](../tests/v29-contract.test.cjs)从空缓存、复用缓存和独立复查三种状态核对完整搜索结果 |

## v3.0 重构顺序

1. 用 [证明回归](../tests/v29-evidence.test.cjs) 和 [恢复回归](../tests/v29-restore.test.cjs) 固定上面的契约。先分离验证、依赖管理和选择策略，保持现有入口不变。
2. 从复盘界面中提取独立的会话对象，集中处理任务取消、临时来源和跨页失效。用 [跨页测试](../tests/v29-browser.cjs) 约束导出行为。
3. v2.9.2 已将候选探测顺序、时间分配和应手调度提取到 [schedule](../src/schedule.js)。棋盘变更、搜索缓存和证明合并仍由引擎负责。后续修改先用相同的确定性预算对照逐着结果，再做真实浏览器性能测量。保持静态页面、文件打开和后台 Worker 三种入口可用。

## 本地开发与验证

直接解压并打开 `index.html`，或在项目根目录启动静态 HTTP 服务。游戏运行无需额外软件包。开发环境使用 Node.js 22 或以上版本及 Google Chrome。运行 `npm ci` 安装锁定版本的 Playwright。

- `npm test` 覆盖规则、时间管理、证明、缓存复用、回放与存储。`npm run benchmark` 以独立标签检查推荐和证明结果。
- `npm run test:smoke` 检查 HTTP 和本地文件两种入口、分析、候选对比、HTML 导出和跨页失效。`npm run test:browser` 运行包含界面和存储场景的完整浏览器检查。
- `npm run test:language` 默认打开离线入口，在独立的浏览器环境中验证 AI 应手、计时、棋谱、批注、试走和进行中的复盘。将 `HEXAXIS_URL` 设为以斜杠结尾的在线地址，可复测 GitHub Pages。
- `npm run screenshots` 会通过内置演示和生成的棋局更新仓库内的文档图片。提交前逐张核对语言、局面和展示位置。

## Development

HexAxis is a static application. Unzip it and open `index.html`, or serve the project root over HTTP. The game has no runtime package dependencies. The commands below use Node.js 22 or newer. Browser checks use Playwright and an installed Google Chrome.

```sh
npm ci
npm test
npm run benchmark
npm run test:smoke
npm run test:language
npm run test:browser
npm run screenshots
```

- **Unit and integration tests** exercise rules, time management, proof validity, cache reuse, replay and storage. The benchmark checks decisions and certificates against independent synthetic labels.
- **Browser smoke tests** open both HTTP and local file entry points, run analysis, compare alternatives, export HTML and exercise cross-tab invalidation. The longer browser suite adds the complete interface and storage scenarios. The screenshot command updates tracked documentation images using the built-in demo and generated positions.
- **Language checks** run in clean Chrome contexts. The smoke suite covers local HTTP. `npm run test:language` uses the offline entry point by default. Set `HEXAXIS_URL` to the published site URL ending in a slash to run the same checks against Pages. They cover AI replies, clocks, records, annotations, trial lines and active reviews. The presentation layer owns language choices. Record formats and the v2.9.0 review storage keys stay unchanged in v2.9.1 and v2.9.2.
- **Data ownership** stays explicit. A worker supplies a measurement. The ledger merges supported evidence and tracks dependencies. A move can be refuted without proving its entire position lost. The report consumes verified outcomes and keeps estimates separate.
- **Future module boundaries** should leave the public search and replay interfaces intact while extracting evidence validation and session state. The [scheduler](../src/schedule.js) now owns budgets and probe order. The [entry-point contract](../tests/v29-contract.test.cjs) checks the Node engine, HTTP worker and offline worker against one another for cold starts, cache reuse and independent rechecks.

[Benchmark methodology](benchmarks.md#results) · [CI configuration](../.github/workflows/test.yml)
