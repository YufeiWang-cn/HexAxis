<p align="center">
  <strong>简体中文</strong>&nbsp;· <a href="README.en.md">English</a>&nbsp;｜
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=zh-CN"><strong>在线试玩&nbsp;↗</strong></a>&nbsp;·
  <a href="#一分钟学会海克斯棋">玩&NoBreak;法&NoBreak;指&NoBreak;南</a>&nbsp;·
  <a href="#从对弈到复盘">界&NoBreak;面&NoBreak;展&NoBreak;示</a>&nbsp;·
  <a href="https://github.com/YufeiWang-cn/HexAxis/issues">问&NoBreak;题&NoBreak;反&NoBreak;馈</a>
</p>

<a href="docs/hero.png"><img src="docs/hero.png" alt="HexAxis 纵横，支持人机对弈、双人同屏和深度复盘。9×9 棋盘上，红方第 27 手落在 E5，连通上下两边获胜" width="100%"></a>

<p align="center"><strong>一盘海克斯棋，简体中文与 English 随时切换。</strong></p>
<p align="center">
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=zh-CN"><strong>中文试玩&nbsp;↗</strong></a>&nbsp;·
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=zh-CN&amp;puzzle=1">试试残局</a>&nbsp;·
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=zh-CN&amp;puzzle=1&amp;analysis=11">体验复盘</a>&nbsp;·
  <a href="https://github.com/YufeiWang-cn/HexAxis/archive/refs/tags/v2.9.2.zip">下&NoBreak;载&NoBreak;离&NoBreak;线&NoBreak;版&nbsp;v2.9.2</a>&nbsp;·
  <a href="README.en.md">English&nbsp;README</a>
</p>

**HexAxis · 纵横** 是一款在浏览器里运行的海克斯棋（Hex）游戏。可以和 AI 对弈，也可以两个人共用一台设备。下完后回到任意一手，并排试走不同路线，或保存离线复盘报告。

点右上角的 **English** 或 **中文** 即可切换，在新对局设置、棋谱和复盘窗口里也能切换。棋钟继续计时，AI 思考和深度复盘都不会中断。允许本机存储时，浏览器会记住你的手动选择。上方试玩链接只指定本次打开的语言。

<a href="docs/puzzle.png"><img src="docs/puzzle.png" alt="9×9 棋盘第 26 手，蓝方落在 E8，轮到红方" width="100%"></a>

[从这里接着下](https://yufeiwang-cn.github.io/HexAxis/?lang=zh-CN&puzzle=1) · 蓝方刚下在 E8，轮到红方了。点击任意截图可放大。

**Axis** 指棋盘上的两条轴。中文名「纵横」取意合纵连横，红方纵贯，蓝方横连。

<p align="center">
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=zh-CN"><img src="docs/cover.svg" alt="HexAxis · 纵横" width="100%"></a>
</p>

## 一分钟学会海克斯棋

1. **红先蓝后**。轮到你时，在一个空格放下一颗自己的棋子。落子后不能移动，也不会被吃掉。
2. **共边就相连**。同色棋子只要共用六边形的一条边，就属于同一条连线。
3. **先连通两边就赢**。红方连接上下两条红边，蓝方连接左右两条蓝边。线路可以弯曲，棋局没有平局。
4. **可选交换规则**。第一颗红子落下后，第二位玩家可以选择交换双方颜色。棋子留在原位，接下来由新的蓝方落子。

默认棋盘为 11 × 11。第一次玩可以选 5 × 5 或 7 × 7，熟悉后还有 9、11、13 路棋盘和三档 AI 难度。

对局中点顶部的书本图标打开 **玩法**，随时查看规则。

## 从对弈到复盘

### 看清胜负

终局自动标出获胜路径。深色模式下也能看清双方要连接的目标边。

<a href="docs/night.png"><img src="docs/night.png" alt="深色模式下高亮的获胜连线" width="100%"></a>

### 回看关键手

点棋盘上方的 **分析**，再点选局势曲线上的任意一步，查看当时的棋盘和 AI 推荐的落点。选中曲线后，也可以用键盘左右方向键逐手回看。

<a href="docs/analysis.png"><img src="docs/analysis.png" alt="局面分析中的候选落点与局势曲线" width="100%"></a>

### 尝试不同走法

在左右棋盘分别试走，满意的变化可以另存为分支。

<a href="docs/compare.png"><img src="docs/compare.png" alt="候选对比窗口中可以独立试走的两块棋盘" width="100%"></a>

### 读懂连接

打开电流图，圆点越大，那个格子对相应一方的连接越重要。

<a href="docs/flow.png"><img src="docs/flow.png" alt="电流图呈现双方连接目标边的关键格" width="100%"></a>

### 一份能追溯依据的整局报告

[打开示例报告](https://yufeiwang-cn.github.io/HexAxis/?lang=zh-CN&puzzle=1&analysis=23&report=1)

先看整局快评，再按需启动深度复盘。报告把搜索估计、已证胜负和精确胜距分开显示。点开一手，可以看到当时的推荐、实际落子以及判断依据。如果落子前最多还剩 **36 个空格**，可以对实战着追加验证。预算用尽仍无法确定时保留“未证”。

<a href="docs/review36.png"><img src="docs/review36.png" alt="整局报告中的实战着、应手与胜负依据" width="100%"></a>

<details>
<summary><strong>手机操作、保存与分享</strong></summary>

手机竖屏下，棋盘下方会显示双方棋钟和落子记录。示例棋局中，蓝方第 26 手下在 E8，轮到红方。

<p align="center"><a href="docs/phone.png"><img src="docs/phone.png" alt="手机竖屏对弈界面" width="390"></a></p>

点棋盘右上方的放大镜，再点 **E5**。红色虚线圈标出预选位置。点 **确认落子 E5** 落子，或点 **取消** 重新选点。

<p align="center"><a href="docs/detail.png"><img src="docs/detail.png" alt="手机放大棋盘后，红方已选中 E5，可确认落子或取消" width="390"></a></p>

- 浏览器在本机保留最近 20 局。点顶部的文件夹图标打开 **棋谱**，可以导入或导出 JSON。导入后可在双人模式逐手回看或继续对弈。
- 在 **棋谱** 中点 **分享当前局面**，或点分析面板的分享图标，再点 **复制链接**。收到链接的人可以还原棋盘尺寸、交换规则和截至当前手的走法。批注和收藏不会随链接或 JSON 发送。
- HTML 报告使用点击 **导出报告** 时的界面语言，可以离线打开。导出前可选择是否附带批注和收藏。
- 语言偏好单独保存在本机，不随棋谱或分享链接传递。两种语言下都能使用同一份 JSON 棋谱或分享链接。
- **升级提示**　v2.9.2 离线版已同步在线版的双语玩法图解和复盘界面。它兼容 v2.9.0、v2.9.1 的对局、批注和深算快照。升级前建议先导出重要报告。如果新版更改了快照格式，普通对局仍可使用，需要时请重新深算。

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

[架构与开发指南](docs/architecture.md) · [v2.9.2 测试方法与结果](docs/benchmarks.md) · [自动化测试](https://github.com/YufeiWang-cn/HexAxis/actions)
