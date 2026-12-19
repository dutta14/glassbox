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
1. **Two tiers (criterion 9).** Smoke tier: small corpus (default 200 notes, one 20,000-word doc), fewer keystrokes but still >= 30 runs of >= 500 keystrokes is impossible in time on shared runners, so the smoke tier states its own sample sizes in the report and is the only tier allowed to run under 30 samples *for regression comparison*; its report says `Tier: smoke` and never claims a pass against an absolute budget. Absolute tier (`bench:editor`) enforces numbers and the 30-run minimum: fewer samples ⇒ `Not measured`, exit nonzero (criterion 11).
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
