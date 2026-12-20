# Writing-quality report

Tier: absolute · Subject: textarea · Generated: 2026-12-20T03:28:41.127Z

**Gate: Fail · exit 1 · failed: P2 ime-escape ime-autosave · not measured because of a failure: P1 · Not measured: P3b P4 P5 P6 P7**

> This run was not made on the designated reference machine. Its numbers describe this machine only and are not evidence that the reference-machine budgets hold.

## Corpus and revision

| Item | Value |
| --- | --- |
| Commit | e639bf6; ignored: vite.config.ts: only its vitest test block differs, which does not change the build |
| Served build | dist/ (production build), served by the harness on 127.0.0.1 |
| Corpus seed | 20260301 |
| Corpus checksum (sha256) | 332ec184c156af1f4637ab7a899aca58c57fbf7bb502bd9a9be7bd84b04d42fd |
| Corpus size | 5000 notes, 5019 files incl. hostile shapes |
| Hostile shapes | crlf, bom, yaml-comment, long-line, deep-nesting, table-1000-rows, duplicate-filename, near-duplicate-title, cjk-ja, cjk-zh, cjk-ko, arabic, emoji-heavy |
| Browser | Google Chrome 159.0.8154.108 (chrome, headless) |
| Machine | Apple M1, 8 cores, 8 GiB, darwin 25.6.0 arm64 |
| Reference machine | No |
| Node | v22.21.0 |
| Sample sizes | P1 1 run(s) × 3 positions × 500 keystrokes over the whole corpus; P1-small 30 runs × 3 positions over 200 notes (20 warm-up keystrokes, 20 ms apart); P2 30 runs; P3 30 runs over 5019 notes |
| Compared with | No comparator |

Synthetic corpus from seed 20260301: 5000 ordinary notes (mean 1200 words, 1.5 links per 100 words, headings to depth 3, 6 front matter variants), the hostile shapes, a 20,000-word document (P1), a 5,000-word note (P2) and a 500-link hub note: 5019 files, every one loaded into the app as a note.

## Budgets

| ID | Budget | Threshold | p50 ms | p95 ms | p99 ms | Runs | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P1 | Keystroke-to-paint, 20,000-word document | p95 ≤ 50 ms · p99 ≤ 100 ms | 200.8 | 283.2 | 381.5 | 1 | Not measured: Only 1 of 30 runs completed with the 5,019-note library; the completed run measured p95 283.2 ms, about 5.7 times the 50 ms budget |
| P1-small | Keystroke-to-paint, 20,000-word document, 200-note library (diagnostic, not judged) | Not judged (P1: p95 ≤ 50 ms · p99 ≤ 100 ms) | 17.0 | 31.7 | 39.2 | 30 | Not measured: Diagnostic, not judged: P1 is defined over the 5,000-note corpus; this row uses a 200-note library |
| P2 | Open a 5,000-word note to editable | p95 ≤ 300 ms | 5730.6 | 7459.0 | 7510.7 | 30 | Fail: p95 7459.0 ms exceeds 300 ms |
| P3a | Documents list usable over 5,000 notes | p95 ≤ 3 s | 756.8 | 813.0 | 856.6 | 30 | Pass |
| P3b | Background index complete, typing unaffected | p95 ≤ 15 s | n/a | n/a | n/a | 0 | Not measured: No derived index exists yet (Editor 03) |
| P4 | Incremental reindex after one save | p95 ≤ 200 ms | n/a | n/a | n/a | 0 | Not measured: No index exists yet (Editor 03) |
| P5 | Command palette keystroke-to-results | p95 ≤ 100 ms | n/a | n/a | n/a | 0 | Not measured: No command palette exists yet (Editor 08) |
| P6 | Backlinks panel, 200 backlinks | p95 ≤ 150 ms | n/a | n/a | n/a | 0 | Not measured: No backlinks panel exists yet (Editor 05) |
| P7 | Lazy-loaded editor chunk, gzip | ≤ 300 KB | n/a | n/a | n/a | 0 | Not measured: No lazy editor chunk exists yet: the textarea ships in the initial route (Editor 02) |

