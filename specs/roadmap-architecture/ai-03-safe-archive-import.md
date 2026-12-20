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

### Deviations, with reasons

1. **`src/provenance/lazy.ts` was added.** It holds `lazyProvenanceStore()` and `provenanceOps()`. Every `ProvenanceStore` call is already async, so parsing, serialising, commit-with-retry, `reconcilePending` and `withTombstone` (`store.ts`) load on first use as their own chunk (`store-*.js`, 1.37 KB gzip). That keeps them out of the initial route. The first `load()` at boot pulls the chunk in. Evidence status, fingerprints and the colophon stay eager, as D2 requires.
2. **`ImportRecord.previous`** holds the record a pending Update replaces. A failed or interrupted update restores it in `reconcilePending`, so a note never shows provenance it doesn't have.
3. **`SourceRecord.authorshipConflicts`** carries conflicts found while reading, such as `authorship: owner` together with `ai-generated`. The preview then reports them as "Conflicting authorship" without re-deriving them.
4. **The self-attribution limitation says "has" when N = 1** ("1 of these passages has no owner-authorship declaration").
5. **`put`/`remove` on the localStorage notes store now throw** on quota and other failures instead of swallowing them. Without this, criterion 10 can't report a per-file quota failure on the browser backend. Existing callers already catch.
6. **The workspace scope wrappers don't add a write block of their own** for provenance. `scopeProvenanceStore` uses the same guard as the book store (a stale workspace throws `StaleWorkspaceError`), exactly as D4 asks. Writability is decided once in the UI (see 15).
7. **"Import selected (n)" counts every row that will act.** That means rows that will write, plus changed rows set to Keep current, which records the source revision and writes no note. Only checked writable rows would undercount what the button does.
8. **The Action column shows the action text plus a "Review" button.** The button opens the detail panel and focuses its heading. The detail panel sits beside the table at 992 px and up. Below 768 px the table renders as cards (`data-label`), and the detail opens in a row right after the focused one.
9. **A choose phase opens the dialog**, with "Choose files" and "Choose a folder". The mockup starts at the preview, but something has to pick the files. Folder picks skip hidden and non-Markdown files, and the footer counts them as "N other files ignored". A file picked on its own is always read, so a non-Markdown file shows as Cannot read rather than vanishing.
10. **The footer adds "· n cannot read"** when any row couldn't be read, so the summary accounts for every picked file.
11. **On a changed row, the checkbox toggles between Update note and Skip.** Keep current is chosen in the detail panel.
12. **CandidateRow ("Candidates checked") also shows evidence states**, not only CandidateCard. Otherwise a deleted note's text would still be visible inside the disclosure.
13. **ReasoningDisclosure and ChatMessage show no date for a `dateUnknown` note**, since `createdAt` holds the import time.
14. **The Import Markdown menu item uses `aria-disabled` with a visible reason** ("Import is unavailable: …") instead of `disabled`. That keeps it reachable, and its reason readable, by keyboard and screen reader.
15. **Import is unavailable** in three cases:
    - when the provenance document failed to load ("the import record couldn't be read.");
    - when the workspace can't be written ("this workspace can't be written to.");
    - while the document is still loading.

    It is hidden entirely when there is no provenance store. Only tests that render `AppReady` by hand have no store.

16. **Escape and the backdrop don't close the dialog while it is saving.** Closing mid-write would leave the report unseen. On the report, the backdrop doesn't close it either, so a stray click can't dismiss the per-file results. Close import does.
17. **Status badges lay their translucent tint over `--color-surface`.** On the focused (raised) row the tint otherwise dropped the Ready badge to 4.11:1. The Storybook axe gate caught it.

### Decisions the contract left open

- **A pending new note whose file exists** settles to `saved` on the next load. One found only in a later batch of notes stays pending until the next load. It is never shown as imported early.
- **`keepOutOfAsk` only adds `no-ask`.** A source with `exclude: true` or `glassbox-exclude: true` becomes a `no-ask` tag too, so there is one exclusion mechanism for the router and for evidence.
- **A source fingerprint in `seenSourceFingerprints`** (the owner chose Keep current) shows as Already imported.
- **A Glassbox file whose id matches a tombstone** needs review. If the owner selects it, it is imported under a new id, so deleted evidence can never come back under its old identity.
- **Imported tags come from front matter only.** Hashtags in the body are left as text, and `mergeTags` keeps `no-ask`/`ai-generated` (`PROVENANCE_TAGS`) through later edits.
- **An Update without a source date keeps the note's existing `createdAt`.** A Glassbox file keeps its id and gets `updatedAt = importedAt`.
- **Report outcome `pending` reads "Not saved yet"** and counts with the failures for Retry failed files.
- **Dates:** a day-precision source date is stored at local 12:00. The preview shows "Unknown" with "Import time kept separately" for undated rows. The rail files undated notes under "Undated".

