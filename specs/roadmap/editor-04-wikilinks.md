# [Editor · Walk 04/10] Link notes with wikilinks

**Editor and linking lane · Walk · Milestone 04 of 10 · Proposed**

![Write mode with a wikilink completion list open for Ma, listing people/Maya.md, places/Maya.md and A smaller map with the link each would write, beside Preview link states, the Choose a document and No document matches dialogs, and the Link style setting.](images/editor-04.png)

*Static UI proposal, synthetic content. Check that resolved, multiple-match and unresolved links differ by text and shape, not colour alone.*

Prerequisites: [Editor Step 2](editor-02-editor-engine-foundation.md), [Editor Step 3](editor-03-derived-document-index.md)

## Roadmap position

Proposed, Walk, Editor step 4 of 10. Requires [Editor Step 2: Move the editor onto a production engine](editor-02-editor-engine-foundation.md) for completion popups and token-level input handling, and [Editor Step 3: Build a rebuildable index of links and headings](editor-03-derived-document-index.md) for resolution. Read next [Editor Step 5: See backlinks and unlinked mentions](editor-05-backlinks-and-mentions.md). Nothing described here is implemented today; the editor is still a plain textarea.

## Goal

Let a writer connect documents inside one workspace by typing `[[`, while every file stays ordinary Markdown that another editor, including Obsidian, can open.

## User stories and synthetic example

As a writer, I want to type a few letters and link a note without leaving the keyboard. As a reader, I want a link that cannot be resolved to say so instead of failing quietly. Synthetic example: the workspace holds `people/Maya.md` and `places/Maya.md`, a document titled 'Morning pages' with alias 'MP', and a note that contains `[[Morning pages#Rain]]`, `[[Maya]]`, `[[Harbour walk]]` (no such document), and a code span containing `[[Maya]]`.

## Value proposition and investment case

Links turn a folder of files into a body of connected writing, and they are the data that backlinks, outline links, and the command palette build on. The investment is small syntax with deterministic resolution and honest failure states. The tradeoff is that Glassbox resolves by title and alias as well as filename, which Obsidian does not for hand-typed links; the spec discloses this rather than hiding it, and autocomplete never writes a form Obsidian cannot resolve.

## Scope

In: the three contract forms `[[target]]`, `[[target|alias]]`, `[[target#Heading]]` and their combination `[[target#Heading|alias]]`; `[[#Heading]]` inside the same document; standard links `[text](relative/path.md)` and `[text](relative/path.md#heading)`; autocomplete; resolution; ambiguity; unresolved links; create on follow; the link style setting; following; rendering in Source, Read, and Preview (once [Editor Step 6](editor-06-live-preview.md) is delivered, 'Preview' becomes 'Read' and 'Live' renders resolved links like Read, with raw text under the caret, and following applies in Live and Read). Out: block references (`#^id`), `![[embed]]` transclusion, links in frontmatter, cross-workspace links, graph view, and rewriting links on rename (the confirmation flow belongs to [Notes Step 8: Coexist safely with external edits, renames, and assets](notes-08-handle-external-changes.md)). Backlinks belong to [Editor Step 5](editor-05-backlinks-and-mentions.md); Live Preview rendering of links belongs to [Editor Step 6: Write in Live Preview](editor-06-live-preview.md).

## Content and interaction contract

Typing `[[` opens a list of documents in the current workspace, filtered as the writer types by filename stem, title, alias, and path; the workspace is named in the list label. Down/Up Arrow move, Enter or Tab accepts, Escape closes the list and keeps the typed text, and typing `#` after a target switches to that document's headings, listed by heading text with level and line (each occurrence of duplicate heading text is its own row with its line), while `|` ends completion. Nothing is accepted or moved during IME composition. Accepting writes the shortest unambiguous form: the filename stem when unique, otherwise the full workspace-relative path without `.md` (for example `people/Maya`); choosing by alias writes `[[stem|alias]]`. With no match the list says 'No matching documents. The link stays unresolved until you create the document.'; Enter then keeps the typed text.

Resolution follows the contract order: exact path from the workspace root (target contains `/`), then filename stem, then title, then frontmatter `aliases`, with case-insensitive comparison except for paths. The first step with any match decides; more than one match in that step shows 'Multiple matches', and following opens 'Choose a document' listing titles with relative paths. Zero matches shows 'Unresolved link', and following opens 'No document matches “Harbour walk”.' with 'Create document' and 'Cancel'. A document that resolves but lacks the heading shows 'Heading not found in this document'. Heading targets use the [Editor Step 3](editor-03-derived-document-index.md) headings (`extractHeadings`, `slugify`). A wikilink fragment is always heading text, as in `[[note#Observations]]`, never a suffixed slug, so the file still resolves in Obsidian; it matches heading text case-insensitively after flattening and Unicode NFC. When a document has duplicate heading text, `[[note#Observations]]` resolves to the first match in document order, and autocomplete offers each occurrence with its line without writing a different form. Only standard Markdown links use slug form, `[text](path.md#observations-1)`, matched exactly against the Editor 03 slug including `-1`, `-2` suffixes; a missing slug shows the same 'Heading not found in this document'. A missing heading opens the document at the top. While the index is not ready a link shows 'Checking link…', never 'Unresolved link'.

