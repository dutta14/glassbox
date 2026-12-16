# [Editor · Crawl 01/10] Set a measurable writing-quality bar

**Editor and linking lane · Crawl · Milestone 01 of 10 · Proposed**

![Baseline report with a failing gate, Failed budget IDs P1 at 58 ms, P2 passing at 162 ms, P3 to P7 marked Not measured with reasons, seven input-method scenarios, checklist status, known limitations and a focused Copy command button.](images/editor-01.png)

*Static UI proposal, synthetic content. Check that Not measured budgets are listed with reasons rather than shown as passes.*

Prerequisites: none (measures the current textarea baseline)

## Roadmap position

Proposed, Crawl, Editor step 1 of 10. No prerequisites; it measures the editor that exists today, so it can start before any other lane work. Read next [Editor Step 2: Move the editor onto a production engine](editor-02-editor-engine-foundation.md). Every later milestone in this lane cites the budgets defined here by number (P1-P7) and is accepted against them; [Editor Step 10: Certify writing quality at scale](editor-10-writing-quality-gate.md) re-runs this milestone's matrix against the full feature set.

## Goal

Turn 'Obsidian-grade for writing and linking' from a slogan into a numeric, checkable list, and record where the current editor stands against it.

## User stories and synthetic example

As a writer, I want a long document to keep up with my typing and an input method to behave, so that I never wait on the tool. As a contributor, I want a number and a command, so that a change cannot quietly make writing slower. Synthetic example: a generated 20,000-word document with a Japanese paragraph, a table and a fenced code block is typed into for 60 seconds by a scripted driver, and the report says whether keystroke-to-paint p95 stayed within 50 ms.

## Value proposition and investment case

This lane replaces the editor and adds an index, two changes that can silently make writing worse. Measuring first lets Editor 02 choose an engine on evidence and lets later milestones prove they did not regress it. The risk is benchmark theatre: a green number on a synthetic corpus is not a statement about every writer's machine, so reports state their limits.

## Scope

In: the benchmark harness, a seeded synthetic corpus generator, budgets P1-P7, an input-method (IME) matrix, an accessibility matrix, the 'Obsidian-grade for writing' checklist, a recorded baseline of the current textarea editor, a CI check and the honest-claims rule. Out: changing the editor ([Editor Step 2](editor-02-editor-engine-foundation.md)), building the index ([Editor Step 3](editor-03-derived-document-index.md)), telemetry or field measurement of real users, benchmarking Obsidian or any competitor as a gate, and any AI behavior. Plugin API, sync, mobile apps, graph view, canvas, embeds, block references and publishing are explicitly not part of the bar.

## Content and interaction contract

The budgets, on the reference machine (2020-class laptop, 8 GB RAM, current stable Chrome) over a synthetic corpus of 5,000 notes, mean 1,200 words, plus one 20,000-word document and one 500-link hub note: P1 keystroke-to-paint p95 <= 50 ms and p99 <= 100 ms in the 20,000-word document; P2 open a 5,000-word note p95 <= 300 ms to editable; P3 Documents list usable <= 3 s and background index complete <= 15 s with typing unaffected; P4 incremental reindex after one save <= 200 ms; P5 command palette keystroke-to-results p95 <= 100 ms; P6 backlinks panel for 200 backlinks <= 150 ms after index ready; P7 lazy-loaded editor chunk <= 300 KB gzip with the initial route unchanged. Reports use the headings 'Corpus and revision', 'Budgets', 'Input methods', 'Accessibility', 'Checklist status', 'Known limitations' and 'Reproduce this run'. A budget never measured prints 'Not measured', never a pass. The checklist lists each capability as 'Not built', 'Built, not verified' or 'Verified', with its owning milestone: Live Preview ([Editor Step 6](editor-06-live-preview.md)), wikilinks ([Editor Step 4](editor-04-wikilinks.md)), backlinks ([Editor Step 5](editor-05-backlinks-and-mentions.md)), outline ([Editor Step 7](editor-07-outline-and-headings.md)), command palette and keyboard ([Editor Step 8](editor-08-command-palette-and-shortcuts.md)), templates and daily notes ([Editor Step 9](editor-09-templates-and-daily-notes.md)).

## Acceptance criteria

