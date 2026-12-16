# [Editor · Run 10/10] Certify writing quality at scale

**Editor and linking lane · Run · Milestone 10 of 10 · Proposed**

![Writing quality gate report with a Gate Not met exit 1 status, summary metrics, corpus details, budgets P1 to P7 with P1 failing in combination, IME matrix, browser results, checklist counts, rollback rehearsal, omitted permitted claims and a reproduce command.](images/editor-10.png)

*Static UI proposal, synthetic content. Check that every row is Met, Not met or Not evaluated and that unmet evidence omits its claim.*

Prerequisites: [Editor Step 1](editor-01-quality-bar-and-benchmarks.md), [Editor Step 2](editor-02-editor-engine-foundation.md), [Editor Step 3](editor-03-derived-document-index.md), [Editor Step 4](editor-04-wikilinks.md), [Editor Step 5](editor-05-backlinks-and-mentions.md), [Editor Step 6](editor-06-live-preview.md), [Editor Step 7](editor-07-outline-and-headings.md), [Editor Step 8](editor-08-command-palette-and-shortcuts.md), [Editor Step 9](editor-09-templates-and-daily-notes.md)

## Roadmap position

Proposed, Run, Editor step 10 of 10. Requires every earlier Editor milestone and their transitive prerequisites, including [Notes Step 5](notes-05-write-in-one-editor.md). This is the final evidence gate for the lane, not a license to postpone earlier safety or performance work. Reading order ends here. Nothing described is implemented.

## Goal

Decide, from reproducible evidence on the complete feature set at 5,000 notes, whether Glassbox may say its editor meets the 'Obsidian-grade for writing' checklist from [Editor Step 1](editor-01-quality-bar-and-benchmarks.md), and say exactly that and no more.

## User stories and synthetic example

As the owner, I want a release decision a skeptical contributor can reproduce. As a writer, I want public claims to be true of the build I run. Synthetic example: all features pass individually, but with Live Preview, backlinks, and the palette enabled together, p95 keystroke-to-paint in the 20,000-word document is 61 ms (budget 50 ms). The gate reports 'Not met', blocks the claim, and names the combination.

## Value proposition and investment case

Features pass in isolation and fail together; this milestone tests the combination and turns a slogan into a checklist with a status per item. Public statements then trace to a dated report; the risk is overfitting to a synthetic corpus, so the report states its limits.

## Scope

In: a re-run of the Editor 01 matrix on the full feature set; budgets P1 to P7; accessibility audit; IME matrix; Chrome and Edge verification; Notes 05 regression; byte-fidelity round trips; defect exit thresholds; a checklist over [Editor Step 2](editor-02-editor-engine-foundation.md) through [Editor Step 9](editor-09-templates-and-daily-notes.md); a rollback plan; and the honest-claims rule. Out: new features, new budgets (Editor 01 owns changes, with evidence), AI evaluation ([AI Step 2](ai-02-retrieval-evaluation.md)), portability drills ([Notes Step 10](notes-10-verify-portability-and-recovery.md)), other browsers, and mobile.

## Content and interaction contract

The gate produces a contributor-local report with headings 'Corpus and revision', 'Budgets P1 to P7', 'Accessibility audit', 'IME matrix', 'Browser verification', 'Notes 05 regression', 'Byte fidelity', 'Defects and exceptions', 'Checklist results', 'Rollback rehearsal', 'Permitted claims', and 'Reproduce this run'. Every row is 'Met', 'Not met', or 'Not evaluated'; a skipped slice or empty denominator is 'Not evaluated' and cannot pass. A failing run prints affected ids and exits nonzero without dumping note content. Defect severities: S1 is data loss, a write to the wrong file or workspace, a false 'Saved', byte-fidelity violation, lost or duplicated IME text, or cross-workspace leakage; S2 is a primary flow unusable, a WCAG 2.1 A or AA failure in a primary flow, or a budget miss; S3 is a degraded secondary flow with a workaround; S4 is cosmetic.

Permitted claims, each valid only for the named build and only with a link to the passing report: 'Glassbox's editor edits ordinary Markdown files in a folder you choose, with Live Preview, wikilinks, backlinks, an outline, a command palette, templates and daily notes, in Chrome and Edge on desktop.'; 'Measured on [machine], in Chrome [version], typing in a 20,000-word document painted within [measured] ms at the 95th percentile.' using the measured number; 'Audited against WCAG 2.1 AA on [date]; known exceptions are listed in the report.'; and 'Built to the Glassbox "Obsidian-grade for writing" checklist: [link to checklist and results].' Forbidden regardless of results: claims of plugin or extension parity, sync, mobile apps, graph view, canvas, embeds or transclusion, block references, publishing, 'better than Obsidian', 'replaces Obsidian', 'Obsidian-compatible', 'Obsidian-grade' without the checklist link, 'no data loss', 'crash-safe', 'works in any browser', unqualified 'fast' or 'accessible', and any AI quality statement not backed by [AI Step 2](ai-02-retrieval-evaluation.md).

