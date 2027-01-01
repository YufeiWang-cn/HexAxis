<p align="center">
  <a href="README.md">简体中文</a>&nbsp;· <strong>English</strong>&nbsp;｜
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=en"><strong>Play&nbsp;online&nbsp;↗</strong></a>&nbsp;·
  <a href="#how-to-play">How&nbsp;to&nbsp;play</a>&nbsp;·
  <a href="#from-play-to-review">Preview</a>&nbsp;·
  <a href="https://github.com/YufeiWang-cn/HexAxis/issues">Feedback</a>
</p>

<a href="docs/hero-en.png"><img src="docs/hero-en.png" alt="HexAxis with AI play, two players and deep review. Red wins on the 9×9 board by playing E5 on move 27 to connect top to bottom" width="100%"></a>

<p align="center"><strong>Play Hex in English or Simplified Chinese. Switch languages mid-game.</strong></p>
<p align="center">
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=en"><strong>Play&nbsp;in&nbsp;English&nbsp;↗</strong></a>&nbsp;·
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=en&amp;puzzle=1">Try&nbsp;a&nbsp;puzzle</a>&nbsp;·
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=en&amp;puzzle=1&amp;analysis=11">Explore&nbsp;a&nbsp;replay</a>&nbsp;·
  <a href="https://github.com/YufeiWang-cn/HexAxis/archive/refs/tags/v2.9.2.zip">Download&nbsp;v2.9.2</a>&nbsp;·
  <a href="README.md">简&NoBreak;体&NoBreak;中&NoBreak;文&nbsp;README</a>
</p>

**HexAxis** runs in your browser. Play against the computer or share a device with a friend. Revisit any move, compare two lines side by side and save the review as an offline HTML file.

Select **中文** or **English** in the top right to switch languages. You can also switch in the new game settings, records and review windows. The clocks keep running, and AI searches and deep scans continue uninterrupted. Your browser remembers manual choices when local storage is enabled. The links above set the language for that visit only.

<a href="docs/puzzle-en.png"><img src="docs/puzzle-en.png" alt="HexAxis on a 9×9 board after Blue played E8 on move 26" width="100%"></a>

[Play from this position](https://yufeiwang-cn.github.io/HexAxis/?lang=en&puzzle=1) · Blue just played E8. Red is next. Select any screenshot to enlarge it.

The name **HexAxis** comes from the two axes of the board. The Chinese name **纵横** evokes the ancient alliance strategies known as 合纵连横 and the directions each player connects.

<p align="center">
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=en"><img src="docs/cover.svg" alt="HexAxis · The game of Hex" width="100%"></a>
</p>

## How to play

1. **Red moves first.** Take turns placing one stone on an empty hexagon. Stones stay where you place them. There are no captures.
2. **Connect along shared edges.** Two stones of the same color connect when their hexagons share a side.
3. **Join your opposite edges first.** Red connects top to bottom. Blue connects left to right. Paths can bend, and a game of Hex cannot end in a draw.
4. **Optional swap rule.** After the first red stone, the second player may swap colors. The stone stays in place and the new Blue moves next.

Start with 5 × 5 or 7 × 7 for a short game. The default is 11 × 11. You can also play on 9 × 9 and 13 × 13 boards and choose from three AI levels.

Select the book icon at the top to open **Rules** at any point in a game.

## From play to review

### Follow the winning path

The board highlights the winning connection. Both colors keep their goal edges in dark mode.

<a href="docs/night-en.png"><img src="docs/night-en.png" alt="The winning connection highlighted in dark mode" width="100%"></a>

### Revisit a move

Select **Analyze** above the board, then pick a point on the evaluation chart to see the position and the engine’s suggested moves. With the chart selected, use the left and right arrow keys to step through the game.

<a href="docs/analysis-en.png"><img src="docs/analysis-en.png" alt="Candidate moves and the evaluation chart during review" width="100%"></a>

### Try a different line

Play out two alternatives on independent boards. Save either line as a branch of the game.

<a href="docs/compare-en.png"><img src="docs/compare-en.png" alt="Two interactive boards in the move comparison view" width="100%"></a>

### Explore connections

Larger dots mark cells that carry more current between the goal edges for that color.

<a href="docs/flow-en.png"><img src="docs/flow-en.png" alt="Current map highlighting cells that connect each player’s goal edges" width="100%"></a>

### See what the engine verified

[Open a sample report](https://yufeiwang-cn.github.io/HexAxis/?lang=en&puzzle=1&analysis=23&report=1)

Start with a quick review and run a deeper scan when you want more detail. The report distinguishes estimates, proven outcomes and exact distances. Expand any turn to compare the recommendation with your move and inspect the evidence. The engine can run an extra check on the played move with up to **36 empty cells** before placement. Unresolved results stay unverified.

<a href="docs/review36-en.png"><img src="docs/review36-en.png" alt="Game report with the actual move, replies and evidence" width="100%"></a>

<details>
<summary><strong>Mobile play, saving and sharing</strong></summary>

In portrait view, both clocks and the move history appear below the board. In this example, Blue played E8 on move 26 and Red is next.

<p align="center"><a href="docs/phone-en.png"><img src="docs/phone-en.png" alt="HexAxis in portrait orientation on a phone" width="390"></a></p>

Tap the magnifying glass at the top right of the board, then tap **E5**. A dashed red circle marks your selection. Tap **Place E5** to play the move or **Cancel** to pick another cell.

<p align="center"><a href="docs/detail-en.png"><img src="docs/detail-en.png" alt="Zoomed mobile board with E5 selected for Red and the Place E5 and Cancel buttons visible" width="390"></a></p>

- Your browser keeps up to 20 recent games on this device. Select the folder icon at the top to open **Records** and import or export JSON. Replay an imported game or continue it in two-player mode.
- Select **Share position** in **Records** or use the share icon in the analysis panel, then select **Copy link**. Anyone with the link can reconstruct the board size, swap rule and moves up to the selected turn. Links and JSON omit notes and stars.
- HTML reviews open offline and use the language selected when you click **Export HTML**. Choose whether to include notes and stars before exporting.
- Your language preference stays on this device. JSON records and position links omit that preference and work in either language.
- **Upgrading to v2.9.2** keeps games, annotations and deep review snapshots from v2.9.0 and v2.9.1. The downloadable game now includes the same illustrated help in both languages and the same review interface as the online game. Export important reports before updating. If a new version changes the snapshot format, you can still open regular games and rerun deep scans as needed.

</details>

## Technology

| Area | Implementation |
|---|---|
| Board and interface | Vanilla JavaScript, SVG and CSS with English and Chinese interfaces, light and dark themes, and mobile layouts |
| Search | Iterative deepening, alpha–beta pruning, principal variation search, transposition tables and bitboard proofs |
| Position evaluation | Virtual connections, resistance networks, connection paths and tactical checks |
| Computation and storage | Web Workers for searches and reports, IndexedDB for review snapshots |
| Testing and delivery | Node.js, Playwright, GitHub Actions and GitHub Pages |

Unzip the download and open `index.html`. **Play, search and review run on your device.** No account or backend is required.

[Architecture and development](docs/architecture.en.md) · [v2.9.2 benchmark results](docs/benchmarks.en.md) · [Automated checks](https://github.com/YufeiWang-cn/HexAxis/actions)
