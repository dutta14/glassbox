# Writing-quality report

Tier: absolute · Subject: textarea · Generated: 2026-03-01T12:00:00.000Z

**Gate: Not measured · exit 2 · not measured because of a failure: P1 · Not measured: P5 P6 P7**

> This run was not made on the designated reference machine. Its numbers describe this machine only and are not evidence that the reference-machine budgets hold.

## Corpus and revision

| Item | Value |
| --- | --- |
| Commit | abc1234 |
| Served build | dist/ (production build) |
| Corpus seed | 20260301 |
| Corpus checksum (sha256) | 0000000000000000000000000000000000000000000000000000000000000000 |
| Corpus size | 5000 notes, 5016 files incl. hostile shapes |
| Hostile shapes | crlf, bom, yaml-comment, long-line, deep-nesting, table-1000-rows, duplicate-filename, near-duplicate-title, cjk-ja, cjk-zh, cjk-ko, arabic, emoji-heavy |
| Browser | Chrome 1.2.3.4 (chrome, headless) |
| Machine | Example CPU, 8 cores, 8 GiB, darwin 25.0.0 arm64 |
| Reference machine | No |
| Node | v22.0.0 |
| Sample sizes | P1 1 run(s) × 3 positions × 500 keystrokes over the whole corpus; P1-small 30 runs × 3 positions over 200 notes (20 warm-up keystrokes, 25 ms apart); P2 30 runs; P3 30 runs over 5000 notes |
| Compared with | No comparator |

Synthetic, seeded corpus.

## Budgets

| ID | Budget | Threshold | p50 ms | p95 ms | p99 ms | Runs | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| P1 | Keystroke-to-paint, 20,000-word document | p95 ≤ 50 ms · p99 ≤ 100 ms | 200.0 | 300.0 | 300.0 | 1 | Not measured: Only 1 of 30 runs completed with the 5,019-note library; the completed run measured p95 300.0 ms, about 6.0 times the 50 ms budget |
| P1-small | Keystroke-to-paint, 20,000-word document, 200-note library (diagnostic, not judged) | Not judged (P1: p95 ≤ 50 ms · p99 ≤ 100 ms) | 30.0 | 120.0 | 120.0 | 30 | Not measured: Diagnostic, not judged: P1 is defined over the 5,000-note corpus; this row uses a 200-note library |
| P2 | Open a 5,000-word note to editable | p95 ≤ 300 ms | 110.0 | 120.0 | 120.0 | 30 | Pass |
| P3a | Documents list usable over 5,000 notes | p95 ≤ 3 s | 1000.0 | 1100.0 | 1100.0 | 30 | Pass |
| P3b | Background index complete, typing unaffected | p95 ≤ 15 s | 4500.0 | 5000.0 | 5000.0 | 30 | Pass |
| P4 | Incremental reindex after one save | p95 ≤ 200 ms | 25.0 | 30.0 | 30.0 | 30 | Pass |
| P5 | Command palette keystroke-to-results | p95 ≤ 100 ms | n/a | n/a | n/a | 0 | Not measured: No command palette exists yet (Editor 08) |
| P6 | Backlinks panel, 200 backlinks | p95 ≤ 150 ms | n/a | n/a | n/a | 0 | Not measured: No backlinks panel exists yet (Editor 05) |
| P7 | Lazy-loaded editor chunk, gzip | ≤ 300 KB | n/a | n/a | n/a | 0 | Not measured: No lazy editor chunk exists yet: the textarea ships in the initial route (Editor 02) |

**P1 detail**

Markers: start = keydown event timestamp; end = second requestAnimationFrame after the input event.
Samples per run: 500.
Per-run p95 across 3 runs: min 40.0, mean 42.0, max 44.0, variance 4.00, stdev 2.0 ms.

| Position | Runs | p50 ms | p95 ms | p99 ms |
| --- | --- | --- | --- | --- |
| start | 10 | 200.0 | 300.0 | 300.0 |
| middle | 10 | 200.0 | 300.0 | 300.0 |

