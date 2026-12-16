# [Editor · Walk 05/10] See backlinks and unlinked mentions

**Editor and linking lane · Walk · Milestone 05 of 10 · Proposed**

![Morning pages document beside a Backlinks panel for Field notebook, headed 12 linked references in 9 documents, listing sources by path with Line numbers, then Unlinked mentions (3) each with a Link it button and an Undo notice.](images/editor-05.png)

*Static UI proposal, synthetic content. Check the ordering by path, the single-line snippets with the link in bold and underline, and the explicit Link it action.*

Prerequisites: [Editor Step 3](editor-03-derived-document-index.md), [Editor Step 4](editor-04-wikilinks.md)

## Roadmap position

Proposed, Walk, Editor step 5 of 10. Requires [Editor Step 3: Build a rebuildable index of links and headings](editor-03-derived-document-index.md) for outgoing links, titles, and aliases, and [Editor Step 4: Link notes with wikilinks](editor-04-wikilinks.md) for resolution rules. Read next [Editor Step 6: Write in Live Preview](editor-06-live-preview.md). Nothing here is implemented.

## Goal

Show, beside any document, what already links to it and where its name appears without a link, so a writer can follow and strengthen connections without leaving the workspace.

## User stories and synthetic example

As a writer, I want to see every note that points at the one I am editing, with enough surrounding text to recall why. As a writer who linked inconsistently, I want to find plain-text mentions and link them deliberately. Synthetic example: 'Morning pages' (alias 'MP') is linked from 12 documents, once from `[[Morning pages#Rain]]`. Another note says 'I kept my morning pages going', and a third has `morning pages` in a code span.

## Value proposition and investment case

Backlinks make links bidirectional without storing anything extra in the files, and unlinked mentions surface connections the writer forgot to make. The investment is a read-only panel over the Editor 03 index plus one explicit edit action. The tradeoff is literal matching: no plurals or pronouns, and only partial support for languages written without spaces.

## Scope

In: a panel for the open document with 'Linked references' and 'Unlinked mentions', counts, ordering, snippets, open-and-jump, 'Link it', loading, empty, and not-ready states, responsive placement, and P6. Out: graph view, mention-based rename, AI or embedding suggestions, bulk 'Link all', block-level backlinks, cross-workspace results, and any change to search, retrieval, or provenance. Link syntax and resolution belong to [Editor Step 4](editor-04-wikilinks.md); the index to [Editor Step 3](editor-03-derived-document-index.md).

## Content and interaction contract

The panel is named 'Backlinks' and shows the workspace name. 'Linked references' lists every wiki or standard link in another committed document that resolves, under the Editor 04 order, to this document, including heading-targeted links (shown as 'to Rain'). Header: '12 linked references in 9 documents'; singular '1 linked reference in 1 document'. Rows group by source document, show title and relative path, then each occurrence with a snippet: the surrounding line, at most 160 characters centred on the link, link in bold and underline, plus 'Line 41'. Self-links are excluded. Links that are 'Multiple matches' and include this document are not counted; a line says '2 ambiguous links also match this document.' Documents are ordered by relative path ascending, case-insensitive, with document ID as tie-break; occurrences by position.

'Unlinked mentions' is collapsed by default and shows '(N)' once scanned. A mention is a case-insensitive, Unicode-normalised, exact whole-phrase match of this document's title or a frontmatter alias, at least 3 characters, with a letter, digit, or underscore on neither side. Text in code spans and blocks, HTML comments, frontmatter, existing link text, link targets, and URLs is skipped, as is this document itself. If a title and an alias overlap, the longest match counts once. Each mention has 'Link it'. It replaces only the matched characters with `[[stem]]`, `[[stem|text as written]]` when the written text differs from the stem, or a Markdown link under the 'Markdown links' style, and then announces 'Linked “morning pages” in Notes on rain' with 'Undo'.

States: 'Loading backlinks…'; 'Indexing 1,240 of 5,000 documents' (counts prefixed 'At least'); 'Index out of date. Updating…'; 'No documents link here yet.'; 'No unlinked mentions found.'; 'Save this document to see what links to it.'; 'Backlinks are unavailable until this folder reconnects'; 'Backlinks could not be loaded. Your documents are not affected.' with 'Rebuild index'.

## Acceptance criteria

