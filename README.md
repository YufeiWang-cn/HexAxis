<p align="center">
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=zh-CN"><img src="docs/cover.svg" alt="HexAxis · 纵横" width="100%"></a>
</p>

<p align="center"><strong>一盘海克斯棋，简体中文与 English 随时切换。</strong></p>
<p align="center">
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=zh-CN"><strong>中文试玩 ↗</strong></a>　·　
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=en"><strong>Play in English ↗</strong></a>　·　
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=zh-CN&amp;puzzle=1&amp;analysis=11">体验复盘</a>　·　
  <a href="https://github.com/YufeiWang-cn/HexAxis/archive/refs/tags/v2.9.1.zip">下载离线版 v2.9.1</a>　·　
  <a href="README.en.md">English README</a>
</p>

**HexAxis · 纵横** 是一款在浏览器里运行的海克斯棋（Hex）游戏。可以和 AI 对弈，也可以两个人共用一台设备。下完后回到任意一手，并排试走不同路线，或保存离线复盘报告。

点右上角的 **English** 或 **中文** 即可切换，对局和复盘会继续。允许本机存储时，浏览器会记住你的手动选择。上方试玩链接只指定本次打开的语言。

<table>
<tr><th width="50%">简体中文</th><th width="50%">English</th></tr>
<tr>
<td><a href="docs/puzzle.png"><img src="docs/puzzle.png" alt="简体中文界面，9×9 棋盘第 26 手蓝方落在 E8" width="100%"></a></td>
<td><a href="docs/puzzle-en.png"><img src="docs/puzzle-en.png" alt="英文界面，同一 9×9 棋盘第 26 手蓝方落在 E8" width="100%"></a></td>
</tr>
</table>

点图可放大。蓝方刚下在 E8，轮到红方了。用[简体中文](https://yufeiwang-cn.github.io/HexAxis/?lang=zh-CN&puzzle=1)或 [English](https://yufeiwang-cn.github.io/HexAxis/?lang=en&puzzle=1) 接着下这盘棋。

**Axis** 指棋盘上的两条轴。中文名「纵横」取意合纵连横，红方纵贯，蓝方横连。

## 一分钟学会海克斯棋

1. **红先蓝后**。轮到你时，在一个空格放下一颗自己的棋子。落子后不能移动，也不会被吃掉。
2. **共边就相连**。同色棋子只要共用六边形的一条边，就属于同一条连线。
3. **先连通两边就赢**。红方连接上下两条红边，蓝方连接左右两条蓝边。线路可以弯曲，棋局没有平局。
4. **可选交换规则**。第一颗红子落下后，第二位玩家可以选择交换双方颜色。棋子留在原位，接下来由新的蓝方落子。

默认棋盘为 11 × 11。第一次玩可以选 5 × 5 或 7 × 7，熟悉后还有 9、11、13 路棋盘和三档 AI 难度。

## 从对弈到复盘

<table>
<tr>
<td width="50%"><img src="docs/night.png" alt="深色模式下高亮的获胜连线"><br><strong>看清胜负</strong>　终局自动标出获胜路径。深色模式也保留双方目标边的颜色。</td>
<td width="50%"><img src="docs/analysis.png" alt="候选落点与局势曲线"><br><strong>回看关键手</strong>　拖动局势曲线回到某一步，在棋盘上查看 AI 推荐的落点。</td>
</tr>
<tr>
<td><img src="docs/compare.png" alt="两块可以独立试走的棋盘"><br><strong>并排试走</strong>　在左右棋盘分别尝试不同走法，满意的变化可以另存为分支。</td>
<td><img src="docs/flow.png" alt="电流图呈现双方连接的关键格"><br><strong>读懂连接</strong>　打开电流图，圆点越大，那个格子对该颜色的连接越重要。</td>
</tr>
</table>

### 一份能追溯依据的整局报告

[打开示例报告](https://yufeiwang-cn.github.io/HexAxis/?lang=zh-CN&puzzle=1&analysis=23&report=1) · [查看英文界面](docs/review36-en.png)

先看整局快评，再按需启动深度复盘。报告把搜索估计、已证胜负和精确胜距分开显示。点开一手，可以看到当时的推荐、实际落子以及判断依据。落子前最多还剩 **36 个空格**时可追加验证，预算用尽仍无法确定时保留“未证”。

![整局报告中的实战着、应手与胜负依据](docs/review36.png)

<details>
<summary><strong>手机操作、保存与分享</strong></summary>

<p align="center"><img src="docs/phone.png" width="290" alt="手机竖屏对弈">　<img src="docs/detail.png" width="290" alt="放大棋盘后确认落点"></p>

- 手机上可放大棋盘，先选点再确认。最近对局保存在当前浏览器，也可以导入或导出 JSON。
- 分享链接包含截至当前手的走法、棋盘尺寸及交换规则。获得链接的人可以还原这些内容。批注和收藏不会随链接或 JSON 发送。
- HTML 报告使用点击导出时的界面语言，可以独立打开。导出前可选择是否附带批注。
- **升级提示**　v2.9.1 沿用 v2.9.0 的对局、批注和深算快照。语言偏好单独保存在本机，不随棋谱或分享链接传递。

</details>

## 技术实现

| 部分 | 使用的技术 |
|---|---|
| 棋盘与交互 | 原生 JavaScript、SVG、CSS，支持中英文、深浅主题与移动端 |
| AI 搜索 | 迭代加深、Alpha–Beta 剪枝、主变化搜索（PVS）、置换表、位图求证 |
| 局面评估 | 虚连接、电阻网络、连通路径与战术检查 |
| 后台计算与存储 | Web Workers 执行搜索及报告计算，IndexedDB 保存复盘快照 |
| 测试与发布 | Node.js、Playwright、GitHub Actions、GitHub Pages |

无需账号或后端。下载离线版后，解压并打开 `index.html` 即可玩。**对弈、搜索与复盘都在本机完成。**

[架构与开发指南](docs/architecture.md) · [v2.9.0 测试方法与结果](docs/benchmarks.md) · [自动化测试](https://github.com/YufeiWang-cn/HexAxis/actions)