## Acceptance criteria

1. The report pins app commit, corpus checksum, runner settings, hardware, OS, and exact Chrome and Edge versions. The corpus is the Editor 01 synthetic set: 5,000 notes of mean 1,200 words, one 20,000-word document, and one 500-link hub note, with all features enabled.
2. Every budget is met in Chrome on the reference machine, over at least three consecutive full runs of at least 30 samples each: P1 p95 at most 50 ms and p99 at most 100 ms, including while indexing; P2 p95 at most 300 ms; P3 list usable within 3 s and index complete within 15 s with visible progress; P4 at most 200 ms; P5 p95 at most 100 ms; P6 at most 150 ms; P7 editor chunk at most 300 KB gzip with the initial route unchanged. A single miss, or an averaged pass hiding a failing run, is 'Not met'.
3. Edge stable meets P1 through P6 on the same corpus (P7 is a build artifact and is measured once), and every feature checklist item is verified manually in both browsers. Results are reported per browser; a pass in one never stands for the other.
4. The accessibility audit runs automated checks plus manual keyboard-only and screen-reader passes (VoiceOver and NVDA with Chrome; NVDA with Edge) over every primary flow of Editors 02 to 09, in light and dark themes, at 320 px, with prefers-reduced-motion. Required: zero open serious or critical automated violations and zero open S1 or S2 findings.
5. The IME matrix covers Japanese, Chinese, and Korean composition in source and Live Preview, at line starts, within wikilinks, in `[[` autocomplete, the palette, the template title field, and across undo. Required: zero lost, duplicated, or reordered characters and no command or autocomplete fired mid-composition.
6. Every one of Notes 05's twelve acceptance criteria is re-run against the full build with its original assertions. Fault injection (permission loss, quota exhaustion, delayed saves, external mutation before save) must produce zero false 'Saved' states and no unrecoverable typed text.
7. Byte-fidelity round trips cover CRLF, mixed newlines, BOM, YAML comments, unknown frontmatter, tabs, trailing whitespace, no final newline, wikilinks, tables, and Unicode. A no-op open and save writes nothing; edit plus exact undo restores identical bytes; mode switches change no bytes; templates and daily creation write only expected bytes. Threshold: 100% of fixtures.
8. With the derived index deleted, corrupted, or stale, every document opens, edits, and saves, and rebuilds within P3; no result is borrowed from another workspace.
9. Exit thresholds: zero open S1; zero open S2 (a waiver does not satisfy this); at most five open S3, each with an owner, workaround, and dated fix target; S4 tracked without limit.
10. The checklist has one row per acceptance criterion of Editors 02 to 09, each linked to its test or manual-procedure id with a status. Release requires 100% 'Met'; any 'Not evaluated' row blocks.
11. Deliberately bad builds must fail for the correct reason: one regressing P1, one rewriting CRLF as LF, one dropping a composed character, one with a keyboard trap in the palette, and one overwriting on a daily-note collision.
12. The rollback rehearsal disables each feature flag (Live Preview, wikilinks and index, backlinks, outline, palette, templates and daily notes) separately and together, then verifies files stay byte-identical, notes open and save, and no dead controls appear. The emergency path to the Notes 05 source editor is exercised if Editor 02 retained one.
13. 'Permitted claims' is generated from results: a claim whose evidence is not 'Met' is omitted, and the forbidden list is checked against README, site, and release-note text before publication.

## Proposed technical seams

Extend the Editor 01 harness with one entry point composing its benchmark, a11y, IME, and fidelity suites into machine-readable results and a human report. Feature flags are local settings read at one registration point, with the index and command registry tolerating any combination. The claims check is a script over published text.

## Validation and success

Proposed success: a contributor reproduces the machine-checkable portions without archive access, and a maintainer completes the manual matrices from the written procedure. Limits: synthetic English-heavy corpus, one reference machine class, desktop Chrome and Edge only, no claim beyond 5,000 notes.

## Delivery boundary

Ship a decision instrument and an honest claims list, not a statement that any budget is currently met. The lane completes only when every criterion passes. Retrieval eligibility, provenance, and annotations are unchanged.

---

Previous: [Editor and linking milestone 09 — Start from templates and daily notes](editor-09-templates-and-daily-notes.md) · [All milestones](README.md#editor-and-linking)
