<p align="center">
  <a href="https://yufeiwang-cn.github.io/HexAxis/"><img src="docs/cover.svg" alt="HexAxis · 纵横 | 海克斯棋" width="100%"></a>
</p>

<p align="center">
  <strong>红方纵贯，蓝方横连。两条路，只有一条能走到底。</strong>
</p>

<p align="center">
  <a href="https://yufeiwang-cn.github.io/HexAxis/"><strong>开始对弈 ↗</strong></a>　·　
  <a href="https://yufeiwang-cn.github.io/HexAxis/?puzzle=1"><strong>挑战第 27 手</strong></a>　·　
  <a href="https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&amp;analysis=11"><strong>体验复盘</strong></a>　·　
  <a href="https://github.com/YufeiWang-cn/HexAxis/archive/refs/tags/v1.3.0.zip">离线版 v1.3.0</a>　·　
  <a href="README.en.md">English</a>
</p>

**HexAxis · 纵横** 是一款在浏览器里运行的海克斯棋（Hex）对弈与复盘工具。和 AI 下完一局，沿着评分曲线找到局势逆转的那一手，另开分支，看看换个落点会发生什么。规则判定、搜索和复盘都由你的设备完成。

**Axis** 指向棋盘上的两条轴。中文名取意“合纵连横”。在这张菱形棋盘上，连起自己的两端，也就切断了对手的去路。

## 第 27 手，你会下在哪里？

红方先手，目标是连通上下两条红边。蓝方要连通左右两条蓝边。只有共用一条边的同色棋子才相连。棋子落定后不能移动，也不能被吃掉。

下面这盘 9 × 9 的棋，双方各走了 13 手。**现在红方只差一手，蓝方也一样。** 试着沿两种颜色各走一遍，找出那个既能接通自己、又能封住对手的空格。

[![点击进入互动残局。红方行棋，蓝方最后一手落在 E8，白圈标记最近落子。](docs/puzzle.png)](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1)

<p align="center"><a href="https://yufeiwang-cn.github.io/HexAxis/?puzzle=1"><strong>在棋盘上试一手</strong></a>　·　<a href="docs/center.json">查看内置示例 JSON</a></p>

<details>
<summary><strong>展开答案与胜负路径</strong></summary>

**红下 E5。** 它恰好补上了 E4 与 D6 之间的缺口。

- 红方从上到下走通了 `F1 → F2 → F3 → E4 → E5 → D6 → D7 → C8 → C9`。
- 假如红方走别处，蓝方就能在 E5 将 `A6 → B6 → C6 → D5` 与 `F5 → G4 → H4 → I3` 接成一线。

测试会对这个局面的每一个空格分别试下红子和蓝子，验证两方都只有这一个即时制胜点。

![深色主题下，白线标出红方的获胜路径](docs/night.png)

</details>

## v1.3.0 · 从局势曲线走回棋盘

[打开第 11 手的分析面板](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&analysis=11)。此时轮到蓝方，实战选择了 B6。点击「热力图」里的候选，看看 AI 把注意力放在了哪里。再点击曲线下方的 **#24 · 漏防**，棋盘会停在蓝方落子之前。分别切换「红路」和「蓝路」，看看两条路线在哪里相遇。

[![第 11 手后的局面分析。右侧显示整局评分、实战 B6、候选落点及主变化，蓝色数字标出候选排名。](docs/analysis.png)](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&analysis=11)

| 你想知道什么 | 在分析面板里怎么看 |
| --- | --- |
| 哪一方更接近胜利？ | 曲线上方偏红，下方偏蓝。分数来自连接距离、备用路线和棋桥的静态评估，**不代表胜率**。只有已经连通才记为 ±100。 |
| 哪一手值得重看？ | 点击曲线跳转，或用 ← →、Home、End 定位。金点标出错过一步胜、漏掉唯一封堵点，以及双方优势互换且评分变化至少 30 分的位置。 |
| 实战还有其他选择吗？ | 「热力图」展示最多 5 个候选，颜色深浅表示排名。实战与候选相同时显示 ✓。「变化」用空心棋子预演首选线路。 |
| 最短路线还缺几颗子？ | 「红路」和「蓝路」各绘出一条所需空格最少的通路。它假设对手不会再封堵，适合寻找交点。 |
| 想沿另一条路线走下去？ | 在历史局面选择「从这里续下」。新分支保留此前的走法和用时，原谱的后续落子依然可查。点「返回原谱」即可对照。 |

截图展示了一条从示例继续走到第 28 手的变化。互动链接停在同一局面的第 11 手，后续保留到第 26 手，最后两步留给你尝试。

## 对弈、保存与分享

<table>
<tr>
<td width="72%" valign="top"><img src="docs/review.png" alt="手数标记与逐手回放，当前为第 26 手，后续两手保留在原谱"><br><strong>逐手复盘</strong>　选择任意一手回看，或播放整局。点击 # 显示手数。</td>
<td width="28%" valign="top"><img src="docs/phone.png" alt="竖屏对局，棋盘与落子记录上下排列"><br><strong>手机竖屏</strong>　轻触落子，向下查看记录。</td>
</tr>
</table>

