[![HexAxis · 纵横](docs/cover.svg)](https://yufeiwang-cn.github.io/HexAxis/)

<p align="center"><a href="https://yufeiwang-cn.github.io/HexAxis/"><strong>Play Hex</strong></a> · <a href="https://yufeiwang-cn.github.io/HexAxis/?puzzle=1"><strong>Solve move 27</strong></a> · <a href="https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&amp;analysis=11"><strong>Try analysis</strong></a> · <a href="https://github.com/YufeiWang-cn/HexAxis/archive/refs/tags/v1.3.0.zip">Download v1.3.0</a> · <a href="README.md">简体中文</a></p>

**HexAxis** brings a Hex board, a local search engine and interactive game review into one browser tab. Play against the computer or a friend, find the move where the game turned, then take a different path while keeping the original game intact.

The name refers to the two axes of the board. The Chinese title, **纵横**, echoes an expression for alliances built across and along geographic lines. In Hex, connecting your two edges also cuts off your opponent.

## Find the move that does both

Red connects the top and bottom edges. Blue connects left to right. Take turns claiming empty cells, starting with red. Stones connect along shared edges and stay where they are placed. The first player to connect their sides wins.

After 26 moves, both sides are one stone away from winning. Red is up. Can you finish the red chain and cut off blue in the same move?

[![Move 27 on a 9 by 9 board. Click to play.](docs/puzzle.png)](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1)

<details>
<summary>Show the solution</summary>

Play **E5**. Red joins E4 to D6 and connects the two red borders. If red plays elsewhere, blue can take E5 to join D5 and F5. The [puzzle test](tests/match.test.cjs) checks every empty cell for each color.

![Red wins in the dark theme](docs/night.png)

</details>

## Game review in v1.3.0

[Open the puzzle after move 11](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&analysis=11). Blue played B6. Select a candidate in the panel to locate it on the board. Jump to **#24 · Missed block** to see the position just before blue played I3. Switch between the two shortest paths and look for the empty cell they share.

[![Analysis after move 11 with candidate rankings, the recorded reply, the predicted line and the evaluation graph.](docs/analysis.png)](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&analysis=11)

The screenshot follows one possible ending through move 28. The interactive example stops at 26 so you can play out the finish yourself.

| Question | What to look for |
| --- | --- |
| Who has the advantage? | Red sits above the center line, blue below it. The graph shows a static position score. Only a completed connection reaches ±100. Scores do not estimate win probability. |
| Where did the game turn? | Click the graph or use Left, Right, Home and End. Gold dots identify missed immediate wins, missed unique blocks and changes of leader worth at least 30 points. |
| What else could I play? | The heatmap ranks up to five candidates. A check mark identifies the actual move. **Line** previews the engine's first choice and a possible continuation. |
| How close is a connection? | **Red** and **Blue** trace paths that need the fewest additional stones, assuming no further interference. |
| Can I test another move? | Choose **Branch here** at an earlier turn. **Parent game** takes you back to the original record. Review and analysis pause the clock. |

## Playing and saving

<table>
<tr>
<td width="72%" valign="top"><img src="docs/review.png" alt="Numbered review at move 26"><br><strong>Replay</strong>　Select any move or play the game back automatically.</td>
<td width="28%" valign="top"><img src="docs/phone.png" alt="Portrait layout"><br><strong>Portrait view</strong>　Tap to play.</td>
</tr>
</table>

- Choose 5×5, 7×7, 9×9, 11×11 or 13×13. Play either side against three AI levels, or pass the device between two players. The optional swap rule lets the second player trade colors after the opening. The red stone stays put and blue moves next.
- Use Tab to focus the board, the arrow keys to select a cell, and Enter or Space to play. Toggle **#** for move numbers. Esc exits focus mode or analysis. The header switches language and theme.
- **Records** keeps up to 20 recent games in browser storage, migrates the previous single save and preserves conflicting tab edits as separate lines. Shared positions and the puzzle open separately. If storage is unavailable, export before closing the page.
- **Share position** puts the size, swap rule and moves through the selected turn into the URL fragment. Anyone with the link can read and replay those moves. Later moves and clock times are omitted.
- **Export record** saves all moves of the selected line, including moves beyond the review cursor. JSON files omit clocks, player identity and other branches. Import the [sample](docs/center.json) in two-player mode. Files over 64 KiB, illegal swaps, repeated cells and moves after a win are rejected.

## Inside the engine

A bridge has two possible connecting cells. If your opponent takes one, the other still links the groups. [HexAxis](src/ai.js) tracks connectivity incrementally and rolls it back during search. It compares distances from both goals and uses a second propagation pass with two distinct predecessors to estimate route resilience.

Tactical checks cover immediate wins, forced blocks, forks and double bridges with independent connectors. When several threats coexist, the engine looks for a move that meets all of them. Iterative-deepening negamax uses alpha–beta pruning, a transposition table and adaptive move ordering. Candidate filtering above ten empty cells can miss strong moves. The bridge patterns cover only a subset of virtual connections. Swapping is heuristic.

The search budgets are 65, 340 and 1,170 ms for play and 800 ms for analysis. The panel reports completed depth, nodes, nodes per second and elapsed time. Depth zero indicates an opening policy or initial ranking. The [search controller](src/engine.js) reuses an idle Web Worker, cancels obsolete requests and offers a retry or two-player continuation if the computer cannot move.

## Run locally

Unzip the [download](https://github.com/YufeiWang-cn/HexAxis/archive/refs/tags/v1.3.0.zip) and open `index.html`. The app needs no build, dependencies, account or API keys. File mode and the main-thread fallback cap the search budget at 650 ms. To use the Web Worker, serve the folder locally and open [localhost:8000](http://localhost:8000/).

```bash
python -m http.server 8000 --bind 127.0.0.1
```

Run `npm test` on Node.js 22 or later. The [test suite](tests) compares connectivity against an independent union–find oracle over all 19,767 positions on boards up to 3×3. It also checks exhaustive small endgames, bridge tactics across all five sizes, branching, clock recovery, invalid links and search failures.

Optional browser checks use an installed Chrome, an isolated profile and a loopback server. The last command regenerates the five screenshots in `docs/`.

```bash
npm install --no-save --package-lock=false playwright
npm run test:browser
npm run screenshots
```