- Fixed sample used by the golden test.

**P1-small detail**

Markers: start = keydown event timestamp; end = second requestAnimationFrame after the input event.
Samples per run: 500.
Per-run p95 across 3 runs: min 40.0, mean 42.0, max 44.0, variance 4.00, stdev 2.0 ms.

| Position | Runs | p50 ms | p95 ms | p99 ms |
| --- | --- | --- | --- | --- |
| start | 10 | 30.0 | 120.0 | 120.0 |
| middle | 10 | 30.0 | 120.0 | 120.0 |

- Fixed sample used by the golden test.

**P2 detail**

Markers: start = click on the note's Edit link; end = body field focused with the full text present, then a painted frame.
Samples per run: 500.
Per-run p95 across 3 runs: min 40.0, mean 42.0, max 44.0, variance 4.00, stdev 2.0 ms.

| Position | Runs | p50 ms | p95 ms | p99 ms |
| --- | --- | --- | --- | --- |
| start | 10 | 110.0 | 120.0 | 120.0 |
| middle | 10 | 110.0 | 120.0 | 120.0 |

- Fixed sample used by the golden test.

**P3a detail**

Markers: start = navigation start, minus the harness's corpus hand-over; end = every note listed in the rail, then a painted frame.
Samples per run: 500.
Per-run p95 across 3 runs: min 40.0, mean 42.0, max 44.0, variance 4.00, stdev 2.0 ms.

| Position | Runs | p50 ms | p95 ms | p99 ms |
| --- | --- | --- | --- | --- |
| start | 10 | 1000.0 | 1100.0 | 1100.0 |
| middle | 10 | 1000.0 | 1100.0 | 1100.0 |

- Fixed sample used by the golden test.

**P3b detail**

Markers: start = workspace opened; end = index reports complete.
Samples per run: 500.
Per-run p95 across 3 runs: min 40.0, mean 42.0, max 44.0, variance 4.00, stdev 2.0 ms.

| Position | Runs | p50 ms | p95 ms | p99 ms |
| --- | --- | --- | --- | --- |
| start | 10 | 4500.0 | 5000.0 | 5000.0 |
| middle | 10 | 4500.0 | 5000.0 | 5000.0 |

- Fixed sample used by the golden test.

**P4 detail**

Markers: start = save committed; end = index updated.
Samples per run: 500.
Per-run p95 across 3 runs: min 40.0, mean 42.0, max 44.0, variance 4.00, stdev 2.0 ms.

| Position | Runs | p50 ms | p95 ms | p99 ms |
| --- | --- | --- | --- | --- |
| start | 10 | 25.0 | 30.0 | 30.0 |
| middle | 10 | 25.0 | 30.0 | 30.0 |

- Fixed sample used by the golden test.

**P7 initial-route size**: 1200 B gzip (1000 B script, 200 B styles); no bundle baseline. The 300 KB lazy editor chunk budget is Not measured because no lazy chunk exists.

### Regression check

Not measured: the absolute tier does not run the regression check.

## Input methods

| Scenario | Scripted (CDP) | Manual pass |
| --- | --- | --- |
| Japanese kana-to-kanji conversion mid-line | Pass | Not tested |

## Accessibility

| Requirement | Method | Automated result | Manual pass |
| --- | --- | --- | --- |
| Accessible names | Testing Library | Pass | n/a |
| Save state announced | Manual | Not tested | Not tested |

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

- Example limitation.
- Honest-claims rule: "Obsidian-grade for writing" may appear in public material only after Editor 10 passes, with the corpus, machine and budgets attached. Until then use measured statements such as "p95 keystroke latency of N ms on the reference machine", quoting the number, tier and machine from a report. Anything marked Not measured is not a claim.

## Reproduce this run

```sh
npm run bench:editor -- --seed 20260301
```
