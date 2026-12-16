# [Creative · Run 10/10] Certify that the practice works

**Creative practice lane · Run · Milestone 10 of 10 · Proposed**

![Practice gate report with a synthetic notice, C3 shown as Not met so the gate exits 1, rows marked Met, Not met or Not evaluated, design-stance audit, trial log, and generated Permitted claims with the seeds claim omitted.](images/creative-10.png)

*Static UI proposal, synthetic content. Inspect how a single failed budget withholds only its own claim and the gate never reports an unevaluated slice as passed.*

Prerequisites: [Creative Step 1](creative-01-book-map.md), [Creative Step 2](creative-02-breadcrumb-and-resume.md), [Creative Step 3](creative-03-start-screen.md), [Creative Step 4](creative-04-seeds-from-your-archive.md), [Creative Step 5](creative-05-warm-up-mode.md), [Creative Step 6](creative-06-sitting-goals.md), [Creative Step 7](creative-07-draft-snapshots.md), [Creative Step 8](creative-08-stall-check-in.md), [Creative Step 9](creative-09-finish-and-export.md)

## Roadmap position

Proposed, Run, Creative step 10 of 10. Requires every earlier Creative milestone and their transitive prerequisites, including [Notes Step 5](notes-05-write-in-one-editor.md). It draws on the [Notes Step 10](notes-10-verify-portability-and-recovery.md) inventory and drills without requiring them; where Notes Step 10 is not delivered, the inventory is the list in this report. [Editor Step 10](editor-10-writing-quality-gate.md) is the model.

## Goal

Decide, from reproducible evidence and one honest personal trial, whether Glassbox may say it offers tools for starting and continuing long writing.

## User stories and synthetic example

As the owner, I want a release decision a contributor can reproduce. As a writer, I want public statements to be true of my build. Synthetic example: with a 100-chapter book open and 5,000 notes indexed, 'Get a seed' takes 640 ms at p95 (C3 allows 500 ms). The gate reports 'Not met' and omits the seeds claim.

## Value proposition and investment case

Small tools pass alone and fail together, and a practice layer invites claims nobody can test. This milestone tests the combination, checks that everything the lane stores travels with the folder, and records a month of use.

## Scope

In: C1 to C5 and the Editor budgets P1 to P7 on the full feature set; accessibility audit; IME matrix; Chrome and Edge verification; Notes 05 regression; inventory and recovery drills; a design-stance audit; a four-week personal-use protocol; a checklist over Creative Steps 1 to 9; a rollback plan; the honest-claims rule. Out: new features and budgets; retrieval evaluation ([AI Step 2](ai-02-retrieval-evaluation.md)); other browsers and mobile; telemetry; any measure of whether a writer finishes.

## Content and interaction contract

The gate produces a contributor-local report with a section per criterion below, plus 'Permitted claims' and 'Reproduce this run'. Every row is 'Met', 'Not met' or 'Not evaluated'; a skipped slice or empty denominator is 'Not evaluated' and cannot pass. A failing run prints affected ids and exits nonzero without dumping note content. Severities follow Editor Step 10, with S1 extended to a chapter file changed by a status, breadcrumb, goal, export or completion action, a snapshot visible to retrieval, or a restore bypassing the normal save path.

The trial log is a Markdown document the owner writes by hand. Each day has 'Sittings', 'Started from', 'Moved to Drafted' and 'Friction', or 'No sitting'. Glassbox writes and counts nothing in it. A closing section lists each tool as 'Used', 'Tried and set aside' or 'Not used'.

Permitted claims, each tied to the named build and its passing report: 'Glassbox offers a book map, breadcrumbs, a start screen, seeds from your own writing, warm-ups, sitting goals, draft snapshots, a quiet-return card and book export, in Chrome and Edge on desktop.' (only tools whose rows are 'Met'); 'Everything these tools store is kept as ordinary files in the folder you choose.'; 'One writer used these tools for four weeks and kept a log.' Forbidden: that the app helps anyone finish, start, write more or build a habit; 'boost productivity'; 'proven'; 'no data loss'; any effect inferred from the log.

## Acceptance criteria

