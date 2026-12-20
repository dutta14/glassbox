# Editor 01 — measurable writing-quality bar (issue #51): architecture contract

Governs `specs/roadmap/editor-01-quality-bar-and-benchmarks.md` (12 acceptance criteria) and the shared budgets P1-P7 in [`editor-lane-contract.md`](./editor-lane-contract.md). Mockup: `specs/roadmap/images/editor-01.png`. Deliver an instrument, a baseline and a rule about claims. **Do not change the editor.**

## Today (verify before building)

- Editor is a `<textarea>` in `src/components/NoteEditor.tsx`. No lazy editor chunk exists, no command palette, no backlinks panel, no index, no wikilinks, no Live Preview. Those budgets (P3-P7 subjects) therefore print `Not measured` with a reason, never a pass (criterion 5, 11).
- Playwright e2e lives in `e2e/` and runs against `vite` (see `playwright.config.ts`). Storybook a11y tests run in `npm run test:storybook`. CI is `.github/workflows/`. Visual baselines use a dispatch workflow (`visual-baselines.yml`); the same pattern is used here for CI-runner baselines.
- Node 22 (`.nvmrc`), TypeScript with `erasableSyntaxOnly` (no enums, no constructor parameter properties). Node 22.18+ strips types, so scripts may run as `node bench/editor/<file>.ts` with explicit `.ts` import extensions; if `tsconfig` forbids that, add a `bench/tsconfig.json` rather than loosening the app config.

## Layout

```
bench/editor/
  README.md              how to run, how to read a report, limits, the honest-claims rule
  corpus/                pure seeded generator (no fs, no Date, no Math.random) + tests
    prng.ts              mulberry32 seeded PRNG
    generate.ts          generateCorpus(options) -> CorpusFile[]; generateLongDocument(); generateHubNote()
    shapes.ts            labelled hostile shapes (criterion 3)
    checksum.ts          sha256 over the ordered (path, bytes) list
    write.ts             writes a corpus to a temp dir (the ONLY fs code); refuses any path outside os.tmpdir()/bench dir
  metrics.ts             percentile (nearest-rank, documented), variance, summarise(samples) + tests with hand-checked sets
  budgets.ts             P1-P7 as data: id, name, metric, threshold, unit, scenario name, applicability
  report.ts              result JSON schema (versioned, schemaVersion: 1) + Markdown renderer using the fixed headings
  scenarios/             p1-keystroke.ts, p2-open.ts, p3..p7 (each exports a scenario or a `notMeasured(reason)`)
  ime/                   seven named IME scenarios via CDP Input.imeSetComposition / Input.insertText
  a11y/                  automated matrix definition + manual-pass table (JSON: tester, tool, date, status)
  checklist.ts           'Obsidian-grade for writing' checklist with Not built | Built, not verified | Verified and owning milestone
  run.ts                 CLI: --seed --notes --smoke --runs --out --compare --record
  baselines/             committed, versioned, never overwritten (the CLI refuses an existing file)
  fixtures/              deliberately slow / fast editor stubs used by tests only
scripts/check-bundle.mjs   P7 / initial-route size check from dist/ (deterministic gzip size)
```

`package.json` scripts: `bench:editor` (full run, exit 1 naming failed budget ids), `bench:editor:smoke` (reduced corpus, PR tier),
`bench:editor:test` is not needed; unit tests run in the normal Vitest suite (include `bench/**/*.test.ts` in vitest config or keep them under `src/`-style globs the config already covers; adjust `vite.config.ts` test include deliberately and minimally).

## Decisions the spec leaves open