### Measured

- **Initial route (`npm run bench:bundle`, no `--update`):** 159452 → 163521 B gzip, **+4069 B. That is over the 2 KB budget.**
  - Nothing from `src/import/` or the dialog is in it. The lazy chunks are:
    - `ImportDialog-*.js` 10.71 KB and `.css` 1.94 KB gzip;
    - `store-*.js` 1.37 KB gzip.
  - Moving the store behind `import()` saved 570 B (4639 → 4069).
  - The remainder is code the contract puts on the boot path. Minified additions:
    - `useProvenance` 1.4 KB;
    - `evidence.ts` 1.1 KB;
    - App wiring 1.1 KB;
    - `useNotes` `importNotes`/`beforeRemove` 0.8 KB;
    - the menu item 0.7 KB;
    - copy 0.6 KB;
    - the colophon line 0.6 KB;
    - router and tfidf evidence identity 0.8 KB;
    - CandidateCard/Row 0.6 KB;
    - CSS about 0.1 KB.
  - Getting under 2 KB would mean lazy-loading boot-time evidence checks, which D2 rules out. This needs an owner decision: accept with `--update "<reason>"`, or name what to defer.
- **`npm run eval:retrieval`** against `tfidf-503b0c8-20261220-dev`: no metric change.
  - Recall@5 0.738, MRR 0.682, false-answer 0.423, false-refusal 0.452, ambiguous answered 0.583 and valid citations 1.000 are all identical to the comparator.
  - The gate is "Not evaluated" (supported-cases-retained), unchanged from AI 01.
- **Vitest:** 136 files, 1917 tests, all passing.
- **Storybook (`npm run test:storybook`, axe as error):** 8 files, 40 tests, all passing. `build-storybook` succeeds.
- **Playwright:** `e2e/import.spec.ts` passes, and so do `rail`, `editor`, `library`, `ask` and `favicon`.
  - The darwin visual snapshots are unchanged: the menu item only appears with the menu open, and the colophon line only appears on imported notes. Linux baselines are untouched.
  - In one full parallel run, three poem tests in `editor.spec.ts` (382, 397, 422) hit the 30 s timeout under load. They pass on rerun, alone and with `rail`/`editor`/`import`.
- **oxlint:** 21 warnings, unchanged.

### QA traceability (spec acceptance criteria → tests)

1. **Non-writing preview; Cancel changes nothing.**
   - `ImportDialog.test.tsx`: "writes nothing to any store when the owner cancels after previewing" (spies on the notes, books, conversations and provenance stores) and "Escape cancels without writing".
   - `run.test.ts`: "writes nothing by default".
   - `e2e/import.spec.ts`: localStorage is null while previewing.
2. **Ordinary Markdown imports; bad metadata is reported.**
   - `source.test.ts`: title fallbacks, unclosed and partial blocks, unreadable dates.
   - `frontmatter.test.ts`: all 8 tests.
   - `preview.test.ts`: "8. metadata problems…".
   - `ImportDialog.test.tsx`: "renders every status…" and "shows the raw metadata block behind Inspect original".
3. **Typed source dates; unknown stays unknown.**
   - `source.test.ts`: "prefers published over date over created", "keeps the file date but never uses it as the source date" and "reads a full timestamp as an instant".
   - `run.test.ts`: "keeps the source date as createdAt and marks undated notes".
   - `markdown.test.ts`: the `createdAtUnknown` round-trip, and byte-identical output for dated notes.
   - `groupByYear.test.ts`: Undated.
   - `ImportDialog.test.tsx`: "shows an undated source's date as unknown…".
   - `provenanceSurfaces.test.tsx`: the provenance line.
4. **Destination and conversions shown first; originals never touched.**
   - `ImportDialog.test.tsx`: "…names the destination" and "warns about remote images only when there are some".
   - `source.test.ts`: BOM and CRLF conversions are listed; "never NFC-normalises the body"; "counts HTTP(S) images without fetching them".
   - No write handle exists: `readSource` takes a `File`.
5. **Idempotent re-import; duplicates kept apart from same-title files.**
   - `preview.test.ts`: rules 2, 3 and 4, plus "a title is never identity".
   - `run.test.ts`: "re-importing the same selection writes nothing at all".
   - `e2e/import.spec.ts`: the re-import is all Already imported, and the in-selection copy is reported as an exact duplicate.
