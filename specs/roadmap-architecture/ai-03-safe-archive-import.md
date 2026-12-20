# AI 03: import archives without losing source provenance (issue #41). Architecture contract

Source of truth: `specs/roadmap/ai-03-safe-archive-import.md` (12 acceptance criteria) and the UI proposal
`specs/roadmap/images/ai-03.png`. This contract fixes the decisions the spec leaves open. Where the mockup and the spec
disagree, the spec wins.

## Today (verify before building)

- `src/storage/markdown.ts` `parseNote` is strict. A file without Glassbox front matter (`id`, `title`, `tags`,
  `createdAt`, `updatedAt`) fails, and `fileSystemStore.list()` silently drops it. Ordinary Markdown cannot enter today.
- Exclusion from Ask is the `ai-generated` tag (`EXCLUDED_TAG`, `answerable()` in `src/engine/router.ts`).
  `useNotes.mergeTags` already keeps front-matter-only tags and `PROVENANCE_TAGS` across body edits (criterion 7 is
  mostly there; it needs tests that name it).
- Chunks (`src/engine/tfidf.ts` `chunkNote`) carry `noteId`, `noteTitle`, `position`, `text`. Saved answers store
  `ScoredChunk`s inside conversations. Nothing records which revision of a note a passage came from, so an edited
  or deleted note is still cited as if unchanged.
- `CandidateDecision.authorship` exists (AI 01) and is always unset.
- `groupByYear` already puts a note with an unreadable `createdAt` under `UNDATED`.
- Stores are created per workspace in `src/hooks/useStorageBackend.ts` and wrapped by `src/workspace/scope.ts`
  (`scopeBookStore` and friends) so a stale workspace cannot write.

## Decisions

### D1. Reading sources never grants a write handle

