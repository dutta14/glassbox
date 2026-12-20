# Editor 03: a rebuildable index of links and headings (issue #53). Architecture contract

Source of truth for the product behaviour: [`specs/roadmap/editor-03-derived-document-index.md`](../roadmap/editor-03-derived-document-index.md) and issue #53. This contract fixes how that behaviour is built:

- one pure extractor for headings, heading slugs and outgoing links that runs on any text, saved or not;
- the shape of one document's row, and what is never stored in it;
- where the index lives (a per-workspace IndexedDB cache, never the source of truth) and how it is discarded;
- the single seam through which committed revisions reach the index, and the rules for full rebuilds and incremental updates;
- the scheduler that keeps typing inside P1 while 5,000 documents are indexed;
- the failure ladder (stale, corrupt, quota, blocked) and the user-visible copy for each rung;
- the read API Editor 04, 05 and 07 will consume, and the budgets and tests that gate this milestone.

Code modules carry `// Contract: specs/roadmap-architecture/editor-03-document-index.md`.

## Today (verify before building)

Checked against `main` at 11cc822. The builder re-checks each line before relying on it.

- **Every document is already in memory after open.** `useNotes` calls `store.list(onBatch)` on mount and again on window focus (`reconcile`, `src/hooks/useNotes.ts` ~758). The folder store (`src/storage/fileSystemStore.ts` `list`, ~187-320) reads every `.md` file in `notes/` in parallel batches of 24. Only the top level of `notes/` is read, so `path` is a bare file name today.
- **Load failures already have reasons.** Files over `MAX_DOCUMENT_BYTES` (5 MiB, `src/document/envelope.ts`), non-UTF-8 files and unreadable files never become notes; they become `FileDiagnostic`s exposed through `store.lastDiagnostics()` / `lastLoadReport()`.
- **The `notes` state in `useNotes` holds buffer text.** It reflects unsaved edits, so it cannot feed the index (AC 4). `onCommitted(id)` (useNotes ~189, ~540) fires only when the capture is still current; a commit that resolved but was superseded does not fire. It is not a complete commit feed either.
- **The store interface is the commit boundary.** `NotesStore` (`src/storage/types.ts` 34-114) has `list`, `put → {revision?}`, `remove(id)`, and optional `createDocument`, `putMeta → {ok, note, changed}`, `renameDocument → {note, oldRemoved}`, `readDocument`, `lastDiagnostics`, `lastLoadReport`. A promise that resolves means the bytes are on disk (or in `localStorage`); a rejection means nothing was committed.
- **Stores are composed in one place.** `useStorageBackend.ts` builds the browser workspace (`buildBrowserWorkspace`, ~205) and folder workspace (`buildFolderWorkspace`, ~230) and wraps every notes store in `scopeNotesStore(store, scope, guard)`; read-only folders add `readOnlyNotesStore`. `WorkspaceScope {workspaceId, generation}` and `scopeKey()` live in `src/workspace/scope.ts`. Forgetting a workspace goes through `forgetLocation` (`src/workspace/recents.ts` ~207).
- **Revisions are free.** For folder documents `note.source.revision` is `fingerprint(text)`: 64-bit FNV-1a over the NFC, LF-normalised full text, front matter included, computed at load. Browser records have no `source`; `contentRevision(note)` covers title and body only, not tags.
- **Parsing to reuse.** `src/document/title.ts` has `firstHeading(body)` (a line scanner handling fences, indented code, ATX and setext, resetting on blockquote, list and `<` lines), `flattenInline`, `resolveTitle(declared, body, stem)` and `fileStem`. It does not handle list-item continuation lines (`  # x` under `- item`) or HTML blocks that span lines. `parseLooseFrontMatter` (`src/document/frontmatter.ts`) returns every key lowercased (so `aliases` is available), bounded to 256 lines and 64 KiB. `bodyTags(body)` (`envelope.ts` ~170) is the regex the rail uses for body hashtags, normalised by `parseTags` (`src/storage/notes.ts` ~62).
- **A different `slugify` already exists.** `src/storage/markdown.ts` ~179 `slugify` builds file names (NFKD, ASCII only, 60 characters). The heading slug the spec asks for is the GitHub anchor convention and must not share that name inside `src/`.
- **The retrieval index is separate and lazy.** `src/engine/tfidf.ts` (`buildIndex`, `chunkNote`, chunker `para-v1`) builds only when a question is submitted. `App.indexcost.test.tsx` counts builds to forbid per-keystroke work; this milestone copies that guard.
- **IndexedDB precedent.** `src/storage/workspaceDb.ts` uses raw IndexedDB (database `glassbox` v2) and returns `null` when IndexedDB is unavailable. AI 05 D13/D14 designed a per-workspace semantic index with revision comparison and an idle scheduler, but only phase 1 shipped, so there is no runtime code to reuse.
- **Benches.** `bench/editor/budgets.ts` marks P3b (`p3-index`, 15,000 ms p95, "workspace opened → index reports complete") and P4 (`p4-reindex`, 200 ms p95, "save committed → index updated") as `absent("Editor 03", …)`. The bench corpus is injected into the **browser-only workspace** through `localStorage`, so P3b runs against records without paths. The corpus already contains plain, aliased and heading wikilinks, headings to depth 3, and a hub note (`hub/hub-500-links.md`) whose links sit in list items. The smoke gate fails P1-small, P2 or P3a when p95 is more than 20% **and** more than 5 ms worse. The initial-route bundle baseline is 164,885 B gzip (commit 00403fd).
- **Settings UI.** `SettingsModal` (opened from `NotesRail`) has two sections, "Where notes are kept" and "Appearance". Live-region precedent: `ImportDialog` (`role="status"`, `sr-only`), `AdoptionReview`.

## Vocabulary

