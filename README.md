<p align="center">
  <a href="https://yufeiwang-cn.github.io/HexAxis/"><img src="docs/cover.svg" alt="HexAxis · 纵横 | 海克斯棋" width="100%"></a>
</p>

<p align="center">
  <strong>红方纵贯，蓝方横连。两条路，只有一条能走到底。</strong>
</p>

<p align="center">
  <a href="https://yufeiwang-cn.github.io/HexAxis/"><strong>开始对弈 ↗</strong></a>　·　
  <a href="https://yufeiwang-cn.github.io/HexAxis/?puzzle=1"><strong>挑战第 27 手 ↗</strong></a>　·　
  <a href="https://github.com/YufeiWang-cn/HexAxis/archive/refs/heads/main.zip">下载离线版</a>　·　
  <a href="README.en.md">English</a>
</p>

**HexAxis · 纵横** 是一款在浏览器里运行的海克斯棋（Hex）对弈与复盘工具。你可以跟 AI 下完一局，回到决定胜负的那一手，换个落点，再看整盘棋会怎样改变。规则判定、局面评估和搜索都在你的设备上完成。

名字里的 **Axis** 指向棋盘上的两条轴。中文名取意“合纵连横”。在这张菱形棋盘上，连起自己的两端，也就切断了对手的去路。

## 第 27 手，你会下在哪里？

红方先手，目标是连通上下两条红边。蓝方要连通左右两条蓝边。只有共用一条边的同色棋子才相连。棋子落定后不能移动，也不能被吃掉。

下面这盘 9 × 9 的棋，双方各走了 13 手。**现在红方只差一手，蓝方也一样。** 试着沿两种颜色各走一遍，找出那个既能接通自己、又能封住对手的空格。

[![点击进入互动残局。红方行棋，蓝方最后一手落在 E8，白圈标记最近落子。](docs/puzzle.png)](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1)

<p align="center"><a href="https://yufeiwang-cn.github.io/HexAxis/?puzzle=1"><strong>在棋盘上试一手</strong></a>　·　<a href="docs/center.json">查看原始棋谱</a></p>

<details>
<summary><strong>展开答案与胜负路径</strong></summary>

**红下 E5。** 它恰好补上了 E4 与 D6 之间的缺口。

- 红方从上到下走通了 `F1 → F2 → F3 → E4 → E5 → D6 → D7 → C8 → C9`。
- 假如红方走别处，蓝方就能在 E5 将 `A6 → B6 → C6 → D5` 与 `F5 → G4 → H4 → I3` 接成一线。

测试会对这个局面的每一个空格分别试下红子和蓝子，验证两方都只有这一个即时制胜点。

![深色主题下，白线标出红方的获胜路径](docs/night.png)

</details>

## 一盘棋，三种玩法

| 想做什么 | 怎么玩 |
| --- | --- |
| 和 AI 较量 | 默认 11 × 11，红方先行。可切换先后手、三档难度和五种棋盘尺寸，从 5 × 5 到 13 × 13。 |
| 与朋友面对面 | 在「新对局」选「双人对弈」，共用一台设备。可开启交换规则，第二位玩家看到第一子后，可以选择交换双方颜色。 |
| 研究另一种走法 | 点选落子记录跳到任意一手，用 `#` 显示手数，点击「从这里续下」尝试变化。想保留原棋谱，先导出再续下。 |

<table>
<tr>
<td width="72%" valign="top"><img src="docs/review.png" alt="复盘视图显示每颗棋子的手数和第 26 手的位置"><br><strong>逐手复盘</strong>　用自动播放还原过程，暂停后即可回到关键局面。</td>
<td width="28%" valign="top"><img src="docs/phone.png" alt="手机竖屏对局，棋盘与记录上下排列"><br><strong>移动端</strong>　点按落子，随时回看。</td>
</tr>
</table>

**小技巧**　点击灯泡会标出建议落点。键盘用户可以用 Tab 聚焦棋盘，方向键选格，Enter 或空格落子。专注模式会隐藏侧栏，按 Esc 返回。界面支持中英文和明暗主题。

## AI 怎么判断一手棋的价值