1. For the synthetic example, the panel lists exactly the resolving links, counts occurrences and documents correctly, excludes self-links and ambiguous links, and shows the heading link as 'to Rain'. Counts update within P4 plus one render after a save that adds or removes a link.
2. With 200 backlinks to one document in the 5,000-note corpus, 'Linked references' rows and counts render within P6 after 'Index ready'. Snippets for visible rows load lazily from committed sources, show 'Loading context…', fall back to 'Context unavailable', and never block typing (P1).
3. Beyond 200 rows, the panel shows the first 200 and 'Show 200 more'; header counts reflect the full total, and ordering is identical on every run.
4. Activating an occurrence opens the source document through the Notes 05 and Notes 07 dirty-buffer contract, selects the exact link range, and announces 'Opened Notes on rain, line 41'. If the file changed since indexing, it opens at the nearest match and says 'This link has moved. The index is updating.'
5. Mention matching passes fixtures for case differences, decomposed and composed accents, 'morning pagesx' and 'xmorning pages' (not matched), punctuation boundaries (matched), a two-character title (ignored), and text inside `[[Morning pages|those]]` or a fenced block (skipped).
6. Names in scripts written without spaces (for example Chinese or Japanese) match only when bounded by whitespace, punctuation, or a line edge; the panel documents this limit and never reports a match inside a longer word.
7. 'Link it' applies one edit through the Notes 05 revision-aware save path: it verifies the exact text is still at the indexed range, preserves BOM, CRLF, frontmatter, and all other bytes, and surfaces 'File changed outside Glassbox' on conflict. A changed range shows 'This text changed. Refresh to see current mentions.' and writes nothing.
8. If the source document has a kept draft, 'Link it' is disabled with 'This document has an unsaved draft'. After success the mention row leaves and the reference count rises after reindex. 'Undo' restores the original text only if the file is still at the revision this action wrote; otherwise 'Could not undo because the document changed.'
9. Mention scanning reads committed files in cancellable background slices with 'Searching 1,240 of 5,000 documents for mentions…', caching results in memory per source revision. P1 holds during a scan; collapsing the section cancels it.
10. Placement: at 992 px and wider a right sidebar; from 768 to 991 px a section below the editor; below 768 px, including 320 px, a disclosure 'Backlinks (12)' below the document, with no horizontal scroll, wrapped snippets, and 44 px targets. Open state persists per workspace; toggling returns focus to its control, with no sliding under reduced motion.
11. The panel is a labelled complementary region with a heading, lists, and buttons named 'Open Notes on rain, line 41' and 'Link “morning pages” in Notes on rain, line 41'. It has visible focus, 4.5:1 contrast in light and dark themes, and a debounced polite live region for count changes.
12. Results never include another workspace. Switching workspaces clears the panel first and discards late results for the previous one. A rebuilt index loses no document data.
13. Documents marked ai-generated or excluded from AI appear as sources and targets like any document, because Notes 07 keeps them ordinarily navigable. The panel stores no body text, feeds nothing to AI, and changes no retrieval eligibility, provenance, or exclusion. 'Link it' leaves ai-generated and authorship metadata untouched; the new committed revision invalidates evidence under existing revision rules.

## Proposed technical seams

Linked references come from a reverse lookup over Editor 03 outgoing-link rows, resolved with the Editor 04 function. Editor 03 stores no body text, so snippets and mention scans read committed sources through the existing storage layer, cached in memory by workspace, path, and revision. A persistent mention index is deferred; it needs a measured case and an ADR. 'Link it' is a text-patch transaction on the Notes 05 save controller, not a second writer.

## Validation and success

Use the 5,000-note corpus with a 200-backlink target, the 500-link hub, duplicate stems, aliases, decomposed Unicode, CJK, code decoys, CRLF/BOM sources, an ai-generated note, and an excluded note. Proposed gate: P6 and P1 pass in the harness; every mention rule has a fixture; byte diffs after 'Link it' and 'Undo' change only the intended range; screen-reader and 320 px checks pass.

## Delivery boundary

Deliver read-mostly backlinks and one explicit, per-mention edit. No graph, AI suggestions, bulk rewriting, or change to Ask; Live Preview, outline, palette, and templates stay with their milestones.

---

Previous: [Editor and linking milestone 04 — Link notes with wikilinks](editor-04-wikilinks.md) · Next: [Editor and linking milestone 06 — Write in Live Preview](editor-06-live-preview.md) · [All milestones](README.md#editor-and-linking)