6. **Changed source: update, keep or skip; timestamps never authorise.**
   - `preview.test.ts`: "6. a changed source defaults to skip… ignores newer file dates" and "6. … kept current … not asked about again".
   - `run.test.ts`: Update, Keep current, and a failed Update.
   - `ImportDialog.test.tsx`: "offers Update note, Keep current and Skip…".
7. **Tags and exclusions survive edits.**
   - `useNotes.import.test.ts`: "keeps front-matter-only tags and no-ask after a body edit" and "keeps no-ask even when the body once spelled it as a hashtag".
8. **Evidence identity and authorship.**
   - `tfidf.test.ts`: locator, CRLF, revision and metadata-revision stamps.
   - `evidence.test.ts`: FNV vectors, NFC/NFD, edit, delete, title edit, an authorship change with the body unchanged, no re-targeting, span hash.
   - `source.test.ts`: "never sets authorship from author names alone" and the authorship, quotation and conflict tests.
   - `preview.test.ts`: "records the source's declared authorship without guessing from names".
   - `router.provenance.test.ts`: authorship decisions, never filtering by authorship, and the self-attribution limitation.
   - `ImportDialog.test.tsx`: "records an owner declaration as such".
   - `run.test.ts`: the owner's authorship is recorded.
9. **Excluded notes stay out of Ask but remain readable.**
   - `router.provenance.test.ts`: `no-ask` is excluded, and the index is rebuilt when exclusion changes.
   - `evidence.test.ts`: "is excluded once the note is tagged no-ask or ai-generated".
   - `preview.test.ts`: "9. an excluded source is importable but not selected".
   - `provenanceSurfaces.test.tsx`: an excluded or deleted citation hides its quote; a changed one keeps it with "Open current version".
10. **Per-file failures, retry, close.**
    - `run.test.ts`: quota and permission per row, retrying only failures with the same ids, "leaves rows with no write result pending, never saved", and the commit-failure paths.
    - `useNotes.import.test.ts`: permission, quota, and a queued edit written first.
    - `ImportDialog.test.tsx`: "reports saved, skipped and failed per file…", "Retry failed files…", "Close import…" and "announces the result politely".
    - `ImportDialog.stories.tsx`: ReportWithFailures.
11. **Reconnect and fallback keep the same rules; pending, saved and failed are distinct.**
    - `store.test.ts`: folder and local stores, stale revisions, a document stamped for another workspace, revoked permission, quota.
    - `preview.test.ts`: "7. reuses a pending record's id".
    - `run.test.ts`: "a new preview after a failure reuses the pending id".
    - `provenanceSurfaces.test.tsx`: the menu item is disabled, with its reason, when the workspace can't be written.
12. **Fail closed after interruption; deletion survives.**
    - `store.test.ts`: the reconcile tests, conflict retry, and tombstone cap.
    - `evidence.test.ts`: "stays deleted when a tombstoned note reappears at the same revision" and "is changed when the located passage no longer matches its hash".
    - `useNotes.import.test.ts`: `beforeRemove` "runs before the store removes the note" and "still deletes when recording the deletion fails".
    - `preview.test.ts`: "5. a file whose imported note was deleted needs review".

### Known limits

- `e2e/import.spec.ts` couldn't run on the default port here, because another project's dev server held 5199. It ran through a throwaway config on 5299 with the same settings. The spec itself is unchanged.
- The Mobile story sets `globals.viewport` to `mobile1`. The vitest browser runner may not resize to it, so the card layout is enforced by CSS and the e2e viewport, not by that story.

### Review fixes

Five issues came back from code review. Each fix has a test that fails without it. I confirmed that by reverting each fix and running its test.

1. **A pending record whose note exists was overwritten silently.**
   - **Problem.** Rule 7 reused the record's id without checking the library. The row then planned as `new` and wrote over the note.
   - **Fix in `preview.ts`.** When a pending record's note is already in the library, the row is now judged as a note written from that path:
     - If the note is unchanged since import, it reads **Already imported**.
     - Otherwise it goes through `changedSource` with `editedSinceImport` forced to true. It then defaults to skip, and choosing Update plans as `update`.
   - **Fix in `useNotes`.** It now exposes `loaded`, which turns true only when `list()` resolves. `status` is still "ready" on the first batch.
   - **Fix in App.** It passes `loaded` to `useProvenance`. The settle therefore sees every note, including ones in later folder batches, so `RECORD_LATE`'s promise holds.
   - **Retry.** A settle that fails clears `reconciledFor`, so the next change to the notes or the record tries again. No timer retries a store that keeps failing.
   - **Accepted race.** A retry can overlap an import run. Both commit through `commitWithRetry` against the current revision, and `reconcilePending` only touches records that are still pending. The worst case is that a record the run is about to settle gets settled by the retry first, to the same state.
   - **Tests in `run.test.ts`**, in "a pending record whose note was written":
     - "is a changed source, edited since import, when the note was edited". This one fails without the fix.
     - "reads as already imported when the note is as written". This is a regression guard; rule 4's same-words check already catches this case.
   - **Tests in `useProvenance.test.ts`:**
     - "waits until every note is loaded, not just the first batch"
     - "tries again after a settle that failed"
     - `useNotes: loaded` "stays false after the first batch until the whole list is read"

