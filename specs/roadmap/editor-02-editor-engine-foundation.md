# [Editor · Crawl 02/10] Move the editor onto a production engine

**Editor and linking lane · Crawl · Milestone 02 of 10 · Proposed**

![Write mode of Walking log, 2026 on the new engine, showing a large-document notice, Find in document with 3 of 12 matches, highlighted matches and save states, beside a decision record comparing three candidates and an editor load failure card.](images/editor-02.png)

*Static UI proposal, synthetic content. Check that the engine swap changes no visible Notes 05 behaviour and that the load failure offers Try again and Open as plain text.*

Prerequisites: [Editor Step 1](editor-01-quality-bar-and-benchmarks.md), [Notes Step 5](notes-05-write-in-one-editor.md)

## Roadmap position

Proposed, Crawl, Editor step 2 of 10. Requires [Editor Step 1: Set a measurable writing-quality bar](editor-01-quality-bar-and-benchmarks.md) for the harness and baseline, and [Notes Step 5: Create a dependable Markdown editing experience](notes-05-write-in-one-editor.md) for the save, draft and conflict behavior this milestone must not change. Read next [Editor Step 3: Build a rebuildable index of links and headings](editor-03-derived-document-index.md). Live Preview, wikilinks, outline and the command palette all sit on this engine.

## Goal

Replace the plain textarea with an editor engine chosen by measured evidence, with identical source bytes in and out and no change to any Notes 05 guarantee.

## User stories and synthetic example

As a writer, I want long documents, selection, undo and clipboard to behave predictably. As a maintainer, I want one engine decision with evidence behind it. Synthetic example: a CRLF file with a BOM and custom YAML is opened, one word in the body is changed, and the saved bytes differ from the original only at that word; undo, redo, a paste from a web page and a find for 'footbridge' all behave the same before and after the swap.

## Value proposition and investment case

Today the body is a `<textarea>` in `src/components/NoteEditor.tsx` with a CSS trick for the drop cap, and a separate title textarea. That cannot host rendered syntax, autocomplete popups or fold markers without fragile overlays. An engine is the largest and riskiest dependency in this lane, so the investment is an evidence-led decision and a migration that is invisible to the user. The tradeoff is bundle weight and a new dependency surface against capabilities Editors 04, 06 and 07 require. Keeping the textarea is a legitimate outcome if the evidence says so.

## Scope

In: an Architecture Decision Record, the chosen engine behind a thin editor interface, source-first Markdown editing, selection, undo and redo, clipboard fidelity, find-in-document, large-document handling, the lazy-loaded bundle budget, and migration safety. The existing drop cap, Read/Write/Preview controls and toolbar actions keep working. Out: Live Preview ([Editor Step 6](editor-06-live-preview.md)), wikilink syntax and autocomplete ([Editor Step 4](editor-04-wikilinks.md)), the outline ([Editor Step 7](editor-07-outline-and-headings.md)), the command palette and remapping ([Editor Step 8](editor-08-command-palette-and-shortcuts.md)), vim mode (a non-goal), plugin APIs and any change to what is saved.

## Content and interaction contract

The ADR compares exactly three candidates: CodeMirror 6, ProseMirror and 'keep the textarea'. For each it records measured P1, P2 and P7 from the [Editor Step 1](editor-01-quality-bar-and-benchmarks.md) harness, the IME matrix result per scenario, the accessibility matrix result, estimated cost to implement Editors 04, 06 and 07, licence, maintenance posture and the known failure modes. The decision is stated with the evidence that would reverse it. Save states remain 'Unsaved changes', 'Saving…', 'Saved', 'Draft kept in this browser' and 'Save failed' with the Notes 05 meanings; the conflict message remains 'File changed outside Glassbox'. In-document find uses the label 'Find in document' and a count such as '3 of 12'; with no match it says 'No matches'. Very large documents show 'Large document: some features are reduced' when thresholds recorded in the ADR are crossed, never silently.

## Acceptance criteria