1. The report pins app commit, corpus checksum, runner settings, hardware, OS and browser versions. The corpus is the Editor 01 synthetic set plus a 100-chapter book, a book with placeholder and missing chapters, a verse chapter, a Warm-ups folder, and snapshots of a 20,000-word document.
2. In Chrome on the reference machine, over three consecutive runs of at least 30 samples each (10 for C5): C1 within 1 s with zero network requests, C2 within 150 ms, C3 p95 within 500 ms, C4 create within 200 ms and comparison within 1 s, C5 within 5 s. One missed run is 'Not met'.
3. While a seed is chosen, a snapshot is made, a comparison runs and a 100-chapter export runs, P1 to P7 hold at their Editor Step 1 values. With the index not ready, 'Seeds are unavailable while the index is building' appears and typing is not delayed.
4. Edge stable meets C1 to C5 and P1 to P6 on the same corpus, the Creative Step 1 word count vectors return identical values in Chrome and Edge, and every checklist item is verified manually in both.
5. The accessibility audit covers every primary flow of Creative Steps 1 to 9 by keyboard alone and with VoiceOver and NVDA, in both themes, at 320 px, and with prefers-reduced-motion. Timers and goals are pausable and never flash. Required: zero serious or critical automated violations and zero open S1 or S2 findings.
6. The IME matrix covers Japanese, Chinese and Korean composition in the breadcrumb field at its 280-character limit, snapshot names, titles, goal inputs and warm-up text, with zero lost characters and no shortcut fired mid-composition.
7. All twelve Notes 05 acceptance criteria are re-run with their original assertions and zero false 'Saved' states under fault injection; criterion 2 is asserted for every document except a warm-up in 'Warm-ups', for which the assertions are Creative 05 criteria 2 and 3. A scripted session using every Creative tool leaves each chapter file not intentionally edited byte-identical.
8. Every file kind the lane writes is listed in the Notes Step 10 inventory, or the list in this report, by name ('Creative settings file', 'Seed history file', 'Snapshots folder' under 'Optional private history', with 'Include snapshots' off by default in app-assisted export), with location, format, schema version and degrade behaviour. A scripted full-lane session is diffed against it; one unlisted file or browser-only copy of writer-authored data fails the row.
9. Recovery drills run per file kind: delete, truncate, corrupt, hand-edit, and an unknown future schema version. Each leaves every document openable and savable and reports the file as 'Needs review'. With the status section lost, chapters show without statuses in their order; with the whole record lost the book disappears, as it does today. A bad snapshot is flagged and a folder copied to a fresh browser carries all of it.
10. The design-stance audit passes: no interface string contains an exclamation mark, streak or shame wording, or comparison with others; no Notification permission is requested; no background job runs while the app is closed; Creative flows make zero network requests; no file holds a streak, a missed-day counter, or a log of sittings or words written. The only dated records are the seed repeat window and the snooze and last-shown dates, each visible, deletable and listed in the inventory.
11. The trial covers 28 consecutive days in the owner's own workspace, each with an entry or 'No sitting', and ends with the closing section. No threshold applies.
12. Exit thresholds: zero open S1; zero open S2 (a waiver does not satisfy this); at most five open S3, each with owner, workaround and dated fix target. The checklist has one row per acceptance criterion of Creative Steps 1 to 9; release requires every row 'Met'.
13. The rollback rehearsal disables each Creative feature flag separately and together: chapter files stay byte-identical, books open as ordered sequences, no dead controls appear, no data file is deleted, and re-enabling restores everything.
14. 'Permitted claims' is generated from results: a claim without 'Met' evidence is omitted, and the forbidden list is checked against README, site and release-note text.

## Proposed technical seams

Extend the Editor 01 harness with one entry point composing its suites with Creative fixtures. The inventory check diffs files a scripted session creates against the inventory. Feature flags are local settings read at one registration point.

## Validation and success

Run deliberately bad builds, each of which must fail for the correct reason: status written into note frontmatter, snapshots exposed to retrieval, an export that edits a source, a streak count, a notification request. Proposed success: a contributor reproduces the machine-checkable rows without archive access. Limits: synthetic corpus, one machine class, desktop Chrome and Edge, one writer.

## Delivery boundary

Ship a decision instrument, a trial protocol and an honest claims list, not a statement that any budget is met.

---

Previous: [Creative practice milestone 09 — Finish a book and take it with you](creative-09-finish-and-export.md) · [All milestones](README.md#creative-practice)