1. A single documented command (for example `npm run bench:editor`) runs the harness headlessly in Chrome and writes a machine-readable result plus a readable report; it exits nonzero naming the failed budget IDs.
2. The corpus generator is seeded and deterministic: the same seed yields byte-identical output and a recorded checksum. It writes only synthetic text, never reads a user's folder, and produces the 5,000-note corpus, the 20,000-word document and the 500-link hub note, with a configurable note count, link density, heading depth and frontmatter variety.
3. The generator includes the hostile shapes the lane will meet: CRLF and BOM files, YAML comments, very long lines, deeply nested lists, a 1,000-row table, duplicate filenames in different folders, near-duplicate titles, and Japanese, Chinese, Korean, Arabic and emoji-heavy text. These are labeled so a failure names the shape.
4. P1 is measured by a scripted driver that types at a fixed rate into the 20,000-word document at start, middle and end, in every editing mode that exists at the time, reporting p50, p95 and p99 over at least 30 runs of at least 500 keystrokes each, with the run count and variance shown.
5. P2 through P7 each have a named scenario, a start and end marker, a minimum of 30 runs, and a pass or fail against the numeric value above. A budget whose subject does not exist yet prints 'Not measured' and is excluded from the gate rather than counted as passing.
6. The recorded baseline report for today's textarea editor pins the app commit, corpus checksum, Chrome version, hardware description, and per-metric p50/p95/p99. It is committed as a versioned artifact and never overwritten; later reports compare against it and state the comparator.
7. The IME matrix names these scenarios and requires each to pass without lost, duplicated or reordered characters: 'Japanese kana-to-kanji conversion mid-line', 'Chinese pinyin candidate selection', 'Korean Hangul composition across a line wrap', 'Composition interrupted by Escape', 'Composition interrupted by clicking elsewhere', 'Composition during an autosave', and 'Composition with a pending Ctrl/Cmd+S'. No editor shortcut or autosave may commit, reformat or move the caret during composition.
8. The accessibility matrix covers WCAG 2.1 AA on the editor surface: accessible names, visible focus, keyboard-only operation of every control, screen-reader announcements of save state and later link counts through a live region, 4.5:1 text contrast in light and dark themes, reflow without horizontal scroll at 320 px, and prefers-reduced-motion. Automated checks run in Storybook; items that need a screen reader are recorded as manual with the tester, tool and date.
9. CI enforces budgets in two tiers. Every pull request runs a reduced smoke corpus and fails on a regression of more than 20 percent against the recorded baseline, because shared runners are noisy and cannot prove absolute numbers. Absolute P1-P7 results come only from a run on the reference machine, required before a milestone in this lane is marked delivered.
10. P7 is checked deterministically in CI from the built chunk's gzip size, and a change that touches the initial route's bundle fails if that bundle grows.
11. Failure states are reported, not hidden: a missing corpus, an unavailable browser, a run with fewer than 30 samples, or a timeout yields 'Not measured' with a reason and a nonzero exit, never a green result.
12. The honest-claims rule is written into the report template: 'Obsidian-grade for writing' may appear in public material only after [Editor Step 10](editor-10-writing-quality-gate.md) passes, and then only with the corpus, machine and budgets attached. Until then, wording is limited to measured statements such as 'p95 keystroke latency of N ms on the reference machine'.

## Proposed technical seams

Add a Playwright-driven harness under the existing e2e tooling that loads the app against a generated in-memory or temporary workspace, drives input through real keyboard events, and times keystroke-to-paint with the browser's event timing and frame callbacks. Keep the generator a pure, seeded function with Vitest unit tests, and results versioned JSON so later milestones add scenarios without redefining old ones. Input-method scenarios use Chrome DevTools Protocol composition events for repeatability and are supplemented by documented manual passes on real input methods, because synthetic composition does not prove native behavior.

## Validation and success

Test the metric math on tiny hand-checked sample sets, generator determinism, and a deliberately slow editor stub that must fail P1 while a fast stub must pass. Proposed success target: another contributor reproduces the baseline report from the documented command without access to anyone's notes. Record limits plainly: one machine class, one browser family, synthetic text; the baseline describes a plain textarea and says nothing about Obsidian or any other tool.

## Delivery boundary

Deliver a measuring instrument, a baseline and a rule about claims, not a faster or better editor. [Editor Step 2](editor-02-editor-engine-foundation.md) uses these measurements to choose an engine, [Editor Step 3](editor-03-derived-document-index.md) is accepted against P3 and P4, and [Editor Step 10](editor-10-writing-quality-gate.md) is the only place the full bar can be certified. Budgets here are proposals; they may be revised only with measured evidence and must remain numeric and CI-checkable.

---

Next: [Editor and linking milestone 02 — Move the editor onto a production engine](editor-02-editor-engine-foundation.md) · [All milestones](README.md#editor-and-linking)