**P1 detail**

Markers: start = keydown event timestamp; end = second requestAnimationFrame after the input event.
Samples per run: 500.
Per-run p95 across 3 runs: min 259.2, mean 283.4, max 322.7, variance 1180.58, stdev 34.4 ms.

| Position | Runs | p50 ms | p95 ms | p99 ms |
| --- | --- | --- | --- | --- |
| Source (plain textarea) · start | 1 | 192.3 | 259.2 | 349.6 |
| Source (plain textarea) · middle | 1 | 206.9 | 322.7 | 442.3 |
| Source (plain textarea) · end | 1 | 197.2 | 268.2 | 326.1 |

- 1 run(s) at each of 3 positions in 1 editing mode(s): 3 runs, 1500 recorded keystrokes, typed 20 ms apart after 20 discarded warm-up keystrokes per run.

- An absolute verdict needs 30 runs of 500 keystrokes at each position.

- Measured with all 5019 notes loaded, as the budget defines. Each run (3 positions × 520 keystrokes) took 6.7 min here, so 30 runs would take about 199.7 min. Run with --p1-full-runs 30 (on the reference machine) for a verdict.

- A CPU profile of this case on the M1 laptop attributes most of each keystroke to the rail's per-note date label (monthDayOf in src/utils/groupByYear.ts, called for every note in NotesRail on each render), not to the textarea.

**P1-small detail**

Markers: start = keydown event timestamp; end = second requestAnimationFrame after the input event.
Samples per run: 500.
Per-run p95 across 90 runs: min 27.9, mean 31.6, max 40.0, variance 2.57, stdev 1.6 ms.

| Position | Runs | p50 ms | p95 ms | p99 ms |
| --- | --- | --- | --- | --- |
| Source (plain textarea) · start | 30 | 16.4 | 31.5 | 39.0 |
| Source (plain textarea) · middle | 30 | 19.5 | 32.3 | 40.7 |
| Source (plain textarea) · end | 30 | 15.6 | 31.3 | 37.7 |

- 30 run(s) at each of 3 positions in 1 editing mode(s): 90 runs, 45000 recorded keystrokes, typed 20 ms apart after 20 discarded warm-up keystrokes per run.

- An absolute verdict needs 30 runs of 500 keystrokes at each position.

- 200 notes in the library (the 20,000-word document plus the first notes of the same corpus), not all 5019. This isolates the editor from the rail's per-note cost and is cheap enough for 30 runs and for the smoke tier's regression check, but it is not the corpus P1 is defined over, so it is never P1's verdict.

**P2 detail**

Markers: start = click on the note's Edit link; end = body field focused with the full text present, then a painted frame.
Samples per run: 1.

- One open per run, each in a fresh browser context with all 5019 notes loaded; the note is 29694 characters.

**P3a detail**

Markers: start = navigation start, minus the harness's corpus hand-over; end = every note listed in the rail, then a painted frame.
Samples per run: 1.

- 5019 notes served to the Browser-only workspace from memory, the path the full 5,000-note corpus needs because it is far past the localStorage quota. The app reads it through its own store (localStorage.getItem), unchanged.

**P7 initial-route size**: 153808 B gzip (138573 B script, 15235 B styles); baseline 153808 B, growth 0 B. The 300 KB lazy editor chunk budget is Not measured because no lazy chunk exists.

### Regression check

Not measured: the absolute tier is judged against the budgets, not a baseline.

## Input methods

| Scenario | Scripted (CDP) | Manual pass |
| --- | --- | --- |
| Japanese kana-to-kanji conversion mid-line | Pass | Not tested |
| Chinese pinyin candidate selection | Pass | Not tested |
| Korean Hangul composition across a line wrap | Pass | Not tested |
| Composition interrupted by Escape | Fail: composition intact after Escape: Escape closed the editor while the composition was open; editor still open: Escape closed the editor while a composition was open; no save during composition: 1 write(s) to the notes store while a composition was open | Not tested |
| Composition interrupted by clicking elsewhere | Pass | Not tested |
| Composition during an autosave | Fail: no save during composition: 1 write(s) to the notes store while a composition was open | Not tested |
| Composition with a pending Ctrl/Cmd+S | Pass | Not tested |