两条都只差两步的路线，价值可能完全不同。一条路只要被占住一个狭口就会断，另一条路即使被堵一次，还能从旁边接上。HexAxis 在搜索中同时考虑**连接距离**与**可替代的路线**。

| 环节 | 实现 |
| --- | --- |
| 建图 | 对每种颜色分别收拢已连成一片的棋子。跨过己方棋链不需要额外落子，搜索可以直接比较边界空格。 |
| 评估 | 从两条目标边分别扩展，计算最短连接距离，再用需要两个不同前驱的传播方式估计备用路线，同时识别棋桥和断点。 |
| 战术 | 先检查一步取胜、必须封堵的威胁，以及能同时留下两个胜点的走法。强制应手可延伸到当前搜索深度之外。 |
| 搜索 | 以迭代加深的 Negamax 配合 Alpha–Beta 剪枝，用置换表复用已搜索的局面。时间耗尽时保留上一次完整迭代的选择。 |

| 难度 | 每手目标搜索时间 | 走法特点 |
| --- | ---: | --- |
| 入门 | 65 ms | 浅层搜索，在非决定性评分中加入随机扰动 |
| 进阶 | 340 ms | 扩展更多候选落点，适合日常对弈 |
| 挑战 | 1,170 ms | 加宽搜索并尝试更深的变化 |

时间是搜索预算，实际用时取决于设备和局面。空位超过 10 个时，引擎会限制候选数量，可能漏掉最佳着法。交换颜色采用独立的启发式判断。网页版在 Web Worker 中搜索，切换局面会取消过期计算。直接打开本地文件时，页面会在主线程执行搜索，并将挑战档预算降为 650 ms。

## 离线运行与棋谱

[下载 ZIP](https://github.com/YufeiWang-cn/HexAxis/archive/refs/heads/main.zip)，解压后双击 `index.html`。不需要安装依赖、注册账号或配置 API 密钥。若要在本机体验后台搜索，可在项目目录运行以下命令，再打开 [localhost:8000](http://localhost:8000/)。

```bash
python -m http.server 8000 --bind 127.0.0.1
```

应用在浏览器本地保存最近一局和界面偏好。示例残局与日常对局分开，点「退出示例」可返回原局。清理浏览器数据会移除存档。跨设备复盘请用「棋谱」导出 JSON，在另一台设备上导入。导入后会以双人模式打开。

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

左上角为 A1，列用字母表示，行从 1 开始。示例中，第一位玩家在 C3 落红子，第二位玩家选择交换颜色。C3 仍是红子，接下来第一位玩家改执蓝子，下在 B4。棋谱只记录棋盘、规则和走法，不含玩家身份或用时。导入时会逐手校验，拒绝越界、重复落子、非法换色和终局后续下。

</details>

## 从代码读懂一盘棋

项目使用 JavaScript、HTML、CSS 和 SVG 编写。页面无需构建。核心模块可直接由 Node.js 加载。

| 模块 | 可以从这里开始 |
| --- | --- |
| [棋盘与规则](src/rules.js) | 六邻接图、多源 BFS 胜负判定、最短获胜路径与棋谱校验 |
| [搜索引擎](src/ai.js) · [后台线程](src/worker.js) | 棋桥、连接距离、战术检测与限时搜索 |
| [对局状态](src/match.js) | 玩家与颜色的映射、换色、计时、悔棋和回放 |
| [界面](src/app.js) · [棋盘渲染](src/board.js) | SVG 坐标、键盘交互、提示和搜索任务取消 |

使用 Node.js 22 或更高版本，在项目目录运行 `npm test`，无需先安装软件包。

[22 项自动化测试](tests) 中，规则测试使用独立的并查集算法核对 1 × 1 到 3 × 3 的全部 **19,767 种棋盘状态**，AI 测试用穷举搜索核对小规模残局。其余检查覆盖交换、悔棋、限时回退、示例题和棋谱往返。[查看持续集成结果](https://github.com/YufeiWang-cn/HexAxis/actions/workflows/test.yml)

<p align="center"><a href="https://yufeiwang-cn.github.io/HexAxis/"><strong>回到棋盘，开始你的第一局 →</strong></a></p>
