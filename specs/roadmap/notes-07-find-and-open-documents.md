# [Notes · Walk 07/10] Navigate documents without depending on the blog feed

**Notes and writing lane · Walk · Milestone 07 of 10 · Proposed**

Prerequisites: [Notes Step 2](notes-02-switch-independent-workspaces.md), [Notes Step 4](notes-04-open-ordinary-markdown.md), [Notes Step 5](notes-05-write-in-one-editor.md)

![Synthetic document navigation pairs a compact list and workspace-local quick open with a reading pane. Duplicate titles have distinct paths; collection numbering and an inspectable missing member remain visible.](images/notes-07.png)

*Static UI proposal, synthetic content. Proposed document navigation alongside reading. Find the same workspace-local files without replacing the feed or reordering collections.*

## Roadmap position

Proposed, Walk, Notes step 7 of 10. Requires [Notes Step 2: Open, manage, and switch between independent glassboxes](notes-02-switch-independent-workspaces.md), [Notes Step 4: Make ordinary Markdown the single document model](notes-04-open-ordinary-markdown.md), and [Notes Step 5: Create a dependable Markdown editing experience](notes-05-write-in-one-editor.md); it does not depend on [Notes Step 6: Make verse a presentation annotation, not a file type](notes-06-use-verse-as-a-tag.md). Read next [Notes Step 8: Coexist safely with external edits, renames, and assets](notes-08-handle-external-changes.md). The document list complements existing reading and collections rather than replacing their identities or storage.

## Goal

Help people locate and resume a specific document quickly while retaining the archive's comfortable reading feed and ordered collections.

## User stories and synthetic example

As a writer, I want a compact document list instead of scrolling a publication-like feed. As a reader, I want a collection's stories and numbering to remain intact. Synthetic example: two 'Morning' documents in different relative paths belong to a collection with an unnumbered introduction, three ordered chapters, and one missing member. Search must not flatten that structure or invent a replacement chapter.

## Value proposition and investment case

A notes workspace needs retrieval and resumption as much as chronological reading. Reuse the same document identities and search pipeline rather than create a parallel notes database. The investment is navigational density with explicit scope and stable state. Avoiding section-tree invention keeps this useful without converting the app into a general project manager. The Editor and linking lane extends this quick open into a command palette (Editor 08) and adds outline navigation within a document (Editor 07); neither introduces a second switcher.

## Scope

Include Documents/Reading/Collections views, compact list, workspace-local quick open, title/path disambiguation, visible filters/sorts, existing search, missing references, and responsive navigation. No cross-folder search, automatic reorganization, collection schema replacement, nested notebook hierarchy, bulk moves, or new semantic retrieval capability.

## Content and interaction contract

Primary view labels: 'Documents', 'Reading', and 'Collections'. Search placeholder: 'Search this workspace'; quick-open label: 'Open document'. Empty workspace says 'No documents yet' with 'New document' and 'Open folder'. Empty filtered results say 'No documents match these filters' with 'Clear filters'; unavailable search says 'Search is unavailable until this folder reconnects', not zero matches. The workspace masthead remains visible. Rows show display title, relative path when needed, and available modification context without inventing dates. A collection missing reference says 'Document unavailable' and offers inspection, never automatic deletion.

## Acceptance criteria

1. Documents, Reading, Collections, and search resolve the same workspace-local document IDs; editing from one view updates the others after commit without duplicate records or source copies.
2. The list exposes a stable sort selector: title, filename, or known modified time. Unknown dates are labeled and placed consistently; deterministic path/ID tie-breaking prevents random jumps. Default is filename ascending until the owner chooses otherwise.
3. Quick open filters within the active workspace, visibly shows its scope, and disambiguates equal titles with relative paths. Results never include recent documents from another workspace.
4. Selecting a result uses the current dirty-buffer save/draft/cancel contract before navigation; Escape closes quick open and restores focus without discarding typed edits.
5. Existing collections preserve chapterIds order, unnumberedIds, stories, displayed numbering, and return-to-collection context. Document-list sort and search ranking cannot reorder stored collection relationships.
6. Missing, unreadable, or duplicate-ID members remain represented with a useful diagnostic. Opening a matching title or ID in another workspace is never a repair strategy; membership removal is an explicit separate owner action.
7. Search applies workspace, explicit tags, and supported filters before presenting results. Body-derived hashtag observations stay distinguishable from stored annotations; if [Notes Step 6: Make verse a presentation annotation, not a file type](notes-06-use-verse-as-a-tag.md) is available its canonical verse semantics are consumed without adding a dependency.
8. Empty folder, filtered-empty, still-loading, permission-denied, malformed index, and partial-file failures have distinct states. An index failure offers a workspace-local rebuild and does not delete source files or silently claim no matching documents exist.
9. Workspace switching restores only that workspace's local view/filter/sort/selection state after validating referenced documents still exist. Back navigation cannot resurrect another workspace's payload under the current masthead. Legacy URLs without workspace identity remain unresolved until the owner selects the intended workspace and the document is validated there. Never infer the destination from the active workspace, recents, or a matching document ID. Missing or disconnected destinations offer unavailable/reconnect actions, not another workspace’s document.
10. The retained reading feed keeps its existing reading strengths and collection links. Choosing Documents changes the view, not Markdown, dates, note format, or collection membership.
11. Quick open is reachable from a visible button and proposed Ctrl/Cmd+K shortcut when it does not conflict with an active editor command; rows expose meaningful names, selection, focus, and result counts without announcing private body excerpts unnecessarily.
12. At narrow widths navigation becomes a dismissible pane with focus return; the selected document, workspace identity, and save state remain available. Long titles/paths and keyboard-only scrolling do not make row actions inaccessible.

## Proposed technical seams

Build view projections over the existing NotesStore/BookStore and the portable document registry, not a second document model. Keep a workspace-keyed derived search index with a revision watermark and a local-only view-state store. Preserve collection relation semantics already represented in Books. Route/search state must carry workspace identity; a bare document ID is insufficient. Stale index results must be checked against current membership before opening.

## Validation and success

Use a synthetic workspace with duplicate titles, unknown dates, Unicode paths, excluded AI documents that remain ordinarily navigable, ordered/storied collections, missing members, and corrupt indexes. Test list-to-editor-to-reading continuity and A→B→back navigation. Include legacy unscoped links with colliding IDs in two workspaces and missing/disconnected intended destinations; require owner selection and destination validation, with no active-workspace or recents fallback. Proposed target: quick-open results become interactive within 200 ms for a documented 1,000-document local fixture on declared reference hardware; record conditions and misses rather than asserting a current benchmark.

## Delivery boundary

Deliver document-oriented navigation without discarding feed or collections. Walk exits only when [Notes Step 4: Make ordinary Markdown the single document model](notes-04-open-ordinary-markdown.md) through [Notes Step 7: Navigate documents without depending on the blog feed](notes-07-find-and-open-documents.md) pass together with Crawl: ordinary files, dependable editing, explicit verse semantics, and preserved organization. The AI lane continues to use scoped retrieval; this view must not make new quality or cross-workspace-search claims.

---

Previous: [Notes and writing milestone 06 — Use verse as a tag](notes-06-use-verse-as-a-tag.md) · Next: [Notes and writing milestone 08 — Handle external changes](notes-08-handle-external-changes.md) · [All milestones](README.md#notes-and-writing)