- **人机与双人**　默认 11 × 11，可选 5、7、9、11、13 路棋盘和三档难度。两个人也可以共用一台设备。开启交换规则后，第二位玩家可在第一子落定后交换双方颜色。
- **操作与计时**　点灯泡获取提示。Tab 聚焦棋盘后，方向键选格，Enter 或空格落子，Esc 退出专注或分析。分析、回看、弹窗及切出页面时暂停当前回合计时。
- **最近对局**　在「棋谱」里找回最多 20 局。旧版存档可自动迁移，跨标签页的冲突会另存分支。示例和分享局面单独打开。浏览器拒绝保存时会提示「仅本页」，请在关闭页面前导出重要棋局。
- **分享局面**　将棋盘停在想讨论的那一手，再点「分享当前局面」。链接的 `#pos=` 部分包含盘面尺寸、换色规则和截至当前手的全部走法，持有链接的人都能还原这些信息。后续走法和计时不会带入链接。
- **导出整局**　JSON 会保留所选棋谱的完整走法，包括回看位置之后的落子。它不含玩家身份、计时和其他分支。清除浏览器数据会移除本地存档，跨设备或长期保留请导出文件。

<details>
<summary><strong>棋谱格式与交换规则</strong></summary>

```json
{
  "format": "hexaxis/1",
  "size": 5,
  "pieRule": true,
  "moves": ["C3", "swap", "B4", "D2"]
}
```

左上角为 A1，列用字母表示，行从 1 开始。示例中，第一位玩家在 C3 落红子，第二位玩家选择交换颜色。C3 仍是红子，接下来第一位玩家改执蓝子，下在 B4。导入后会以双人模式打开。超过 64 KiB 的文件、越界、重复落子、非法换色和终局后续下都会被拒绝。

</details>

## AI 如何识别一座棋桥

两条都只差两步的路线，价值可能完全不同。一条路只要被占住一个狭口就会断，另一条路即使被堵一次，还能从旁边接上。假设两块己方棋之间有两个共同的空邻格，对手占去其一，你仍可走另一个完成连接。这就是棋桥。

| 环节 | 实现 |
| --- | --- |
| 连通性 | 合并已经连成一片的同色棋子。搜索沿一条变化向前时增量更新连通关系，回退时撤销本手的改动。 |
| 局面评估 | 从两条目标边分别扩展，计算最短连接距离，再用需要两个不同前驱的传播方式估计备用路线，同时识别棋桥和断点。 |
| 战术 | 先检查一步取胜与强制封堵，再识别双重威胁，以及两端各有一对独立连接点的桥形。多处威胁并存时，寻找能同时阻止它们的落点。 |
| 搜索 | 迭代加深的 Negamax 配合 Alpha–Beta 剪枝和置换表，优先检查上一轮的主着及曾触发剪枝的走法。根据剩余空格调整候选宽度，保留紧迫的防守和补桥点。 |
| 复盘 | 对首层入选候选分别搜索。面板显示已完成深度、访问节点、每秒节点数与实测耗时。深度 0 表示使用开局策略或初始排序。 |

入门、进阶、挑战的每手目标预算分别是 **65、340、1,170 毫秒**，分析模式为 **800 毫秒**。实际用时和可达深度随设备与局面变化。空位超过 10 个时可能筛掉最佳着法，桥形检测仅覆盖部分虚连接，换色也由启发式规则决定。

网页版会复用空闲的 Web Worker，切换局面会取消未完成的任务。后台线程不可用时改用主线程，搜索预算上限为 650 毫秒。搜索失败后可以重试，轮到电脑时也可切换为双人继续。

## 本地运行与开发

[下载 v1.3.0](https://github.com/YufeiWang-cn/HexAxis/archive/refs/tags/v1.3.0.zip)，解压后双击 `index.html`。游戏使用 JavaScript、HTML、CSS 和 SVG 编写，无需构建、账号或 API 密钥。若要在本机启用后台搜索，可在项目目录运行以下命令，再打开 [localhost:8000](http://localhost:8000/)。

```bash
python -m http.server 8000 --bind 127.0.0.1
```

| 模块 | 可以从这里开始 |
| --- | --- |
| [规则](src/rules.js) · [对局](src/match.js) | 六邻接图、多源 BFS 判胜、换色、悔棋和棋谱校验 |
| [搜索](src/ai.js) · [调度](src/engine.js) · [后台线程](src/worker.js) | 战术检测、限时搜索、任务取消及异常恢复 |
| [会话](src/session.js) · [存档](src/library.js) | 暂停计时、临时局面、分支和跨标签页存档 |
| [复盘](src/review.js) · [面板](src/studio.js) · [棋盘](src/board.js) | 0–1 BFS 路径、评分曲线、候选与 SVG 标记 |

使用 Node.js 22 或更高版本运行 `npm test`，无需安装依赖。[测试集](tests) 通过独立并查集核对小棋盘的 19,767 种状态，使用穷举搜索核对小规模残局，还覆盖五种尺寸的双桥战术、分支存档、分享校验与异常恢复。[查看持续集成结果](https://github.com/YufeiWang-cn/HexAxis/actions/workflows/test.yml)

可选的浏览器测试需要本机安装 Chrome 和 Playwright。它使用临时浏览器上下文和仅监听本机的测试服务。最后一条命令会重新生成 `docs/` 下的五张截图。

```bash
npm install --no-save --package-lock=false playwright
npm run test:browser
npm run screenshots
```

<p align="center"><a href="https://yufeiwang-cn.github.io/HexAxis/"><strong>回到棋盘，开始你的第一局 →</strong></a></p>
