<p align="center">
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=en"><img src="docs/cover.svg" alt="HexAxis · The game of Hex" width="100%"></a>
</p>

<p align="center"><strong>Play Hex in English or Simplified Chinese. Switch languages mid-game.</strong></p>
<p align="center">
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=en"><strong>Play in English ↗</strong></a> ·
  <a href="https://yufeiwang-cn.github.io/HexAxis/?lang=en&amp;puzzle=1&amp;analysis=11">Explore a replay</a> ·
  <a href="https://github.com/YufeiWang-cn/HexAxis/archive/refs/tags/v2.9.1.zip">Download v2.9.1</a> ·
  <a href="README.md">简体中文 README</a>
</p>

**HexAxis** lets you play Hex against the computer or a friend in your browser. Revisit any move, compare two lines side by side and save the review for offline use.

Select **中文** or **English** in the top right to switch without interrupting play or review. Your browser remembers manual choices when local storage is enabled. The links above set the language for that visit only.

<a href="docs/puzzle-en.png"><img src="docs/puzzle-en.png" alt="HexAxis on a 9×9 board after Blue played E8 on move 26" width="100%"></a>

[Play from this position](https://yufeiwang-cn.github.io/HexAxis/?lang=en&puzzle=1) · Red to move. Select any screenshot to enlarge it.

The name **HexAxis** comes from the two axes of the board. The Chinese name **纵横** evokes the ancient alliance strategies known as 合纵连横 and the directions each player connects.

## How to play

1. **Red moves first.** Take turns placing one stone on an empty hexagon. Stones stay where you place them. There are no captures.
2. **Connect along shared edges.** Two stones of the same color connect when their hexagons share a side.
3. **Join your opposite edges first.** Red connects top to bottom. Blue connects left to right. Paths can bend, and a game of Hex cannot end in a draw.
4. **Optional swap rule.** After the first red stone, the second player may swap colors. The stone stays in place and the new Blue moves next.

Start with 5 × 5 or 7 × 7 for a short game. The default is 11 × 11. You can also play on 9 × 9 and 13 × 13 boards and choose from three AI levels.

## From play to review

### Follow the winning path

The board highlights the winning connection. Both colors keep their goal edges in dark mode.

<a href="docs/night-en.png"><img src="docs/night-en.png" alt="The winning connection highlighted in dark mode" width="100%"></a>

### Revisit a move

Select a point on the evaluation chart to see the position and the engine’s suggested moves.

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

<p align="center"><a href="docs/phone-en.png"><img src="docs/phone-en.png" alt="HexAxis in portrait orientation on a phone" width="390"></a></p>

- On a phone, zoom in, select a cell and confirm your move. Recent games stay in your browser. You can also export or import JSON.
- Anyone with a position link can reconstruct the board size, swap rule and moves up to the selected turn. Links and JSON omit notes and bookmarks.
- HTML reviews open offline and use the language selected when you click Export. Choose whether to include notes before exporting.
- **Upgrading to v2.9.1** keeps v2.9.0 games, annotations and deep reviews. Language preferences stay on your device. JSON records and position links work in either language.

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

[Architecture and development](docs/architecture.md#development) · [v2.9.0 benchmark results](docs/benchmarks.md#results) · [Automated checks](https://github.com/YufeiWang-cn/HexAxis/actions)