1. **Two tiers (criterion 9).** Smoke tier: small corpus (default 200 notes, one 20,000-word doc), fewer keystrokes but still >= 30 runs of >= 500 keystrokes is impossible in time on shared runners, so the smoke tier states its own sample sizes in the report and is the only tier allowed to run under 30 samples _for regression comparison_; its report says `Tier: smoke` and never claims a pass against an absolute budget. Absolute tier (`bench:editor`) enforces numbers and the 30-run minimum: fewer samples ⇒ `Not measured`, exit nonzero (criterion 11).
2. **Baselines.** `baselines/textarea-<shortsha>-<YYYYMMDD>-<tier>.json` (+ `.md`). Absolute baseline is recorded on a developer machine and pins commit, corpus checksum, Chrome version, hardware description (os, cpu model, cores, memory from `node:os`), per-metric p50/p95/p99. The smoke baseline used by CI MUST be recorded on the CI runner image: add `.github/workflows/bench-baselines.yml` (workflow_dispatch, same shape and safeguards as `visual-baselines.yml`) that records and commits `baselines/smoke-ci.json`. Until a CI baseline exists the PR check reports `Not measured: no CI baseline recorded` and passes with a notice (never reports a fake pass), and the PR for this milestone triggers that workflow once to create it.
3. **Regression rule.** PR smoke check fails when any measured metric's p95 exceeds the baseline p95 by more than 20 percent AND by more than an absolute noise floor of 5 ms (documented; prevents flapping on tiny numbers). The comparator (file name, commit) is printed.
4. **P1** is typed by a scripted Playwright driver with fixed inter-key delay, at start, middle and end of the 20,000-word document, in every editing mode that exists (today only one: plain textarea editing; the driver enumerates modes from a registry so later milestones add Live/Read). Keystroke-to-paint is measured in the page: `performance.now()` at the dispatched key event to a `requestAnimationFrame` after the input event settles (double rAF), recorded per keystroke. Report p50/p95/p99, runs, keystrokes per run, and variance.
5. **P2** open a 5,000-word note to editable (selection to focusable textarea with the text present). **P3** Documents list usable <= 3 s over the large corpus loaded via the memory/localStorage store; background index subject does not exist ⇒ that half is `Not measured`. **P4, P5, P6** subjects do not exist ⇒ `Not measured` with the milestone that will provide them (Editor 03, Editor 08, Editor 05). **P7** measured by `scripts/check-bundle.mjs`: gzip size of the initial route bundle compared with `bench/editor/baselines/bundle.json` (fail if it grows by more than 0 bytes, with an `--update` flag that requires a justification string and appends rather than overwrites); lazy editor chunk does not exist yet ⇒ `Not measured` for the 300 KB budget, initial-route size recorded.
6. **Corpus.** Seeded deterministic generator, byte-identical for the same seed, checksum recorded, synthetic text only (invent a small word list; no reading of any user folder). Options: noteCount, meanWords, linkDensity, headingDepth, frontmatterVariety. Hostile shapes each labelled with an id (`crlf`, `bom`, `yaml-comment`, `long-line`, `deep-nesting`, `table-1000-rows`, `duplicate-filename`, `near-duplicate-title`, `cjk-ja`, `cjk-zh`, `cjk-ko`, `arabic`, `emoji-heavy`) so a failure names the shape. Test determinism (two runs equal), different seed differs, and that every shape is present.
7. **IME matrix (criterion 7).** Seven named scenarios exactly as in the spec, driven through CDP composition events, asserting no lost, duplicated or reordered characters and that autosave and Ctrl/Cmd+S do not commit mid-composition. If a scenario FAILS on today's textarea, the report records `Fail` with detail; do not fix the editor in this milestone. A failing IME scenario makes `bench:editor` exit nonzero in the absolute tier only. Synthetic composition is not native IME: the report says so and links the manual-pass table.
8. **Accessibility matrix (criterion 8).** Automated: a Storybook story for the editor surface (add `NoteEditor.stories.tsx` only if none exists; keep the a11y addon at error) covering accessible names, focus visibility, 4.5:1 contrast light and dark, 320 px reflow, reduced motion; keyboard-only operation via Testing Library tests. Manual-only items (screen reader announcements) are rows in `a11y/manual-passes.json` with tester, tool, date, status `Not tested` until a human records one. Report `Not tested` honestly.
9. **Reports.** Fixed headings in this order: `Corpus and revision`, `Budgets`, `Input methods`, `Accessibility`, `Checklist status`, `Known limitations`, `Reproduce this run`. Budgets table has columns id, budget, result, verdict where verdict is exactly `Pass`, `Fail` or `Not measured` (+ reason). `Not measured` is excluded from the gate and never rendered as a pass or green. The honest-claims rule is printed in `Known limitations` verbatim in spirit: 'Obsidian-grade for writing' may appear in public material only after Editor 10 passes, with corpus, machine and budgets attached; until then use measured statements such as 'p95 keystroke latency of N ms on the reference machine'.
10. **Failure states (criterion 11).** Missing corpus, unavailable browser, < 30 samples (absolute tier), or timeout ⇒ `Not measured` + reason + nonzero exit. Test each.
11. **Validation (spec).** Unit tests for the metric math, generator determinism, a deliberately slow editor stub failing P1 while a fast stub passes (stubs are tiny HTML pages served to Playwright, not app code), and report rendering (golden Markdown for a fixed result).
12. **CI.** Add a `bench` job to the existing workflow (smoke tier + bundle check) following the repo's job style; it is NOT a required check until the CI baseline exists (document that in the PR). Do not make it flaky: noise floor, retry once on a regression before failing.

