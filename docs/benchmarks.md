# HexAxis v2.9.2 · 验证方法与结果

[简体中文主页](../README.md) · [English](benchmarks.en.md) · [English overview](../README.en.md) · [Results](#results) · [开发指南](architecture.md)

## 这些数字说明什么

**命中**表示有胜着时推荐了一手能赢的棋。**根证**表示能确定行棋前的胜方。**实战着已证**表示能确定指定落子之后的胜方。**双证**要求两者齐全。本文的证明覆盖率按请求统计，分母包含胜着和败着。一个局面会产生多次相关请求，不能据此推算 AI 对战胜率。

所有输入均由本项目的合成器生成，标签来自[独立求解器](../tests/strength21-oracle.cjs)。求解器达到 25,000 的工作上限时保留未知，不能把未知当作必败或计入准确率。基准使用挑战难度、冷缓存与模拟时钟，搜索节点和计时调用的数量会影响结果。数字不代表设备实测响应时间。

## v2.9.2 复测

本版把时间分配、探测排序和应手调度移出搜索主流程。拆分前后使用同一批局面和相同的模拟时钟复测。中盘 2,816 次请求、35 格和 36 格共 11,114 次逐着请求的各组统计均保持一致。以下保留 v2.8.0 的历史对照，v2.9.0 与 v2.9.2 共用结果列。

## Results

A hit means a winning move was selected on a winnable board. A played proof certifies the outcome after the requested placement. A pair adds the outcome before that placement. These are deterministic search requests, not independent games or head-to-head win rates. Unlabelled positions are excluded from accuracy and coverage.

### 中盘 / Middlegame

[新增样本](../tests/middle29.cjs)覆盖 7、9、11 路和 27–32 空格。576 个合成局面中 428 个有标签，其中 176 个既有胜着也有败着，46 个只有一个胜着。每个混合局面分别运行对弈、指定第一个空点的复盘，两种时钟步长（1、1.3 ms）与四档预算（350、800、1,170、1,600 ms）。

| 176 mixed boards · 16 requests each | v2.8.0 | v2.9.0 与 v2.9.2 |
|---|---:|---:|
| Winning picks / 推荐命中 | 2,810 / 2,816 | 2,816 / 2,816 |
| Played proofs / 实战着已证 | 1,405 / 1,408 | 1,408 / 1,408 |

六次新增命中集中于同一局面的不同调度条件。另用 [76 个预算组合及旋转、换色对照](../tests/v29-middle.test.cjs) 检查中断、续搜和加时退化。局部排序信息只能调整搜索顺序，不能直接建立胜负结论。

The six recovered choices came from one position under different schedules. The separate timing sweep checks adjacent budgets for lost moves and lost proof status. It does not establish a general playing-strength gain.

### 实战着补证 / Played-move checks

在每个已标注局面上依次指定所有合法落点，每次预算 350 ms，时钟每次前进 0.1 ms。前三组来自[原样本](../tests/corpus28.cjs)，[新增样本](../tests/corpus29.cjs)包括独立的 35 格组、两组 36 格局面和额外的 7 路样本。各版本使用同一份标签。

Each labelled board is replayed with every legal placement requested in turn, at 350 ms and 0.1 ms per clock read. The first three groups come from the [previous benchmark](../tests/corpus28.cjs). The [new groups](../tests/corpus29.cjs) include an independent 35-cell set, two 36-cell sets and an extra 7 × 7 sample. All comparisons use the same labels.

| 样本 / Group | 已标注 / Drawn | 请求 / Calls | v2.8.0 已证 | v2.9.0 与 v2.9.2 已证 | v2.9.0 与 v2.9.2 双证 / Pairs |
|---|---:|---:|---:|---:|---:|
| 35 · original | 61 / 96 | 2,135 | 2,079 | 2,108 | 1,971 |
| 35 · second | 59 / 96 | 2,065 | 2,058 | 2,059 | 1,996 |
| 35 · small | 8 / 240 | 280 | 280 | 280 | 280 |
| **35 · original total** | **128 / 432** | **4,480** | **4,417** | **4,447** | **4,247** |
| 35 · new | 62 / 96 | 2,170 | 2,107 | 2,128 | 2,032 |
| 36 · audit | 63 / 96 | 2,268 | 1,465 | 2,264 | 2,264 |
| 36 · holdout | 58 / 96 | 2,088 | 1,294 | 2,035 | 2,035 |
| 36 · small | 3 / 140 | 108 | 99 | 108 | 72 |
| **36 · total** | **124 / 332** | **4,464** | **2,858** | **4,407** | **4,371** |

| v2.9.0 与 v2.9.2 | 胜着已证 / Winning moves | 败着已证 / Losing moves | 逐着覆盖率 / Coverage |
|---|---:|---:|---:|
| 35 · original total | 1,615 / 1,626 | 2,832 / 2,854 | 99.26% |
| 35 · new | 754 / 769 | 1,374 / 1,401 | 98.06% |
| 36 · total | 1,083 / 1,117 | 3,324 / 3,347 | 98.72% |

**限制**　36 格仍有 57 手未证。7 路追加组 140 局仅标出 3 局，不能将总体覆盖率推广到所有 7 路局面。36 格总节点由 409,172 增至 497,283。35 格新增组中种子 9450908 仅 1/6 胜着获得证明。程序将这个难例和每个单独落点纳入回归，避免总分掩盖退化。

**Limits**　At 36 vacancies, 57 placements remain unresolved. The additional 7 × 7 set yielded only three labelled boards out of 140. The 36-cell runs used 497,283 nodes versus 409,172 previously. In the new 35-cell sample, only one of six winning moves on seed 9450908 is proven. The checks record per-placement gaps, separate winning and losing moves and flag any winnable board with no verified win.

[中文报告示例](review36.png) · [English report](review36-en.png)

### 复现 / Reproduce

在项目根目录使用 Node.js 22 或更高版本。前两条命令独立核验标签，随后分别运行中盘搜索和逐着验证。需要对比旧版本时再运行带 `--compare` 的命令，要求本地已有 [1918a73](https://github.com/YufeiWang-cn/HexAxis/commit/1918a736572489faa5037e792e203e03bc6b5743) 的历史。常规 CI 只需当前版本。

From the repository root with Node.js 22 or newer, run the following. Label generation is independent of the game engine. The optional comparison requires the local Git history for commit [1918a73](https://github.com/YufeiWang-cn/HexAxis/commit/1918a736572489faa5037e792e203e03bc6b5743). Normal CI needs only the current checkout.

```sh
node tests/middle29.cjs
node tests/corpus29.cjs
node -e "console.log(require('./tests/middle29.cjs').measure(require('./src/ai.js')))"
node tests/strength29.cjs
# 可选 / Optional
node tests/strength29.cjs --compare
npm test
npm run benchmark
```

[逐着回归 / Per-move assertions](../tests/strength29.cjs) · [证据 / Proofs](../tests/v29-evidence.test.cjs) · [恢复 / Restore](../tests/v29-restore.test.cjs) · [浏览器 / Browser](../tests/v29-browser.cjs)
