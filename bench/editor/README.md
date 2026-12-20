# Editor benchmark

The writing-quality harness for the editor lane (Editor 01, issue #51). It measures the production build in a real browser against the budgets in `specs/roadmap-architecture/editor-lane-contract.md` (P1 to P7). It also scripts seven IME scenarios, checks editor accessibility, and writes a JSON report and a Markdown report that print **Not measured** with a reason wherever there is no number. Missing numbers are never filled in.

The binding contract is `specs/roadmap-architecture/editor-01-quality-bar.md`. Its `## Build notes` record the first measured baseline.

## Run it

```bash
npm run build                 # the harness measures dist/; it does not build
npm run bench:bundle          # P7: initial-route gzip size against baselines/bundle.json
npm run bench:editor:smoke    # smoke tier, about 1.5 minutes
npm run bench:editor          # absolute tier, about 46 minutes on an M1 laptop
npm run bench:editor:validate # proves P1 fails a slow stub editor and passes a fast one
```

P1 is defined over the 5,000-note corpus, so its row always loads every note. With every note loaded, today's app re-renders every rail item, and formats its date, on each keystroke. On an M1 laptop that is about 200 ms per keystroke, and one run (3 positions × 520 keystrokes) takes several minutes. The 30 runs a verdict needs would take hours. The absolute tier therefore runs 1 full-library run per position by default (`--p1-full-runs`). The P1 row is then **Not measured (harness failure)**, and its reason gives the runs completed, the measured p95 and its multiple of the budget. Pass `--p1-full-runs 30` (on the reference machine) to judge P1.

Beside it, **P1-small** runs the same scenario 30 times over a 200-note library: the 20,000-word document plus the first notes of the same corpus. It isolates the editor from the rail. It is a diagnostic with its p50, p95 and p99. It is never judged and never counts in the gate, and it is not a P1 result. The smoke tier skips the full-library P1 and compares P1-small with the CI baseline instead. The per-scenario timeout is 240 minutes. After any timeout the harness stops measuring and closes the browser, and every row not yet measured is Not measured.

If `dist/` is missing, or older than `src/`, the run stops with exit 2. Chrome is preferred and Playwright's Chromium is the fallback (`npx playwright install chromium`).

| Flag                               | Meaning                                                                                                                      |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `--smoke`                          | Smoke tier: 200 notes, small samples, regression check only                                                                  |
| `--seed <n>`                       | Corpus seed (default 20260301)                                                                                               |
| `--notes <n>`                      | Ordinary notes (default 5,000; smoke 200). Hostile shapes and the three named documents are added                            |
| `--runs <n>`                       | Runs per scenario and per P1-small position (default 30; smoke 5 for P1-small and 10 for the others)                         |
| `--p1-full-runs <n>`               | P1 runs per position over the whole corpus (default 1; smoke 0). P1 is judged only at 30 or more                             |
| `--key-delay <ms>`                 | Fixed gap between P1 keystrokes (default 20)                                                                                 |
| `--out <dir>`                      | Report directory (default `bench/editor/results/`, gitignored)                                                               |
| `--compare [path]`                 | Smoke tier: compare with a baseline (default `baselines/smoke-ci.json`)                                                      |
| `--record [path]`                  | Also write the report as a baseline (default `baselines/textarea-<sha>-<YYYYMMDD>-<tier>.json` and `.md`). Never overwrites  |
| `--browser auto\|chrome\|chromium` | Browser (default `auto`: Chrome, then Chromium)                                                                              |
| `--reference-machine`              | Assert this run is on the designated reference machine                                                                       |
| `--timeout <minutes>`              | Per-scenario timeout (default 240; smoke 10)                                                                                 |
| `--corpus <dir>`                   | Use a corpus written earlier under the OS temp directory. Its manifest must match `--seed` and `--notes`, or the run exits 2 |

Exit codes: **0** the gate held. **1** a budget, IME scenario or accessibility row failed (absolute tier), or a regression repeated on retry (smoke tier). **2** something that should have been measured was not, for example no build, no browser, a missing corpus, fewer than 30 runs or a timeout.

## The two tiers

- **Absolute** judges P1, P2 and P3a against their budgets. It needs at least 30 runs, and for P1 500 recorded keystrokes per run at each of the start, middle and end of the 20,000-word document, with the whole corpus loaded. A smaller sample is Not measured, never a pass. The exception is P2: an open that never becomes editable fails P2 whatever the sample size. Only a run on the reference machine, declared with `--reference-machine`, is evidence for the budgets. Any other machine's report says so at the top.
- **Smoke** runs in CI on a shared runner. It shows numbers but never judges an absolute budget. With `--compare` it compares the p95 of P1-small (labelled as the 200-note library), P2 and P3a. It fails only when a p95 is more than 20% **and** more than 5 ms above the comparator. A regression is measured once more before it fails. In CI the comparator is the base commit (the PR base, or the previous `main` tip on a push), built and measured on the same runner in the same job. Hosted runners differ from job to job by more than 20%: on one push, P1-small read 21% slower and P2 24% faster than `smoke-ci.json` with no code change. `baselines/smoke-ci.json` is the fallback when the base commit cannot be measured, for example when it predates the harness. If no CI baseline exists, the report says `Not measured: no CI baseline recorded` and the run exits 0 with a notice. Record the baseline with `gh workflow run bench-baselines.yml --ref <branch>`.

## What is measured

| Row                    | How                                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1 keystroke-to-paint  | With every note loaded (P1-small: 200 notes, see above), Playwright types at a fixed rate into the 20,000-word document, at start, middle and end, in every mode in `scenarios/modes.ts` (today only the textarea). A keydown timestamp is matched to the input event and closed at the second animation frame after it. Warm-up keystrokes are discarded, and the field must grow by exactly the typed count |
| P2 open to editable    | Wait until the feed has stopped moving (untimed), click the Edit link of a 5,000-word note, then wait until the body field is visible and enabled, holds the full text, and a frame has painted. An open that is not editable within 60 s is counted, retried and fails P2                                                                                                                                    |
| P3a Documents list     | From navigation start until every note is listed in the rail, then a painted frame. The harness's corpus hand-over time is subtracted                                                                                                                                                                                                                                                                         |
| P3b background index   | From navigation start, minus the corpus hand-over, until the document index sets its `glassbox:index-ready` mark. Each run is a fresh context, so the index builds in full from an empty database (Editor 03)                                                                                                                                                                                                 |
| P4 incremental reindex | With the full build done, type into the 5,000-word note and press Save, three times per run. Each save is read from the app's `glassbox:index-update` measure: from the store write resolving to the row being readable                                                                                                                                                                                       |
| P5, P6                 | Not measured: the palette and backlinks do not exist yet. Each row names the milestone that adds its subject                                                                                                                                                                                                                                                                                                  |
| P7                     | The initial route's gzip size is recorded and guarded by `npm run bench:bundle`. The 300 KB lazy-chunk budget is Not measured until a lazy editor chunk exists (Editor 02)                                                                                                                                                                                                                                    |
| IME                    | Seven scenarios driven by CDP `Input.imeSetComposition` / `Input.insertText`. Each checks for lost, duplicated or reordered characters, and checks that no autosave write and no Ctrl/Cmd+S commit lands mid-composition. `ime/manual-passes.json` holds the human pass on a real input method                                                                                                                |
| Accessibility          | Automated in Chrome against the real editor: accessible names, visible focus, keyboard-only operation, text contrast at 4.5:1 in light and dark, reflow at 320 px, reduced motion. Screen-reader rows are manual (`a11y/manual-passes.json`)                                                                                                                                                                  |

Every scenario opens a fresh browser context with its own storage. Nothing touches a real notes folder. The 5,000-note library is far past the localStorage quota. The harness therefore serves it from memory, and the app reads it through its own unchanged `localStorage.getItem`.

## Reading a report

Each Markdown report has fixed sections: Corpus and revision, Budgets, Input methods, Accessibility, Checklist status, Known limitations, and Reproduce this run. The gate line at the top gives the verdict and the exit code. A budget row reads **Pass**, **Fail** with the breached threshold, or **Not measured** with its cause. The four causes are: the subject does not exist yet (excluded from the gate), a harness failure (exit 2), the smoke tier not judging absolutes, or a diagnostic row such as P1-small (never judged, excluded from the gate). The JSON beside it has the same content, with every statistic (count, min, max, mean, variance, stdev, p50, p95, p99), a per-position breakdown and the per-run spread.

## Baselines

`baselines/` is append-only. `--record` refuses to overwrite a file. It also refuses a run where something produced no numbers at all (no browser, a timeout). A row with numbers but too few runs, such as P1 with one full-library run, is recorded with its Not measured verdict and reason. `bundle.json` only grows, through `node scripts/check-bundle.mjs --update "<justification>"`. Record bundle entries only from a clean `npm ci` build: a local `node_modules` that has drifted from `package-lock.json` changes the bundle (entry 1 was 68 B off CI for this reason, and entry 2 corrects it). To replace a baseline, delete it in its own reviewed commit and record a new one. A comparison needs the same schema, tier and corpus checksum, and any other baseline is refused.

## Limits

- Scripted composition is not a native IME. Every IME row needs its manual pass, and the Escape scenario cannot mark its key `isComposing` the way an OS input method does.
- The runs cover one browser family, headless, on one machine at a time. Safari and Firefox are not measured.
- The corpus is synthetic and seeded. P1 types lowercase ASCII.
- The report's commit line says when app files differ from the commit. A `vite.config.ts` change confined to its vitest `test` block cannot change the build, so it is ignored, and the report names it.
- Contrast is measured on rendered text runs. Placeholder text and non-text UI contrast are not checked.
- The harness validation (`npm run bench:editor:validate`) needs a browser, so it lives outside the jsdom unit run, in `vitest.bench.config.ts`.

## Honest-claims rule

"Obsidian-grade for writing" may appear in public material only after Editor 10 passes, with the corpus, machine and budgets attached. Until then, use measured statements such as "p95 keystroke latency of N ms on the reference machine", and quote the number, tier and machine from a report. Anything marked Not measured is not a claim. Every report prints this rule.
