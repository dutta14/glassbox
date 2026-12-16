# [Editor · Walk 06/10] Write in Live Preview

**Editor and linking lane · Walk · Milestone 06 of 10 · Proposed**

![Editor in Live mode with a Source, Live, Read switch, a focused table showing its Markdown source, task checkboxes, a code block, blocked and missing image placeholders, plus an editor menu and large-document and unclosed-fence states.](images/editor-06.png)

*Static UI proposal, synthetic content. Check that the caret's block shows source while other blocks render, and that blocked images show text states.*

Prerequisites: [Editor Step 2](editor-02-editor-engine-foundation.md) (and optionally [Editor Step 4](editor-04-wikilinks.md) for link rendering)

## Roadmap position

Proposed, Walk, Editor step 6 of 10. Requires [Editor Step 2: Move the editor onto a production engine](editor-02-editor-engine-foundation.md). [Editor Step 4](editor-04-wikilinks.md) is optional; without it, `[[...]]` stays literal source. This is the lane's headline feature, which [Notes Step 5](notes-05-write-in-one-editor.md) excluded as 'full rich-text parity'. Nothing here is implemented. From this milestone on, Notes 05 'Write' is named 'Source' and Notes 05 'Preview' is absorbed into 'Read'.

## Goal

Let a writer see headings, emphasis, lists, tables and tasks as formatted text while typing, with the exact Markdown always one caret movement away and never altered by the view.

## User stories and synthetic example

As a writer, I want formatting to look like formatting while the file stays plain Markdown. As a poet, I want my line breaks kept. Synthetic example: `drafts/river.md` holds an H2, a bold phrase, a three-row table, a fenced block, and `- [ ] check the gauge`. Moving the caret into the table shows its pipes; moving out renders a grid; ticking the task changes one character after save.

## Value proposition and investment case

Source-only editing asks writers to parse Markdown by eye; WYSIWYG converters rewrite files and break portability. Live Preview keeps the buffer as the only truth and changes only how it is painted. The cost is decoration logic, caret and IME care, and a P1 budget in a 20,000-word document. If measurements show Live cannot meet P1, this milestone ships 'Source' and 'Read' only and says so.

## Scope

Three modes: 'Source' (Notes 05 'Write'), 'Live', and 'Read' (the rendered buffer, read-only; absorbs Notes 05 'Preview'). Live renders the Notes 04 baseline: ATX and setext headings, emphasis, strong, strikethrough, inline code, fenced and indented code (no syntax highlighting), blockquotes, lists, GFM task items, links, autolinks, tables, thematic breaks, backslash escapes, hard breaks, workspace-relative images, and wikilinks when Editor 04 exists. Not included: frontmatter rendering, raw HTML, math, footnotes, callouts, diagrams, embeds, table-cell widgets, and link semantics (Editor 04). Shortcut remapping belongs to [Editor Step 8](editor-08-command-palette-and-shortcuts.md).

## Content and interaction contract

A segmented control labelled 'Editing mode' offers 'Source', 'Live', 'Read'; Ctrl/Cmd+E cycles them (the control still works if the browser claims the chord). Mode is stored per workspace in browser-local view state, default 'Source'; a 'Remember for this document' menu item stores an override locally under workspace plus document identity, never in the folder. Switching modes never writes, never marks the buffer dirty, and preserves the buffer, selection and scroll anchor.

Reveal rule. Inline tokens (emphasis, strong, strikethrough, code, links, images, escapes) show their delimiters when the caret is inside or touching the token, or the selection anchor or head is inside it. Line-level constructs (headings, quote markers, list and task markers, thematic breaks) show raw source for the whole line while the caret is on it. Multi-line constructs reveal whole: a fenced block shows every line including both fences, and a table shows every row, while the caret or a selection end is inside. Interior parts of a large selection stay rendered. Reveal is instant. An unclosed fence renders as code to end of document per CommonMark, keeps its opening fence visible, and shows 'Unclosed code fence'. Malformed or unsupported syntax stays literal source.

The existing reading character carries over: serif type, drop cap tiers and drawn '---' plus '[2]' section breaks apply in 'Live' and 'Read', never 'Source'. Documents with verse presentation per [Notes Step 6](notes-06-use-verse-as-a-tag.md) keep every line break in both rendered modes; others follow CommonMark soft breaks under the same renderer rules, so the two modes cannot disagree.

