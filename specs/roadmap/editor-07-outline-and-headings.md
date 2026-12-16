# [Editor · Walk 07/10] Navigate by outline and headings

**Editor and linking lane · Walk · Milestone 07 of 10 · Proposed**

![Source editor with fold chevrons and a folded section beside a Document outline panel listing four headings, the current section marked, a key legend, heading-link results with a not-found state, and empty, reading and rebuilding states.](images/editor-07.png)

*Static UI proposal, synthetic content. Check that duplicate headings get distinct anchors and that fenced or frontmatter lines are not listed.*

Prerequisites: [Editor Step 2](editor-02-editor-engine-foundation.md), [Editor Step 3](editor-03-derived-document-index.md)

## Roadmap position

Proposed, Walk, Editor step 7 of 10. Requires [Editor Step 2: Move the editor onto a production engine](editor-02-editor-engine-foundation.md) and [Editor Step 3: Build a rebuildable index of links and headings](editor-03-derived-document-index.md). It works in 'Source' without [Editor Step 6](editor-06-live-preview.md). Nothing here is implemented.

## Goal

Let a writer see a long document's structure, jump to any section, fold what they are not working on, and link to a section with a stable, predictable target.

## User stories and synthetic example

As a writer, I want a keyboard-navigable outline. As a linker, I want `[[river-survey#Observations]]` to land on the right section. Synthetic example: `field-notes/river-survey.md` has frontmatter containing `# not a heading`, an H1, two H2s both titled 'Observations', an H4, and a fenced `# also not a heading`. The outline lists four entries; the second 'Observations' gets a distinct anchor.

## Value proposition and investment case

Long documents are hard to scroll, and heading links only help if targets are deterministic. Reusing Editor 03's extraction means outline and link resolution agree on what a heading is. The cost is one shared function that works on committed revisions and unsaved buffers, plus a small local store for fold state.

## Scope

Include an outline panel, section jump, section folding, the current-section indicator, and the heading slug and target rules. Not included: dragging sections, renaming from the outline, rewriting inbound heading links when a heading changes, outline search (Editor 08 may offer 'Go to heading'), block references, and embeds. [Notes Step 7: Navigate documents without depending on the blog feed](notes-07-find-and-open-documents.md) still owns movement between documents; the outline owns movement within one, and [Notes Step 9](notes-09-focus-and-resume.md) may host this component in focus view.

## Content and interaction contract

Source of truth. The outline never runs its own grammar. Editor 03 exports the pure `extractHeadings(text)` and `slugify` functions and stores their results in the derived index for committed revisions. The outline reads the open document's headings by calling that function on the live buffer, debounced 150 ms after the last keystroke and off the keystroke path, so the outline reflects the buffer within 250 ms of the last keystroke (the 150 ms debounce plus at most 100 ms to extract and paint); other documents' headings come only from the index. If the index is missing or stale the outline still works from the buffer; cross-document heading links show 'Heading index is rebuilding' rather than guessing.

What is a heading. As defined by Editor 03: ATX (`#` to `######`) and setext headings at the top level of the document body. Headings inside fenced or indented code, frontmatter, raw HTML blocks, blockquotes and list items are ignored, matching the title rule in Notes 04. Inline markup is flattened. A heading with no text is listed as 'Empty heading' with no anchor. Entries nest under the nearest shallower heading; skipped levels create no synthetic parent, and each row's accessible name includes 'Heading level N'.

Anchors. Editor 03 owns the slug rule and this milestone consumes it unchanged. The slug is the GitHub convention: flattened text, Unicode NFC, lowercased, characters other than letters, numbers, marks, spaces, hyphens and underscores removed, spaces turned into hyphens, hyphens not collapsed. Duplicate slugs receive `-1`, `-2` in document order, skipping any suffix already taken. The same function serves `[note](path.md#slug)` links and the Read-mode `data-heading-slug` attribute. Standard Markdown links use slug form and resolve by exact slug. Wikilink heading targets use heading text, never the suffixed slug, as defined in [Editor Step 4](editor-04-wikilinks.md): `[[note#Observations]]` resolves to the first matching heading in document order, and autocomplete offers each occurrence with its line while writing the heading text, so files stay resolvable in Obsidian. Editing an earlier duplicate can renumber later slugs, which affects only slug-form links. A missing heading opens the document at the top with 'Heading not found in this document' (the outline itself never shows this string); an ambiguous target document shows 'Multiple matches' as Editor 04 defines. Target slugs for other documents update on commit, not while typing.

Folding. A chevron beside each heading, labelled 'Fold section' or 'Unfold section' with `aria-expanded`, hides content up to the next heading of the same or higher level. Fold state lives in browser-local view state keyed by workspace, document and slug, is never written to the note or the folder, does not dirty the buffer, and is not part of undo history. Entries for vanished headings are pruned on open, capped at 200 per document. Folded text leaves the accessibility tree, the caret cannot enter it, find and outline jumps unfold ancestors, and copy across a fold includes the hidden source.

