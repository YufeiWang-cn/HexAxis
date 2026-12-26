[![HexAxis · 纵横](docs/cover.svg)](https://yufeiwang-cn.github.io/HexAxis/)

<p align="center"><a href="https://yufeiwang-cn.github.io/HexAxis/"><strong>Play Hex</strong></a> · <a href="https://yufeiwang-cn.github.io/HexAxis/?puzzle=1"><strong>Solve move 27</strong></a> · <a href="https://github.com/YufeiWang-cn/HexAxis/archive/refs/heads/main.zip">Download ZIP</a> · <a href="README.md">简体中文</a></p>

**HexAxis** is a browser-based Hex board with a local search engine and interactive game review. Play against the computer or a friend on the same device, rewind to a turning point, then try a different continuation.

Red connects the top and bottom edges. Blue connects left to right. Take turns claiming empty cells, starting with red. Stones connect along shared edges and stay where they are placed. The first player to connect their sides wins.

## Find the move that does both

After 26 moves, both sides are one stone away from winning. Red is up. Can you finish the red chain and cut off blue in the same move?

[![Move 27 on a 9 by 9 board. Click to play.](docs/puzzle.png)](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1)

<details>
<summary>Show the solution</summary>

Play **E5**. Red joins E4 to D6 and connects the two red borders. If red plays elsewhere, blue can take E5 to join D5 and F5. The [puzzle test](tests/match.test.cjs) checks every empty cell for each color.

![Red wins in the dark theme](docs/night.png)

</details>

## Play and review

- Choose 5×5, 7×7, 9×9, 11×11 or 13×13. Play either side against three AI levels, or pass the device between two players.
- Enable the swap rule to let the second player trade colors after the opening. The red stone stays on the board and blue moves next.
- Select a move to jump to it, use **#** to see move numbers, or play back the whole game. Export your record before continuing from an earlier position, as this discards subsequent moves.
- Use the arrow keys to navigate a focused board, Enter or Space to play, and Esc to exit focus mode. The header switches language and theme.

The app saves the latest game and preferences in browser storage when available. The puzzle runs separately. Records are portable JSON files containing the board size, swap setting and moves. Import a [sample record](docs/center.json) in the Records menu to continue it in two-player mode.

## Engine

[The engine](src/ai.js) contracts connected groups, then builds distance maps from both goals. A second propagation pass requires two distinct predecessors to estimate route resilience. The evaluator also considers bridges. Tactical checks prioritize immediate wins, forced blocks and forks.

Iterative-deepening negamax uses alpha–beta pruning and a transposition table. The target search budgets are 65, 340 and 1,170 ms. With more than ten empty cells the engine selects candidates, so it can miss the best move. The swap decision is heuristic.

## Run locally

Unzip the [download](https://github.com/YufeiWang-cn/HexAxis/archive/refs/heads/main.zip) and open `index.html`. No dependencies, account or API keys are required. The file-based version runs searches on the main thread with a 650 ms cap for Hard. To use the Web Worker, serve the folder locally and open [localhost:8000](http://localhost:8000/).

```bash
python -m http.server 8000 --bind 127.0.0.1
```

Run `npm test` on Node.js 22 or later. The [test suite](tests) compares connectivity against an independent union–find oracle over all 19,767 positions on boards up to 3×3. It also checks search decisions against exhaustive small endgames, exercises swap and undo, and validates record imports.
