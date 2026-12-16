# [Editor · Crawl 03/10] Build a rebuildable index of links and headings

**Editor and linking lane · Crawl · Milestone 03 of 10 · Proposed**

![Workspace settings Index page showing a progress bar at Indexing 1,240 of 5,000 documents, a Rebuild index button with its confirmation and Cancel, other index states, files not indexed with reasons, and a labelled illustrative data model of one document.](images/editor-03.png)

*Static UI proposal, synthetic content. Check that the visible surface is only progress and rebuild, and that the right-hand data model is illustrative, not a user screen.*

Prerequisites: [Editor Step 1](editor-01-quality-bar-and-benchmarks.md), [Notes Step 4](notes-04-open-ordinary-markdown.md), [Notes Step 2](notes-02-switch-independent-workspaces.md)

## Roadmap position

Proposed, Crawl, Editor step 3 of 10. Requires [Editor Step 1: Set a measurable writing-quality bar](editor-01-quality-bar-and-benchmarks.md) for budgets P3 and P4, [Notes Step 4: Make ordinary Markdown the single document model](notes-04-open-ordinary-markdown.md) for the parsed envelope and title precedence, and [Notes Step 2: Open, manage, and switch between independent glassboxes](notes-02-switch-independent-workspaces.md) for workspace scoping. It does not need the new editor engine, so it can proceed in parallel with [Editor Step 2](editor-02-editor-engine-foundation.md). Read next [Editor Step 4: Link notes with wikilinks](editor-04-wikilinks.md); Steps 5, 7 and 8 also build on this index.

## Goal

Compute a rebuildable index of each document's headings, links, tags and aliases so later features can answer link questions quickly without ever becoming the source of truth.

## User stories and synthetic example

As a writer, I want link suggestions and backlinks to be fast in a large workspace. As a cautious user, I want to delete the index and lose nothing. Synthetic example: in a 5,000-note workspace, saving `walks/footbridge.md` with a new heading and one new link updates that document's index entries in the background, while a second glassbox holding a note of the same name is unaffected.

## Value proposition and investment case

Wikilinks, backlinks, the outline and the palette all need to know what links where. Scanning 5,000 files on each keystroke is not viable, and persisting that knowledge in the user's folder would add files and a second authority. A derived, disposable index is the smallest design that makes those features fast while preserving plain Markdown as the only truth. The tradeoff is staleness and corruption risk, handled by treating the index as a cache that is always checked against source revisions.

## Scope

In: per-document headings with deterministic slugs, links (wiki and standard Markdown), tags, aliases and title; the pure heading extraction and slug functions; incremental updates on commit; full rebuild; stale and corrupt handling; storage quota behavior; progress UI; workspace scoping; and a workspace-level list of excluded path prefixes that omit documents from the derived index only. Out: wikilink authoring, autocomplete and resolution UI ([Editor Step 4](editor-04-wikilinks.md)), backlink and mention panels ([Editor Step 5](editor-05-backlinks-and-mentions.md)), the outline UI ([Editor Step 7](editor-07-outline-and-headings.md)), full-text or semantic search, any change to TF-IDF search or AI retrieval, graph view, block references and embeds, and cross-workspace queries.

## Content and interaction contract

What is indexed, per document: relative path, title using the [Notes Step 4](notes-04-open-ordinary-markdown.md) precedence, frontmatter `aliases` and frontmatter `tags`, body hashtags kept distinct from frontmatter tags, headings, each with `text`, `level`, `line` and a `slug`, and outgoing links with kind (wikilink or Markdown link), raw target text, optional heading fragment, optional alias text, and source line. Links inside fenced code, inline code and HTML comments are not indexed. Block references (`#^id`) and `![[embed]]` are recorded as nothing. Body text is not stored. The index lives in IndexedDB under a database name that includes the workspace id, with each document row keyed by workspace id, relative path and source revision (size plus modified time plus content hash). It is never written into the user's folder by default. Link resolution itself, in the order path, filename stem, title, alias, with 'Multiple matches' on ambiguity, belongs to [Editor Step 4](editor-04-wikilinks.md); this index stores raw targets and the data resolution needs. Progress strings: 'Indexing 1,240 of 5,000 documents', 'Index ready', 'Index out of date. Updating…', 'Index could not be saved. Links work, but suggestions may be slower.' and 'Rebuild index' as a settings action with the confirmation 'Rebuilding replaces the index only. Your documents are not changed.'

Headings and slugs. This milestone owns heading extraction for the whole lane. Extraction counts only top-level ATX (`#` to `######`) and setext headings; headings inside fenced or indented code, frontmatter, raw HTML blocks, blockquotes and list items are ignored, matching the title rule in [Notes Step 4](notes-04-open-ordinary-markdown.md). Inline markup is flattened to `text`; a heading with no text is kept with empty `text` and no `slug`. The slug is the GitHub convention: flattened text, Unicode NFC, lowercased, characters other than letters, numbers, marks, spaces, hyphens and underscores removed, spaces turned into hyphens, hyphens not collapsed. Duplicate slugs receive `-1`, `-2` in document order, skipping any suffix already taken. Editor 03 exports one pure function pair, `extractHeadings(text)` and `slugify`, which the outline ([Editor Step 7](editor-07-outline-and-headings.md)), the link resolver and autocomplete ([Editor Step 4](editor-04-wikilinks.md)) and the Read renderer all call, so it works on unsaved buffers as well as committed revisions; the index stores its output only for committed revisions.