Outline panel. Toggled by a visible 'Outline' button and the command 'editor.toggleOutline', whose default shortcut is assigned in the registry of [Editor Step 8](editor-08-command-palette-and-shortcuts.md), not here. The current section is marked with `aria-current="location"` and a visible non-color indicator: it follows the caret after typing or caret movement, and a reference line 16 px below the sticky header after scrolling. It is not announced live. Activating an entry moves the caret to the start of the heading line (or scrolls in 'Read'), places the heading under the sticky header with that same 16 px offset, unfolds ancestors, and moves focus to the editor. Scrolling is smooth over 200 ms or instant under `prefers-reduced-motion`.

Keyboard model: the panel is `role="tree"` with a single roving tab stop. Up and Down move between visible rows; Right expands a collapsed row, otherwise moves to the first child; Left collapses an expanded row, otherwise moves to the parent; Home and End go to the first and last visible row; Enter or Space activates; typing characters moves to the next row starting with them; Escape returns focus to the editor.

Empty state: 'No headings in this document', with the helper 'Lines that start with # become headings.' Loading: 'Reading headings…'.

## Acceptance criteria

1. The outline lists exactly the headings the Editor 03 function returns for the buffer, with levels, in document order; no second heading parser exists in the outline code.
2. Headings in code, frontmatter, HTML blocks, blockquotes and list items are absent; setext headings and headings with inline markup appear as flattened text.
3. Slugs match the stated convention for Unicode, punctuation, emoji, repeated hyphens and duplicates, with fixture-checked `-1`, `-2` suffixes, and are identical in the index, outline and Read mode.
4. When [Editor Step 4](editor-04-wikilinks.md) is delivered, `[[note#Heading]]` and `note.md#slug` resolve to the correct section; duplicate heading text in a wikilink resolves to the first match while autocomplete lists each occurrence with its line, `note.md#observations-1` resolves to the second; a missing heading shows 'Heading not found in this document' and opens the document at the top.
5. Typing a heading updates the outline within 250 ms of the last keystroke (150 ms debounce plus at most 100 ms to extract and paint), with P1 still met in the 20,000-word fixture holding 1,000 headings.
6. After a save, P4 holds for heading entries; with the index deleted, the outline still renders from the buffer.
7. Folding and unfolding change no source bytes, do not dirty the buffer, and persist across reload per workspace and document; renaming a heading re-attaches state by slug or prunes it.
8. Folded content is unreachable by caret and screen reader, and revealed by find or jump.
9. The current-section indicator follows the caret and scroll as specified, in all three modes, and is visible in light and dark themes.
10. Every listed key works as specified, the tree is named 'Document outline', and focus is visible and returns correctly.
11. Empty, loading and 2,000-heading states render; the long list is virtualized with `aria-setsize` and `aria-posinset`; headings over two lines clamp, with full text in the accessible name; the panel stays inside P7.
12. At 320 px the outline opens as a dismissible overlay with focus moved to the current row, Escape and selection close it and return focus to the 'Outline' button, indentation caps at four levels, and nothing scrolls horizontally.
13. When [Editor Step 4](editor-04-wikilinks.md) is delivered, following a heading link into another document applies the Notes 07 dirty-buffer save, draft or cancel rule before navigating and never crosses workspaces.

## Proposed technical seams

Editor 03 owns extraction, slugging and the index record; this milestone adds a view-state store (shared with [Notes Step 9](notes-09-focus-and-resume.md)), a virtualized tree, and fold decorations on the Editor 02 engine. One slug module serves index, outline, resolver and renderer.

## Validation and success

Use fixtures with duplicate and skipped-level headings, Unicode and emoji, fence and frontmatter lookalikes, a 1,000-heading document, deleted indexes, and keyboard-only and screen-reader passes. Proposed gate: identical slugs across consumers, P1 and P7 CI checks, byte equality after fold sequences. Targets, not measurements.

## Delivery boundary

Ships navigation within a document and deterministic heading targets. [Editor Step 4](editor-04-wikilinks.md) owns link syntax and the picker UI, [Editor Step 5](editor-05-backlinks-and-mentions.md) owns backlinks, and [Editor Step 10](editor-10-writing-quality-gate.md) certifies the result. AI retrieval is unchanged.

---

Previous: [Editor and linking milestone 06 — Write in Live Preview](editor-06-live-preview.md) · Next: [Editor and linking milestone 08 — Drive writing from the keyboard](editor-08-command-palette-and-shortcuts.md) · [All milestones](README.md#editor-and-linking)