Tasks: clicking, or pressing Space on, a task checkbox in 'Live' replaces only the character between the brackets; `[X]` becomes space, then lowercase `x`. Checkboxes in 'Read' stay read-only per Notes 04. Copy always yields the selected source Markdown as plain text, never HTML. Plain paste inserts verbatim. Rich HTML converts to Markdown only through 'Paste as Markdown' in the editor menu, which sanitizes it and never fetches images. Composition: during an IME composition, reveal and rendering changes at the composition boundary wait until `compositionend`, and no input rule rewrites typed characters. If a document exceeds the degrade threshold, Live is replaced by 'Source' with 'This document is large, so Live is off. Source mode is on for this document.' and a 'Try Live anyway' action. The threshold is 250,000 characters, or 1,500 table rows in total, or any line over 10,000 characters. The stored mode preference does not change.

## Acceptance criteria

1. Every Notes 04 baseline construct listed in Scope renders in 'Live' and 'Read' from the same renderer rules; constructs outside Scope, and frontmatter, remain literal in all modes.
2. Reveal follows the contract for inline tokens, single lines, fenced blocks, tables and nested lists, including a caret at either edge of a token and selections whose ends fall in different constructs.
3. Switching among modes leaves buffer bytes, dirty and save state, selection and scroll anchor unchanged; a CRLF/BOM fixture round-trips with zero writes and every Notes 05 guarantee intact.
4. The mode control is a named group reachable by Tab and operable with arrow keys, and politely announces the chosen mode. Mode persists per workspace across reload, 'Remember for this document' overrides it, and no mode state appears in the folder.
5. Ticking a task changes exactly one byte (or one `X` to space) per toggle, is one undo step, marks the buffer dirty, is disabled in 'Read' and while the document is conflicted or read-only, and is keyboard operable with a named checkbox.
6. A verse document in 'Live' and 'Read' preserves every line break and blank stanza; a non-verse document gains none. Drop cap and section breaks match the existing reading view and never alter source.
7. Undo and redo operate on one history across modes; switching modes creates no history entry, and undo restores the prior selection.
8. IME composition (Japanese, Chinese, Korean) across the boundary of a revealed and rendered token is never interrupted, split, or committed early, and typed text is never auto-converted.
9. Copy and cut return source Markdown as text/plain only. Plain paste inserts verbatim; 'Paste as Markdown' converts allowlisted HTML (no scripts, handlers, remote fetches) and is the only conversion path.
10. Unsupported, malformed, or unclosed constructs stay visible as source; a rendering error in one construct reveals only that construct.
11. Remote images show 'Remote image blocked' with source visible and make no network request until the Notes 04 consent path allows it; workspace-relative images render; a missing file shows its source and 'Image not found'.

12. Screen readers get semantic roles (headings with levels, lists, tables, links, checkboxes) in rendered regions and plain text in revealed regions; every control shows a visible focus ring; nothing is visible only on hover; nothing animates; light and dark themes and 320 px width pass, with wide tables scrolling in a labelled, focusable region.
13. In the Editor 01 20,000-word fixture, extended with at least 300 headings, 100 lists, 20 tables and 50 fenced blocks, 'Live' meets P1. When [Editor Step 3](editor-03-derived-document-index.md) is delivered, it still meets P1 while P3 background indexing runs. The lazy editor chunk including Live stays within P7.
14. Above the degrade threshold the notice appears, 'Source' is active without altering stored preference, 'Try Live anyway' enables Live for that session only, and typing in 'Source' stays within P1.

## Proposed technical seams

Implement Live as decorations over the Editor 02 engine's single buffer, not a second document model; reveal is a pure function of syntax tree and selection. Share one renderer configuration between 'Live' and 'Read', and the Notes 06 annotation resolver for verse. Keep mode state in the local view-state store used by [Notes Step 9](notes-09-focus-and-resume.md). Add no highlighting library (P7).

## Validation and success

Use synthetic mixed constructs, CRLF/BOM files, verse documents, hostile HTML pastes, malformed tables and fences, and the Editor 01 IME/accessibility matrix. Proposed gate: byte equality after any edit-free mode sequence, P1/P7 CI checks, and a keyboard-only plus screen-reader pass. These are targets, not measurements.

## Delivery boundary

Ships rendering only. [Editor Step 7](editor-07-outline-and-headings.md) owns folding and outline; Editor 04 owns link following; [Editor Step 10](editor-10-writing-quality-gate.md) certifies the matrix.

---

Previous: [Editor and linking milestone 05 — See backlinks and unlinked mentions](editor-05-backlinks-and-mentions.md) · Next: [Editor and linking milestone 07 — Navigate by outline and headings](editor-07-outline-and-headings.md) · [All milestones](README.md#editor-and-linking)