Excluded path prefixes. The indexer accepts a workspace-level list of excluded path prefixes (default empty). Documents under a listed prefix are omitted from the derived index, and so from backlinks and unlinked mentions, and nothing else changes: source files, [Notes Step 7](notes-07-find-and-open-documents.md) search and AI retrieval are unaffected. [Editor Step 9](editor-09-templates-and-daily-notes.md) is the first user of the list; this milestone ships it empty.

## Acceptance criteria

1. Opening a workspace of 5,000 synthetic notes makes the Documents list usable in <= 3 s and completes the index in the background in <= 15 s with visible progress (P3), measured by the [Editor Step 1](editor-01-quality-bar-and-benchmarks.md) harness on the reference machine.
2. While indexing runs, keystroke-to-paint stays within P1 in the 20,000-word document; indexing runs off the main thread or yields in slices, and pauses when a save is in flight.
3. After a successful commit of one document, its index entries update within <= 200 ms at p95 (P4), and only that document's rows change; a failed or conflicted save never updates the index.
4. The index records only committed revisions. Unsaved buffers, drafts and previews never enter it, matching the committed-revision rule the AI lane uses. The exported `extractHeadings(text)` and `slugify` work on unsaved buffers without writing anything to the index, and the heading rules above hold for fixtures with fenced, frontmatter, HTML-block, blockquote and list-item decoys, setext headings, duplicates and empty headings.
5. Every row carries its source revision. On open and on focus, a row whose revision differs from the file is marked stale and re-derived; consumers never read a stale row as current, and show 'Index out of date. Updating…' where it matters.
6. Corruption handling: an unreadable database, a schema-version mismatch, a partially written row set or a failed integrity check discards the workspace's index and rebuilds it automatically, shows 'Index out of date. Updating…', loses no user data, and does not block opening, reading or saving any document.
7. Quota and storage failures (quota exceeded, IndexedDB blocked, private browsing) fall back to an in-memory index for the session with 'Index could not be saved. Links work, but suggestions may be slower.' and never fail a save.
8. 'Rebuild index' deletes and recomputes the whole workspace index on explicit confirmation, can be cancelled, resumes safely after a reload, and leaves every source file byte-identical.
9. Deleting site data, clearing IndexedDB or opening the same folder in a new browser profile yields a complete index after a rebuild with no change to any document.
10. Workspace scoping: rows, queries and progress are keyed by workspace id; switching glassboxes never exposes another workspace's headings or links; removing a workspace deletes its index; two workspaces with identical paths stay separate.
11. Files that fail parsing or exceed the [Notes Step 4](notes-04-open-ordinary-markdown.md) 5 MiB guardrail are recorded as 'not indexed' with a per-file reason, and do not stop the rest of the workspace from indexing. Documents under a configured excluded path prefix are omitted from the derived index only, with no row, count or 'not indexed' entry; the prefix list defaults to empty, and no file, [Notes Step 7](notes-07-find-and-open-documents.md) search result or AI retrieval candidate changes because of it.
12. Progress and state are keyboard and screen-reader accessible: the progress element has a name and value, completion and failure are announced once through a live region, text meets 4.5:1 in light and dark, and layout holds at 320 px.
13. External renames, deletions and edits detected by the workspace scan remove or refresh affected rows; this milestone never rewrites links in source files (that is [Notes Step 8](notes-08-handle-external-changes.md) and [Editor Step 4](editor-04-wikilinks.md)).

## Proposed technical seams

Add a pure, headless extractor over the parsed envelope from [Notes Step 4](notes-04-open-ordinary-markdown.md) with fixtures (CRLF, BOM, fenced code, aliases as list or string, malformed YAML), a storage adapter over IndexedDB with a versioned schema, and a scheduler that processes documents in slices from a single queue. Put `extractHeadings(text)` and `slugify` in one module with no editor or storage dependency. Expose a small read interface (headings of a document, outgoing links of a document, documents by alias or title) that later milestones consume. Keep it separate from `src/engine/tfidf.ts` and `src/utils/searchNotes.ts`, which remain untouched, and separate from any AI index.

## Validation and success

Test extraction on synthetic documents with fenced-code decoys, then property-style tests that a full rebuild equals the result of any sequence of incremental updates. Test corruption by truncating and tampering with the database, quota failure by injection, and the P3 and P4 budgets through the harness. Proposed success: after deleting the index, a rebuild reproduces identical content, and no test ever shows a source file changed by indexing. State limits: budgets are measured on a synthetic corpus and one machine class.

## Delivery boundary

Deliver a disposable cache of structure, not a feature users see beyond progress and a rebuild action. The index is never an authority over source files: on any disagreement the Markdown wins and the row is re-derived. It does not affect AI retrieval, eligibility, provenance, ai-generated or exclusion annotations, and nothing in the index is sent to a model.

---

Previous: [Editor and linking milestone 02 — Move the editor onto a production engine](editor-02-editor-engine-foundation.md) · Next: [Editor and linking milestone 04 — Link notes with wikilinks](editor-04-wikilinks.md) · [All milestones](README.md#editor-and-linking)
