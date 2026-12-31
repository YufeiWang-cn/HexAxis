[![HexAxis · 纵横](docs/cover.svg)](https://yufeiwang-cn.github.io/HexAxis/)

<p align="center"><a href="https://yufeiwang-cn.github.io/HexAxis/"><strong>Play Hex</strong></a> · <a href="https://yufeiwang-cn.github.io/HexAxis/?puzzle=1"><strong>Solve move 27</strong></a> · <a href="https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&amp;analysis=11"><strong>Try analysis</strong></a> · <a href="https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&amp;analysis=23&amp;report=1"><strong>Game report</strong></a> · <a href="https://github.com/YufeiWang-cn/HexAxis/archive/refs/tags/v2.8.0.zip">Download v2.8.0</a> · <a href="README.md">简体中文</a></p>

**HexAxis** brings a Hex board, a local search engine and interactive game review into one browser tab. Play against the computer or a friend, find the move where the game turned, then take a different path while keeping the original game intact.

The name refers to the two axes of the board. The Chinese title, **纵横**, echoes an expression for alliances built across and along geographic lines. In Hex, connecting your two edges also cuts off your opponent.

**New in v2.8.0** · [B3 or F2 for Red on move 15?](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.A3.E1.E3.A2.C4.D2.E4.E2.D5.C3.A7.G3.E7.A4) Only one of 35 open cells keeps the win. [Compare the two lines](#red-to-play-with-35-open-cells) · [See the benchmark](#35-cell-checks-and-middlegame-retests)

## Find the move that does both

Red connects the top and bottom edges. Blue connects left to right. Take turns claiming empty cells, starting with red. Stones connect along shared edges and stay where they are placed. The first player to connect their sides wins.

After 26 moves, both sides are one stone away from winning. Red is up. Can you finish the red chain and cut off blue in the same move?

[![Move 27 on a 9 by 9 board. Click to play.](docs/puzzle.png)](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1)

<details>
<summary>Show the solution</summary>

Play **E5**. Red joins E4 to D6 and connects the two red borders. If red plays elsewhere, blue can take E5 to join D5 and F5. The [puzzle test](tests/match.test.cjs) checks every empty cell for each color.

![Red wins in the dark theme](docs/night.png)

</details>

## Twelve empty cells, one way through for Blue

[Open turn 14, B2](https://yufeiwang-cn.github.io/HexAxis/#pos=5.0.C2.B4.A5.D5.D4.C1.E2.A1.B1.D3.E3.C5.B3.B2) and step back once. Blue must connect the left and right edges. Would you reach for **A4** in the lower left or play **B2** closer to the center?

<details>
<summary><strong>Inspect the outcome and distance for each of the 12 moves</strong></summary>

**A4 wins for Blue in five plies. After B2, Red wins in eight.** Both counts start with Blue’s move and include both sides playing optimally.

1. Choose **Analyze**. If the panel has yet to show **Solved**, set the budget to 10 seconds and run **Deep scan**.
2. Open **Report** and expand turn 14. The twelve moves are grouped by winner. Only A4 belongs to Blue. Select B2 and A4 to inspect their lines. A check mark identifies the move played.
3. Open **Compare** to try another proven line one move at a time. Export the HTML report to keep all twelve lines and their distances offline.

[![The five-ply win for Blue after A4, with all twelve choices grouped by winner](docs/certificates-en.png)](https://yufeiwang-cn.github.io/HexAxis/#pos=5.0.C2.B4.A5.D5.D4.C1.E2.A1.B1.D3.E3.C5.B3.B2)

[See the B2 line in Chinese](docs/certificates.png)

</details>

## Red to play with 35 open cells

[Try move 15 on the 7 × 7 board](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.A3.E1.E3.A2.C4.D2.E4.E2.D5.C3.A7.G3.E7.A4). Red needs to connect top to bottom. B3 sits close to A3 and C4, while F2 is far from Red’s stones. Which move keeps the win?

<details>
<summary><strong>Reveal the only winning move and compare the reply</strong></summary>

Only [F2](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.A3.E1.E3.A2.C4.D2.E4.E2.D5.C3.A7.G3.E7.A4.F2) wins for Red. After [B3](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.A3.E1.E3.A2.C4.D2.E4.E2.D5.C3.A7.G3.E7.A4.B3), Blue has a winning line starting at G1. The [independent solver](tests/corpus28.cjs) checked all 35 choices on synthetic position `6450800`.

Open the B3 branch, return to the start, then open the full report under Analysis. Select 350 ms per move, turn off automatic rechecks and run deep review. Select **15** in the played-move panel to compare both lines. **35 → 34** means the engine placed B3 on a copy and checked the 34-cell position with Blue to play. The verdict “Winning to losing” requires evidence for both positions.

[![Move 15 in deep review. F2 keeps Red’s win and B3 gives Blue a winning line.](docs/review35-en.png)](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.A3.E1.E3.A2.C4.D2.E4.E2.D5.C3.A7.G3.E7.A4.B3)

The screenshot uses a fixed-step clock. Your device may prove the result another way or leave the move unresolved within the budget.

</details>

## One winning move among 34 open cells

[Play Blue after move 15](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.F1.C1.D2.A3.D3.B3.G3.B4.E4.C5.D5.F5.F6.C6.E7). Blue needs to connect left to right. Red has three stones in the middle. Would you reinforce the top or try to break through below?

<details>
<summary><strong>Reveal the only winning move and see how move 16 changes the outcome</strong></summary>

[D6](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.F1.C1.D2.A3.D3.B3.G3.B4.E4.C5.D5.F5.F6.C6.E7.D6) is the only move that keeps Blue’s win. [E3](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.F1.C1.D2.A3.D3.B3.G3.B4.E4.C5.D5.F5.F6.C6.E7.E3) lets Red force a connection from top to bottom. The [independent solver](tests/corpus27.cjs) checked all 34 placements.

Open the E3 line, go to the start, then choose **Analyze** → **Report**. Set 350 ms, turn off rechecks and run **Deep review**. Select **16** under **Played moves**. Compare the recommended D6 line with Red’s virtual connection after E3. **34 → 33** means the engine placed E3 on a copy of the board and checked the result with Red to move.

[![Move 16 changes a Blue win into a Red win. The report shows the 34-cell check and both lines.](docs/review34-en.png)](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.F1.C1.D2.A3.D3.B3.G3.B4.E4.C5.D5.F5.F6.C6.E7.E3)

The screenshot uses a reproducible test clock. Device speed can change the search order. The engine can skip the extra check if it already has a proof or time is short.

</details>

## With 33 open cells, can you win without playing the top pick?

[Take Red after move 16](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.B2.D1.E2.A3.G2.C3.D5.A4.C6.B4.A7.F4.D7.G4.G7.C5). Try [C4](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.B2.D1.E2.A3.G2.C3.D5.A4.C6.B4.A7.F4.D7.G4.G7.C5.C4) and [B1](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.B2.D1.E2.A3.G2.C3.D5.A4.C6.B4.A7.F4.D7.G4.G7.C5.B1) from the same position. Both moves are on the left half of the board. Only one keeps the win.

<details>
<summary><strong>Reveal all seven wins and check the move you played</strong></summary>

Red wins with **D3, E3, F3, C4, D4, E4 or B5**. B1 gives Blue a win. The [independent solver](tests/corpus26.cjs) checked all 33 placements.

[Open the C4 line](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.B2.D1.E2.A3.G2.C3.D5.A4.C6.B4.A7.F4.D7.G4.G7.C5.C4), go to the start, then choose **Analyze** → **Report**. Set 350 ms, turn off rechecks and run **Deep review**. Select **17** under **Played moves**. The first search chose E3. A separate check placed C4 on a copy of the board and searched with Blue to play and 32 open cells. Red still wins. The shortest winning distance remains open.

[![Move 17 shows the child check for C4, the winner on each side of the move and the supporting line](docs/child-check-en.png)](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.B2.D1.E2.A3.G2.C3.D5.A4.C6.B4.A7.F4.D7.G4.G7.C5.C4)

The screenshot uses a reproducible test clock. Device speed and cache hits can change the order of searches. If the move already has a proof or time runs short, the extra check may not appear.

</details>

## One winning move among 32 open cells

[Play Blue on this 7×7 board](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.B1.A2.E2.C2.B4.B3.E4.F3.E5.A4.F5.A5.D6.D5.D7.F6.F7). Red just played F7. Blue’s A4 and A5 touch the left edge, while F3 and F6 are still one column short of the right. Red has three stones in column E. Where can Blue break through?

<details>
<summary><strong>Reveal the answer and compare two continuations</strong></summary>

**Play E3.** It touches F3 and slips between Red’s E2 and E4. Try [E3](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.B1.A2.E2.C2.B4.B3.E4.F3.E5.A4.F5.A5.D6.D5.D7.F6.F7.E3), then step back and try [A1](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.B1.A2.E2.C2.B4.B3.E4.F3.E5.A4.F5.A5.D6.D5.D7.F6.F7.A1). Choose **Analyze** to inspect Red’s replies. A1 reaches the edge but gives Red a win.

The [independent solver](tests/corpus25.cjs) checked all 32 placements. The engine selects a few candidates and examines the resulting 31-cell positions. A timed search can recommend a proven win while leaving other lines unresolved.

</details>

## With 31 open cells, should Red take C4 or D4?

[Start just before move 19](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.C1.A1.A2.E1.B2.G2.E2.B3.F2.E3.A3.F3.D3.A5.A7.C6.C7.D7). Red needs to connect top to bottom. C4 and D4 are neighbors. Which one holds the win?

<details>
<summary><strong>Reveal the answer and try both branches</strong></summary>

**D4 wins. C4 loses.** Open [C4](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.C1.A1.A2.E1.B2.G2.E2.B3.F2.E3.A3.F3.D3.A5.A7.C6.C7.D7.C4) and [D4](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.C1.A1.A2.E1.B2.G2.E2.B3.F2.E3.A3.F3.D3.A5.A7.C6.C7.D7.D4) to explore Blue’s replies. A separate solver checked all 31 legal placements and found seven wins for Red. Can you find another?

The other six are B5, D5, E5, B6, D6 and F6. [Check the reference labels](tests/corpus24.cjs). Timed analysis may prove just one of these moves while leaving others open.

</details>

## One winning move among 28 open cells

[Take Blue](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.A1.C1.G1.E1.A2.F2.B3.A3.C4.G5.G4.A6.F5.B6.E6.F6.A7.B7.E7.C7.F7) and connect left to right. Would you reach for G2 on the right edge or move one column inward?

<details>
<summary><strong>Reveal the winning move and a refutation</strong></summary>

**Only F3 wins.** After [G2](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.A1.C1.G1.E1.A2.F2.B3.A3.C4.G5.G4.A6.F5.B6.E6.F6.A7.B7.E7.C7.F7.G2), Red can take B2. Step back, [play F3](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.A1.C1.G1.E1.A2.F2.B3.A3.C4.G5.G4.A6.F5.B6.E6.F6.A7.B7.E7.C7.F7.F3) and compare Red’s options. An [independent solver](tests/corpus23.cjs) checked all 28 placements. The timed search may only establish some of them.

[Try a second position](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.C1.E1.D2.C2.B3.F2.A4.A3.C4.C5.A5.E5.F5.G6.C6.A7.B7.C7.E7.F7.G7). Both B2 and D4 keep Blue’s win. B6 loses. Increase the search budget and check the evidence for the played move and the engine’s choice separately.

</details>

## 27 open cells. Can F5 hold?

[Play as Red](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.G7.A2.F6.B2.G2.B7.A6.C7.A4.C5.E1.C6.D2.C3.B5.G6.B4.B3.C2.D6.D5.C1). Near the right edge, F5, E5 and G4 are only a cell or two apart. Which choices keep the win?

<details>
<summary><strong>Reveal the two winning moves</strong></summary>

**Red wins with G4 or E5.** [Try F5](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.G7.A2.F6.B2.G2.B7.A6.C7.A4.C5.E1.C6.D2.C3.B5.G6.B4.B3.C2.D6.D5.C1.F5) and choose **Analyze** to look for Blue’s reply. Once Blue’s win is established, return to the previous position in the same tab. Hints will avoid F5. A short search may only find one win. The full answer comes from [independently solving all 27 choices](tests/corpus22.cjs).

</details>

## With 26 cells open, which move should the engine check first?

[Try this 7×7 position](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.A4.F4.B7.E2.G1.A5.D4.F2.F1.G7.C3.B5.A7.B6.G3.E6.E3.D1.A3.F3.F6.F7.E5). Blue to move. Compare **D3, D5 and G2**. The right edge looks inviting. How could Red respond to G2?

<details>
<summary>Which of these three moves win?</summary>

**Of these three, D3 and D5 win.** After G2, Red can reply at E4 or D5. Under a [controlled clock](tests/search21.test.cjs), the new search gives several candidates a short first pass, then concentrates on the leaders. It proves D3 within the simulated 350 ms budget. Actual progress varies with device speed and load.

</details>

## Three winning moves among 23 open cells

[Open this 7×7 position](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.D7.D6.E7.F5.E5.E3.G2.G1.D5.E6.B5.B4.A4.B2.F3.G5.A6.G3.A3.A1.F6.E1.D2.F7.B1.C2). Red to play. **C6** sits close to Red’s stones on the lower left. Does it keep the win?

<details>
<summary>See all three moves and a reply for Blue</summary>

**A2, C4 and A5** win. After C6, Blue can refute the move with **C4**. The report below shows another winning reply, **D1**. [Open the C6 branch](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.D7.D6.E7.F5.E5.E3.G2.G1.D5.E6.B5.B4.A4.B2.F3.G5.A6.G3.A3.A1.F6.E1.D2.F7.B1.C2.C6), step back once and choose **Analyze** and **Line**. The engine can stop after proving one win. A separate [exhaustive solver](tests/corpus.cjs) checks all 23 choices to establish the full set.

[![A proven winning alternative to C6 on turn 27](docs/decision.png)](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.D7.D6.E7.F5.E5.E3.G2.G1.D5.E6.B5.B4.A4.B2.F3.G5.A6.G3.A3.A1.F6.E1.D2.F7.B1.C2.C6)

Open **Report** and expand turn 27. Red had a forced win before C6. Blue has one afterward. The original search keeps its pick, depth, node count and elapsed time. The report lists certified moves separately. Branches can share a verified position while each keeps its own played reply.

![Search measurements, outcomes before and after the move and per-move evidence](docs/ledger.png)

</details>

## Two winning moves for Blue

[Open this 5×5 exercise](https://yufeiwang-cn.github.io/HexAxis/#pos=5.0.E5.C1.C3.D4.E4). Red has just played E4. Can Blue afford to answer at E3? Only two of the 20 open cells keep the win.

<details>
<summary><strong>Reveal the winning moves and the reply to E3</strong></summary>

**D2 and B5 both win.** After E3, Red can win with B3. [Open that variation](https://yufeiwang-cn.github.io/HexAxis/#pos=5.0.E5.C1.C3.D4.E4.E3), step back once and choose **Analyze** and **Line**. The numbered outlines show one continuation. Search can stop after finding a win. The full set comes from [independent exhaustive verification](tests/midgame-oracle.cjs).

![Blue wins with D2 while the recorded E3 gives Red a win](docs/frontier.png)

</details>

## One winning move among 19 open cells

[Open the 5×5 middlegame](https://yufeiwang-cn.github.io/HexAxis/#pos=5.0.E5.C1.C3.D4.E4.E3). Red played E4 and Blue replied at E3. Which move gives Red a way to connect C3 to both borders?

<details>
<summary><strong>Reveal the winning move and a sample continuation</strong></summary>

**Red plays B3.** If Red tries B2 or A2, Blue can take B3 to win. Choose **Analyze** and preview the variation to see one possible reply sequence. The engine can stop once it proves one winning move. For this exercise, each of the 19 legal moves was checked separately to confirm uniqueness.

[![The winning move at B3 and one line of play](docs/middle.png)](https://yufeiwang-cn.github.io/HexAxis/#pos=5.0.E5.C1.C3.D4.E4.E3)

</details>

## Why does E4 win?

[Open the 7×7 exercise](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.E1.B1.C2.A3.E2.A4.F2.D4.B3.B5.D6.B6.E7.B7.F4). Red has just played **F4**, allowing Blue to strike at **F3**. Go back one move, select **Analyze** and switch to **Proof**. Look one cell left of F4.

[![E4 with three pairs of replies and the defensive region marked in gold](docs/proof.png)](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.E1.B1.C2.A3.E2.A4.F2.D4.B3.B5.D6.B6.E7.B7.F4)

- **Read the board** · The number 1 marks the suggested move. Dots show cells used in a virtual connection. If Blue takes one end of a linked pair, Red can reply at the other. Gold outlines mark cells that intersect the threats found. Each defense still needs checking.
- **Compare the replies** · Start a deep review and expand move 15. Compare the suggested E4 line with the F3 reply to the played F4. A winning strategy may have many possible continuations. Proving the winner alone does not establish the shortest win.

### Where the static evaluation goes wrong

Run a deep review of the 7×7 exercise and move the slider to turn 15. After Red plays F4, the static evaluation rises from **+23** to **+55**. The proven outcome flips from **+98** to **−98**. Choose **See move** to compare the reply **F4 → F3** with the recommended **E4**.

[![Static evaluation, search scores and proven outcomes at move 15](docs/evidence.png)](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.E1.B1.C2.A3.E2.A4.F2.D4.B3.B5.D6.B6.E7.B7.F4)

## One position, two boards

[Start after move 11](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&analysis=11) and choose **Compare**. Both the recorded **B6** and the suggested **E5** bring blue closer to the far edge. Look at E5 on the left. The engine found a virtual connection to both borders. When red takes one of the connecting cells, blue has another way through.

[![Compare the forecast starting at E5 with five moves of the recorded line starting at B6](docs/compare.png)](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&analysis=11)

- Select a candidate, the recorded line or a custom line on either board. Step through them independently, including a recorded swap, or swap colors yourself when eligible. Numbers show the order of the new stones. Scores refer to the first move when comparable evidence is available.
- Select an empty cell to replace the rest of that draft. **Save line** creates a two-player branch through the visible move and preserves the original game.

## From report to replay

[Open the example report](https://yufeiwang-cn.github.io/HexAxis/?puzzle=1&analysis=23&report=1). Choose **Key** and select **24 · I3**. The board returns to the position before Blue played I3, with Red one move from winning. Run **Deep scan**, open **Tree** and try E5. You can compare both replies without losing the original game.

![Whole-game report with accuracy, grade distribution, phase breakdown, move times and alternatives](docs/report.png)

The screenshot uses a constructed 9×9 exercise and a simulated browser clock. Red missed a win at B9 by playing A1 on turn 17. Select a time bar or a graded move to revisit the decision. Games without clock data, including the built-in puzzle and JSON imports, show no times.

- **All** compares played moves, alternatives, grades and elapsed time. **Key** filters for mistakes, blunders and graph events. At the same grade, the suggested review prioritizes immediate tactics and proven reversals.
- **Tree** groups related games and lets you jump to any saved node. **Try** saves only the first candidate move in a new two-player branch. The arrows preview possible replies.
- **Stars** returns you to positions after bookmarked moves. Add a note of up to 500 characters to the current position in **Tree**. Related branches share notes and stars along their common prefix. Unrelated games keep separate notes even with identical openings. Choose **Copy here** to adopt an older note of unknown origin. Links and JSON always exclude notes and stars.

![Related variations, candidate lines and local notes](docs/tree.png)

### Look inside a decision

Open **Report**, choose **350, 800 or 2,000 ms** per move and start **Deep review**. It checks critical moves first, completes the other decisions and verifies the final position of unfinished games. **Recheck** is enabled by default for the two shorter budgets. It revisits up to four positions at 1,050 or 2,000 ms. Conflicting evidence and unverified replies take priority over unverified endgame distances, other key moves, unstable leaders or close scores. Expand the row to check the reason, the two leading moves and whether the earlier result was retained.

[Review D7 on move 18](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.C1.A1.A2.E1.B2.G2.E2.B3.F2.E3.A3.F3.D3.A5.A7.C6.C7.D7.B1). Blue could win with B5 but played D7, giving Red the win. If a losing reply is known but the earlier position remains open, the queue favors this decision among equally ranked positions. Conflicts still come first and the limit stays at four rechecks.

Expand a row to inspect the leading move at successive depths, up to five candidate lines and the actual search budget. Choose **Both**, **Static** or **Search** to compare the curves from Red's perspective. The dashed line preserves the original static evaluation. The solid line shows actual search scores with gaps for missing analysis. Diamonds mark proven outcomes and completed connections.

![Deep review of the same exercise with one decision expanded to show depth, score gap and lines](docs/deep.png)

### When two searches disagree

[Load the position](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.E2.A2.A3.C2.E3.F3.A5.F4.E5.G4.B6.B7.G6.F7.D7.A1), step back once and choose **Analyze** → **Report**. Run a 2,000 ms deep review, then open **Compare**. Here the report prefers E1 while the 800 ms live analysis prefers D6. Switch between them to inspect the depth and replies. The **Tree** tab follows your selection. Even when the report goes deeper, you can reopen the dialog and return to the live search retained in this tab.

[![After reopening the review, switch between E1 at 2,000 ms and D6 at 800 ms.](docs/priority-en.png)](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.E2.A2.A3.C2.E3.F3.A5.F4.E5.G4.B6.B7.G6.F7.D7.A1)

[See the Chinese interface](docs/priority.png) · [Compare a shorter 350 ms review](docs/search-source-en.png)

Switching resets unsaved trials. Use **Save line** to keep a branch. Each search keeps its ranking and respects verified outcomes. Previewing a search leaves the report intact. Applying a manual scan takes a separate action. The switch appears only when the searches differ. Screenshots use a controlled clock. Depth and move order can vary by device.

### Two lines for one move

[Open the C1 exercise](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.B1.A1.D2.A2.F2.A3.G3.B4.A4.D4.A5.F4.B5.D5.G5.E5.C6.F5.D6.F7.G6.C1), step back, run a deep review and select C1 under move 22. After Blue plays C1, Red can win. The first line starts with **C1 → D3** and ends with a red connection on G1 at ply 12. **C1 → B3** illustrates a virtual connection. Neither line establishes the shortest win.

[![A terminal continuation and a virtual connection example for C1 on move 22](docs/dual-proof-en.png)](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.B1.A1.D2.A2.F2.A3.G3.B4.A4.D4.A5.F4.B5.D5.G5.E5.C6.F5.D6.F7.G6.C1)

[See the Chinese interface](docs/dual-proof.png)

- **Trace a move** · The report groups the recommendation, played move, candidates and added proofs by cell. Cached proofs carry a label. A child proof includes the reply that supports it. The offline HTML keeps both lines.
- **Handle conflicts** · A faster exact win or a longer exact defense invalidates a conflicting optimal distance and any grade that requires it. An agreed winner can stand. Withdrawing a child proof also withdraws dependent recommendations and refutations up the line.

### Verify played moves

[Open the G2 example](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.A1.C1.G1.E1.A2.F2.B3.A3.C4.G5.G4.A6.F5.B6.E6.F6.A7.B7.E7.C7.F7.G2), step back, choose **Analyze**, then **Report** → **Deep review**. Select **Verified** under **Played moves** and expand move 22. Blue had a win before playing G2. Red has one afterward. Select **F3** and **G2** to inspect both lines.

[![Blue played G2 on move 22. F3 would have kept the win. Compare the winners before and after the move.](docs/verification-en.png)](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.A1.C1.G1.E1.A2.F2.B3.A3.C4.G5.G4.A6.F5.B6.E6.F6.A7.B7.E7.C7.F7.G2)

[See the Chinese interface](docs/verification.png)

- **Move numbers** · Green means verified, amber means unverified and red flags a conflict. Select a number to open its explanation and move the plot cursor. If a filter hides the move, the list switches back to **All**.
- **Direct proof** · Only a proof obtained by the selected search counts as direct, including checks at 33–35 open cells during that call. The report distinguishes exact cache hits, reused positions, merged proofs and neighboring positions. When two wins have verified lengths, the report can show the faster known line while withholding a grade until the global optimum is proven.
- **Both positions proven** · Check whether the winner changed between the two positions. A move can pass both filters, so the counts overlap. Both exclude conflicts and swaps. The HTML export preserves these counts.
- **Verification and grading** · Knowing the winner after a move can verify its outcome. Grading a change of winner also requires evidence about the position before the move. A win can be known while its shortest distance remains open. Swap decisions are excluded. The final position helps verify the last move without adding another turn.
- **Open questions** · Filter by **Unverified** to see where the outcome remains open. Conflicts suspend grading. The report and offline HTML locate each disagreement before, after or across the move. Disputed winners take priority over disputed distances.
- **Refuted picks** · If every ranked move loses, the engine can offer an unverified move outside the shortlist. The report keeps the first search for inspection and drops its stability and score gap. For multiple exact winning choices, hints prefer the shortest known win and break ties by coordinate. When every legal move independently loses, the parent can be declared lost. Deriving the longest defense from those moves requires all their exact distances.
- **Temporary evidence** · Live analysis and related branches can refresh a report. The page and exported HTML separate the saved count, extra moves verified here and affected records. A matching measurement also identifies the source and budget. Reopening the branch can show just its own saved batch.
- **Proof dependencies** · To declare a loss, the evidence must cover every possible defense. A branch borrowing this conclusion carries its dependencies. Evicting or withdrawing a source retracts the dependent claims and preserves independent searches. One immediate threat can still be blocked, so it cannot establish a forced loss in two plies.
- **Restoring a review** · The archive checks the played move, evidence source and budget against the first pass. Pausing and freezing the recheck plan use the same validation rules. Manual adoption binds the candidates, budget and position reuse to the accepted measurement. Each branch saves its own searches and explicitly adopted analyses. Shared evidence is combined for display. Clearing one review leaves other branches’ independent proofs intact. **Run deep review again after upgrading to v2.8.0.** Saved games and notes carry over.

### What will survive a reload?

[Open this branch](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.A1.C1.G1.E1.A2.F2.B3.A3.C4.G5.G4.A6.F5.B6.E6.F6.A7.B7.E7.C7.F7.G2) and inspect move 21. In the example below, the saved 350 ms batch verified one move. Live analysis at 800 ms established that Red lost a win by playing F7. The page now shows two verified moves, one with both positions proven. The summary separates the saved and live counts, and each affected row identifies its source.

[![Move 21 with the saved batch, live evidence and their separate search budgets](docs/temporary-en.png)](docs/temporary-en.png)

Reloading restores the saved batch. Export the current HTML report to keep a copy of the temporary conclusions and their sources. The screenshot uses the fixed-step clock in the [browser regression](tests/v28-browser.cjs).

### Follow the evidence

[Open move 15, E4](https://yufeiwang-cn.github.io/HexAxis/#pos=5.0.C2.A4.D4.C5.D5.A1.C4.A2.B5.A3.C1.E2.B1.E5.E4), step back and choose **Analyze**. Red can connect immediately at **C3**. Step forward, let the engine solve Blue’s position, then step back. Open **Report**, select **Moves with added proofs** and expand move 15. Choose **C3** to inspect the immediate win from the original search. Choose **E4** to see Blue win in six plies, a result derived from the next position. Both counts start with Red’s move.

[![The original search proves C3. Solving the next position establishes what happens after E4.](docs/sources-en.png)](https://yufeiwang-cn.github.io/HexAxis/#pos=5.0.C2.A4.D4.C5.D5.A1.C4.A2.B5.A3.C1.E2.B1.E5.E4)

[See the Chinese interface](docs/sources.png)

- **Read the source** · “This search” identifies lines returned by the original search. “From child” uses a result from the position after a move. “Merged proof” comes from another analysis. New evidence can upgrade a line while preserving the original move estimate. The filter counts affected turns, which also appear in the grading categories. The offline report retains these sources.
- **Switch views** · After a scan, open Compare or the variation tree to see the updated lines immediately. When different move orders lead to the same position, the app labels any reused analysis. Applying it to a report leaves the same label in the revision history.
- **Withdraw a claim** · The [evidence manager](src/evidence.js) tracks which choices depend on a child position. A conflict withdraws affected conclusions across branches. Reloading rebuilds claims from independent evidence and validates references and recheck plans. An invalid pause record leaves the last valid report available.

- **Inspect a decision** · Each line keeps the original search, certified choices and final pick separate. A proven win through one continuation leaves the optimal distance unknown. When the mover has a proven loss, every legal placement preserves the opponent’s win. The report carries that outcome forward without inventing a reply or distance. Inferred outcomes identify the supporting position. Conflicting winners or exact distances suspend the affected grades and move both positions to the front of the recheck queue.
- **Verify evidence** · A line ending in a connection must stop on the first winning stone and name the correct winner. Every assignment of one cell per virtual pair must connect. Exact outcomes are checked against immediate wins and double threats. A later dispute about the winner supersedes a dispute about distance. An example line alone cannot establish optimality.
- **Pause and resume** · Rechecks keep their original reason and starting assessment even when two workers finish out of order. An offline HTML report preserves the search and proof details. Deep reviews are versioned. Run them again after upgrading. Saved games and notes carry over.

- **Filter by evidence** · Select any category to see just those moves. Graded share is the number of graded moves divided by all turns. Wins retained are a subset of proven moves.
- **Check the final position** · An unfinished game has a separate panel for the next move, evaluation and recheck. This counts toward rechecks without adding a played turn. The HTML report includes the panel.
- **Update one decision** · From a completed review, click a row to return to the position before the move. Set the budget to 2, 5 or 10 seconds, run the analysis and reopen the report. Choose **Apply analysis to report** when the new estimate improves on the old one. New proofs merge automatically. Replacing estimates, rankings and search budgets requires confirmation. Each position keeps up to eight changes with the previous and current choices, assessments and budgets. Branches share proofs for the common position while keeping the actual replies separate.

![Evidence breakdown and the automatic and manual passes on move three](docs/audit.png)

The three moves above have insufficient evidence for grading, so both accuracy fields show a dash. Expand move three to compare the budgets for the automatic and manual passes.

[Try D1 on turn 16](https://yufeiwang-cn.github.io/HexAxis/#pos=5.0.A2.D4.A5.B2.A1.C1.C5.C3.C4.E5.C2.E2.D5.B5.E4.D1). The quick report can establish that D1 wins. Exact analysis shows it takes seven plies, while B3 or A4 wins in five. The slower D1 earns Excellent once the distance is known.

- **Pause and resume** · Closing the report, switching panels or hiding the page pauses the queue. Starting a new review keeps the previous complete report available until the new one finishes. Cancel to recover it.
- **Local history** · [IndexedDB](src/archive.js) holds up to eight reviews and their progress, keyed by version, board size, swap rule and moves. Open the same record after a reload to resume. **Clear this review** removes the saved review and retracts the evidence it supplied. Independent live analyses remain available. The cache excludes annotations, stars and game clocks. If another tab changes the saved review, your local copy stays in memory. Reload to see the latest saved version. Storage failures also leave a tab-only copy. Earlier versions’ analyses need to be rerun.
- **Export HTML** · Save a completed quick or deep report with its moves, charts, evidence, version, search budgets, fallback warnings and recorded times. The file works offline. Notes and stars are included only if you select the checkbox. Check the contents before sharing.
- **Inspect the distance** · [Open this 5×5 position](https://yufeiwang-cn.github.io/HexAxis/#pos=5.0.A1.A4.C4.A2.B2.E4.E3.C3.D3.E2.C2.D4.B1.C1.B3), go back one move, then choose **Analyze** and **Report**. Expand turn 15. D2 wins in 3 plies and the recorded B3 wins in 5. Both counts start before the move and include both players. The difference is displayed only when exact distances are available.
- **Verify a reversal** · [Open this 5×5 exercise](https://yufeiwang-cn.github.io/HexAxis/#pos=5.0.D3.C3.E4.A2.E2.C5.A5.A4.A1.D4.D2.B2.B4.D1.B5.E5.E1) and choose **Analyze** and **Report**. Red gave up a forced win by playing **E1** on move 17. Select the row to return to the position with nine cells left. Try **C2**, the only winning move.

<details>
<summary><strong>How are the grades calculated?</strong></summary>

- The [quick report](src/report.js) compares all legal moves from the mover’s perspective. Gaps of 0, 1–3, 4–10, 11–24 and 25+ give provisional labels of Pick, Excellent, Good, Inaccuracy and Mistake. Pick means the move matches the highest estimate, including ties. The first move follows the engine’s opening policy.
- Deep review tries to include the played move even outside the top five. Only comparable scores from the same completed iteration count. The row shows the raw gap Δ. The grade uses `95 × tanh(Δ / 440)` on the quick report scale. At depth three or more, the last two iterations must agree on the leader and score sign for a Stable label. A recent A → B → A → A reversal requires one more confirming iteration. Estimates at every depth stay outside the accuracy calculation.
- Immediate wins, unique blocks and proven outcomes take priority. Exact solutions also compare the distance to the end. Missed immediate wins, missed blocks and proven reversals have separate counts. Missing an immediate win while retaining a proven win counts as a Mistake. Giving up a proven win counts as a Blunder. A slower win or shorter defense without a missed immediate tactic counts as Excellent. The report shows how many moves qualified for accuracy.
- Accuracy averages 100, 95, 85, 65, 35 and 0 points for the six grades across tactical and proven decisions only. Good and Inaccuracy currently appear only as provisional grades. The Best move percentage counts top grades among rated moves. Phases split the number of placements into thirds. The first two swap-rule turns, wins with unconfirmed optimality and positions where every reply loses immediately to one of several threats are ungraded. The swap itself belongs to the opening phase and adds no stone. Totals follow final colors.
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
| Is the endgame solved? | With twelve or fewer empty cells, Standard, Hard and analysis try an exact search first. **Solved** reports the outcome for the selected move under optimal responses. |
| How close is a connection? | **Red** and **Blue** trace paths that need the fewest additional stones, assuming no further interference. |
| Can I test another move? | Choose **Branch here** at an earlier turn. **Parent game** returns to the branch point. Undoing past it moves that point back to the shared prefix. Review and analysis pause the clock. |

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

- **[Virtual connections](src/virtual.js)** · Hard, analysis and Standard after the opening use bounded H-search at the root. AND joins independent connections and OR combines alternative threats. Intersecting the sets of cells required by proven threats identifies where a defense must play.
- **Openings and ordering** · Swap decisions use the connection values of the center, the acute corner and individual openings for each board size. An enclosed cell drops in priority when neither color can join separate groups there.
- **[Resistance networks](src/resistance.js)** · Current through each empty cell informs the shortlist. On the first shallow pass, the engine also compares effective conductance. Deep leaves use the cheaper connection evaluator.
- **Principal variation search** · Iterative deepening and alpha–beta pruning use narrow probes to test challengers. During play, the engine widens the window when the previous score proves a poor guide. History and cutoff moves inform ordering.
- **[Endgames and caching](src/search.js)** · A bounded table keeps up to 16,384 positions per search instance. Later turns can reuse ordering hints and exact endgame results. Rotated and color-transposed solutions map back to the original board. A separate cache retains proven outcomes for up to 128 positions, keyed by board, side and swap rule. A shorter search can reuse a proven move. A list of losing candidates alone cannot establish a forced loss.

- **Proving a win** · With 9–16 empty cells, Standard, Hard and analysis can spend part of the budget on depth-first proof-number search (DFPN). A proof establishes the winner without necessarily finding the shortest win. With 17–26 open cells on any supported size, a bitboard solver compresses existing connections into links between the remaining cells. It reserves up to 65%, 45%, 30%, 22% or 16% of the remaining budget at 17–20, 21, 22–23, 24 or 25–26 cells respectively. At 24–26 open cells the first pass gives up to 2,048 visits each to the top six choices and the played move. The next pass gives up to 24,576 each to the first two unresolved choices and the played move, then widens the search. Tracing a line only reads the proof table. It shares solved subtrees across candidates and keeps individual proofs when the full position remains unsettled. The shared distance solver gets first use of the budget with up to eight cells open. At 9, 10, 11 and 12 cells it can spend up to 75%, 50%, 35% and 22% respectively before falling back to regular search.

- **With 27–32 cells open** · The first two iterations reserve time for proving outcomes. With 27 open cells and a moderate setup cost, the static leader gets a short probe of up to 4,096 visits before the second iteration revises the ranking. With 12 or more mandatory defenses, try a proven counter as a candidate and check it independently for the other color. Normally the engine checks up to six choices. Smaller defense sets can be checked in full.
- **Checking the played move** · With 27–32 cells open, analysis can resume the actual move for up to 131,072 visits before deepening an unresolved position. Once the root is proven, the check can take up to 55% of the remaining time, capped at 256 ms and 262,144 visits within the shared allowance. After 160,000 entries a child table reserves space for branching decisions. At 262,144 entries the engine stops resuming that instance.
- **With 33–35 cells open** · After depth two or at the end of a search, analysis can check an unresolved move once on a private copy with 32–34 cells left, even if the root is unresolved. The check needs over 8 ms left and uses at most half the remaining time. Its limits grow from 90 ms and 32,768 bitboard visits at 350 ms to 180 ms and 65,536 visits at 2,000 ms. It shares the overall work allowance and uses at most 50 ms when at most 8,192 visits remain.
- **Critical replies** · The engine checks a forced block or up to nine mandatory defenses from intersecting threats. If it can only try the top two replies, one winning reply can refute the move. Failing to find one leaves the outcome open. A 33-cell child can search one reply further to reach the 32-cell frontier within the shared time and work limits.
- **Middlegame scheduling** · With 27 cells left, play retains the first ranking. Review gives critical defenses an initial slice and can resume both the played move and a promising counter. A move seen in a refutation needs a fresh proof for the other side.
- **Proof dependencies** · An all-replies proof keeps its independent child evidence even when a longer line is available for display. Withdrawing evidence invalidates dependent conclusions up the tree. Exact lines are checked for immediate tactical contradictions at every ply.

On boards of size 9 or larger with more than 26 open cells, Hard analysis uses the fifth-best score to rule out candidates that cannot reach the shortlist. The played move keeps its full search window. With up to 13 open cells, the engine also looks for solved child positions in the cache. A winning child settles the outcome for the mover, while the fastest win still requires comparison with other moves. A losing child rules out only that choice.

Candidate filtering above ten empty cells can miss strong moves. The bounded inference covers only a subset of virtual connections. Swapping is heuristic. The tab caches up to 32 completed analyses in memory.

### Dynamic time management

| Level | Baseline | Adaptive range |
| --- | ---: | ---: |
| Easy | 65 ms | 25–90 ms |
| Standard | 340 ms | 120–480 ms |
| Hard | 1,170 ms | 400–1,550 ms |

Forced moves get short budgets. Standard and Hard compare the two leading scores on the second iteration when possible. Close decisions can receive more time. With more than ten cells open and no forced defense, Hard and analysis using the same settings consider two more root candidates per depth starting at depth three, up to six extra. A change of best move can raise the budget to its cap, while three stable iterations or a single surviving defense can shorten it. Above 22 open cells, Hard prioritizes both leaders on the next iteration after a change. On 9×9, 11×11 and 13×13 boards, Hard can recheck virtual connections and forced replies for up to four moves after a change of leader. This requires more stones than the board width and more than 26 open cells. A timeout preserves individual proofs and discards unfinished heuristic comparisons. The engine estimates the cost of the next iteration before starting it. Actual response times depend on the device and scheduling.

Position analysis requests 800 ms. Choose 2, 5 or 10 seconds for a single **Deep scan**. An explicit `timeMs` keeps its fixed budget, including zero. The engine can reuse an exact endgame both directly and after a unique forced block. A separate [worker](src/analyst.js) computes quick reports online. [Deep review](src/deep.js) processes one or two positions at a time based on available logical processors. [Compare](src/compare.js) keeps the two drafts independent. The [HTML exporter](src/export.js) needs no scripts or remote assets in the saved file.

The panel reports completed depth, nodes, nodes per second and elapsed time. Depth zero indicates an opening policy or initial ranking. The [search controller](src/engine.js) reuses an idle Web Worker, cancels obsolete requests and offers a retry or two-player continuation if the computer cannot move.

## Run locally

Unzip the [download](https://github.com/YufeiWang-cn/HexAxis/archive/refs/tags/v2.8.0.zip) and open `index.html`. The app needs no build, dependencies, account or API keys. Local files can use the full budget with an [offline worker](src/offline.js). When workers are unavailable the interface shows the 650 ms main-thread limit and keeps stronger prior results. Alternatively, serve the folder locally and open [localhost:8000](http://localhost:8000/).

```bash
python -m http.server 8000 --bind 127.0.0.1
```

Run `npm test` on Node.js 22 or later. The [test suite](tests) compares connectivity against an independent union–find oracle over all 19,767 positions on boards up to 3×3. It also checks scores, optimal moves and distances against exhaustive minimax in 18 generated endgames, alongside bridge tactics across all five sizes, dynamic budgets, move grading, variation trees, clock recovery, invalid links and search failures.

### Checking engine decisions and grades

Run `npm run benchmark` to repeat the [endgame checks](tests/benchmark.cjs). Seed `20260504` generates 1,000 distinct 5×5 positions with nine cells left and no immediate win for either side. An independent exhaustive solver checks the winner, optimal distance and top grade across all **9,000 possible next moves**. There are 497 positions with both winning and losing moves, including 92 with exactly one winning move.

| Hard mode on the same positions | v1.6.0 | v1.7.0 through v2.8.0 |
| --- | ---: | ---: |
| Fastest win found in 724 winning positions | 716 | 724 |
| Longest defense found in 276 forced losses | 269 | 276 |
| Positions missing the optimal distance | 15 | 0 |

Fixed work, simulated clocks and real time are measured separately.

| Same 50 positions on 7×7 with 23–26 open cells | v1.9.0 | v2.0.0 |
| --- | ---: | ---: |
| Winning picks in the 34 winnable positions | 33 | 34 |
| Positions with a proven outcome | 49 | 50 |
| Specified moves with a proven outcome | 29 | 30 |

Both versions used the same inputs in Hard analysis with a 350 ms budget and a simulated clock advancing 0.1 ms per read. These numbers measure move selection and proof coverage on this sample. They cannot establish a match win rate.

#### A separate comparison with 26 open cells

The holdout contains 96 positions on 7×7, taken in seed order starting at 41000. Positions with a connection or a one-move win are excluded. Engine performance plays no role in selection. All 2,496 legal moves have reference outcomes. Both versions use Hard with a 350 ms simulated budget, 0.1 ms per clock read and a cap of 71,168 frontier visits per position. Analysis treats the first open cell in row-major order as the played move.

| Same inputs | v2.0.0 | v2.1.0 |
| --- | ---: | ---: |
| Winning picks in each mode | 60 of 60 | 60 of 60 |
| Positions proved in play / analysis | 96 / 95 | 96 / 95 |
| Played moves proved in analysis | 64 | 65 |
| Individual move proofs checked in analysis | 308 | 333 |
| Total frontier visits in play | 346,953 | 217,174 |
| Total frontier visits in analysis | 406,252 | 226,435 |

Each version reached the simulated time limit once in analysis. Neither hit the visit cap. Every claimed outcome agreed with the reference. **The gains here are in proof coverage and search work.** These counts cannot predict elapsed time or match win rates.

- [Run the comparison](tests/strength21.cjs) · `node tests/strength21.cjs` measures the current version. Add `--compare` in a Git clone containing the v2.0.0 commit to run both locally.
- [Recompute the labels](tests/strength21-oracle.cjs) · `node tests/strength21-oracle.cjs` checks all 2,496 choices. The BigInt reference solver shares a pruning principle with the engine based on the cells required by a winning strategy. The 550 positions below use a separate plain minimax implementation.

#### 27 open cells and large-board tactics

The [v2.2.0 benchmark](tests/strength22.cjs) covers **191 distinct positions and 6,398 labeled placements**. Each version runs 650 cold searches on Hard with a simulated clock advancing 0.1 ms per read. The checks cover every stated winner for the root, ranked choices, played move and individual proofs.

| Same inputs | v2.1.0 | v2.2.0 |
| --- | ---: | ---: |
| Winning move chosen when one exists | 474 / 490 | **490 / 490** |
| Winner established for the current position | 561 / 650 | **650 / 650** |
| Individual move proofs returned | 534 | 638 |
| Switches from a win to a loss at the next budget | 3 | 0 |
| Winner mismatches against reference labels | 0 | 0 |

- **7×7 midgame** · The 63 audit positions and four separate regression cases each have 27 cells open. Both play and analysis run with 350, 800 and 2,000 ms budgets. A disjoint set of 64 positions, the first eligible boards from seed 71300, uses 350 ms and a shared cap of 71,168 visits per position. Analysis treats the first open cell as the played move. Proofs for that move rose from 34 to 38. The other 26 played moves remain unverified even though all 64 root outcomes are known.
- **9×9, 11×11 and 13×13 tactics** · Each size has ten attacking and ten defensive positions with one winning move apiece. An independent check verifies short forced wins and refutations across 2,861 legal moves. Both versions found the winning move on all 60 boards in both modes. These are tactical regression tests.
- **Board symmetry** · `npm run benchmark` also tests all 131 midgames in their original orientation, rotated by 180°, transposed with colors swapped, and both transposed and rotated with colors swapped. Each group established the winner in all 131 positions and found a win in all 91 winnable cases. These checks cover 1,301 move proofs across four variants and are counted separately.
- **Limits** · The totals include repeated modes and budgets on the same board. The simulated clock controls search conditions. Actual elapsed time depends on the device. These tests measure move selection and proof coverage on the named samples. They cannot establish a match win rate or Elo rating.
- **Reproduce** · Run `node tests/strength22.cjs --compare` from a v2.2.0 checkout containing the v2.1.0 commit to reproduce the table. On the current branch it compares the working tree with v2.1.0. Run `node tests/corpus22.cjs` to recompute the 3,537 midgame labels with a separate BigInt implementation. Individual positions can take minutes. CI uses the checked midgame labels and rebuilds the large-board tactics on every run.

#### Comparing positions with 28 to 30 open cells

The [benchmark](tests/strength23.cjs) makes **594 cold starts per version** across 142 distinct positions and 4,083 labeled choices, including four 27-cell challenges from the previous suite. It checks every claimed winner in the root, played move, candidates and additional proofs.

| Same inputs | v2.2.0 | v2.3.0 |
| --- | ---: | ---: |
| Winning picks in winnable positions | 342 / 380 | **370 / 380** |
| Positions with a proven winner | 474 / 594 | **555 / 594** |
| Requested moves with a proven outcome | 194 / 272 | **203 / 272** |
| Switches from a win to a loss as work increased | 5 | **0** |
| Winning picks on four 28-cell challenges, two modes and three time limits | 9 / 24 | **24 / 24** |
| Large-board tactics with a winning pick and a proven winner | 48 / 48 | 48 / 48 |

**Held-out positions.** For each of 28, 29 and 30 open cells on 7×7, we took 64 consecutive eligible samples. The separate reference solver exceeded 40,000 recursive calls on 72 boards. We excluded them from the totals. The remaining 120 positions have 3,461 labeled moves and 67 wins for the player to move. With 350 ms in Hard mode and a shared cap of 131,072 visits, play and analysis each found 67/67 wins and established 119/120 root outcomes. Analysis verified 86/120 requested moves. At 4,096 visits both modes found 66/67 wins.

**Reading the numbers.** The tests vary one factor at a time across 350, 800 and 2,000 ms budgets, simulated clock increments or shared visit limits. Regressions compare adjacent settings on the same board in the same mode. The suite also has four longer tactical tests at each of 9×9, 11×11 and 13×13, plus two interrupted searches. Hardware affects real search time. Repeated trials do not measure match win rate or Elo.

- To reproduce this table, run `node tests/strength23.cjs --compare` in a v2.3.0 checkout with the v2.2.0 commit available locally. Run `node tests/corpus23.cjs` to recheck the labels and exclusions. CI uses frozen 7×7 labels and solves the larger boards each time.
- [Interruptions and symmetries](tests/search23.test.cjs) · [Evidence across branches](tests/evidence23.test.cjs) · [Alternatives and grades](tests/report23.test.cjs) · [Resuming a review](tests/archive23.test.cjs) · [Strength checks](tests/strength23.test.cjs)

#### Middlegame choices and played move coverage

The [v2.4.0 benchmark](tests/strength24.cjs) covers **189 distinct 7×7 positions and 5,289 legal placements**. Each version runs 344 cold starts with matching simulated clock steps and group limits. Play, analysis and different budgets can repeat a board. Only analysis requests a played move, using the first empty cell in row order.

| Measure | v2.3.0 | v2.4.0 |
| --- | ---: | ---: |
| Winning choice when a win exists | 232 / 241 | **241 / 241** |
| Proven position outcomes | 307 / 344 | **334 / 344** |
| Verified played moves | 169 / 275 | **263 / 275** |
| Of those, played moves at 27 open cells and 350 ms | 76 / 131 | **125 / 131** |
| Winning choice lost at the next budget in the same mode | 1 | **0** |
| Bitboard node visits | 2,189,917 | 3,508,228 |

**Selection.** The set combines 131 previous 27-cell positions and three regression cases with two more groups. Raising the independent solver’s recursion limit from 40,000 to 120,000 resolved 25 of the 72 previously excluded 28–30-cell cases. Of 64 consecutive eligible positions with 31 open cells, 30 were solved within 40,000 calls. The resulting labels favor easier positions. The 47 remaining older cases test legality and resource limits. Another 34 unresolved 31-cell positions are set aside. Both groups are excluded from accuracy totals.

**Settings.** Hard mode advances the simulated clock by 0.1 ms per read, or 0.5 ms on the three regression cases. Both the regression and retried groups run at 350, 800 and 2,000 ms. The 31-cell set fixes the budget at 350 ms and compares 4,096 and 131,072 visits. On the [earlier 594-run benchmark](tests/strength23.cjs), v2.4.0 finds 370/380 winning choices, proves 557/594 root outcomes and verifies 267/272 played moves.

**Cost and limits.** Bitboard visits rose by about 60% on the new suite. Identical simulated clocks still allow different amounts of computation. In a separate [F3 exercise](#one-winning-move-among-28-open-cells) with a 0.5 ms step, a cold 350 ms run still misses F3. After proving the win at 2,000 ms, the same search instance retains the win for F3 and loss for G2 at 350 ms. This cache test is separate from the table. These results cannot predict match win rate or Elo.

- In a v2.4.0 checkout, run `node tests/strength24.cjs`. Add `--compare` with the v2.3.0 commit available locally. Run `node tests/corpus24.cjs` to recompute the new labels and exclusions independently. CI uses frozen labels.
- [Search and caching](tests/search24.test.cjs) · [Evidence](tests/evidence24.test.cjs) · [Reports and export](tests/report24.test.cjs) · [Recovery](tests/archive24.test.cjs) · [Benchmark checks](tests/strength24.test.cjs) · [Browser tests](tests/browser.cjs)

#### 35-cell checks and middlegame retests

**Can the engine verify the move you actually played?** The [v2.8.0 benchmark](tests/strength28.cjs) requests every legal placement on each independently solved board. Each call starts cold on Hard with a 350 ms budget and 0.1 ms per clock read. Counts are requests. “Both” requires proof of the outcome before the move and after the chosen placement.

| Sample | Solved / sampled | Played in v2.7.0 | Played in v2.8.0 | Both in v2.8.0 |
| --- | ---: | ---: | ---: | ---: |
| Two previous 34-cell sets | 136 / 192 | 4,549 / 4,624 | **4,598 / 4,624** | 4,435 |
| Additional 34-cell set | 65 / 96 | 2,103 / 2,210 | **2,139 / 2,210** | 2,107 |
| 35-cell audit | 61 / 96 | 1,094 / 2,135 | **2,079 / 2,135** | 1,942 |
| Second 35-cell set | 59 / 96 | 1,014 / 2,065 | **2,058 / 2,065** | 1,995 |
| Extra 7×7 set with 35 open cells | 8 / 240 | 208 / 280 | **280 / 280** | 280 |
| **35-cell total** | **128 / 432** | **2,316 / 4,480 · 51.70%** | **4,417 / 4,480 · 98.59%** | **4,217** |

- **34 open cells** · On the previous two sets, missing proofs fell from 75 to 26 and child nodes from 145,819 to 122,725. In the additional set, 71 moves remain unverified, 25 of them on seed 5440916. The new tests check for lost proofs per move and track paired coverage per board.
- **35 open cells** · Both versions picked a winning move in all 3,080 winnable requests. Of 63 unresolved moves, 55 belong to seeds 5451322 and 5451341. Total nodes rose from 1,063,095 to 1,097,726. If all mandatory defenses fit in a close ranking, the engine reserves time to finish the next root iteration.
- **Middlegame review** · Try every legal placement in [Red’s 27-cell position](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.E1.C1.C2.A2.D2.B2.G2.B3.A4.C3.B4.C5.B5.C6.D5.D6.A6.G6.F6.B7.G7.C7) and [Blue’s 28-cell position](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.B1.C1.A2.D1.D3.E1.A4.C2.B4.E2.A5.B3.C5.C3.D5.G4.C6.B5.G6.D7.F7). We paired budgets of 350, 800 and 1,600 ms with clock steps of 1, 1.3 and 1 ms respectively. Winning picks rose from 107 to **165 out of 165**, root proofs from 61 to 115, played-move proofs from 157 to 158 and paired proofs from 61 to 111. Bitboard visits fell from 6,757,505 to 5,472,301.
- **Play without a requested move** · On 77 mixed 7×7 positions with 27 open cells, five fixed budgets and three clock steps produced 1,155 calls. Winning picks rose from 1,146 to **1,153**, with 8.63% fewer bitboard visits. All improvements came from seed 52206. It still missed at 350 ms with steps of 0.7 and 1 ms.

The [528 new synthetic boards](tests/corpus28.cjs) include three groups of 24 boards per size at 7, 9, 11 and 13, plus 240 additional 7×7 boards. An independent solver labeled 193 within 25,000 visits per position. The other 335 only check legality and work limits. Solved samples favor easier positions, particularly in the extra 7×7 set. The second 35-cell set also informed budget checks. These numbers cannot predict match win rates or device latency.

```bash
node tests/strength28.cjs
node tests/strength28.cjs --compare
node tests/strength28.cjs --play --compare
node tests/corpus28.cjs
```

`--compare` reads local v2.7.0 commit `263e4c5`. The last command recomputes all labels and can take several minutes. The sections below preserve measurements from earlier releases.

#### 34-cell checks and middlegame picks

**How often can review verify the move played?** Each legal placement is a separate cold request on Hard with a 350 ms budget and a 0.1 ms increment per clock read. A direct proof verifies the outcome after the move. The last column requires proof on both sides of that move.

| Sample | Solved / sampled | Direct in v2.6.0 | Direct in v2.7.0 | Both in v2.7.0 |
|---|---:|---:|---:|---:|
| Original 33-cell set | 71 / 96 | 2,341 / 2,343 | **2,343 / 2,343** | 2,279 |
| 33-cell audit | 70 / 96 | 2,302 / 2,310 | **2,310 / 2,310** | 2,181 |
| 34-cell audit | 68 / 96 | 1,435 / 2,312 | **2,280 / 2,312 · 98.62%** | 2,190 |
| Fresh 34-cell holdout | 68 / 96 | 1,413 / 2,312 | **2,269 / 2,312 · 98.14%** | 2,205 |

- **34 open cells** · Direct proofs rose from 2,848 to **4,549 of 4,624** across the two sets. The remaining 75 moves are unresolved. The 1,779 child checks visited 145,819 nodes in total. The engine plays the move and runs a single 33-cell search without recursively requesting another check.
- **33 open cells** · All ten previously missing moves were proven. Child checks went from 494,346 to 537,885 nodes, up 8.81%. In 193 requests the root verdict is still missing, so the outcome after the move alone cannot justify a mistake grade.
- **Middlegame picks** · In [this 27-cell position](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.B1.A2.C2.E2.G2.F2.D3.B3.F3.C4.G3.D4.A4.F4.E4.E5.A5.A6.B5.A7.F5.G7), the engine can resume an unfinished candidate first. In [this 28-cell position](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.A1.C1.G1.E1.A2.F2.B3.A3.C4.G5.G4.A6.F5.B6.E6.F6.A7.B7.E7.C7.F7), the only winning move F3 gets an independent check. A third position has a virtual refutation, letting the engine spend time on viable defenses first. Across 58 combinations of these three positions, clock settings and played moves, winning picks rose from 35 to **58** and proven roots from 5 to 34.
- **Fresh middlegame holdout** · An independent solver labeled 40 of 48 positions on 7×7 boards with 27 or 28 open cells. Play and analysis each ran at 350, 800 and 2,000 ms with 1 ms clock steps. Both versions proved all 240 roots and found 162/162 winning moves, including 18/18 sole wins. Bitboard visits fell from 217,621 to 208,021.

The [new corpus](tests/corpus27.cjs) contains 336 positions. Of these, 246 have independent labels and 90 exceeded the work limit and are excluded from accuracy totals. Each 33- or 34-cell set takes 24 eligible positions per size on 7×7, 9×9, 11×11 and 13×13 boards. The independent solver gets 25,000 calls per position, or 40,000 on the middlegame holdout. Difficulty and board size affect coverage. Multiple requests on one board share a reference answer. These results cannot predict match win rates.

```bash
node tests/strength27.cjs
node tests/strength27.cjs --compare
node tests/corpus27.cjs
```

The second command compares against local v2.6.0 commit `38d66dd`. The third recomputes the independent labels. The [v2.6.0 benchmark](tests/strength26.cjs) still runs the original 33-cell sample.

[Search and budgets](tests/v27-search.test.cjs) · [Evidence and retraction](tests/v27-evidence.test.cjs) · [Winning lines and cache hits](tests/v27-report.test.cjs) · [Branches and recovery](tests/v27-restore.test.cjs) · [Browser checks](tests/browser.cjs)

#### Checking 33 open cells and middlegame decisions

**What if the player chooses a different move?** The [v2.6.0 benchmark](tests/strength26.cjs) samples 24 synthetic positions on each of four board sizes with 33 open cells. It excludes terminal boards and immediate wins for either player. An independent solver settled 71 of the 96 positions within 25,000 visits each. Every legal cell became the requested move once, starting cold on Hard with a 350 ms budget and a 0.1 ms step per clock read.

| Direct proofs with 33 cells open | Solved / sampled | v2.5.0 | v2.6.0 |
| --- | ---: | ---: | ---: |
| 7×7 | 3 / 24 | 92 / 99 | 98 / 99 |
| 9×9 | 21 / 24 | 433 / 693 | 692 / 693 |
| 11×11 | 23 / 24 | 438 / 759 | 759 / 759 |
| 13×13 | 24 / 24 | 351 / 792 | 792 / 792 |
| **Total** | **71 / 96** | **1,314 / 2,343 · 56.08%** | **2,341 / 2,343 · 99.91%** |

- **Cost and scope** · The 1,027 child checks added 52,887 nodes, including 32,930 bitboard visits. In 2,277 calls both the root and played move were proven. Both versions found 1,650/1,650 winning moves when a win existed. The two moves that remained open in v2.6.0 are now proven in v2.7.0. Only three 7×7 positions had independent answers, and 33 vacancies on a large board often represent late play. Coverage cannot predict match win rates.
- **Middlegame choices** · C4 wins for [Red with 27 open cells](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.D1.A1.E1.A2.F1.F2.A3.D4.E3.A5.F3.A6.C5.F6.G5.A7.E6.D7.C7.E7.F7.G7) and [Blue with 28](https://yufeiwang-cn.github.io/HexAxis/#pos=7.0.B1.C1.A2.D1.D3.E1.A4.C2.B4.E2.A5.B3.C5.C3.D5.G4.C6.B5.G6.D7.F7). Across the five previously missed budget and clock combinations, wins found went from 0/5 to 5/5, all proven. Bitboard visits fell from 438,783 to 353,936. A separate set yielded 53 independently solved positions out of 64. Both versions proved 316/318 roots and found 234/234 available wins, including 24/24 sole wins. These cold runs used play and analysis at 350, 800 and 2,000 ms with 0.7 ms per clock read.
- **Earlier samples** · Across the two groups below, direct proofs rose from 6,164 to 6,166 out of 6,205. On the first 5,289 calls the engine proved 5,250 moves, covered every placement on 178 boards and used 46,391,124 bitboard visits. It kept all 916 proofs in the second group. Raising the independent solver limit to 120,000 visits on 47 previously unsettled 32-cell positions yielded seven more labels. Of their 224 requests, direct proofs rose from 213 to 223 and 192 calls proved both positions.
- **Open cases and full reviews** · The other 25 + 11 + 40 positions only test legality, structure and resource limits. In v2.6.0, across 231 turns in 12 synthetic games, 82 moves were verified, 69 directly proven, 57 proven on both sides and 26 graded. Rechecks use an independent table. Direct proofs now exclude reuse, so historical review counts use a different definition.

```bash
node tests/strength26.cjs
node tests/strength26.cjs --compare --full
node tests/corpus26.cjs
```

The first command runs the new comparisons. The second requires local v2.5.0 commit `400b48c` and includes the original 6,205 requests. The third recomputes all 207 independent reference results, including work-limit stops.

[Search and resumption](tests/v26-search.test.cjs) · [Evidence and retraction](tests/v26-evidence.test.cjs) · [Review and recovery](tests/v26-review.test.cjs) · [Rotation and limits](tests/strength26.test.cjs) · [Browser checks](tests/browser.cjs)

#### Checking every move

**Can the review explain a move the engine would never recommend?** The [v2.5.0 benchmark](tests/strength25.cjs) takes 189 positions and requests every legal placement in turn. Each analysis starts cold on Hard with a 350 ms budget and a 0.1 ms step per clock read. The test checks winner claims for the recommendation, actual move, alternatives and additional proofs.

| Same 5,289 analyses | v2.4.0 | v2.5.0 |
| --- | ---: | ---: |
| Direct proof of the played move | 5,157 · 97.50% | **5,248 · 99.22%** |
| Direct proof before and after the move | 5,101 | **5,192** |
| Boards with a direct proof for every requested move | 163 / 189 | **177 / 189** |
| Winning choice when a win exists | 3,691 / 3,691 | 3,691 / 3,691 |
| Bitboard visits | 40,630,686 | 46,072,610 |

- **Remaining gaps** · 41 moves across 12 positions lack direct proof. Seeds 71320 and 52206 account for 16 and 10 of those moves. A full review can also draw on later positions. The table counts only the search’s own proof for the requested move. Those 91 additional proofs cost 13.4% more bitboard visits. Simulated budgets do not predict elapsed time on a device.
- **Earlier positions** · The [extended set](tests/corpus25.cjs) retries 34 unresolved 31-cell positions. Raising the reference limit to 120,000 calls solved 12. Of the first 64 eligible 32-cell positions starting at seed 632000, 17 were solved within 40,000 calls. Across the 916 placements on these 29 boards, both versions picked a winning move in all 566 winnable cases. Direct proofs rose from 735 to 916, proof of both outcomes from 649 to 916, and bitboard visits from 4,780,701 to 5,264,089. The 69 remaining cases test legality and resource limits only. The labeled group favors easier positions.
- **Longer searches** · Two known failures with 27 and 29 open cells run cold in both play and analysis at 350, 800, 2,000 and 5,000 ms. Clock steps range from 0.7 to 1.3 ms and stay fixed for each board and mode. Winning picks rose from 13 to 16 out of 16. The three reversals disappeared for these clock settings. Winning picks on the [594-run suite](tests/strength23.cjs) rose from 370/380 to 372/380. Played-move proofs on the [344-run suite](tests/strength24.cjs) rose from 263/275 to 271/275.
- **Cache retention** · Each of 313 positions goes through play, analysis and a zero-budget read to isolate the cache. Compare only the last two calls with the same proven outcome and first choice. In v2.4.0, 61 of 291 comparable lines shortened and 77 lost their connection region. Neither occurred among the 287 comparable lines in v2.5.0.
- **Whole games** · [Twelve synthetic exercises](tests/deep25-review.test.cjs) cover 231 moves with up to four rechecks per game. Of 82 verified moves, 66 had direct proof and 57 had proven positions on both sides of the move. The report graded 26 moves. Counts overlap. This tests the relationship between evidence and reporting. Only the final decision of each exercise has independent outcome labels.

The two sweeps cover **218 distinct positions and 6,205 placements**. Repeating a board for each possible move does not measure match win rate or Elo.

```bash
node tests/strength25.cjs --full
node tests/strength25.cjs --full --compare
node tests/corpus25.cjs
```

The first command runs both sweeps. The second requires the v2.4.0 commit locally. The third recomputes the new labels and exclusions using the independent BigInt implementation. CI uses frozen labels and checks coverage, winning picks, work limits and cache retention.

[Timing and resumption](tests/regression25-search.test.cjs) · [Placements and rotations](tests/strength25.test.cjs) · [Conflicts](tests/v25-evidence.test.cjs) · [Rechecks and recovery](tests/deep25-review.test.cjs) · [Browser tests](tests/browser.cjs)

#### Regression coverage

- **23–26 open cells** · [550 positions](tests/corpus.cjs) cover 13,475 legal choices, 232 winning positions and 100 unique wins. With a cap of 120,000 visits per position, the tests check all 9,085 returned move proofs. A separate 350 ms simulated analysis picked a win in all 232 winnable positions. Run `node tests/corpus.cjs` to recompute the 23-cell example and the C6 → C4 reply.
- **520 larger boards** · The [regression suite](tests/corpus.test.cjs) uses 200 positions each on 9×9 and 11×11 plus 120 on 13×13. It checks 129 double-threat attacks, 131 defenses and 260 quiet positions. Quiet positions have legality and evidence checks only, with no complete outcome labels.
- **Interruption and recovery** · 1,100 timeout and cold or warm cache cases check position and move proofs separately. Beyond the [original 100 cases](tests/review20.test.cjs), [240 more positions](tests/review21.test.cjs) check resumed reviews against uninterrupted runs, recheck reasons and offline exports.
- **Evidence consistency** · [Branch tests](tests/evidence21.test.cjs) cover 200 conflict withdrawals, manual approval and corrupted exact records. [Browser checks](tests/browser.cjs) exercise B2, the recommended A4, all twelve choices and HTML exports in both languages.

- **20–22 open cells** · [Eight positions](tests/midgame.cjs) include six wins and two forced losses. Each has a 120,000-visit limit. Check every returned proof. Run `node tests/midgame-oracle.cjs` to independently solve all 125 choices across the six 5×5 positions.
- **Independent tactics** · [Twelve positions](tests/midgame.test.cjs) cover 9×9, 11×11 and 13×13 boards with two per color and size. Play and analysis must find the only win. Checks cover 152 selections from paired replies for attacks and counterattacks.
- **Search interruption** · [Controlled clocks](tests/strength.test.cjs) test a winning move saved at timeout, reversals in the leading move and partial distance searches. Browser checks cover branching, saved manual updates and exported rechecks.

- **Independent verification** · [A separate exhaustive solver](tests/frontier.test.cjs) checks 16 generated positions on 5×5 and 7×7 boards, with 17–19 cells open and both sides represented. It checks the winner and every certified candidate returned by the solver.
- **Fixed work budget** · The B3 position is embedded in all five board sizes. Rotations and color-transposed counterparts give 20 variants of the same tactical pattern. The solver found the unique winning move in all 20 within 120,000 visits per position.
- **Timed analysis** · Five positions at 350, 800 and 2,000 ms check move selection, proof coverage, refutations and paired replies. Separate 350 ms measurements cover the eight boundary positions and twelve larger boards. Results depend on device speed and load. These checks do not predict match win rates.

Optional browser checks use an installed Chrome, an isolated profile and a loopback server. The last command regenerates the 39 screenshots in `docs/`.

```bash
npm install --no-save --package-lock=false playwright
npm run test:browser
npm run screenshots
```