- Composition interrupted by Escape: composition intact after Escape: Escape closed the editor while the composition was open

- Composition interrupted by Escape: editor still open: Escape closed the editor while a composition was open

- Composition interrupted by Escape: no save during composition: 1 write(s) to the notes store while a composition was open

- Composition during an autosave: no save during composition: 1 write(s) to the notes store while a composition was open

## Accessibility

| Requirement | Method | Automated result | Manual pass |
| --- | --- | --- | --- |
| Accessible names on every editor control | Playwright | Pass: 5 controls, each named: button "Done", textarea "Note title", textarea "Note body", button "Previous note: An earlie", button "Next note: A later note" | n/a |
| Visible focus on every editor control | Playwright | Pass: 5 controls showed a focus change (text fields may rely on the caret) | n/a |
| Keyboard-only operation of every editor control | Playwright | Pass: Tab reached all 5 controls; Note title: took typing; Note body: took typing; Enter on Done closed the editor | n/a |
| 4.5:1 text contrast, light theme | Playwright | Pass: 24 text runs checked across the read and write states; placeholder text is not checked | n/a |
| 4.5:1 text contrast, dark theme | Playwright | Pass: 24 text runs checked across the read and write states; placeholder text is not checked | n/a |
| Reflow without horizontal scroll at 320 px | Playwright | Pass: Page 320 px wide in a 320 px viewport | n/a |
| prefers-reduced-motion respected | Playwright | Pass: Open, type and close with reduce: no moving animation or transition, no smooth scrolling | n/a |
| Save state announced through a live region | Manual | Not tested | Not tested |
| Link counts announced through a live region | Manual | Not measured: No link counts exist yet (Editor 05) | Not tested |

## Checklist status

| Capability | Status | Milestone |
| --- | --- | --- |
| Live Preview | Not built | Editor 06 |
| Wikilinks | Not built | Editor 04 |
| Backlinks | Not built | Editor 05 |
| Outline | Not built | Editor 07 |
| Command palette and keyboard | Not built | Editor 08 |
| Templates and daily notes | Not built | Editor 09 |

## Known limitations

- IME scenarios are scripted with Chrome DevTools Protocol composition events (Input.imeSetComposition / Input.insertText). They exercise the composition event path, not a native input method; each also needs the manual pass in its column.
- The Escape scenario presses Escape through Playwright during composition; a native IME consumes that Escape and marks it isComposing, which a scripted key cannot reproduce exactly.
- One browser family (Chromium-based), headless, on one machine. Safari and Firefox are not measured.
- The corpus is synthetic and seeded. Real libraries have different shapes; P1 types lowercase ASCII prose only.
- P1 is measured over the whole corpus, as the budget defines, but by default with 1 run per position, not 30: today's app re-renders every rail item on each keystroke, so 30 full-library runs take hours on a laptop. P1 is therefore Not measured unless a run uses --p1-full-runs 30. P1-small, the same scenario over a 200-note library, is shown beside it as a diagnostic and is never a P1 verdict.
- P3a serves the corpus from memory through the app's own localStorage.getItem, because 5,000 notes are far past the localStorage quota; the hand-over time is measured and subtracted.
- Text contrast is measured on rendered text runs; placeholder text and non-text UI contrast are not checked.
- Not the reference machine: numbers here describe this machine only and are not evidence for the reference-machine budgets.
- Honest-claims rule: "Obsidian-grade for writing" may appear in public material only after Editor 10 passes, with the corpus, machine and budgets attached. Until then use measured statements such as "p95 keystroke latency of N ms on the reference machine", quoting the number, tier and machine from a report. Anything marked Not measured is not a claim.

## Reproduce this run

```sh
npm run bench:editor -- --seed 20260301 --notes 5000 --key-delay 20 --browser auto
```