Setting 'Link style' offers 'Wikilinks' (default) and 'Markdown links' and says 'Applies to links you insert from now on. Existing links are not changed.' It is stored per workspace in browser storage, not in the folder.

## Acceptance criteria

1. Typing `[[` opens the list within the P5 budget over 5,000 notes and does not breach P1 in the 20,000-word document. If no `]]` follows the cursor, one is inserted; undo removes the whole insertion in one step.
2. The list is a labelled combobox with `aria-activedescendant`, and a live region announces 'N documents match'. Arrow keys, Enter, Tab, and Escape behave as described; Escape never leaves the editor or discards text.
3. During Japanese, Chinese, and Korean IME composition no list opens, no key is intercepted, and no text changes. After composition ends, a preceding `[[` triggers the list; full-width brackets never do.
4. Accepting a candidate writes exactly one link: stem when unique, full path when two documents share a stem, `[[stem|alias]]` for alias choice, `[[stem#Heading]]` (heading text, never a suffixed slug) for headings, and a Markdown link in 'Markdown links' style, which for headings uses the slug form. A stem containing `[ ] | #` falls back to a Markdown link with percent-encoding and announces 'Inserted a Markdown link because this filename cannot be written as a wikilink.'
5. Resolution order and 'Multiple matches' are deterministic across the 'Maya' example; ambiguity is never resolved by recency or path order. Choosing a document in 'Choose a document' opens it once and offers 'Update link to this document', a single explicit edit to that link.
6. Following an unresolved link writes nothing. 'Create document' opens the Notes 05 unsaved-buffer flow with the typed target prefilled as the filename suggestion and an `# ` heading of the target text; nothing exists on disk until the owner saves, and collisions never overwrite.
7. Text inside inline code, code blocks, HTML comments, frontmatter, and after a backslash escape (`\[[x]]`) is never a link. `![[x]]`, `[[x#^id]]`, empty `[[]]`, and links split across lines stay literal text, unchanged on save.
8. In Read (and Preview before [Editor Step 6](editor-06-live-preview.md) is delivered) a resolved link shows its alias, else the target text, with a heading shown as 'Note > Heading'. Once Editor Step 6 is delivered, 'Preview' becomes 'Read' and 'Live' behaves like Read for resolved links, with raw text revealed under the caret. Source (Notes 05 'Write') shows raw text with muted brackets. Unresolved, ambiguous, and checking states differ by text and shape, not colour alone, in light and dark themes.
9. In Read and Preview (and, once Editor Step 6 is delivered, Live and Read) a click follows; Ctrl/Cmd-click is ordinary browser new-tab behaviour. In Source a click places the cursor, Ctrl/Cmd-click follows, and Ctrl/Cmd+Enter follows the link at the cursor. Browser Back returns to the earlier document and position.
10. Following with a dirty buffer applies the Notes 05 save, keep draft, or cancel contract first. Links never resolve to documents in another workspace, and `../` paths that leave the root show 'Unresolved link' with the note 'This path leaves the workspace.'
11. Editing a title, alias, or filename never rewrites any link. After a commit that stops N existing links from resolving, a status line says 'N links no longer resolve'; renames defer entirely to Notes 08's affected-links count and its 'Rename without updating links' choice.
12. Every Notes 05 guarantee holds, including byte-identical untouched content, CRLF, BOM, and frontmatter. The 'Link style' setting never reformats an existing link.
13. A file containing only these syntaxes opens in Obsidian with the same links resolving by filename or path. Title-only and alias-only hand-typed links show 'Matched by title; other editors may not resolve it.' in their tooltip.

## Proposed technical seams

One link tokenizer shared by editor highlighting, rendering, and the Editor 03 extractor, so code and escape rules cannot diverge. Resolution is a pure function of the committed index and the link text; the buffer supplies only same-document headings, through the Editor 03 `extractHeadings(text)`. Completion uses the Editor 02 extension point and the index's title, alias, and heading lists. The Notes 05 save path is unchanged.

## Validation and success

Use a synthetic workspace with duplicate stems, titles equal to other stems, aliases, Unicode paths, CRLF/BOM, and 5,000 notes, plus an IME and screen-reader matrix from Editor 01. Proposed gate: every syntax and failure example above passes in Chrome and Edge, P1 and P5 hold, no test saves a document with a changed link outside the edited range, and an Obsidian-opened copy of the fixture resolves the filename-based links.

## Delivery boundary

Deliver link authoring, resolution, and following within one workspace. Retrieval, provenance, and annotations are untouched: `[[...]]` stays literal text in what AI reads, and nothing here changes what AI may use. The panel that lists incoming links is [Editor Step 5](editor-05-backlinks-and-mentions.md); the rename dialog is Notes 08's.

---

Previous: [Editor and linking milestone 03 — Build a rebuildable index of links and headings](editor-03-derived-document-index.md) · Next: [Editor and linking milestone 05 — See backlinks and unlinked mentions](editor-05-backlinks-and-mentions.md) · [All milestones](README.md#editor-and-linking)