| Term                | Meaning in this contract                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Document index      | The derived, per-workspace set of rows built by this milestone. Distinct from the TF-IDF **retrieval index** in `src/engine/`, which this milestone does not touch. |
| Row                 | Everything one committed document contributes: title, aliases, tags, headings, links. One row per document key.                                                     |
| Key                 | The row's identity within a workspace: the relative path for folder documents, `record:<noteId>` for browser records (D6).                                          |
| Committed revision  | The revision of the bytes a store has acknowledged. Buffers, drafts and previews are never committed revisions.                                                     |
| Stale row           | A row whose stored revision differs from the latest committed revision the indexer has seen for that key. A stale row is never returned as current (D11).           |
| Commit event        | A message the store decorator emits after a store promise resolves: `upsert`, `remove` or `snapshot` (D8).                                                          |
| Extractor version   | An integer bumped whenever the extraction rules change. A row with an older extractor version is stale.                                                             |
| Not indexed         | A document the workspace contains but the index could not derive, with a reason from a closed set (D13).                                                            |
| Excluded            | A document under a configured excluded path prefix. It has no row, no count and no "not indexed" entry (D13).                                                       |
| Durable / in-memory | Whether the index for this session is backed by IndexedDB (durable) or only by memory after a storage failure (D10).                                                |

## Lane boundary