1. An ADR is committed before the swap, comparing the three candidates with measured P1, P2 and P7, the full IME matrix and accessibility matrix, and naming the chosen option and the reversal conditions. A candidate that fails a budget is rejected or carries a recorded waiver approved by the owner.
2. If the chosen engine misses P1, P2 or P7 on the reference machine, the fallback is explicit: ship it only behind a setting that defaults to the textarea until the miss is fixed, or keep the textarea and defer Editors 04, 06 and 07 behind a revised ADR. The release does not claim the budget as met.
3. Every Notes 05 guarantee is unchanged and re-run as regression tests: save lifecycle strings, revision-aware save capturing workspace, document, path, base revision and buffer revision, precommit conflict blocking, scoped draft recovery, quota acknowledgement, and no false 'Saved'.
4. Round-trip safety: opening and saving without a change writes nothing; a deliberate body edit changes only the edited span. A fixture set (CRLF, LF, mixed endings, BOM, no trailing newline, YAML comments, unknown fields, tabs, trailing spaces, non-BMP characters) is byte-identical after open, no-op, and open, edit, undo to original.
5. Selection behaves as in the textarea baseline: click, drag, shift-arrow, double and triple click, select-all, and selection preserved across Read/Write/Preview switches and window resize. Selection offsets map to source offsets without drift on lines with emoji and combining marks.
6. Undo and redo form one coherent history across typing, formatting actions, paste, and mode switches; undo never reverts a committed save, and a restored draft starts a new history rather than inheriting a stale one.
7. Clipboard: plain-text copy and cut yield exact source text; pasting HTML from a web page inserts plain text and never executes markup; pasting files or images is ignored with 'Pasting files is not supported yet' until Notes 08 asset handling; pasted text keeps its newline convention normalised only in the buffer, not in unrelated lines on save.
8. 'Find in document' opens with Ctrl/Cmd+F while the editor is focused, supports next and previous by Enter and Shift+Enter, highlights matches, announces the count through a live region, closes with Escape returning focus to the editor, and handles the 20,000-word document within P1.
9. Large-document handling: P1 holds in the 20,000-word document and the 500-link hub note; above the ADR-recorded threshold, expensive decorations degrade and the 'Large document' notice appears, and typing, saving and selection continue to work. A file over the 5 MiB guardrail from [Notes Step 4](notes-04-open-ordinary-markdown.md) remains untouched.
10. Input methods: all seven IME matrix scenarios pass; no shortcut, autosave, find or formatting action fires during composition, and the caret stays put when a draft write occurs mid-composition.
11. Accessibility: the editor exposes a named multiline text region, visible focus, tab-key behavior that does not trap keyboard users (a documented Escape-then-Tab path, or tab inserts only when a setting is enabled), screen-reader reading of the current line, 4.5:1 contrast in light and dark, no horizontal scroll at 320 px, and reduced-motion respected.
12. P7: the engine loads as a lazy chunk of <= 300 KB gzip; the initial route bundle does not grow; if the chunk fails to load, the app shows 'The editor could not load' with 'Try again' and 'Open as plain text', and no buffer is lost.

## Proposed technical seams

Introduce a narrow editor interface (get and set text, selection, apply edit, subscribe to changes, focus, destroy) so the engine is replaceable and the save, draft and conflict controllers stay engine-agnostic and untouched. Treat the engine's document as a view of the buffer; the source envelope from [Notes Step 4](notes-04-open-ordinary-markdown.md) remains the authority for bytes, newlines and frontmatter. Keep the title field and drop cap behavior as presentation, and lazy-load the engine through the existing route-level splitting. Existing toolbar actions call the interface, not engine internals.

## Validation and success

Run the Notes 05 regression suite, the byte-identity fixtures, the Editor 01 harness against the chosen engine and against the textarea baseline, the IME matrix, and the Storybook accessibility checks. Proposed success: no Notes 05 test changes meaning, P1, P2 and P7 are met or the fallback is taken honestly, and the ADR holds the numbers. Limits to state: composition behavior is checked with scripted and manual passes on a few input methods, not every locale.

## Delivery boundary

Deliver a safer foundation and an evidence-backed decision, not new writing features. This milestone does not change what is saved, index anything ([Editor Step 3](editor-03-derived-document-index.md) owns that), or alter AI retrieval, which still reads committed revisions only.

---

Previous: [Editor and linking milestone 01 — Set a measurable writing-quality bar](editor-01-quality-bar-and-benchmarks.md) · Next: [Editor and linking milestone 03 — Build a rebuildable index of links and headings](editor-03-derived-document-index.md) · [All milestones](README.md#editor-and-linking)
