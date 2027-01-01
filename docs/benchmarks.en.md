# HexAxis v2.9.2 benchmark methods and results

[English home](../README.en.md) · [简体中文](benchmarks.md) · [Development](architecture.en.md) · [Reproduce](#reproduce)

## What the measurements mean

A **hit** selects a winning move on a winnable board. A **root proof** establishes the winner before the requested move. A **played proof** establishes the winner after it. A **pair** requires both. Requests include winning and losing placements. Several requests may use the same board. These percentages measure proof coverage and cannot predict a head-to-head win rate.

The project generates synthetic boards. An [independent solver](../tests/strength21-oracle.cjs) supplies labels. Boards that exhaust its 25,000-unit work cap remain unknown and are excluded from accuracy and coverage. The tests use hard mode, cold caches and a simulated clock. Node counts and clock reads affect the results. Actual response times depend on the device.

## Results

The v2.9.2 check repeated the v2.9.0 sample sets before and after the scheduler extraction. Group counts matched across 2,816 middlegame requests and 11,114 individual placement requests at 35 and 36 vacancies. The tables retain the historical v2.8.0 comparison. Versions 2.9.0 and 2.9.2 produced the same counts shown in the shared columns.

### Middlegame

The [generator](../tests/middle29.cjs) produces 7×7, 9×9 and 11×11 positions with 27–32 vacancies. Of 576 boards, 428 have labels, 176 contain both winning and losing moves and 46 have exactly one winning move. Each mixed board runs in play and review modes. Reviews request the first open cell. The clock advances by either 1 or 1.3 ms per read. Budgets are 350, 800, 1,170 and 1,600 ms.

| 176 mixed boards · 16 requests each | v2.8.0 | v2.9.0 and v2.9.2 |
|---|---:|---:|
| Winning picks | 2,810 / 2,816 | 2,816 / 2,816 |
| Played proofs | 1,405 / 1,408 | 1,408 / 1,408 |

The six recovered choices came from one position under different schedules. The [76 timing combinations plus rotated and color-swapped counterparts](../tests/v29-middle.test.cjs) check interruption, resumption and loss of a move or proof at longer deadlines. Local ordering hints change search order only. They give no proof of a winning move or of a general increase in playing strength.

### Played-move checks

For each labelled board, request every legal placement in turn with 350 ms per request and 0.1 ms per clock read. The first three groups come from the [previous benchmark](../tests/corpus28.cjs). The [new groups](../tests/corpus29.cjs) add a separate 35-vacancy set, two 36-vacancy sets and an extra 7×7 sample. All comparisons use the same labels.

| Group | Labelled / drawn | Requests | v2.8.0 played | v2.9.0 and v2.9.2 played | v2.9.0 and v2.9.2 pairs |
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

| v2.9.0 and v2.9.2 | Winning moves proven | Losing moves proven | Coverage |
|---|---:|---:|---:|
| 35 · original total | 1,615 / 1,626 | 2,832 / 2,854 | 99.26% |
| 35 · new | 754 / 769 | 1,374 / 1,401 | 98.06% |
| 36 · total | 1,083 / 1,117 | 3,324 / 3,347 | 98.72% |

**Limits.** At 36 vacancies, 57 placements remain unresolved. The extra 7×7 set produced only three labelled boards out of 140, so these percentages cannot generalize to all 7×7 positions. Computation at 36 vacancies rose from 409,172 nodes in v2.8.0 to 497,283. In the new 35-cell set, only one of six winning moves on seed 9450908 is proven. The tests track individual gaps and count wins and losses separately. They flag any winnable board with no verified win.

[English report](review36-en.png) · [中文报告示例](review36.png)

## Reproduce

From the repository root with Node.js 22 or newer, run the following checks. The first two commands verify labels independently of the game engine. The third runs the middlegame search. The fourth checks all seven placement groups. The optional `--compare` flag on `strength29.cjs` also needs the local history for [1918a73](https://github.com/YufeiWang-cn/HexAxis/commit/1918a736572489faa5037e792e203e03bc6b5743). Normal CI needs only the current checkout.

```sh
node tests/middle29.cjs
node tests/corpus29.cjs
node -e "console.log(require('./tests/middle29.cjs').measure(require('./src/ai.js')))"
node tests/strength29.cjs
# Optional, with local Git history
node tests/strength29.cjs --compare
npm test
npm run benchmark
```

[Per-move assertions](../tests/strength29.cjs) · [Proofs](../tests/v29-evidence.test.cjs) · [Restore](../tests/v29-restore.test.cjs) · [Browser](../tests/v29-browser.cjs)