| This milestone owns                                                          | Another milestone owns                                                       |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Extracting headings, heading slugs, links, aliases and tags                  | Rendering anchors in Preview (already done by Notes 04's renderer)           |
| Storing, invalidating and rebuilding rows                                    | Resolving a wikilink target to a document, autocomplete (Editor 04)          |
| A read API: headings of a document, outgoing links, lookup by title or alias | Backlinks, unlinked mentions (Editor 05)                                     |
| Progress, Rebuild, "not indexed" list in workspace settings                  | Outline panel (Editor 07); find and open documents (Notes 07)                |
| Reacting to external edits seen by the existing workspace scan               | Detecting external changes more often, rewriting links (Notes 08, Editor 04) |
| P3b and P4 scenarios in the Editor 01 harness                                | The harness itself, P1-P2-P3a definitions (Editor 01)                        |

## Module plan

```
src/document/
  headings.ts          NEW, lazy. Pure: extractHeadings(text), headingSlug(text), assignSlugs(headings). No storage, editor or DOM imports.
  links.ts             CHANGE, lazy. Adds extractLinks(body) beside the existing link policy helpers (pure).
  title.ts             CHANGE. firstHeading(body) becomes a thin wrapper over the headings scanner (owner decision O1).
src/docindex/
  types.ts             NEW. Row, Heading, OutgoingLink, NotIndexed, IndexStatus, CommitEvent. Types only.
  derive.ts            NEW, lazy. deriveRow(input) → Row | NotIndexed. Calls the extractors, resolveTitle, parseLooseFrontMatter, bodyTags.
  feed.ts              NEW, EAGER, tiny. indexFeedStore(store, emit) decorator and the in-memory event queue (D8).
  db.ts                NEW, lazy. Raw IndexedDB adapter, one database per workspace, versioned schema, integrity record (D9).
  indexer.ts           NEW, lazy. The read model (Maps), revision bookkeeping, failure ladder, rebuild and cancel (D7, D10-D12).
  scheduler.ts         NEW, lazy. Sliced main-thread work queue with yield, pause on save and on hidden (D14).
  api.ts               NEW, lazy. The read API consumers call (D15).
  useDocumentIndex.ts  NEW. Hook that loads the indexer on first idle after the list resolves and exposes status (D16).
src/hooks/useStorageBackend.ts   CHANGE. Wrap each workspace's notes store with indexFeedStore; delete the index on forget.
src/workspace/recents.ts         CHANGE. forgetLocation also deletes glassbox-index:<workspaceId> (best effort).
src/components/
  DocumentIndexPanel.tsx  NEW, lazy. Status, progress, Rebuild with inline confirm, Not indexed list, excluded prefixes.
  SettingsModal.tsx        CHANGE. Third section "Index" rendering the lazy panel.
src/styles/DocumentIndexPanel.css NEW, lazy with the panel.
bench/editor/
  scenarios/p3-index.ts, scenarios/p4-reindex.ts  NEW. Replace the absent() rows in budgets.ts.
```

`src/engine/tfidf.ts`, `src/engine/searchNotes.ts`, every store's on-disk format and `src/editor/` are not touched.

## Decisions

### D1. The index is a cache. The Markdown always wins (AC 4, 6, 8, 9)

Nothing in the product reads the index as the truth about a document. Every row can be re-derived from a committed revision, and any disagreement is resolved by re-deriving. Deleting the index loses no user data, never changes a source byte and never blocks opening, reading or saving. The index writes nothing into the workspace folder, `localStorage` or the `glassbox` registry database.

### D2. One pure extractor, reused, not a second parser (AC 4, seams)

`src/document/headings.ts` exports `extractHeadings(text)` and `headingSlug(text)`; `src/document/links.ts` gains `extractLinks(body)`. They take a string and return plain data, never touch the index, and work on unsaved buffers for Editor 04/07 previews.

- `extractHeadings` accepts a full document. It strips a leading front matter block with the same detection `readEnvelope` uses, then scans the body. It returns `{ text, level, line, offset }` per heading, where `line` is 1-based and `offset` is the UTF-16 offset of the heading line, both relative to the **full text** (so an editor can jump without knowing about front matter).
- The scanner is `firstHeading`'s line scanner generalised to return every heading, with two additions the spec's decoys need: list-item containment (lines indented under a list marker belong to the item) and HTML blocks (an HTML block start per CommonMark types 1-7 runs to its end condition). Headings inside fences, indented code, front matter, blockquotes, list items and HTML blocks are not headings. ATX and setext both count. `text` is `flattenInline` of the heading content, trimmed; an empty heading keeps `text: ""`.
- No Markdown library is added. The renderer's parser (Notes 04) lives in the lazy `MarkdownView` chunk and builds a full AST; a line scanner is cheaper per document and keeps the index chunk small. The rules are pinned by a shared fixture file (see Validation) that also runs against the renderer, so a heading the reader shows and a heading the index records cannot drift apart silently.
- Owner decision O1: `firstHeading` becomes `extractHeadings(body)[0]` filtered to the first H1-or-setext the title rule wants, so the title and the index agree. A small set of edge-case titles (heading inside a list continuation or a multi-line HTML block) change from "heading" to "next heading or stem".

### D3. Heading slugs follow the GitHub anchor convention, under another name (AC 4)

`headingSlug(text)`: NFC; lowercase; remove every character that is not a Unicode letter, mark, number, space, hyphen or underscore; replace each space with a hyphen; hyphens are not collapsed. `assignSlugs(headings)` dedupes in document order: the first `observations`, then `observations-1`, `observations-2`, skipping a suffix already taken by a literal heading. An empty heading gets no slug (`slug: null`) and does not consume a suffix.

The export is `headingSlug`, not `slugify`, because `src/storage/markdown.ts` already exports a file-name `slugify` with different rules. The product spec's `slugify` is satisfied by `headingSlug`; the module docs say so. The slug is a stored field so consumers never re-derive it inconsistently.

### D4. Links: what is recorded and what is recorded as nothing (AC 4)

`extractLinks(body)` returns `{ kind: "wikilink" | "markdown", target, fragment, alias, line }[]` in document order.

- Wikilinks: `[[target]]`, `[[target|alias]]`, `[[target#heading]]`, `[[target#heading|alias]]`, `[[#heading]]` (target `""`). `target` is the raw text, trimmed, not resolved. Resolution order is Editor 04's job (lane contract).
- Markdown links: inline `[text](dest)` whose destination is a relative path or fragment (no scheme, not protocol-relative). `target` is the decoded path, `fragment` the part after `#`, `alias` the link text flattened. External URLs, images and autolinks are not recorded; Notes 04's link policy owns them.
- Recorded as nothing: anything inside fenced or indented code, inline code spans, HTML comments or front matter; embeds `![[…]]`; block references `[[x#^id]]`. Links inside list items and blockquotes **are** recorded (the hub note depends on it).
- Bounds: at most 10,000 links and 2,000 headings per row; a document past either bound is recorded with the first N and a `truncated: true` flag, not as "not indexed".

### D5. Row shape. No body text is stored (AC 4, 10)

```ts
interface Row {
  key: string; // D6
  noteId: string;
  path: string | null; // null for browser records
  revision: string; // committed revision the row was derived from
  extractor: number; // extractor version
  title: string; // resolveTitle(declared, committedBody, stem)
  aliases: string[]; // front matter `aliases` (string or list), trimmed, deduped
  frontMatterTags: string[]; // stored tags, normalised by parseTags
  bodyTags: string[]; // bodyTags(committedBody), the rail's rule (O5)
  headings: {
    text: string;
    level: 1 | 2 | 3 | 4 | 5 | 6;
    line: number;
    offset: number;
    slug: string | null;
  }[];
  links: OutgoingLink[];
  truncated?: true;
}
```

The workspace id is the database (D9), not a field. Rows never contain body text, passages or excerpts; the largest field is the heading and link list. A 5,000-document corpus is expected to stay under 15 MB.

### D6. Keys and revisions (AC 3, 5, 10)

- Key: the relative path for folder documents (so an external rename is a remove plus an add, which is what the scan sees), `record:<noteId>` for browser records. Paths are compared exactly; two workspaces with the same path never collide because they never share a database.
- Revision: folder documents use `note.source.revision` (already computed at load and returned by every write path through the returned note). Browser records use a fingerprint over `title + "\n" + tags.join(",") + "\n" + body`, computed in `derive.ts` (O3), because `contentRevision` ignores tags.
- The spec says rows are "keyed by workspace id + path + source revision". This contract keeps revision as a **checked field**, not part of the key, so an update replaces a row in place and two revisions of one document never coexist. Every read compares the row's revision with the latest committed revision the indexer has seen for that key (D11), which gives the same guarantee.

### D7. Full build and incremental update rules (AC 1, 3, 5, 13)

The indexer keeps, per key, `committed: {revision, input}` (the latest commit event) and `row` (what has been derived). Work is "derive every key where `row?.revision !== committed.revision` or `row.extractor !== EXTRACTOR_VERSION`".

- **Open.** When the workspace's first `list()` resolves, the snapshot event (D8) sets `committed` for every key. Rows loaded from IndexedDB whose revision matches are reused untouched; mismatches, new keys and extractor bumps are queued; keys in the database but absent from the snapshot are deleted. Status is `building` with `done/total` until the queue drains.
- **One save.** An `upsert` event for one key replaces `committed` and puts that key at the **front** of the queue. Only that key's row changes (AC 3). P4 measures commit-resolved → row readable.
- **Remove and rename.** `remove(id)` deletes the key. `renameDocument` upserts the new key and deletes the old key only when `oldRemoved` is true (a copy that left the old file keeps both).
- **Focus scan.** `reconcile`'s `list()` emits a fresh snapshot; it is diffed exactly like open, which picks up external edits, renames and deletions (AC 13). No new polling is introduced.
- **Ordering.** Each event carries a sequence number taken when the store call **started**. A snapshot whose sequence is older than an upsert already applied for a key does not overwrite that key. This stops a slow `list()` started before a save from rolling a row back.
- **Priority.** Queue order is: upserts from saves, then the currently open document, then everything else in list order.

### D8. The feed: one store decorator, nothing in useNotes (AC 3, 4, 7)

`indexFeedStore(store, emit)` wraps the scoped notes store in `useStorageBackend` (inside `scopeNotesStore`, outside `readOnlyNotesStore`). After `put`, `createDocument`, `putMeta` (when `ok && changed`), `renameDocument`, `remove` and `list` **resolve**, it emits a commit event built from the store's own result: the returned note for writes (its `source.text` is the bytes on disk), the full array plus `lastDiagnostics()` for `list`. A rejected or `ok: false` call emits nothing, so failed and conflicted saves never reach the index (AC 3). Buffers, recovery drafts and Preview never pass through the store and so cannot enter the index (AC 4).

- `feed.ts` is eager but tiny (< 0.5 KB gzip): it wraps methods and pushes events onto an array. It never awaits the indexer and never throws into the store call; `emit` is wrapped in `try/catch`. A save's promise resolves exactly as before, so index failures can never fail a save (AC 7).
- Events queued before the lazy indexer loads are replayed in order when it loads. If more than one snapshot is queued, only the newest is replayed, together with later upserts.
- `put` on the folder store returns only `{revision}`. The decorator pairs it with the note passed to `put`, which is the committed text by construction; when the store does not return a revision (browser store), D6's fingerprint is computed by the indexer.
- Events carry `scopeKey(scope)`. The indexer drops events whose scope is not the active one, the same guard `scopeNotesStore` uses, so a late event from a previous workspace cannot write into the next one (AC 10).

### D9. Storage: one IndexedDB database per workspace (AC 6, 8, 9, 10)

- Database `glassbox-index:<workspaceId>`, opened with `SCHEMA_VERSION` (starts at 1). Stores: `rows` (keyPath `key`), `notIndexed` (keyPath `key`), `meta` (single record `{schema, extractor, workspaceId, state: "building" | "complete", rowCount, writtenAt}`).
- **Why per workspace.** Deleting a workspace's index is `indexedDB.deleteDatabase(name)`, which is atomic, cannot touch another workspace and needs no cursor sweep. It also keeps 5,000-row reads to a single `getAll()`.
- **Write-behind.** IndexedDB is a cache of the in-memory read model, never read on the hot path. Derived rows are written in batched transactions (up to 200 rows or 100 ms, whichever comes first), off the critical path of P4: P4 ends when the in-memory row is readable.
- **Integrity.** `meta.state` is set to `building` before the first batch of a full build and to `complete` with `rowCount` after the last. On open, `state !== "complete"`, `rowCount !== rows.count()`, `meta.workspaceId` mismatching, a schema or extractor mismatch, or any read error is "corrupt" (D10).
- **Removal.** `forgetLocation` and removing a workspace call `deleteDatabase` best effort; a failure is logged and retried the next time that workspace id is seen. Leftover databases for unknown workspace ids are deleted on the next idle after the recents registry loads.

### D10. The failure ladder (AC 5, 6, 7)

| Condition                                                                                     | Action                                                                           | Status copy                                                            |
| --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Some rows' revisions differ from the snapshot                                                 | Mark those keys stale, re-derive them first                                      | 'Index out of date. Updating…'                                         |
| Unreadable database, schema or extractor mismatch, `state: building`, count mismatch          | `deleteDatabase`, rebuild from the in-memory snapshot                            | 'Index out of date. Updating…'                                         |
| `QuotaExceededError`, `open` blocked or erroring, IndexedDB missing (private mode), `null` DB | Drop the database handle, keep the in-memory index for the session, stop writing | 'Index could not be saved. Links work, but suggestions may be slower.' |
| A single document fails to derive                                                             | Record "not indexed" with a reason, continue                                     | none beyond the Not indexed list                                       |

No rung blocks opening, reading or saving a document, shows a modal, or retries in a loop. An in-memory session retries durability once on the next workspace open, not within the session.

### D11. Consumers never read a stale row as current (AC 5)

The read API returns a row only when `row.revision === committed.revision` and the extractor version is current. Otherwise it returns `{ state: "pending" }` and the caller shows 'Index out of date. Updating…' where it matters (Editor 04 and 05 decide where). There is no "best effort old row" path.

### D12. Rebuild: confirmed, cancellable, resumable, read-only on sources (AC 8, 9)

- 'Rebuild index' opens an inline confirmation in the panel (not a modal): 'Rebuilding replaces the index only. Your documents are not changed.' with 'Rebuild index' and 'Cancel'. Focus moves to the confirm button; Escape and Cancel return focus to the trigger.
- Confirming clears the in-memory rows, calls `deleteDatabase`, recreates it with `state: building` and re-derives every key from the latest snapshot. Source files are never opened for writing; the rebuild uses the texts `list()` already holds.
- Cancel during a rebuild stops the scheduler at the next slice boundary. The index stays `building` with the rows done so far; status shows progress and the queue resumes on the next open (or on Rebuild again). Cancel never leaves a half-written row: each row is one `put` in one transaction.
- Reload mid-rebuild: `meta.state` is `building`, which by D10 is treated as corrupt and rebuilt. This is simpler than resuming from a cursor and, at P3b's 15 s budget, costs little. A cleared site or a new browser profile reaches the same path (AC 9).

### D13. Not indexed and excluded prefixes (AC 11)

- Reasons are a closed set with copy: `too-large` ('Larger than 5 MiB'), `not-utf8` ('Not UTF-8 text'), `unreadable` ('Could not be read'), `front-matter` ('Frontmatter could not be parsed'), `derive-failed` ('Could not be indexed'). The first three come from the snapshot's `FileDiagnostic`s; the last two from `deriveRow`. `deriveRow` never throws past the indexer: an exception becomes `derive-failed` for that key.
- Excluded path prefixes are a per-workspace list stored in the index database's `meta` record (derived storage, so clearing it is harmless and resets to empty). Default empty. A key whose path starts with a prefix (after normalising separators, case-sensitive) gets no row, no count and no "not indexed" entry. The list is read only by `indexer.ts`; search, the rail and AI retrieval never see it, so no file, search result or retrieval candidate changes.
- Browser records have no path and are never excluded. Today's folder store reads only the top level of `notes/`, so a prefix matches file-name prefixes; the rule is written for nested paths and needs no change when nesting arrives.
- The panel shows the prefix list read-only with 'none' when empty, and an edit field (one prefix per line, Save) behind a disclosure (O4).

### D14. Scheduling inside P1 (AC 1, 2)

- **Main-thread slices, not a Worker, by default (O2).** Every text is already in main-thread memory; posting 5,000 documents to a Worker costs a structured clone of the whole corpus and a second chunk. Derivation is a linear line scan, so slicing is enough.
- A slice runs `deriveRow` for queued keys until 8 ms have elapsed, then yields with `scheduler.yield()` where available, else a `MessageChannel` post. It also yields early when `navigator.scheduling?.isInputPending()` is true. Keystrokes therefore wait at most one 8 ms slice.
- The scheduler **pauses** while any store write from D8 is in flight (the decorator increments and decrements a counter it shares with the scheduler) and while `document.visibilityState === "hidden"`, and resumes afterwards (AC 2).
- The first slice starts on the first idle callback (`requestIdleCallback`, 200 ms timeout fallback) after the list's first batch has rendered, so P3a (list usable) is unaffected.
- A single document larger than one slice's worth (e.g. the 20,000-word document, ~1-2 ms to scan) is still derived in one call; no document approaches the 5 MiB guardrail's scan time of a few tens of milliseconds on the reference machine. If profiling shows otherwise, a document over 1 MiB is derived in a Worker instead (risk R2).
- If P1 regresses under the smoke gate with slicing, the builder moves `derive.ts` to a module Worker behind the same scheduler interface; the contract allows this without an owner decision.

### D15. Read API (seams)

`api.ts` exports, all synchronous over the in-memory read model, all scoped to the active workspace:

- `status(): { state: "idle" | "building" | "ready" | "stale" | "memory-only"; done: number; total: number; notIndexed: number }`
- `headingsOf(key): Heading[] | Pending`
- `outgoingLinksOf(key): OutgoingLink[] | Pending`
- `findByTitleOrAlias(text): { key: string; match: "title" | "alias" }[]`, case-insensitive after NFC, from maps maintained on every row change.
- `subscribe(listener): () => void`, notified at most once per animation frame.

Backlinks (Editor 05) will add a reverse map inside the indexer; the API leaves room for it but does not build it. Nothing in this milestone calls the read API from the editor or the rail.

### D16. UI: workspace settings, lazy, small (AC 1, 8, 11, 12)

- A third `SettingsModal` section, "Index", renders `DocumentIndexPanel` through `React.lazy`. Only `useDocumentIndex`'s status hook is eager. Nothing new appears in the rail or editor in this milestone (O4 covers a rail footer).
- The panel shows: a status line, a `<progress>` named by the status line with `value={done}` `max={total}` while building, a Rebuild block (D12), the "Not indexed" list (path and reason, `<ul>`), and excluded prefixes.
- Announcements: one `role="status"` live region announces 'Index ready', 'Index out of date. Updating…' or 'Index could not be saved. Links work, but suggestions may be slower.' **once per transition**, never per progress tick. Progress numbers live on the `<progress>` element and its label, not in the live region.
- Styling reuses the settings modal's tokens; text uses existing foreground tokens that already meet 4.5:1 in light and dark. Layout is a single column with wrapping at 320 px.

### D17. Copy

| Where                   | Copy                                                                                                                                           |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Section title           | 'Index'                                                                                                                                        |
| Section intro           | 'Headings, links, tags and aliases, kept in this browser for this workspace only. Never written into your folder. Delete it and lose nothing.' |
| Building                | 'Indexing 1,240 of 5,000 documents' (numbers with `toLocaleString()`)                                                                          |
| Ready                   | 'Index ready' with '5,000 documents, 2 not indexed' (omit the second clause at zero)                                                           |
| Stale or corrupt        | 'Index out of date. Updating…'                                                                                                                 |
| Memory only             | 'Index could not be saved. Links work, but suggestions may be slower.'                                                                         |
| Rebuild trigger/confirm | 'Rebuild index'                                                                                                                                |
| Rebuild confirmation    | 'Rebuilding replaces the index only. Your documents are not changed.'                                                                          |
| Rebuild cancel          | 'Cancel'                                                                                                                                       |
| Not indexed heading     | 'Not indexed'                                                                                                                                  |
| Excluded prefixes       | 'Excluded path prefixes' with 'none' when empty                                                                                                |

Copy lives in one `const` object in `DocumentIndexPanel.tsx` so tests import it.

### D18. Budgets (AC 1, 2, 3)

| Budget               | Limit                                                                                              | Gate                                         |
| -------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Initial-route bundle | ≤ +3,072 B gzip over 164,885 B, so ≤ 167,957 B. Target: under +1,000 B (feed, hook, lazy imports). | `npm run bench:bundle`                       |
| P3b background index | ≤ 15,000 ms p95, 5,000 documents, workspace opened → `status().state === "ready"`                  | New `p3-index` scenario, replaces `absent()` |
| P4 incremental       | ≤ 200 ms p95, save committed → row readable with the new revision                                  | New `p4-reindex` scenario                    |
| P1, P2, P3a          | No regression under the smoke gate (> 20% and > 5 ms worse fails), P1 measured while P3b runs      | Existing smoke gate                          |
| Per-keystroke work   | Zero calls to `deriveRow` or any extractor per keystroke                                           | Unit test modelled on `App.indexcost`        |
| Lazy index chunk     | ≤ 12 KB gzip for `src/docindex/*` + `headings.ts` + `extractLinks`; reported, not gated            | `bench:bundle` report                        |

P3b's scenario uses the browser-only corpus injection that exists; a folder-backed P3b run is a recorded follow-up (R4), not a gate.

## Validation

**Unit (Vitest, pure):**

- `headings.test.ts` from a shared fixture table: ATX levels 1-6, closing hashes, setext `=`/`-`, front matter decoy, fenced (backtick and tilde, longer closing fence) and indented code decoys, blockquote decoy, list-item and list-continuation decoys, single-line and multi-line HTML block decoys, empty headings, line and offset correct with and without front matter, CRLF input.
- The same fixture table runs against the Notes 04 renderer's heading output, so index and reader agree.
- `headingSlug` / `assignSlugs`: GitHub examples, Unicode letters kept, punctuation stripped, hyphens not collapsed, duplicates `-1`, `-2`, suffix collision with a literal `observations-1`, empty heading gets `null` and consumes nothing.
- `extractLinks`: every wikilink form, `[[#heading]]`, Markdown relative links with fragments and encoded paths; external URLs, images, autolinks, embeds, block refs, links in code spans, fences and HTML comments are absent; links in list items and blockquotes present; caps and `truncated`.
- `title.test.ts` existing cases still pass with `firstHeading` on the new scanner (O1), plus the changed edge cases written down.
- `derive.test.ts`: row from a folder note and a browser record, aliases as string and list, tags, no body text in the serialised row, `front-matter` and `derive-failed` reasons.
- `indexer.test.ts` with fake events: snapshot diff (add, change, remove), upsert prioritised, older snapshot cannot overwrite a newer upsert, rename with and without `oldRemoved`, extractor bump re-derives, stale reads return `pending`, excluded prefixes leave no trace, foreign-scope events dropped.
- `db.test.ts` with `fake-indexeddb`: round trip, write-behind batching, schema mismatch → delete and rebuild, `state: building` on open → rebuild, count mismatch → rebuild, `QuotaExceededError` on put → memory-only status and no further writes, `open` blocked → memory-only, two workspace ids with the same path stay separate, `deleteDatabase` on forget.
- `feed.test.ts`: each wrapped method emits once after resolve; reject and `ok: false` emit nothing; an `emit` that throws does not change the store call's result; queue replay keeps only the newest snapshot.
- `scheduler.test.ts` with fake timers: slices stop at 8 ms, pause while a write is in flight and while hidden, resume after, cancel stops at a slice boundary.

**App-level (Vitest + Testing Library):**

- No extractor calls per keystroke while typing in the editor (spy, like `App.indexcost.test.tsx`).
- A failed save (store rejects) leaves the row at the old revision; a successful save updates only that row.
- Switching workspaces never exposes the previous workspace's rows through the read API or the panel.
- `DocumentIndexPanel`: progress has an accessible name and value; the live region announces Ready once, not per tick; Rebuild confirm and Cancel manage focus; Escape cancels; Not indexed list renders reasons; 'none' for empty prefixes.
- Source files byte-identical after Rebuild: run Rebuild against the in-memory folder fake and compare every file's bytes.

**Storybook:** `DocumentIndexPanel` in building, ready (with and without not-indexed), stale, memory-only and confirm-open states, light and dark, 320 px.

**E2E (Playwright, existing setup):** open a seeded browser workspace, wait for 'Index ready' in settings; clear IndexedDB, reload, index rebuilds with no document change; with `indexedDB.open` stubbed to fail, saves succeed and the memory-only copy shows.

**Benches:** `p3-index` and `p4-reindex` scenarios added and recorded in the baselines; P1 re-run with indexing active; `bench:bundle` within the ceiling.

**Gates:** `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run bench:bundle`, editor smoke gate, prettier on touched files.

## Non-negotiables

- The index never writes to the workspace folder, `localStorage` or the `glassbox` registry database, and never changes a source byte.
- Only committed revisions enter the index; the feed is the store's resolved results, never `useNotes` buffer state.
- An index failure never fails, delays or blocks a save, an open or a read.
- A stale row is never returned as current.
- No body text in rows.
- No new runtime dependency.
- `tfidf.ts`, `searchNotes.ts` and AI retrieval behave exactly as before.
- The initial route grows by at most 3,072 B gzip; P1, P2 and P3a do not regress.

## Out of scope

- Wikilink autocomplete, resolution, rename rewriting and any link UI (Editor 04).
- Backlinks, unlinked mentions and any reverse index (Editor 05).
- Outline panel and heading navigation UI (Editor 07).
- Search over the index, Notes 07 find-and-open, AI retrieval changes, graph view, cross-workspace queries.
- Nested folders in the folder store, file watching or more frequent external-change detection (Notes 08).
- Persisting the index in the workspace folder or syncing it.

## Open risks

- **R1. Scanner versus renderer drift.** A line scanner can disagree with the CommonMark parser on exotic input. Mitigation: the shared fixture table runs against both (see Validation); disagreements found later are fixed by bumping the extractor version, which re-derives every row automatically.
- **R2. Main-thread cost on very large documents.** A multi-megabyte document is derived in one call. Mitigation: measure in P3b; D14 allows a Worker for documents over 1 MiB or for everything if P1 regresses.
- **R3. IndexedDB write volume at open.** 5,000 rows written during the first build compete with typing. Mitigation: batched write-behind, paused while saves are in flight; P1 is measured during P3b.
- **R4. P3b runs against browser records only.** The bench corpus is injected into `localStorage`, so folder paths, `FileDiagnostic`s and file reads are not timed. A folder-backed run is a follow-up for the harness owner.
- **R5. Orphaned databases.** A crash between forgetting a workspace and deleting its database leaves a cache behind. Mitigation: the idle sweep of unknown `glassbox-index:*` names (D9) where `indexedDB.databases()` exists; elsewhere it is harmless.

## Owner decisions needed

| #   | Decision                                                                         | Recommended default                                                                                          |
| --- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| O1  | Unify `firstHeading` (title rule) with the new heading scanner?                  | Yes. One rule for title and index; a few rare edge-case titles (list continuation, multi-line HTML) change.  |
| O2  | Main-thread slicing or a Worker for derivation?                                  | Main-thread 8 ms slices; switch to a Worker only if the smoke gate shows a P1 regression.                    |
| O3  | Revision for browser records, which have no file?                                | Fingerprint of title, tags and body in the indexer; no change to the browser store or `contentRevision`.     |
| O4  | Where progress and prefixes show: settings only, or also a rail footer line?     | Settings only in this milestone; prefixes editable behind a disclosure. A rail line can come with Editor 04. |
| O5  | Should body hashtags inside code count, as the rail's `bodyTags` does today?     | Yes, reuse `bodyTags` unchanged so the index and the rail agree; revisit both together if it proves noisy.   |
| O6  | Rebuild after a reload mid-rebuild: resume from where it stopped, or start over? | Start over (D12). Simpler, and a full build fits in P3b's 15 s.                                              |

## Build notes

### Owner decisions

The owner accepted every recommended default.

- **O1, unify the title rule.** `firstHeading` in `title.ts` now uses `scanHeadings` from `src/document/headings.ts`. The titles that change are covered in `headings.test.ts`:
  - **Falls back** to the next real heading, or the file stem: a heading-shaped line inside a list-item continuation, inside a multi-line HTML block, or under a lazy blockquote continuation line that would otherwise read as setext.
  - **Now a title:** a setext heading whose text starts with inline HTML (`<span>T</span>` over `===`). The HTML tags are not stripped.
- **O2, main-thread slicing.** Work runs in 8 ms slices on the main thread. P1 did not regress, so there is no Worker.
- **O3, browser revisions.** A browser record's revision is a fingerprint of its title, tags and body, computed in `derive.ts`. The browser store and `contentRevision` are unchanged.
- **O4, settings only.** Progress shows only in the workspace settings Index panel. Prefixes are edited behind a disclosure.
- **O5, hashtags in code count.** `bodyTags` is reused unchanged.
- **O6, a reload restarts the rebuild.** A `state: "building"` meta record found at open starts the build over (D12).

### Deviations

| What changed                                                                                                                                                                                                                                                                                                | Why                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `extractLinks` lives in a new lazy module, `src/document/linkExtract.ts`, not in `links.ts`.                                                                                                                                                                                                                | `links.ts` is on the initial route, so the extractor would have added to the eager bundle.                                       |
| `headings.ts` is eager, not lazy.                                                                                                                                                                                                                                                                           | O1 makes `title.ts` → `envelope.ts` depend on it. It is small, and the total stays well inside budget.                           |
| The scheduler adds a 300 ms quiet period after `keydown`, `pointerdown` and `input`, on top of D14's pauses. Committed saves (the urgent upsert queue) skip it through a new `urgent` option.                                                                                                               | It enforces "no index work during typing". The skip keeps P4 under 200 ms.                                                       |
| `wake()` never runs work in the caller's stack. It posts through `yieldToMain`, or through `yieldUrgent` (a microtask) while a committed save is queued; see the P4 investigation below. The slice loop also stops when `blockedFor()` becomes non-null.                                                    | No index work runs inside a store call or a key handler, and a saved row does not wait behind the app's own post-save re-render. |
| The settings modal's focus trap now includes `summary` and skips controls inside a closed `<details>`. The two focus-wrap tests in `SettingsModal.test.tsx` now wait for the lazy Index section, whose "Edit excluded prefixes" summary is the new last control. A third test covers the opened disclosure. | Without this, Tab from the summary left the dialog, and the trap's "last" was the hidden Save button.                            |
| Reference-style Markdown links (`[x][ref]` with a definition) are recorded as well as inline ones.                                                                                                                                                                                                          | D4 said inline only, but reference links are ordinary Markdown (Notes 04) and cost one extra pass.                               |
| `front-matter` is a not-indexed reason only for an unclosed `---` block.                                                                                                                                                                                                                                    | Valid front matter that fails YAML parsing still yields headings and links, so the document is indexed.                          |
| An empty heading gets `slug: null`, per D3, and consumes no suffix.                                                                                                                                                                                                                                         | —                                                                                                                                |
| `INDEX_COPY` lives in `src/components/documentIndexCopy.ts`, not in `DocumentIndexPanel.tsx` (D17).                                                                                                                                                                                                         | oxlint's `only-export-components` rule would warn.                                                                               |
| Extra copy strings: "Index starting…" (idle), "Cancel rebuild", "Edit excluded prefixes", "One prefix per line", "Save", and the singular "1 document".                                                                                                                                                     | States the contract did not name.                                                                                                |
| The Not indexed list is hidden when it is empty. The live region does not announce on mount, only on transitions to ready, stale or memory-only.                                                                                                                                                            | —                                                                                                                                |
| The feed API is `attach(scope, listener)` (returns detach) plus `activate(scope)`.                                                                                                                                                                                                                          | It makes D8's foreign-scope drop explicit at the boundary.                                                                       |
| The orphan sweep (D9) runs in `api.startDocumentIndex` at idle. It keeps names whose id appears in `openWorkspaceDb().listLocations()` or is the browser-only workspace id.                                                                                                                                 | —                                                                                                                                |
| A reopened browser workspace shows "building" while it verifies fingerprints.                                                                                                                                                                                                                               | Browser records have no stored revision to compare cheaply.                                                                      |
| Excluded prefixes are stored in the meta record.                                                                                                                                                                                                                                                            | Per D13.                                                                                                                         |
| Cancel parks the backlog; upserts from saves continue. The status returns to `building` with `rebuilding: false`. The backlog resumes on Rebuild or on the next open.                                                                                                                                       | —                                                                                                                                |
| P4 makes three saves per run of the 5,000-word `openNote` and reads the `glassbox:index-update` measure.                                                                                                                                                                                                    | —                                                                                                                                |
| P1 is not measured separately "while P3b runs". P1-small opens a fresh page, so its samples already overlap the initial 200-note build.                                                                                                                                                                     | —                                                                                                                                |
| `src/docindex/api.test.ts` covers the workspace-switch read isolation case.                                                                                                                                                                                                                                 | The App-level list put this under App tests; it is cheaper and more direct at the API seam.                                      |

### Checks

| Check                                          | Result                                                                                                                                                               |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx tsc -b`                                   | Pass                                                                                                                                                                 |
| oxlint                                         | 26 warnings (limit 30)                                                                                                                                               |
| `npm run format:check`                         | Pass                                                                                                                                                                 |
| Vitest, full suite                             | 2,590 tests in 177 files. The five App-level files that timed out under load pass when run serially.                                                                 |
| `bench/editor` Vitest                          | Pass                                                                                                                                                                 |
| `npm run bench:editor:validate`                | Pass                                                                                                                                                                 |
| `npm run test:storybook`                       | 100 passed. New `DocumentIndexPanel` stories: Ready, ReadyWithNotIndexed, Building, Rebuilding, Stale, MemoryOnly, ConfirmOpen, Narrow (320 px), Dark, BuildingDark. |
| Playwright, full suite                         | 91 passed when run before the last fixes.                                                                                                                            |
| Playwright, touched specs after the last fixes | `document-index`, `rail`, `documents`, `editor-one` and `ask` pass. `rail` flaked once under load and passed when rerun serially.                                    |
| `npm run eval:retrieval`                       | Identical to the comparator: Recall@5 0.738, MRR 0.682. Its "not evaluated" gate line was there before this change.                                                  |

### Bundle

The initial route is **165,896 B gzip**: 1,011 B over the 164,885 B baseline, against a 167,957 B cap. Lazy chunks (gzip -9):

| Chunk                                                   | Size         |
| ------------------------------------------------------- | ------------ |
| Index chunk (`api`, indexer, db, derive, `linkExtract`) | about 6.4 KB |
| `DocumentIndexPanel` JS                                 | about 2.0 KB |
| `DocumentIndexPanel` CSS                                | 699 B        |

`check-bundle` exits 1 on any growth over the stored baseline, as designed. The baseline was not updated (`--update` was not used).

### Bench

These are smoke runs, done back-to-back on the same loaded machine against base `ee40cf5` (a worktree build of the same commit, before this branch's changes). All figures are p50 / p95 / p99 in ms.

200 notes, 20 runs, final build, with the branch run using `--compare` against the base report:

| Row      | Base                  | Branch                | Compare gate |
| -------- | --------------------- | --------------------- | ------------ |
| P1-small | 20.3 / 31.9 / 42.3    | 19.8 / 31.8 / 35.1    | Pass (−0%)   |
| P2       | 112.1 / 131.1 / 152.7 | 96.8 / 128.7 / 129.6  | Pass (−2%)   |
| P3a      | 141.8 / 159.1 / 165.1 | 140.9 / 166.6 / 170.3 | Pass (+5%)   |
| P3b      | —                     | 261.3 / 290.4 / 296.9 | Not gated    |
| P4       | —                     | 0.9 / 1.5 / 1.6       | Not gated    |

The gate exited 0. Two earlier pairs, before the P4 fix below, showed the same P1, P2 and P3a picture.

5,000 notes, 3 runs, branch, final build:

| Row                 | Result        | Budget |
| ------------------- | ------------- | ------ |
| P3b                 | 2,230 / 2,240 | 15 s   |
| P4                  | 0.9 / 1.3     | 200 ms |
| P2 (for reference)  | 7,799 / 8,047 | —      |
| P3a (for reference) | 884 / 1,005   | —      |

At 5,000 notes the base build has P2 at about 8.7–9.7 s p50 and P3a at about 1.0 s. That is the same order as the branch, so it is pre-existing and not from the index.

**P4 investigation.** The first 5,000-note run gave P4 a p95 of 272–301 ms. Long-animation-frame attribution showed why:

- The save's click task is about 590 ms. Within it, the put resolves, the index stamps the save time, and then React's synchronous re-render for the click runs. At 5,000 notes that re-render takes about 230 ms.
- Every keystroke at 5,000 notes costs a similar 230 ms long task on the base build too: 31 long tasks with a median of 233 ms on base, against 29 with a median of 230 ms on the branch.
- An index wake posted as a task, even at `user-blocking` priority through `postTask`, could only run after that re-render.

The fix:

- The scheduler's host now has `yieldUrgent`. In the browser it is a resolved promise, so the wait is one microtask.
- `wake()` uses it only while a committed save is queued. The row is then derived once the store call has fully returned, which is still not inside the caller's stack, but before the app's own continuation.
- Later slices still yield with `scheduler.yield()` or `MessageChannel`, and still stop at 8 ms.
- The cost added to the save's continuation is one `deriveRow`, about 1 ms for the 5,000-word note.

Test: "runs a committed save's work once the caller's stack unwinds, not inside it".

### Snapshot changes

- `bench/editor/__golden__/report.md` changed: P3b and P4 rows are now measured, not absent.
- No Playwright screenshots changed.

### Limitations

- A folder-backed P3b is not timed (R4). P3b and P4 use browser-only records.
- P3b and P4 at 5,000 notes are measured only in a 3-run smoke, not in the absolute tier.
- At 5,000 notes, every keystroke and save costs about 230 ms of app re-render on base and branch alike. That is outside this milestone, but it is what a full-tier P1 will show.
- `flattenInline` does not strip inline HTML from heading text.
- A line that starts with `<!--` opens an HTML block, so any links on that line are dropped.
- Because of O5, `bodyTags` reads `#Totals` inside `[[Budget#Totals]]` as a tag, exactly as the rail already does.
- In jsdom without `fake-indexeddb`, the index runs memory-only.

### Review fixes

1. **A stale listing could beat a save (HIGH).** A `list()` that started while a `put()` was writing could carry the old bytes and still win. That happened either way round: the snapshot overwrote the newer row, or the upsert was dropped as "older" because the put started first. The feed's buffer pruning did the same.
   - **Fix:** `CommitEvent.seq` is now one counter with two meanings. A snapshot takes it when `list()` starts, as before. A write now takes it when it resolves, where D8 said "when the call starts".
   - **Why that works:** a listing can only reflect writes that resolved before it started. With these stamps the existing higher-`seq`-wins comparisons apply the same "dirty wins" rule as `useNotes` reconcile, in the indexer (snapshot, upsert, remove and the forget sweep) and in the feed buffer.
   - **Also:**
     - The feed buffer no longer keeps a snapshot older than one it already holds.
     - A snapshot's per-file read failure no longer drops the row of a file saved after that listing started.
   - **Trade-off:** two overlapping writes to the same note are ordered by when they resolve. The app's save chain already serialises writes per note.
   - **Tests:**
     - `indexer.test.ts` "keeps the saved headings when the stale listing arrives …" runs through the real decorator and feed, three ways: the upsert first, the snapshot first, and both buffered before attach.
     - `indexer.test.ts` also gains "lets a listing that started after the save resolved win" and "ignores a stale listing's read failure for a file saved since".
     - `feed.test.ts` gains "stamps a listing when it starts and a write when it resolves" and "keeps a buffered write stamped after a snapshot that arrives later".
2. **A rename that left the old file dropped its row (MEDIUM).** `applyUpsert` forgot the previous key whenever the note id moved to a new key. A rename that leaves the old file keeps the same id at both paths (`fileSystemStore`), so the still-present old file lost its row.
   - **Fix:** that safety net is removed. The old key goes only on the feed's explicit `remove` event, which is sent when `oldRemoved` is true. Any other drift is corrected by the next snapshot.
   - **Tests:** "keeps both keys when a rename left the old file under the same note id" now uses the same id for both paths and checks that the total is 2.
3. **"Index ready" was not announced after a Rebuild (MEDIUM, a11y).** The live region kept "Index ready" through building, so a second "Index ready" was not a text change and screen readers stayed silent.
   - **Fix:** entering a state without a message (building, idle) empties the region.
   - **Tests:** `DocumentIndexPanel.test.tsx` "announces ready again after a rebuild, clearing the region while it builds" checks ready, then empty, then ready.

Every new test failed on the pre-fix code and passes now.

Checks after the fixes:

| Check                                           | Result                                                                |
| ----------------------------------------------- | --------------------------------------------------------------------- |
| `npx tsc -b`                                    | Pass                                                                  |
| oxlint                                          | 26 warnings, 0 errors                                                 |
| `npm run format:check`                          | Pass                                                                  |
| Vitest, full suite                              | 2,597 tests in 177 files, no timeouts                                 |
| `npm run test:storybook`                        | 100 passed                                                            |
| `npm run bench:editor:validate`                 | 2 passed                                                              |
| `e2e/document-index`, `documents`, `editor-one` | 12 passed (temporary config on port 5323, since deleted)              |
| Initial route                                   | **165,901 B gzip**, under the 167,957 B cap. `--update` was not used. |

The bench was not re-run. The fixes change only event stamps, one map operation and the panel's live text, so there is no new main-thread work.
