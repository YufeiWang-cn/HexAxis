[![HexAxis · 纵横](docs/cover.svg)](https://yufeiwang-cn.github.io/HexAxis/)

<p align="center"><a href="https://yufeiwang-cn.github.io/HexAxis/"><strong>Play Hex</strong></a> · <a href="https://yufeiwang-cn.github.io/HexAxis/?puzzle=1"><strong>Solve move 27</strong></a> · <a href="https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&amp;analysis=11"><strong>Try analysis</strong></a> · <a href="https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&amp;analysis=23&amp;report=1"><strong>Game report</strong></a> · <a href="https://github.com/YufeiWang-cn/HexAxis/archive/refs/tags/v1.5.0.zip">Download v1.5.0</a> · <a href="README.md">简体中文</a></p>

**HexAxis** brings a Hex board, a local search engine and interactive game review into one browser tab. Play against the computer or a friend, find the move where the game turned, then take a different path while keeping the original game intact.

The name refers to the two axes of the board. The Chinese title, **纵横**, echoes an expression for alliances built across and along geographic lines. In Hex, connecting your two edges also cuts off your opponent.

**New in v1.5.0** · Review a whole game, grade individual moves and explore saved branches with private notes. During play the engine now adjusts its thinking time as the search develops.

## Find the move that does both

Red connects the top and bottom edges. Blue connects left to right. Take turns claiming empty cells, starting with red. Stones connect along shared edges and stay where they are placed. The first player to connect their sides wins.

After 26 moves, both sides are one stone away from winning. Red is up. Can you finish the red chain and cut off blue in the same move?

[![Move 27 on a 9 by 9 board. Click to play.](docs/puzzle.png)](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1)

<details>
<summary>Show the solution</summary>

Play **E5**. Red joins E4 to D6 and connects the two red borders. If red plays elsewhere, blue can take E5 to join D5 and F5. The [puzzle test](tests/match.test.cjs) checks every empty cell for each color.

![Red wins in the dark theme](docs/night.png)

</details>

## From report to replay

[Open the example report](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&analysis=23&report=1). Choose **Key** and select **24 · I3**. The board returns to the position before Blue played I3, with Red one move from winning. Run **Deep scan**, open **Tree** and try E5. You can compare both replies without losing the original game.

![Whole-game report with accuracy, grade distribution, phase breakdown, move times and alternatives](docs/report.png)

The screenshot uses a constructed 9×9 exercise and a simulated browser clock. Red missed a win at B9 by playing A1 on turn 17. Select a time bar or a graded move to revisit the decision. Games without clock data, including the built-in puzzle and JSON imports, show no times.

- **All** compares played moves, alternatives, grades and elapsed time. **Key** filters for mistakes, blunders and graph events. At the same grade, the suggested review prioritizes immediate tactics and proven reversals.
- **Tree** groups related games and lets you jump to any saved node. **Try** saves only the first candidate move in a new two-player branch. The arrows preview possible replies.
- **Stars** returns you to positions after bookmarked moves. Add a note of up to 500 characters to the current position in **Tree**. Notes and stars follow the board size, swap rule and exact move prefix. They stay in this browser and are excluded from links and JSON exports.

![Three lines diverging at move 16, five candidate continuations and local notes](docs/tree.png)

<details>
<summary><strong>How are the grades calculated?</strong></summary>

- The [reviewer](src/report.js) compares every legal placement from the mover's perspective. Gaps of 0, 1–3, 4–10, 11–24 and 25+ points below the top one-ply score correspond to Best, Excellent, Good, Inaccuracy and Mistake. Ties count as Best.
- Immediate wins, unique blocks and solved outcomes take precedence. In solved positions, the reviewer compares both the winner and distance to the end. Giving up a proven win for a loss or passing up an immediate win while allowing one earns a Blunder.
- Accuracy averages 100, 95, 85, 65, 35 and 0 points for the six grades. The Best move percentage counts top grades among rated moves. Phases split the number of placements into thirds. The first two turns under the swap rule and unresolved positions with multiple unblockable winning threats are ungraded. Player totals follow final colors after a swap.
- Accuracy describes this grading system. It cannot predict win probability or assign a player rating. Deeper local analysis may suggest a different move.

</details>

## Reading the position

[Open the puzzle after move 11](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&analysis=11). Blue played B6. Select a candidate in the panel to locate it on the board. Jump to **#24 · Missed block** to see the position just before blue played I3. Switch between the two shortest paths and look for the empty cell they share.

[![Analysis after move 11 with candidate rankings, the recorded reply, the predicted line and the evaluation graph.](docs/analysis.png)](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&analysis=11)

The screenshot follows one possible ending through move 28. The interactive example stops at 26 so you can play out the finish yourself.

<table>
<tr>
<td width="50%" valign="top"><img src="docs/line.png" alt="The second candidate starts its own line"><br><strong>Follow another line</strong>　Select the second candidate and see how red can use the center.</td>
<td width="50%" valign="top"><img src="docs/flow.png" alt="Large red and blue current dots meet at E5"><br><strong>Compare the two networks</strong>　E5 carries substantial current for both colors.</td>
</tr>
</table>

| Question | What to look for |
| --- | --- |
| Who has the advantage? | Red sits above the center line, blue below it. The graph combines static evaluations with proven results at ±98. Only a completed connection reaches ±100. Scores do not estimate win probability. |
| Where did the game turn? | Click the graph or use Left, Right, Home and End. Gold dots identify missed immediate wins, missed unique blocks, proven reversals and changes of leader worth at least 30 points. |
| What else could I play? | The heatmap ranks up to five candidates. A check mark identifies the actual move. **Line** previews the selected candidate and its continuation when available. |
| Where are both sides competing? | **Flow** models the borders as electrodes. Friendly stones have low resistance and enemy stones block the flow. Larger dots indicate higher relative importance within that color. |
| Is the endgame solved? | With eight or fewer empty cells, Standard, Hard and analysis try an exact search first. **Solved** reports the outcome for the selected move under optimal responses. |
| How close is a connection? | **Red** and **Blue** trace paths that need the fewest additional stones, assuming no further interference. |
| Can I test another move? | Choose **Branch here** at an earlier turn. **Parent game** returns to the corresponding turn in the original game. Review and analysis pause the clock. |

**Try the solver** · [Open a 5×5 exercise with eight cells left](https://yufeiwang-cn.github.io/HexAxis/#pos=5.0.A3.C3.C1.A2.E1.E2.A1.B3.E3.D1.E5.D5.B4.A5.C5.C4.D2). Blue moves next. Select **Analyze**, compare D3 and B1, then switch to **Line** to see how the winner changes.

## Playing and saving

<table>
<tr>
<td width="54%" valign="top"><img src="docs/review.png" alt="Numbered review at move 26"><br><strong>Replay</strong>　Select any move or play the game back automatically.</td>
<td width="23%" valign="top"><img src="docs/phone.png" alt="Portrait layout"><br><strong>Portrait view</strong>　Tap to play.</td>
<td width="23%" valign="top"><img src="docs/detail.png" alt="A zoomed board with E5 selected"><br><strong>Zoom</strong>　Pan, select a cell and confirm.</td>
</tr>
</table>

- Choose 5×5, 7×7, 9×9, 11×11 or 13×13. Play either side against three AI levels, or pass the device between two players. The optional swap rule lets the second player trade colors after the opening. The red stone stays put and blue moves next.
- On narrow screens, select the magnifying glass to zoom and pan. Tap a cell to preview it, then confirm, reselect or cancel. All corners remain reachable. The view follows review steps, hints and candidate selections. Zoom out to return to single-tap play.
- Use Tab to focus the board, the arrow keys to select a cell, and Enter or Space to play. Toggle **#** for move numbers. Esc exits focus mode or analysis. The header switches language and theme.
- **Records** keeps up to 20 recent games in browser storage, migrates the previous single save and preserves conflicting tab edits as separate lines. Tabs remember their review positions and retain the longest recorded time for the same turn. Shared positions and the puzzle open separately. If storage is unavailable, export before closing the page.
- **Share position** puts the size, swap rule and moves through the selected turn into the URL fragment. Anyone with the link can read and replay those moves. Later moves and clock times are omitted.
- **Export record** saves all moves of the selected line, including moves beyond the review cursor. JSON files omit clocks, player identity and other branches. Import the [sample](docs/center.json) in two-player mode. Files over 64 KiB, illegal swaps, repeated cells and moves after a win are rejected.

## Inside the engine

A bridge has two possible connecting cells. If your opponent takes one, the other still links the groups. [HexAxis](src/ai.js) tracks connectivity incrementally and rolls it back during search. It compares distances from both goals and uses a second propagation pass with two distinct predecessors to estimate route resilience.

Tactical checks cover immediate wins, forced blocks, forks and double bridges with independent connectors. When several threats coexist, the engine looks for a move that meets all of them.

- **[Virtual connections](src/virtual.js)** · Hard and analysis use a bounded H-search at the root. AND joins independent connections and OR combines alternative threats. These results guide move ordering.
- **[Resistance networks](src/resistance.js)** · Current through each empty cell informs the shortlist. On the first shallow pass, the engine also compares effective conductance. Deep leaves use the cheaper connection evaluator.
- **Principal variation search** · Iterative deepening and alpha–beta pruning use narrow probes to test challengers. During play, the engine widens the window when the previous score proves a poor guide. History and cutoff moves inform ordering.
- **[Endgames and caching](src/search.js)** · A bounded table keeps up to 16,384 positions per search instance. Later turns can reuse ordering hints and exact endgame results. The solver seeks the fastest win or the longest defense. Interrupted searches never mark a position as solved.

Candidate filtering above ten empty cells can miss strong moves. The bounded inference covers only a subset of virtual connections. Swapping is heuristic. The tab caches up to 32 completed analyses in memory.

### Dynamic time management

| Level | Baseline | Adaptive range |
| --- | ---: | ---: |
| Easy | 65 ms | 25–90 ms |
| Standard | 340 ms | 120–480 ms |
| Hard | 1,170 ms | 400–1,550 ms |

Forced moves get short budgets. Contested positions get more time. A change of best move can raise the budget to its cap, while three stable iterations can shorten it. The engine estimates the cost of the next iteration before starting it. Actual response times depend on the device and scheduling.

Position analysis requests 800 ms. **Deep scan** requests 2,000 ms. An explicit `timeMs` keeps its fixed budget, including zero. The engine can reuse an exact endgame both directly and after a unique forced block. A separate [worker](src/analyst.js) computes reports and stops when the report closes. Local file mode computes reports in small batches.

The panel reports completed depth, nodes, nodes per second and elapsed time. Depth zero indicates an opening policy or initial ranking. The [search controller](src/engine.js) reuses an idle Web Worker, cancels obsolete requests and offers a retry or two-player continuation if the computer cannot move.

## Run locally

Unzip the [download](https://github.com/YufeiWang-cn/HexAxis/archive/refs/tags/v1.5.0.zip) and open `index.html`. The app needs no build, dependencies, account or API keys. File mode and the main-thread fallback cap the search budget at 650 ms. To use the Web Worker, serve the folder locally and open [localhost:8000](http://localhost:8000/).

```bash
python -m http.server 8000 --bind 127.0.0.1
```

Run `npm test` on Node.js 22 or later. The [test suite](tests) compares connectivity against an independent union–find oracle over all 19,767 positions on boards up to 3×3. It also checks scores, optimal moves and distances against exhaustive minimax in 18 generated endgames, alongside bridge tactics across all five sizes, dynamic budgets, move grading, variation trees, clock recovery, invalid links and search failures.

Optional browser checks use an installed Chrome, an isolated profile and a loopback server. The last command regenerates the ten screenshots in `docs/`.

```bash
npm install --no-save --package-lock=false playwright
npm run test:browser
npm run screenshots
```