## Non-negotiables

- The editor, stores and app behaviour are untouched. Only additions (plus package.json scripts, vitest include, workflow, and a story if needed).
- The generator never reads user data; `write.ts` writes only under the OS temp dir. The harness never touches a developer's real folder or localStorage outside its own browser context.
- No `any`; erasable TS; `npm run check` and `npm run build` pass; existing tests green.
- Baselines are append-only: the CLI and the check script refuse to overwrite an existing baseline file.
- Real numbers must be measured by actually running the harness on this machine; never invent them. The recorded baseline states the hardware plainly (it is not the reference machine unless it is; say so).
- Update `specs/README.md`/`CONTRIBUTING.md` only where directly relevant (document the commands and the claims rule). Update this contract with a `## Build notes` section recording every deviation, decision and measured baseline summary.

## Build notes

Built on `feat/editor-01-quality-bar` from commit e639bf6. Nothing under `src/` changed. Everything lives in `bench/`, `scripts/check-bundle.mjs`, `vitest.bench.config.ts`, two workflows, package scripts and docs.

### Deviations from this contract

- **Accessibility is measured in the harness, not in a Storybook story.** The automated rows run in Chrome against the real editor in the production build. These rows are accessible names, visible focus, keyboard-only operation (a Tab walk that types into fields and closes the editor with Done), text contrast at 4.5:1 in light and dark themes, reflow at 320 px, and reduced motion. A `NoteEditor` story would test the component without the app shell that owns focus, Escape and the route. It would also duplicate what the harness proves. No story was added, so `npm run test:storybook` is unchanged.
- **The validation test has its own config** (`vitest.bench.config.ts`, node environment, `npm run bench:editor:validate`). It is not an env-var skip inside the main run, because `src/test/setup.ts` calls `localStorage` after each test, which fails outside jsdom. The bench unit tests (`bench/**/*.test.ts`) run in `npm run test:run`, and coverage stays `src/` only.
- **The corpus is generated in memory by default.** The CLI never writes to the temp directory. `--corpus <dir>` reads one written earlier by `corpus/write.ts`. The 5,000-note library is far past the localStorage quota, so an init script fetches it once, synchronously, from an in-memory route on the harness's own server. It serves it through `localStorage.getItem` for the notes key, so the app's store reads it unchanged. P3a subtracts this hand-over time.
- **P1 is measured over the full corpus but, by default, not judged** (lead decision during the build). With all 5,000 notes loaded, today's app re-renders every rail item, including its date label, on each keystroke. A CPU profile puts most of the time in `monthDayOf` (`src/utils/groupByYear.ts`), called per note by `NotesRail`. That costs about 200 ms per keystroke on this machine, so the required 30 × 3 × 520-keystroke sample would take hours. The P1 row therefore loads every note, as the budget defines. It runs `--p1-full-runs` runs per position: by default 1 in the absolute tier and 0 in smoke. With fewer than 30 runs, P1 is **Not measured (cause: failure)**, and its reason gives the runs completed, the measured p95 and its multiple of the 50 ms budget. The reference machine can pass `--p1-full-runs 30`; P1 is then judged normally. An earlier draft judged P1 on a 200-note library and reported Pass. That was withdrawn before commit, because it is false for the spec corpus.
- **P1-small is a diagnostic, never a verdict.** It runs the same scenario 30 times per position over a 200-note library (the 20,000-word document plus the first 199 notes of the corpus), so the editor's own cost is visible apart from the rail's. It is always `Not measured` with a new cause, `diagnostic`, which the gate ignores, and its p50, p95 and p99 are shown. The smoke tier's regression check compares P1-small (metric `P1-small p95 (200-note library)`), P2 and P3a, because a full-library P1 is too slow for CI.
- **The harness requires a prebuilt `dist/`** (`npm run build` first). It stops with exit 2 if `dist/` is missing or older than `src/`. Building inside the harness would hide build time in the run and duplicate CI's build step.
- **Flags added beyond the brief:** `--p1-full-runs`, `--key-delay`, `--timeout`, `--corpus` and `--help`. A `--corpus` whose manifest disagrees with `--seed`/`--notes` (or any other corpus option) is refused with exit 2, so the report and its reproduce command always describe the corpus that was measured. The default per-scenario timeout is 240 minutes in the absolute tier and 10 in smoke.
- `format` and `format:check` now also cover `bench` and `scripts`. Generated files (`bench/editor/__golden__`, `baselines`, `results`) are in `.prettierignore`. `bench/editor/results/` is gitignored.
- Playwright is imported lazily in `browser/launch.ts`, because importing it inside Vitest costs about two minutes. Type-only imports stay static.