2. **Two Glassbox files with one id, neither in the library.**
   - **Fix.** `buildPreview` tracks the Glassbox ids already used in the selection. A later file with the same id is now **Needs review**, "Same Glassbox id as <path>". It is not selectable and is never given a new id silently. The rule sits after rules 2–3, so a file whose id is already in the library is still judged against that note.
   - **Test in `preview.test.ts`:** "3. two Glassbox files with one id, not in the library: the second waits".

3. **Update dropped the note's exclusion and verse format.**
   - **Data.** `PreviewRow.changed` now also carries:
     - `keptOutOfAsk`: the note is excluded now.
     - `tagsOrFormatDiffer`: the note's tags, ignoring the exclusion tags, or its format or exclusion differ from what the file gives.
   - **Choice.** `defaultChoice` starts Keep out of Ask on when the note is excluded.
   - **Writing.** For an update, `noteFor` keeps the existing note's `format` and any of its `EXCLUDED_TAGS`. Its other tags come from the file, as before.
   - **Warning.** When tags or format differ, the row adds a review reason, and the detail panel shows it under the change choice: "Tags or format changed in Glassbox. Updating keeps the note's format and Keep out of Ask; its other tags come from the file." The copy is `TAGS_OR_FORMAT` in `preview.ts`.
   - **Test in `run.test.ts`:** "Update keeps the note's verse format and Keep out of Ask".

4. **Undated imports showed their import date.**
   - **Fixes:**
     - `fullDateOf` returns "" for `dateUnknown`. That covers the rail's search results and BookStage's chapter foot.
     - `searchNotes` sorts these notes with the undated notes, last.
     - `buildSpines` shelves them in an "Undated" volume after every year. A book's position now ignores undated chapters.
     - `ChatPanel`'s archive line leaves them out of the year span but still counts them.
   - **Other paths checked by grep:**
     - Already correct: NoteColophon, ChatMessage, ReasoningDisclosure, `groupByYear`/`monthDayOf`, the router's `basisTime`, `collectionOrder` (which goes through `yearKeyOf`).
     - Ordering only, never displayed: `useNoteNeighbours` and the `useNotes` sort.
   - **Tests:**
     - `searchNotes.test.ts`: "gives nothing for an import whose source had no date" and "sorts an import with no source date after dated notes".
     - `shelf.test.ts`: "shelves an import with no source date as Undated, after the years" and "stands a book by its dated chapters…".
     - `ChatPanel.test.tsx`: "keeps an import with no source date out of the span".

5. **Answers asked before provenance loaded carried metaRevision 0.**
   - **Fix.** The question is queued. `handleSubmit` stores it in a ref, along with the workspace it was asked in, while `provenance.status` is "loading". An effect answers it once the status is ready, none or error, and drops it if another workspace is open by then.
   - **Why this option.** It is the least intrusive. The record is one small file, so the wait is normally shorter than a frame. Nothing is disabled and no Loading state flashes. A disabled composer would have flashed on every boot.
   - **Not queued.** Help is not queued, because it cites nothing.
   - **Ref, not state.** The queue is a ref because state set in an effect would have added an oxlint warning.
   - **Test.** `App.provenanceLoad.test.tsx` holds `load()` open and asks a question, then checks two things: nothing is routed while the record loads, and once it resolves, the answer is routed with the note's authorship (metaRevision 3).

**Measured after the fixes:**

- typecheck is clean, oxlint shows 21 warnings, and format check passes.
- vitest: 138 files and 1930 tests pass. The first full run had 7 timeouts under load, in App-level tests unrelated to these files. The next two full runs were green.
- storybook: 8 files, 40 tests.
- `e2e/import.spec.ts`: 1 passed, run on port 5299.
- **Bundle.** The initial route is 163670 B gzip, up 4218 B from 159452 and 149 B more than before the review. That growth comes from the queue, the `loaded` flag and the date fixes on the boot path. It will be accepted with `--update` after review.
- **Eval.** I did not re-run `eval:retrieval`: none of these fixes touch `tfidf.ts`, `router.ts` or the index.
