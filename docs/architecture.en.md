# HexAxis architecture and development

[English home](../README.en.md) · [简体中文](architecture.md) · [Benchmarks](benchmarks.en.md) · [Development](#development)

## From a move to a report

```mermaid
flowchart TD
  A[Board and game] -->|Position, side and requested move| B[Search task]
  B --> C[Candidates and raw measurements]
  C --> D[Proof validation and evidence ledger]
  D --> E[Review timeline and grading]
  E --> F[Interface and HTML report]
  C --> G[Independent check and manual adoption]
  G --> H[Local archive and restore validation]
  H --> D
```

| Responsibility | Entry points | Invariants |
|---|---|---|
| Rules and games | [rules](../src/rules.js) · [match](../src/match.js) · [session](../src/session.js) | The replay prefix determines the turn, swap rights and game outcome. Swapping colors adds no stone. |
| Scheduling | [schedule](../src/schedule.js) | Set time limits and order probes and replies. A priority or a partial search cannot establish a winner. |
| Search and proof | [ai](../src/ai.js) · [search](../src/search.js) · [virtual](../src/virtual.js) · [resistance](../src/resistance.js) | Keep move order, evaluation scores and proven outcomes separate. Leave the caller's board intact. |
| Workers and fallback | [engine](../src/engine.js) · [worker](../src/worker.js) · [analyst](../src/analyst.js) · [offline](../src/offline.js) | A new task supersedes its predecessor. Discard late replies. Cap main-thread fallback at 650 ms. |
| Outcome evidence | [evidence](../src/evidence.js) | A proven win for a move proves that a win exists. A refuted move rules out that move alone. A loss inferred from children requires every legal reply. |
| Reviews and batches | [deep](../src/deep.js) · [archive](../src/archive.js) · [desk](../src/desk.js) | Distinguish original measurements, manually adopted results and proofs borrowed from branches. Rebuild dependencies when a source changes or disappears. Completion requires all mandatory measurements. |
| Presentation | [review](../src/review.js) · [report](../src/report.js) · [dashboard](../src/dashboard.js) · [export](../src/export.js) | The page and the export use the same report. Exclude unverified diagnostics and keep independent valid proofs. |
| Language | [ui](../src/ui.js) · [app](../src/app.js) · [desk](../src/desk.js) | Language changes affect presentation. Existing clocks, searches and reviews continue running. Game records, storage keys and shared positions stay language-neutral. |

### Language and compatibility

An explicit `?lang=zh-CN` or `?lang=en` takes priority over a saved choice, followed by the browser language. A manual switch removes that parameter while preserving the puzzle, review position and shared fragment. Switching still works on the current page if browser storage is unavailable.

Register both translations in `src/ui.js`. Use `data-t` or `data-label` for static elements and `setText` for messages that must retain their translation keys. Save filters, chart position and trial moves before repainting the review dialog. Export HTML in the language selected at export time and keep annotations in the author's own words. Versions 2.9.1 and 2.9.2 retain the v2.9.0 evidence format, keys and cross-tab notification channel.

## Search result contract

- `analyses[k]` measures the board after k turns, just before `moves[k]`. An unfinished game can have a final measurement after its last recorded move.
- `index` is the recommendation and `played.index` the recorded move. Each `proven` field identifies a verified red (1) or blue (2) win. Leave an unknown outcome unknown. Only `solved` with a valid `exact` result permits a claim about optimal distance.
- `candidates` is a shortlist. The complete `proofs` collection may include other moves. Keep `fromChild`, `childSource` and `allReplies` intact so evidence can be withdrawn. A single representative variation cannot substitute for every required reply.
- `stats.childReview` records a further check of the requested move within the original time and node limits. It can certify an outcome only after all required defenses have been checked or a valid refutation found. Record each reply's location, method and winner. Exclude unchecked replies from the denominator.
- A versioned snapshot stores its own measurements and adopted results. Reconstruct temporary evidence on the current page. Measurement summaries detect inconsistencies but cannot authenticate arbitrary external input. Importing JSON games never imports external proofs.

## Regression checks before refactoring

| Change | Checks to run first |
|---|---|
| Ranking, probing and resumption | [Scheduling policy](../tests/schedule.test.cjs) and [middlegame](../tests/v29-middle.test.cjs) cover both orientations, adjacent time limits and short-budget fallback. |
| Sources, exact solutions and proof scope | [Ledger](../tests/v29-evidence.test.cjs) varies insertion order, revokes a non-principal child's proof and reloads an evicted reply. |
| Restore, temporary evidence and cross-tab sync | [Snapshots](../tests/v29-restore.test.cjs) and [browser branches](../tests/v29-browser.cjs) check both the screen and exported HTML. |
| Budgets and diagnostics at 34–36 vacancies | [Move checks](../tests/v29-wide.test.cjs) and [group benchmarks](../tests/strength29.cjs) bound gaps in proof coverage and computation. |
| Script boundaries and load order | [Entry-point contract](../tests/v29-contract.test.cjs) compares Node, HTTP and offline workers on cold, cached and independent searches. |

## Staged work toward v3.0

1. Preserve the [evidence](../tests/v29-evidence.test.cjs) and [restore](../tests/v29-restore.test.cjs) contracts while separating validation, dependency management and selection. Keep the public interfaces stable.
2. Extract review session state for cancellation, temporary sources and cross-tab invalidation. Retain the [browser export checks](../tests/v29-browser.cjs).
3. Version 2.9.2 separates probe order, time allocation and reply scheduling. Keep board mutation, search caches and proof assembly in the engine. Compare each result under identical deterministic budgets before measuring browser performance. Preserve the static page, local file and worker entry points.

## Development

Unzip the game and open `index.html` or serve the project root over HTTP. The game has no runtime package dependencies. For development use Node.js 22 or newer and an installed Google Chrome. The lockfile supplies Playwright.

```sh
npm ci
npm test
npm run benchmark
npm run test:smoke
npm run test:language
npm run test:browser
npm run screenshots
```

- **Unit and integration tests** exercise rules, time limits, proof validity, cache reuse, replay and storage. The benchmark checks decisions and certificates against independent synthetic labels.
- **Browser smoke tests** open HTTP and file entry points, run analysis, compare alternatives, export HTML and exercise cross-tab invalidation. The full browser suite adds interface and storage scenarios. The screenshot command updates tracked images using built-in and generated positions.
- **Language tests** use clean Chrome contexts. The smoke suite covers local HTTP. The language command uses the offline entry point by default. To check Pages, set `HEXAXIS_URL` to the published URL ending in a slash. Tests cover AI replies, clocks, records, annotations, trial lines and running reviews.

[Benchmark methodology](benchmarks.en.md) · [CI configuration](../.github/workflows/test.yml)