### Decisions

- **Smoke sizes:**
  - Corpus: 200 notes plus the shapes and named documents (219 files).
  - P1-small: 5 runs × 100 keystrokes per position, after 10 warm-up keystrokes. P1 over the full corpus is not run.
  - P2 and P3a: 10 runs each.
  - The report states these sizes, and smoke never judges an absolute budget.
- **Absolute sizes:**
  - P1: 1 run × 500 recorded keystrokes per position (start, middle, end) with every note loaded, after 20 warm-up keystrokes, typed 20 ms apart.
  - P1-small: 30 runs, same shape, over 200 notes.
  - P2 and P3a: 30 runs each.
  - The 20 ms delay was kept, because the run, including one full-library P1 run, fits in under an hour on this machine (46 minutes, below).
- **Regression comparison** is refused (exit 2, Not measured) when the baseline differs in schema, tier or corpus checksum. A regression is measured once more before it fails. `--record` writes even when budgets fail, because that is the baseline. It refuses when something should have been measured and has no numbers at all (no browser, timeout, missing corpus), and it never overwrites. P1 with one full-library run has numbers, so the run records, with P1's Not measured verdict and reason in the file.
- **P2 bounds each open at 60 s.** In a probe without a settle wait, 1 of 3 opens at 5,000 notes never became editable. The feed's scroll tracking (`handleFeedCurrentChange` in `src/App.tsx`) replaced the address while the 5,018-article feed was still settling, which dropped `?edit=1`. The harness now waits, untimed, until the Edit link has been still for 1 s before clicking, as a reader would. An open that still never becomes editable is counted. In the absolute tier any such open makes P2 Fail, even when fewer than 30 timed opens remain: the stats are kept and the reason adds "only N runs of 30 measured". Failed opens are retried so the timing keeps its 30 samples, up to 60 attempts. Before this bound, one stuck open hung the run indefinitely.
- **Timeouts stop the run.** A timeout cannot cancel the scenario's own promise. So after any scenario, the IME matrix or the accessibility matrix times out, the harness measures nothing more. It closes the browser, which ends the leftover work, and marks every remaining row Not measured (cause: failure). It also skips the regression retry. Leftover work therefore never overlaps a later measurement.
- **Revision check.** The report flags app files that differ from the commit. A `vite.config.ts` diff confined to its vitest `test` block cannot change `vite build` output. It is ignored, and the report's commit line names what was ignored. Any other change still marks the tree as differing.
- **CI** pins `--browser chromium` (the runner image has Playwright's Chromium, not Chrome). The bench job is informational and is not in the deploy job's needs. Its smoke step runs even when the bundle-size step failed (`!cancelled()` and a successful build), so one failure never hides the other, and either failing step fails the job.

### Measured baseline

Recorded as `bench/editor/baselines/textarea-e639bf6-20261220-absolute.json` (+ `.md`) by `npm run bench:editor -- --record`. The run took 46 minutes, 02:42 to 03:28 UTC on 2026-12-20, and exited **1** (gate Fail: P2, ime-escape, ime-autosave; P1 Not measured because of a harness failure). The commit cell reads `e639bf6; ignored: vite.config.ts: only its vitest test block differs`.

- **Setup.**
  - Hardware: Apple M1, 8 cores, 8 GiB, macOS (darwin 25.6.0, arm64), shared with other running work and swapping heavily. Not the reference machine.
  - Software: Google Chrome 159.0.8154.108, headless; Node v22.21.0.
  - Corpus: seed 20260301, 5,000 notes (5,019 files), sha256 `332ec184…4d42fd`.
- **P1 keystroke-to-paint, full 5,019-note library (Not measured, cause failure).** 1 of the 30 required runs (3 positions × 500 keystrokes, 20 ms apart) was made: p50 200.8 ms, p95 283.2 ms, p99 381.5 ms, about 5.7 times the 50 ms p95 budget. Per position (p50 / p95 / p99 ms):
  - start 192.3 / 259.2 / 349.6
  - middle 206.9 / 322.7 / 442.3
  - end 197.2 / 268.2 / 326.1

  The run took 6.7 minutes, so 30 runs would take about 200 minutes here. A CPU profile attributes most of each keystroke to the rail's per-note `monthDayOf` date label, not to the textarea.

- **P1-small, 200-note library (diagnostic, not judged).** p50 17.0 ms, p95 31.7 ms, p99 39.2 ms over 45,000 keystrokes (30 runs per position). Per position: start 16.4 / 31.5 / 39.0, middle 19.5 / 32.3 / 40.7, end 15.6 / 31.3 / 37.7. Per-run p95 ranged 27.9–40.0 ms (stdev 1.6). The row is Not measured (cause diagnostic) and is not a P1 result.
- **P2 open to editable (Fail).** p50 5,730.6 ms, p95 7,459.0 ms, p99 7,510.7 ms over 30 opens, against a p95 budget of 300 ms. No open failed to become editable. With 5,000 notes the reading feed renders every note in full (5,018 articles, about 115,000 elements, 40 MB of text), and switching to the editor re-renders it.
- **P3a Documents list (Pass).** p50 756.8 ms, p95 813.0 ms, p99 856.6 ms over 30 loads of 5,019 notes.
- **P3b, P4, P5, P6:** Not measured, because their subjects do not exist yet (Editor 03, 03, 08, 05).
- **P7 initial route:** 153,808 B gzip (138,573 B script, 15,235 B styles), recorded in `baselines/bundle.json` entry 1. The 300 KB lazy-chunk budget is Not measured (Editor 02).
- **IME (scripted CDP):** 5 Pass, 2 Fail.
  - Escape: Escape closes the editor while a composition is open (the App-level Escape handler does not check `isComposing`), and one notes write lands mid-composition.
  - Autosave: the 500 ms debounce writes once during an open composition.
  - Pass: Japanese, Chinese, Korean across a wrap, click-away, and Ctrl/Cmd+S (there is no save shortcut to commit).
- **Accessibility:** all 7 automated rows Pass. The screen-reader save row is Not tested; the link-count row is Not measured (Editor 05).
- **Smoke tier on this machine, for scale** (`--compare --p1-full-runs 1`): P1 (1 run, 219 notes) p50/p95/p99 15.9 / 32.3 / 33.8 ms, P1-small 16.2 / 31.0 / 33.1 ms, P2 95.7 / 123.6 / 123.6 ms. Exit 0 with the "no CI baseline recorded" notice.
- **Harness validation** (`npm run bench:editor:validate`): the 80 ms slow stub fails P1 and the fast stub passes.

### Not verified

- Neither workflow has run. `ci.yml`'s bench job and `bench-baselines.yml` were written to match the existing jobs but were not run on GitHub. `baselines/smoke-ci.json` does not exist yet. Until someone runs `gh workflow run bench-baselines.yml --ref feat/editor-01-quality-bar` (or the branch's successor), the PR check reports `Not measured: no CI baseline recorded` and passes with a notice. This contract asks the milestone PR to trigger that workflow once; that has not happened.
- No run on the reference machine. The baseline describes a shared Apple M1 laptop.
- Native IME and screen-reader passes are all `Not tested` in `ime/manual-passes.json` and `a11y/manual-passes.json`.
- P1 itself has no verdict: only 1 of the 30 required full-library runs was made on this machine.