Sources are chosen with `<input type="file" multiple accept=".md,.markdown,text/markdown">` and a second input with
`webkitdirectory` ("Choose a folder"). Both give read-only `File` objects. Glassbox never obtains a write handle to a
source, so originals cannot be overwritten, renamed, moved or normalised (criterion 4) by construction. The same path
works on both backends and in browsers without the File System Access API. No generic crawling: only files the owner
picked, and inside a picked folder only `.md`/`.markdown` (other files are counted, not listed: "12 other files
ignored").

### D2. Module layout

```
src/import/                     pure TypeScript, no React
  source.ts        readSource(file, relPath): SourceRecord        (decode, fingerprint, front matter, title, dates)
  frontmatter.ts   parseLooseFrontMatter(block): { fields, issues } (small YAML subset, never throws)
  preview.ts       buildPreview(sources, library, provenance): PreviewRow[]   (no writes, deterministic)
  run.ts           runImport(plan, deps): ImportReport;  retryFailed(report, deps)
  types.ts
  *.test.ts
src/provenance/                 pure TypeScript
  types.ts         ProvenanceDoc, ImportRecord, Authorship, TypedDate, Tombstone
  store.ts         ProvenanceStore interface + folder and local implementations
  evidence.ts      fingerprint(), evidenceStatus()
  *.test.ts
src/components/ImportDialog.tsx (+ .css, .test.tsx, .stories.tsx)   lazy-loaded with React.lazy
```

The dialog and `src/import/` must not be in the initial route. Import them with `React.lazy` / dynamic `import()`
from the menu handler. `src/provenance/` is needed at boot (evidence status, colophon) and must stay small.

### D3. Reading a source (`source.ts`)

```ts
interface SourceRecord {
  path: string; // webkitRelativePath or name
  name: string;
  size: number;
  fileModified: string | null; // File.lastModified as ISO. Never used as a source date.
  bytesFingerprint: string; // sha256Hex of the raw bytes (src/workspace/checksum.ts)
  readable: { ok: true; text: string } | { ok: false; reason: CannotRead };
  kind: "glassbox" | "markdown"; // glassbox = parseNote() succeeds
  glassboxNote?: Note; // when kind === "glassbox"
  title: string;
  titleOrigin: "glassbox" | "front matter" | "first heading" | "file name";
  body: string; // text after the front matter block, line endings converted to \n
  rawFrontMatter: string | null; // the block verbatim, delimiters excluded
  frontMatterState: "none" | "parsed" | "partial" | "unclosed";
  metadataIssues: string[]; // human copy, e.g. 'Line 4 not understood: "draft: |"'
  tags: string[];
  sourceDate: TypedDate | null;
  otherDates: TypedDate[];
  declaredAuthors: string[];
  sourceClassification: "owner" | "other" | null; // only from an explicit `authorship:` key or the ai-generated tag
  quotation: string | null; // from `source:`, `quoted-from:` or `attribution:`
  excluded: boolean; // ai-generated tag, `exclude: true`, or `glassbox-exclude: true`
  conversions: string[]; // e.g. "Line endings converted to LF", "Byte-order mark removed"
  remoteImages: number; // ![..](http(s)://..) and <img src="http(s)://..">, counted, never fetched
}
type CannotRead = "not-utf8" | "too-large" | "unreadable" | "not-markdown";
```

- Decode with `new TextDecoder("utf-8", { fatal: true })`. Failure is `not-utf8`. Over 5 MB is `too-large`. A
  rejected `file.arrayBuffer()` is `unreadable`. The body is never NFC-normalised (only fingerprints normalise).
- A leading BOM is removed and listed as a conversion. CRLF and lone CR become LF and are listed as a conversion.
- Front matter: if the text starts with `---\n`, the block runs to the first line that is exactly `---`. No
  closing line means `unclosed`: the whole text becomes the body, `rawFrontMatter` is null, an issue is recorded
  ("Unclosed metadata block, imported as text") and the row needs review. Nothing is dropped.
- `frontmatter.ts` understands `key: value`, quoted scalars, JSON arrays, YAML flow lists `[a, b]`, and block lists
  (`key:` followed by `- item` lines). Anything else (nested maps, `|`/`>` scalars, anchors) is an issue, the field
  is ignored, the raw block is kept, and the state is `partial`. Keys are case-insensitive.
- Recognised keys: `title`. Dates: `published`/`date` (type `published`), `created` (type `created`),
  `updated`/`modified` (type `modified`, kept in `otherDates`, never the source date). Tags: `tags`/`tag`/`keywords`.
  Authors: `author`/`authors`/`by`. Classification: `authorship: owner|other`. Exclusion: `exclude`/`glassbox-exclude`.
  Quotation: `source`/`quoted-from`/`attribution`. Unknown keys stay only in `rawFrontMatter`.
- Title: front matter, else the first ATX `# ` heading (left in the body), else the file name without extension.
- Source date precedence: `published`, then `date`, then `created`. A date-only value (`2019-11-06`) is precision
  `day` and stored as that local calendar date at 12:00 local time, so no time zone moves it to another day. An
  unparseable date is an issue and leaves the date unknown, never import time or `fileModified`.
- `ai-generated` in the tags sets `excluded` and `sourceClassification: "other"`.

### D4. Provenance store (`src/provenance/`)

One document per workspace, written as one unit. Folder: `.glassbox/provenance.json`. Browser-only:
`localStorage["glassbox.provenance.v1"]`, stamped with `workspaceId`. Created and scoped in `useStorageBackend` exactly
like the book store (guarded by the workspace scope, so a disconnected or stale workspace cannot write).

```ts
interface ProvenanceDoc {
  schema: 1;
  revision: number; // incremented on every commit
  workspaceId?: string;
  records: Record<string /*noteId*/, ImportRecord>;
  tombstones: Tombstone[];
  [unknown: string]: unknown; // kept on rewrite
}
interface ImportRecord {
  noteId: string;
  state: "pending" | "saved";
  source: {
    path: string;
    name: string;
    size: number;
    bytesFingerprint: string;
    fileModified: string | null;
  };
  importedAt: string; // Glassbox's own time. Never shown as a source date.
  importedRevision: string; // content fingerprint of the note as written
  sourceDate: TypedDate | null;
  otherDates: TypedDate[];
  titleOrigin: SourceRecord["titleOrigin"];
  rawFrontMatter: string | null;
  metadataIssues: string[];
  conversions: string[];
  seenSourceFingerprints: string[]; // source revisions the owner already decided on (Keep current)
  authorship: Authorship;
}
interface TypedDate {
  value: string;
  type: "published" | "created" | "modified";
  origin: string;
  precision: "day" | "instant";
}
interface Authorship {
  classification: "owner" | "other" | "unknown";
  declaredAuthors: string[]; // as written in the source, never normalised
  origin: "source metadata" | "owner declaration" | "none";
  conflicts: string[]; // e.g. 'authorship: owner, but tagged ai-generated'
  quotation: string | null;
  metaRevision: number; // starts at 1, +1 on any change to this object
}
interface Tombstone {
  noteId: string;
  revision: string;
  metaRevision: number;
  deletedAt: string;
}
```

- `ProvenanceStore`: `load(): Promise<ProvenanceDoc>` (missing means an empty doc at revision 0; malformed means a
  visible error and import is disabled, never an empty overwrite) and
  `commit(expectedRevision, mutate): Promise<ProvenanceDoc>`. Commit re-reads, refuses with `ProvenanceConflict` if
  `revision !== expectedRevision`, otherwise writes `revision + 1`. Callers reload and re-apply on conflict, at most 3
  times, then surface the failure. Wall-clock time never decides between two documents (criterion 6, 12).
- Tombstones: deleting a note in Glassbox appends `{noteId, revision, metaRevision}`, then removes the note. A note
  that later reappears with a tombstoned `(noteId, revision)`, from a stale sync replica for example, cannot revive
  evidence. `evidenceStatus` checks tombstones first. Cap at 2,000 entries, dropping the oldest (documented limit).
- Notes never written by import have no record. They are legacy: authorship unknown, ordinary search eligibility,
  `metaRevision` 0. Missing metadata never excludes a note and never implies owner authorship.

### D5. Unknown source dates on the note itself

`Note` gains `dateUnknown?: true`, serialised as `createdAtUnknown: true` only when set (the same emit-only-when-present
rule as `format`). An imported note with no source date gets `createdAt = importedAt` (so storage, sorting and old
code stay valid) and `dateUnknown: true`. Then:

- `yearKeyOf` returns `UNDATED` and `monthDayOf` returns `""`, so the rail shows it under the existing Undated group
  rather than under the import year.
- `router.ts` `basisTime` returns null for `dateUnknown` notes when the basis is `created`, so a date question never
  places it in a period (the AI 01 rule for unreadable dates).
- With a known source date, `createdAt` is that date. `updatedAt` is import time.

The type and origin of the date live in the provenance record, not the note.

### D6. Preview (`preview.ts`): identity, duplicates, conflicts

The preview builds `PreviewRow[]` and writes nothing. Identity rules, in order (the first match wins):

1. **Cannot read**: `readable.ok === false`. Not selectable.
2. **Glassbox file with an id in the library**: same title, body and tags means **Already imported** (not
   selectable). Otherwise it is a **changed source** (rule 6).
3. **Exact duplicate in this selection**: same `bytesFingerprint` as an earlier row. **Needs review**, "Exact duplicate
   of <path> in this selection", action Skip, not selectable.
4. **Already imported**: a `saved` record has this `bytesFingerprint` and its note exists. Or the content fingerprint
   (D7) of title and body equals a library note's. The row names that note.
5. **Previously deleted**: a tombstone matches a record for this source path or fingerprint. **Needs review**,
   "You deleted the note imported from this file", unselected by default.
6. **Changed source**: a `saved` record has the same `source.path` (or the same Glassbox id) but a different
   fingerprint that is not in `seenSourceFingerprints`. **Needs review**, with actions **Update note**,
   **Keep current** and **Skip**; the default is Skip and the row is unselected. When the note's current revision
   differs from `importedRevision`, the row also says "Edited in Glassbox since import. Updating replaces those
   edits." A newer `fileModified` changes nothing about this (criterion 6).
7. **Pending record**: a `pending` record for this path. Reuse its `noteId` (that is what makes retry idempotent).
   Status follows the remaining rules.
8. **Needs review** otherwise if any apply: `metadataIssues.length > 0` or the state is `unclosed`/`partial`
   ("Metadata needs review"); `authorship.conflicts.length > 0` ("Conflicting authorship"); the title equals a library
   or selection title while the content differs ("Same title as <note>. Imported as a separate note"); empty body.
   Unselected by default. The owner can select it (import as shown) or Skip.
9. **Excluded**: `excluded`. Unselected by default. Selecting imports it as a readable note that keeps
   `ai-generated` or `no-ask` and stays out of Ask.
10. **Ready**: everything else. Selected by default.

Titles never establish identity. A new note gets `createId()`. A Glassbox file whose id is not in the library keeps
its id.

Per-row owner controls (detail panel):

- **Authorship**: Owner-authored, Other author, Unknown. Choosing one records `origin: "owner declaration"` and
  clears `conflicts`. Declared author names are kept as written in the source.
- **Keep out of Ask**: adds the `no-ask` tag.

### D7. Revision-aware evidence (`evidence.ts`, `tfidf.ts`)

- `fingerprint(text)`: NFC-normalise, convert CRLF and CR to LF, then hash with a 64-bit FNV-1a computed as two
  32-bit lanes. Output is 16 hex characters. It is synchronous and not cryptographic; this is documented, because
  it identifies a revision, it does not authenticate one.
- Content revision: `fingerprint(title + "\n\n" + body)`. Tags are not part of it: exclusion is checked separately.
- `Chunk` gains optional fields, so chunks saved before this still type-check:
  - `revision`
  - `metaRevision`
  - `chunker: "para-v1"`
  - `locator: { start: number; end: number }`: UTF-16 offsets into the normalised body, covering the paragraph
    before whitespace collapse.
  - `spanHash`: `fingerprint(chunk.text)`.
  - `chunkNote` normalises line endings before splitting, so CRLF bodies chunk the same as LF.
- `metaRevision` comes from the provenance record, or 0 when there is none. Pass it into indexing as an optional
  `ReadonlyMap<noteId, {classification, metaRevision}>` on `createIndex`/`route` (the bench adapter keeps working
  without it). `route` sets `CandidateDecision.authorship` from it, `"unknown"` for legacy notes.
- `evidenceStatus(chunk, notesById, doc): "current" | "changed" | "deleted" | "excluded" | "legacy"`. Checks run
  in this order: tombstoned `(noteId, revision)` or missing note is `deleted`; an excluded tag is `excluded`; a
  chunk with no `revision` is `legacy`; a different content revision, different `metaRevision`, or
  `locator`/`spanHash` no longer matching the current body is `changed`. Otherwise `current`. A mismatch is never
  resolved by searching for a similar passage.
- The UI applies it to saved answers (`CandidateCard`, and any legacy source list in `ChatMessage`):
  - **changed**: keep the stored quote and add "This note has changed since this answer. The quoted version isn't
    kept." Open the note as "Open current version", with no passage highlight.
  - **deleted**: hide the quote. Show "The note this came from was deleted." No link.
  - **excluded**: hide the quote. Show "This note is now kept out of Ask."
  - **legacy**: render as today.
- Exclusion: `EXCLUDED_TAGS = new Set(["ai-generated", "no-ask"])`. `answerable()` uses it, and
  `useNotes.PROVENANCE_TAGS` includes both, so a body edit never drops an exclusion. Exclusion changes already rebuild
  the index, because it is derived from `notes`. Add a test that says so.

### D8. Running the import (`run.ts`)

Import runs only after **Import selected**. Steps:

1. **One provenance commit** adds a `pending` record for every selected row, with the `noteId` it will use.
   - If the commit fails, nothing is written: "Couldn't record the import. Nothing was saved."
2. **Notes are written** one at a time through a new `useNotes` method,
   `importNotes(notes, onResult): Promise<void>`.
   - It uses the same store and per-id write serialisation as edits, and does not go through the 500 ms debounce.
   - A note is added to app state only after its `put` resolves. A failed note never appears in the list, the
     index or Ask.
   - Write failures are classified as `quota` (QuotaExceededError), `permission` (NotAllowedError, SecurityError)
     or `other`.
   - **Update note** writes the existing id. If that note has a queued or in-flight edit, wait for it first, then
     overwrite. The owner chose this in the preview.
3. **One provenance commit** marks the saved rows `saved` with `importedRevision`, applies "Keep current" by
   appending the source fingerprint to `seenSourceFingerprints`, and increments `metaRevision` when an Update changes
   authorship. Records of failed notes stay `pending` with their `noteId`.
4. **On load, provenance is reconciled with the notes.**
   - A `pending` record whose note exists and whose revision equals the planned one becomes `saved`. This covers a
     crash between steps 2 and 3.
   - A `pending` record without a note stays pending. Its note is not in the corpus and is never shown as imported.

`ImportReport`: per row `{path, outcome: "saved" | "skipped" | "failed" | "pending", reason?}`, plus counts.

- **Retry failed files** re-runs steps 1 to 3 for failed rows only, with the same note ids, and never re-selects a
  saved row.
- **Close import** dismisses the report. Saved notes stay; failed and pending rows stay unsaved.

Re-importing an unchanged selection after success is all "Already imported" and writes nothing: no store write and
no provenance commit.

### D9. UI (`ImportDialog.tsx`)

**Entry.** Add **Import Markdown** to `NewNoteMenu`, below the existing items. It is disabled with a reason when
provenance failed to load or the workspace is not writable.

**Dialog.** A modal dialog, following the modal patterns already used in `SettingsModal` and `ConfirmDialog`: focus
trap, Escape cancels, focus returns to the menu button. It has four phases: **choose**, **reading** (progress),
**preview** and **report**.

**Preview layout (from the mockup).**

- **Eyebrow:** "Import Markdown · Preview only".
- **Heading:** "Keep the writing. Keep its context."
- **Destination line:** "N selected files → destination: <workspace label> (local folder | this browser)".
- **Fixed line:** "Original files will not be changed. Nothing has been saved yet."
- **Table:** a real `<table>` with columns Source, Status, Source date, Authorship and Action.
  - The Source cell holds a checkbox, the name, and a one-line reason under it.
  - Status is a text badge using exactly the spec's vocabulary.
  - Source date shows the date, with "Published · front matter" (type · origin) under it. A missing date shows
    "Unknown", with "Import time kept separately" under it.
- **Detail panel** for the focused row:
  - title and its origin;
  - source date with type and origin;
  - declared authors and declaration source;
  - authorship radio group;
  - Keep out of Ask;
  - conversions;
  - for changed sources, the Update note / Keep current / Skip radio group;
  - "Inspect original", a `<details>` showing the raw front matter in `<pre>`.
- **Notice:** "Excluded notes stay out of Ask. Remote images are not fetched during import; HTTP(S) images may contact
  external hosts when later read." The image sentence shows only when some row has `remoteImages > 0`.
- **Footer:** "<n> ready and selected · <n> need review · <n> excluded · <n> already imported" and "Only successfully
  saved imports become searchable.", then **Cancel** and **Import selected (n)**, which is disabled at 0.

**Report.**

- **Heading:** "Import finished" or "Some notes were not saved".
- **Counts:** "Saved n · Skipped n · Failed n".
- **When anything failed:** "Some notes were not saved. Review failures before retrying."
- **Per-file list:** each file with its outcome and reason, then **Retry failed files** (only when failures exist)
  and **Close import**.
- Pending rows read "Not saved yet". They are never described as imported.

**Live region.** One polite region announces "Reading 12 of 40 files", "Saving 12 of 40 notes" and the result.
Updates are throttled to every 10 items or 1 second. Focus moves only on phase change, to the phase heading.

**Responsive.** Below 768px the table becomes a list of row cards, and the detail panel follows the focused card.

**Colophon.** `NoteColophon` adds a provenance line for imported notes: "Imported from <path> · Source date: <date or
Unknown> (<type> · <origin>) · Authorship: <classification> (<declaration source>)". There is no provenance UI for
legacy notes.

**Self-attribution.** When an Ask question uses first-person authorship ("I wrote", "did I write", "my own words")
and any shown candidate is not owner-classified, add the limitation: "Glassbox doesn't verify who wrote a note.
<n> of these passages have no owner-authorship declaration." It never filters by authorship.

## Validation

- Unit tests for every module in `src/import/` and `src/provenance/`, covering:
  - every status and identity rule;
  - malformed, unclosed and partial front matter;
  - BOM, CRLF, lone CR and NFC versus NFD text;
  - day-precision dates across time zones;
  - commit conflicts;
  - tombstones;
  - pending reconciliation;
  - retry idempotency (no duplicate ids, no saved row retried);
  - quota and permission failures on both backends.
- `markdown.test.ts`: the `createdAtUnknown` round-trip, and that existing files serialise byte-identically.
- `useNotes` tags tests: front-matter-only tags and `no-ask` survive a body edit (criterion 7).
- Evidence tests: edit, delete, exclude and an authorship change each invalidate, the last with the body unchanged.
  Delete-then-reappear with the same revision stays `deleted`. A CRLF↔LF body change does not invalidate.
- `ImportDialog.test.tsx`: Cancel writes nothing (spy on every store and on the provenance store); the four statuses
  render; selecting and deselecting; owner declaration; changed-source actions; the partial-failure report; Retry
  failed files; Close import.
- Stories for the ImportDialog preview, report-with-failures, empty and mobile states.
- `e2e/import.spec.ts` (browser-only workspace): use `setInputFiles` with four synthetic files: a dated essay, an
  undated fragment, malformed front matter, and a repeated copy. Then preview, import, check the report, confirm the
  notes appear, and confirm a re-import is all Already imported.
- `npm run eval:retrieval`: no metric change against `tfidf-503b0c8-20261220-dev`, since the fixtures have no
  imports.
- `npm run bench:bundle`: initial-route growth at most 2 KB gzip. Anything larger means something leaked out of the
  lazy chunk.

## Non-negotiables

- No write before **Import selected**. No write handle to any source. Nothing fetched from the network.
- Every metadata problem is visible. Nothing is silently dropped, inferred or normalised in the original.
- A title never establishes identity. A timestamp never authorises an overwrite.
- A failed or pending note is never in the index, never counted as saved, and never described as imported.
- Authorship comes only from explicit source keys or an owner declaration. Archive membership, folder names and
  the file system never set it.
- Evidence never re-targets to a similar passage.
- No `any`, erasable TypeScript only, and no new dependencies.

## Build notes

(Filled in by the build.)