### CI follow-up (PR #80)

- The first CI run failed the P7 check: Linux built an initial route 68 B larger (153,876 B) than the recorded 153,808 B. A clean `npm ci` build on the Mac also gave 153,876 B, so the cause was a local `node_modules` that had drifted from the lockfile, not the platform. `bundle.json` entry 2 (appended, entry 1 kept) records the clean figure. Rule: record bundle entries only from `npm ci` builds. The absolute baseline's timings came from the drifted install; the 68 B difference is immaterial to them, and that is noted here rather than re-running the 46-minute run.
- `bench-baselines.yml` can only be dispatched once it exists on `main`, so `smoke-ci.json` is recorded from a follow-up branch after this PR merges. Until then the smoke comparison reports `Not measured: no CI baseline recorded`.

### CI follow-up (main after PR #81)

- The first `main` run after the CI baseline landed failed the smoke comparison with no code change: P1-small p95 41.6 ms against `smoke-ci.json`'s 34.3 ms (21%, 7.3 ms), while P2 read 24% faster and P3a 45% faster. Within that run P1-small's per-run stdev was 0.5 ms, so the gap was runner hardware, not noise inside the run. A number recorded on one hosted runner cannot be compared with a number from another under a 20% limit.
- Fix: the `bench` job now builds and measures the base commit (PR base, or the previous `main` tip) with its own harness on the same runner, records it to the runner's temp directory, and compares head against that. `smoke-ci.json` is kept as the fallback when the base cannot be measured. The job is still informational.
