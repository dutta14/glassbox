# Notes 01 — workspace boundary and safe adoption (issue #29): architecture contract

Source of truth: `specs/roadmap/notes-01-adopt-the-existing-archive.md` (12 acceptance criteria) and the UI
proposal `specs/roadmap/images/notes-01.png`. This contract fixes the decisions the spec leaves open. Follow it exactly.

## Today (verified in code)

- `NotesStore` (`src/storage/fileSystemStore.ts`, `localStorageStore.ts`), `BookStore`, `ConversationStore` are chosen in
  `src/hooks/useStorageBackend.ts`. Folder layout: `<root>/notes/*.md`, `<root>/books/*.json`, `<root>/chats/*.json`.
  Browser data: localStorage `glassbox.notes.v1`, `glassbox.books.v1`, `glassbox.conversations.v1` (JSON arrays).
- Problem to remove: `connectFolder`/`reconnectFolder` silently call `mergeStores(local, folder)`, `disconnectFolder`
  merges the folder into the browser, and a disconnected/denied/needs-reconnect folder falls back to browser notes.
  All three are exactly the implicit ownership this milestone forbids.
- No save-status UI exists. Criterion 10 needs one.

## Vocabulary

- **Workspace**: one folder with `.glassbox/workspace.json`. **Browser-only workspace**: the legacy localStorage data,
  used as a workspace only by explicit choice (and always when the browser has no folder support).
- **Source**: a place unscoped data was discovered. `sourceId` is one of `"folder"`, `"browser-notes"`,
  `"browser-collections"`, `"browser-conversations"`. Browser sources are always unscoped.

## New module `src/workspace/` (pure TypeScript, no React, injected handles, no globals beyond localStorage/crypto)

```
src/workspace/
  types.ts        shared types below
  manifest.ts     read/validate/write .glassbox/workspace.json
  discover.ts     read-only inventory of the folder and browser sources
  plan.ts         AdoptionPlan model, conflict detection, validatePlan()
  backup.ts       write + verify the recovery copy
  journal.ts      .glassbox/adoption-journal.json read/write/update
  adopt.ts        runAdoption(), resumeAdoption()
  scope.ts        WorkspaceScope, guard, scoped store wrappers
  checksum.ts     sha256Hex(string|ArrayBuffer) via crypto.subtle
  *.test.ts       unit tests next to each file
src/test/memoryFs.ts   shared in-memory FileSystemDirectoryHandle fake (extract/extend the one in fileSystemStore.test.ts;
                       supports nested dirs, values(), removeEntry, getFile().text()/arrayBuffer(), createWritable,
                       isSameEntry, failure injection: failNextWrite(error), quota error, permission denial)
```

### types.ts

```ts
export const WORKSPACE_SCHEMA = 1;
export interface WorkspaceManifest {
  schema: 1;
  workspaceId: string;
  name: string;
  createdAt: string;
  [unknown: string]: unknown;
} // unknown keys retained on rewrite
export type ManifestStatus =
  | { kind: "ok"; manifest: WorkspaceManifest }
  | { kind: "missing" } // folder not yet a workspace
  | { kind: "malformed"; detail: string }
  | { kind: "unsupported"; schema: unknown } // schema newer/unknown
  | { kind: "unreadable"; detail: string }; // permission / IO
export type SourceId =
  "folder" | "browser-notes" | "browser-collections" | "browser-conversations";
export interface ItemRef {
  sourceId: SourceId;
  kind: "note" | "collection" | "conversation";
  id: string;
  title: string;
  path: string;
  checksum: string;
  bytes: number;
  provenance: string;
} // e.g. "notes/walks-footbridge.md" or "localStorage glassbox.notes.v1[2]"
export interface CorruptRecord {
  sourceId: SourceId;
  path: string;
  reason: string;
} // NAMED, never skipped silently
export interface UnresolvedRelationship {
  sourceId: SourceId;
  fromKind: "collection" | "conversation";
  fromId: string;
  missingNoteId: string;
  where: string;
} // collection chapterIds/unnumberedIds/stories.startsAt, conversation source noteId
export interface SourceInventory {
  sourceId: SourceId;
  label: string;
  available: boolean;
  items: ItemRef[];
  corrupt: CorruptRecord[];
  unresolved: UnresolvedRelationship[];
  checksum: string; // checksum over sorted item checksums
  rawPayloads: RawPayload[];
} // exact bytes/strings needed for backup (not serialised into the journal)
export interface RawPayload {
  path: string;
  contents: string;
} // folder files by relative path; browser: the three raw JSON strings
export interface Conflict {
  id: string;
  noteId: string;
  between: SourceId[];
} // same note id in >1 unscoped source
export type Decision = "adopt" | "export" | "leave"; // per browser source; the folder source is always "this workspace"
export type ConflictResolution = "keep-existing" | "keep-both"; // keep-both: browser copy imported under a NEW id
export interface AdoptionPlan {
  destinationWorkspaceId: string;
  decisions: Partial<Record<Exclude<SourceId, "folder">, Decision>>;
  conflictResolutions: Record<string /*conflict id*/, ConflictResolution>;
}
export type PlanBlock = {
  code:
    | "undecided-source"
    | "unresolved-conflict"
    | "corrupt-in-adopted-source"
    | "ambiguous-relationship"
    | "no-backup"
    | "backup-unverified";
  sourceId?: SourceId;
  message: string;
};
```

### manifest.ts

`readManifest(root): Promise<ManifestStatus>`; `createManifest(root, name): Promise<WorkspaceManifest>` (new id via
`crypto.randomUUID()`); `writeManifest` preserves unknown keys. Never creates anything while reading. A malformed,
unsupported-schema or unreadable manifest must NEVER be replaced automatically; `createManifest` refuses (throws
`ManifestExistsError`) when a file exists. Only `.glassbox/workspace.json` and `.glassbox/adoption-journal.json` may be
written by this milestone outside `notes/ books/ chats/`.

### discover.ts (read-only; criterion 1, 2, 7)

`discoverFolder(root): Promise<SourceInventory>` reads raw bytes of `notes/*.md`, `books/*.json`, `chats/*.json` (not via the
lossy stores). Notes parsed with `parseNote` from `src/storage/markdown.ts` for id/title; files that fail to parse are listed in
`corrupt` with the file path. Books parse as collections (id, chapterIds, unnumberedIds, stories[].startsAt) → `unresolved` for
any referenced note id absent from the same folder. `discoverBrowser(storage = localStorage)` returns THREE inventories
(`browser-notes`, `browser-collections`, `browser-conversations`); record-level corruption names the array index; a wholly
unparseable key is one `corrupt` entry for that key. Conversations: collect `answer.sources[].noteId` as relationships; ids
missing from the browser notes are `unresolved` (not an error). **Discovery writes nothing, anywhere.** Test with a store that
throws on any write.

### plan.ts (criteria 2, 3, 6)

- `detectConflicts(inventories)`: same note id in more than one of {folder, browser-notes} ⇒ Conflict. Matching title/filename never matches.
- `validatePlan(inventories, plan, backupVerified)` → `PlanBlock[]`. Blocks: any browser source with data and no decision;
  any conflict without a resolution (only when browser-notes decision is `adopt`); a corrupt record in a source decided `adopt`
  (blocks only that source's plan; the writer can still `export`/`leave` it); a browser collection/conversation decided `adopt`
  whose referenced note is missing from the adopted notes or is a `keep-both` re-id'd id (ambiguous ⇒ blocks that source only);
  no verified backup. Empty array ⇒ confirmable. Sources with zero items need no decision.
- `leave` = retained untouched; `export` = included in the backup copy only, nothing written to the workspace; `adopt` = written
  into the workspace. The folder source needs no decision: folder membership is established by the manifest alone.

### backup.ts (criterion 3, 8)

`createBackup(destRoot: FileSystemDirectoryHandle, workspaceRoot, inventories): Promise<BackupResult>` writes
`glassbox-backup-<ISO timestamp with : replaced>/` containing `manifest.json` ({createdAt, files:[{path, sha256, bytes}]}), every
`rawPayload` under `folder/…` or `browser/…`. `verifyBackup(dir)` re-reads every file and compares sha256; returns per-file result.
Rejections, each a typed `BackupError` with `code` ("same-location"|"denied"|"quota"|"write-failed"|"verify-failed") and a
`message` ending in a recovery action: backup directory that is the workspace folder or inside it (use `isSameEntry` and
`resolve`) is refused; any failure leaves originals untouched and throws BEFORE any mutation. `QuotaExceededError` ⇒ "quota".

### journal.ts and adopt.ts (criteria 4, 7, 8, 9)

Journal at `<root>/.glassbox/adoption-journal.json`:

```ts
interface AdoptionJournal {
  schema: 1;
  workspaceId: string;
  startedAt: string;
  updatedAt: string;
  status: "in-progress" | "paused" | "complete";
  plan: AdoptionPlan;
  inventory: { sourceId: SourceId; itemCount: number; checksum: string }[];
  backup: { name: string; verifiedAt: string; fileCount: number } | null;
  operations: JournalOp[];
  accounting: { adopted: number; deferred: number; blocked: number };
} // every item is exactly one of these
interface JournalOp {
  id: string;
  sourceId: SourceId;
  itemId: string;
  kind: "manifest" | "note" | "collection" | "conversation";
  targetPath: string;
  checksum: string;
  status: "pending" | "done" | "failed";
  error?: string;
  reidFrom?: string;
}
```

`runAdoption({root, inventories, plan, backupDir})`: (1) recompute `validatePlan`; refuse if blocked; (2) verify the backup
again; (3) write journal with all ops `pending` and status `in-progress` BEFORE touching anything; (4) write manifest op first,
then each item op: write the file, read it back and compare checksum, mark `done` and persist the journal after EACH op;
(5) on any failure mark that op `failed` with the error, status `paused`, stop, leave everything already written in place and
**delete nothing anywhere (sources are never removed on success, failure, cancel or quota)**; (6) on success status `complete`.
Adopted browser notes keep name, body, dates, tags, `format`, and **unknown fields** (the `Note` type is open on read: carry the
raw record through; serialise via `serialiseNote` but append unknown scalar/array fields into frontmatter the same way the
existing code does for known extras — check `markdown.ts`; if a field cannot be represented losslessly, mark that op
`blocked-incompatibility` via the plan block `corrupt-in-adopted-source` rather than dropping it). `keep-both` copies get a new
id (`createId`) and `reidFrom` set. Existing destination files are NEVER overwritten: if the target path exists with a different
checksum, pick a free filename suffix `-2`, `-3`, and record it.
`resumeAdoption({root, inventories})`: loads the journal; re-discovers sources; **if any source checksum differs from the
journal inventory, returns `{kind:"sources-changed", changed: SourceId[]}` and writes nothing**; otherwise verifies each `done`
op still exists with the recorded checksum (changed ⇒ reported, not rewritten), skips `done` ops, retries `pending`/`failed`
(checks the target again so a write that actually landed is recorded, not duplicated), then finishes.
Specific errors for: denied permission (NotAllowedError), `unsupported`/`malformed` manifest, unreadable files. None of them
ever initialises an empty replacement workspace.

### scope.ts (criteria 5, 10, 11)

```ts
export interface WorkspaceScope { readonly workspaceId: string; readonly generation: number }
export interface WorkspaceGuard { current(): WorkspaceScope; advance(workspaceId: string): WorkspaceScope; isCurrent(s: WorkspaceScope): boolean }
export class StaleWorkspaceError extends Error {}
export const scopeNotesStore / scopeBookStore / scopeConversationStore = (store, scope, guard) => store
```

Wrappers delegate to the bound store (a write queued by workspace A still lands in A: the store was bound at creation), but
(a) `list()` results are discarded (throw `StaleWorkspaceError`) when `!guard.isCurrent(scope)` at resolution; (b) `onBatch` is
suppressed when stale; (c) each result is stamped so callers can assert provenance: add optional `scope` to returned lists
(`ConversationListResult`/`BookListResult` get `scope?: WorkspaceScope`). Conversations written get an optional
`workspaceId` field on the stored record (extend `Conversation` as `workspaceId?: string`); on `list`, a conversation whose
`workspaceId` is set and differs from the scope is excluded and counted in `skipped`. `advance()` runs on every store swap.
`useNotes`, `useBooks`, `useConversations` must drop async results that resolve for a non-current scope. The retrieval
index/search/Ask path must be keyed by `workspaceId + generation` and cleared on advance (find where the index is built in
`App.tsx`/hooks/engine; an Ask answer computed for a previous generation is never displayed). A test with two workspaces that
hold the SAME note id proves no read, search hit, collection lookup, conversation, or Ask result crosses.

## Integration (`useStorageBackend`, `App.tsx`, UI)

States added to `FolderState` or alongside it: `"adoption-review"` (a folder was picked/reconnected and needs adoption),
`"folder-unavailable"` replaces silent browser fallback for `needs-reconnect|denied|missing`.

1. `connectFolder`: pick → permission → `readManifest`. `ok` + no unscoped browser data that is undecided ⇒ open workspace.
   `missing` or undecided unscoped browser data ⇒ **do not switch stores and do not call mergeStores**; set `adoption` state
   `{root, inventories, manifestStatus}` and render the review. `malformed|unsupported|unreadable` ⇒ specific error panel with recovery actions
   (choose another folder, review details); never creates a manifest. Remove `mergeStores` from connect/reconnect/disconnect.
   Keep `mergeStores.ts` (tests) unless it ends up unused; if unused delete it and its test as part of this change.
2. Persist per-workspace decisions for `leave` browser sources in localStorage `glassbox.adoption-decisions.v1`
   (`{[workspaceId]: {[sourceId]: {decision, checksum}}}`): a left source does not prompt again until its checksum changes.
3. `needs-reconnect|denied|folder missing` ⇒ screen "Reconnect your folder" offering `Reconnect folder`, `Choose another folder`,
   and `Open Browser-only workspace` (explicit). The browser workspace is never an implicit fallback. When the browser is
   unsupported (no File System Access API) or the writer never connected a folder, the app opens the browser workspace as today.
4. `disconnectFolder`: forget the handle; do not copy folder notes anywhere; land on the same chooser screen.
5. The active workspace shows its identity in the existing storage control: folder name, or the exact label
   **"Browser-only workspace"** (change `NotesStore.label` for kind "local" from "This browser" — grep all uses and tests).
6. `AdoptionReview` component (`src/components/AdoptionReview.tsx` + `src/styles/AdoptionReview.css`, + `.stories.tsx` + tests)
   matching `specs/roadmap/images/notes-01.png`. Modal-less full-main panel; heading "Set up this workspace";
   text copy exactly as the spec's content contract: 'Set up this workspace', 'Review adoption', 'Create backup and adopt'
   (never "sync"), success 'Workspace ready. Original sources were kept.', error 'Adoption paused. Your original sources have not been removed.',
   buttons 'Resume adoption', 'Review backup', 'Choose backup location', 'Cancel'. Per-source table rows with counts, a segmented
   decision control (radio group: This workspace / Export for later / Leave untouched), conflict list with a per-conflict radio,
   unresolved relationships and corrupt records listed by name in a disclosure, a polite live region for progress, `role="alert"`
   on failure. 'Create backup and adopt' is `aria-disabled` + explained (not `disabled`) while blocked and announces why.
   Focus: on open, focus the heading (tabIndex -1); on failure, focus stays on the error summary; never steals focus during progress.
   Light/dark tokens from `src/styles/tokens.css` only; 44 px targets; reflow at 320 px. Strings pass the existing ban on
   cheerleading copy; no emoji.
7. Save status (criterion 10) in `useNotes`: per-note state `"saved"|"unsaved"|"saving"|"failed"` derived from the existing debounce/running
   machinery and acknowledged only after `store.put` resolves; surfaced in `NoteEditor` as a polite `role="status"` text:
   'Unsaved changes', 'Saving…', 'Saved', 'Save failed'. A queued commit retains its originating store/workspace (closure over
   the store at enqueue time; navigation or adoption cannot redirect it); a failed save is not auto-cleared by navigating away.

## Non-negotiables

- Opening/previewing writes zero bytes to notes or any source. Test by asserting no `createWritable`/`setItem`/`removeItem` call.
- Never delete or overwrite a source or an existing destination file. No auto-merge. No title/filename/handle matching.
- Every error message names what happened and the recovery action; no "Something went wrong".
- Match existing style: erasable-syntax TS only (no constructor parameter properties, no enums), `npm run check` passes
  (oxlint max 30 warnings, prettier), `npm run build`, existing tests stay green except where intentionally changed.
- Comments only where intent is non-obvious. Tests: Vitest + Testing Library; stories for AdoptionReview states
  (initial with unresolved decision, ready, in progress, paused, success, manifest error).
- README "How notes are stored" and CONTRIBUTING need no change unless behavior described there is now false: update the
  "Work done in localStorage while disconnected is merged into the folder on reconnect" bullet, which this milestone makes false.

## Build notes (core)

Written with the core library (`src/workspace/*`, `src/test/memoryFs.ts`). Where the code differs from the text above, the code is what these notes describe.

**API shape**

- `runAdoption({ root, inventories, plan, backupDir, workspaceName?, now? })` and `resumeAdoption({ root, inventories?, storage?, backupDir?, workspaceName?, now? })` return `{ kind: "complete" | "paused", journal, changedOps }`; resume can also return `{ kind: "sources-changed", changed: SourceId[] }`, which writes nothing. Preconditions throw `AdoptionError` (codes: `blocked`, `denied`, `destination-mismatch`, `manifest-malformed|unsupported|unreadable`, `journal-in-progress|malformed|unreadable|unwritable`, `no-journal`) before any write. `journal-unwritable` raised mid-run carries the journal as far as it got.
- `resumeAdoption` re-discovers the sources unless `inventories` is passed; the contract allowed both readings.
- `createManifest(root, name, { workspaceId?, createdAt? })` takes an options object. It refuses (`ManifestExistsError`) when any manifest state exists, including malformed and unsupported. `writeManifest` requires an existing valid manifest with the same `workspaceId`, and keeps unknown keys.
- `validatePlan(inventories, plan, backup)` accepts `boolean | "none" | "unverified" | "verified"`.
- `createBackup(destRoot, workspaceRoot, inventories, { now? })` returns `{ name, dir, createdAt, fileCount, verification }`; `runAdoption` takes the `dir`. It re-verifies the backup against the inventories before writing, so a stale or tampered backup blocks as `backup-unverified`.
- Scoped stores return `Scoped<T>` (the store plus `scope`). A `NotesStore` list is an array and cannot carry a scope, so a stale list throws `StaleWorkspaceError` instead of being stamped; book and conversation lists are stamped with `scope` and also throw when stale. `onBatch` stops once the scope is stale. Conversation `put` stamps `workspaceId`; a listed conversation stamped for another workspace is counted in `skipped`.
- `isBook`, `isConversation`, `isNote` and `NOTES_KEY` are now exported from `src/storage`. `mergeStores` is untouched; removing it and its README bullet belongs to the integration.

**Types added to the contract's**

- `ItemRef` gained `annotations`, `collection` (chapter ids, unnumbered ids, stories in order) and `claimedWorkspaceId`. `SourceInventory` gained `references` (every note reference, not only unresolved ones). `Conflict` gained `kind`. `RawPayload` gained `encoding` (`"base64"` for a file that is not valid UTF-8). `WorkspaceAccessError` marks reads and writes the browser refused.
- Conflicts are detected for notes, collections and conversations, between the folder and the matching browser source only. The colliding id is in `Conflict.noteId` whatever the kind; the conflict id is `"<kind>:<id>"`.

**Decisions**

- No `crypto.subtle` shim was needed: jsdom provides it.
- The inventory checksum covers every raw payload (path, encoding, SHA-256), so an edit to a corrupt file is noticed as a changed source.
- Only `notes/*.md`, `books/*.json` and `chats/*.json` are inventoried and backed up. Assets are never moved by adoption, so they are not copied. Non-UTF-8 files are reported corrupt but still backed up byte for byte.
- Discovery never passes `create: true` (the stores' own `dir()` helpers do, and that is a write). A missing folder is empty. `available` is false only when browser storage cannot be read at all.
- A browser note that cannot be written to Markdown without loss (id outside `[A-Za-z0-9._-]`, an unparseable or multi-line date, a lone surrogate, an unknown field name that is not a plain key, or a failed round trip through `parseNote`) is reported corrupt, which blocks adopting that source. Unknown fields are kept as extra `key: JSON` frontmatter lines; `parseNote` ignores them as before. A note with none is byte-identical to `serialiseNote`. A duplicate id inside one browser source makes the later record corrupt.
- Plan rules: a reference is unambiguous only if the browser notes are being adopted, the note is in them, and no note conflict exists for that id. A reference to a folder-only note, a missing note, or any conflicted id therefore blocks the collection or conversation source (`ambiguous-relationship`), whatever the conflict resolution. A conversation already stamped for another workspace blocks the same way. Corrupt folder files never block, since the folder is the destination.
- Written content: notes to `notes/<slug>-<id>.md`, collections to `books/<id>.json`, conversations to `chats/<id>.json`; collections and conversations are the raw record, with `workspaceId` added to conversations. `keep-both` gives the browser copy a new id (`reidFrom` in the journal); `keep-existing` writes nothing and counts the item as deferred. Operation ids are `<sourceId>:<originalId>`; the manifest's is `manifest`, and it runs first.
- Existing files are never overwritten. A target that holds other content gets the next free `-2`, `-3` suffix, and the chosen path is saved in the journal before the content is written. A target already holding the exact expected bytes counts as landed (recorded, not rewritten). A zero-byte target is what a write that failed right after creating the file leaves, so it is filled. An empty journal file reads as no journal for the same reason.
- Resume strips files adoption itself wrote from the folder inventory before comparing checksums; otherwise its own output would look like a changed source. Finished operations are re-checked and reported in `changedOps` (`missing` or `changed`) but never rewritten. A pending operation's content is regenerated from the inventories and must match the recorded checksum, otherwise the operation fails rather than writing something different.
- An unfinished journal (`in-progress` or `paused`) blocks a new run (`journal-in-progress`); a `complete` one is replaced. A journal or manifest that is malformed, unsupported or unreadable is never replaced.
- Accounting is recomputed on every save: adopted = finished operations plus the folder's own items once the manifest operation is done (or absent); deferred = items in export, leave or undecided sources, and `keep-existing` items; blocked = items whose operation is not done.
- Nothing in `src/workspace` calls `removeEntry` or `removeItem`. Tests assert no `remove` mutation on the fake and no `setItem`/`removeItem` on browser storage.

**Test fake**

- `createMemoryFs(name?)` records every mutation (`mkdir`, `create-file`, `write`, `remove`) and supports `failNextWrite`, `failWrites`, `failQuota`, `failReads`, `denyPermission("all" | "writes")` and `restorePermission`. Like the real API, `getFileHandle(create)` makes an empty file before any write. `fileSystemStore.test.ts` keeps its own `FakeDir`.
- Synthetic fixtures are in `src/test/workspaceFixtures.ts`.

## Build notes (integration)

Written with the integration and UI (`useStorageBackend`, `App.tsx`, `AdoptionReview`). Where the code differs from the text above, the code is what these notes describe.

**Files**

- New: `src/workspace/identity.ts`, `src/workspace/flow.ts`, `src/hooks/useAdoptionSession.ts`, `src/components/AdoptionReview.tsx`, `AdoptionGate.tsx`, `FolderUnavailable.tsx`, `FolderProblemPanel.tsx`, `src/styles/AdoptionReview.css`, `src/styles/WorkspaceGate.css`, `src/test/adoptionFixtures.ts`, stories `AdoptionReview.stories.tsx` and `FolderGate.stories.tsx`, and their tests (`AdoptionReview`, `FolderGate`, `useAdoptionSession`, `useNotes.saveStatus`, `identity`, `flow`, `App.workspaceScope`).
- Changed: `useStorageBackend`, `App.tsx`, `useNotes`, `useBooks`, `useConversations`, `useReadingPosition`, `NoteEditor` (+ CSS), `StorageControl`, `localStorageStore`, `README.md`.
- Deleted: `src/storage/mergeStores.ts` and its test. Nothing imported it once connect, reconnect and disconnect stopped merging.

**Behaviour**

- `connectFolder` no longer saves the handle or swaps stores. The handle is saved only when a workspace actually opens (`openFolderWorkspace`), after the manifest is valid and any adoption the user chose has completed or been skipped.
- A missing manifest always goes through the review and backup flow, even when neither side holds notes. The core always emits `backup: none` only when nothing is written, so the UI cannot skip it for an empty folder.
- Open-only mode: when the manifest is valid and every source is set to leave untouched, nothing is backed up or run, and "Open workspace" is the primary action.
- "Leave untouched" decisions are persisted in `glassbox.adoption-decisions.v1`, keyed by inventory checksum. Decisions are stored for all decided sources on completion or open-only, not only for `leave`; a changed checksum invalidates them, so the review is shown again when the browser data changes.
- "Open Browser-only workspace" is session-only. The handle is kept and `folderState` stays `needs-reconnect` or `denied`, so the next launch shows the reconnect screen again. Browser-only conversations are unstamped.
- The core has no progress callback, so the live region reports coarse steps (verifying backup, adopting, paused, complete), not per-item counts. An unfinished journal can be resumed, cancelled, or discarded (see Build notes (review fixes)).
- A chosen backup location counts as verified for UI gating; the core re-verifies before writing, and a failure surfaces its message in the review. The workspace folder itself is rejected by `createBackup`, and its message is shown.
- The missing-folder probe is a non-writing `handle.values().next()`; `NotFoundError` means the folder is gone. The old probe used `create: true`, which could recreate a deleted folder.
- Every store swap advances the `WorkspaceGuard`. `AppReady` is keyed by `scopeKey(scope)` so a swap remounts the app, and `useNotes`, `useBooks` and `useConversations` also reset on store change and drop `StaleWorkspaceError` results, so a late list cannot land in the new workspace. The retrieval index cache is keyed by `scopeKey` and the notes identity, and `handleSubmit` ignores a question whose scope is no longer current.
- Last-note and reading-position storage keys are scoped by workspace id (`workspaceKey`). The Browser-only workspace keeps the original keys.
- Writes keep their originating store. `useNotes` binds each debounce timer to its write state, so a state detached by a workspace change still flushes to its own store.
- Save status is `saved | unsaved | saving | failed` per note, set to `saved` only after `store.put` resolves. A failed save survives navigation. I added `retrySave` and a "Try saving again" button, which flushes immediately instead of waiting for the debounce. The status line is a `role="status"` region in `NoteEditor`.
- The load-error screen no longer offers "Use the notes saved in this browser" (a silent fallback). It offers "Disconnect this folder", with text saying nothing in the folder changed.
- The `folderNotice` toast and `.app__notice` CSS were removed; a missing folder now shows the `FolderUnavailable` screen instead.
- The local `NotesStore` label is now exactly "Browser-only workspace".

**Existing tests changed because the behaviour changed intentionally**

- `useStorageBackend.test.ts`: rewritten. The reconnect-merge, folder-gone silent fallback (`folderNotice`) and disconnect-merge tests encoded removed behaviour.
- `App.loadError.test.tsx`: button renamed to "Disconnect this folder".
- `StorageControl.test.tsx`, `localStorageStore.test.ts`: label is "Browser-only workspace".
- `mergeStores.test.ts`: deleted with its module.

**Not verified**

- Real File System Access behaviour (permission prompts, a really deleted folder through `values().next()`, `showDirectoryPicker` rejection by the browser) is exercised only against `createMemoryFs` and stubs in jsdom.
- 320px reflow is not covered by a viewport story, and real-browser focus order was not checked by hand. Stories run in Chromium with the a11y addon set to `error`.

## Build notes (review fixes)

Written after review of the integration. Where this differs from anything above, this is what the code does.

**Discarding an unfinished adoption**

- `archiveJournal(root, now?)` in `src/workspace/journal.ts` copies the journal text byte for byte to `.glassbox/adoption-journal.discarded-<UTC timestamp>.json` (a `-2`, `-3` suffix if the name is taken), reads the copy back and compares it, and only then empties `adoption-journal.json`. It never calls `removeEntry`, and a failed copy leaves the journal untouched. If emptying the journal fails after the copy was saved, the error names the saved copy. An empty journal file reads as no journal, and no journal returns `null`. A journal that is damaged can be archived too.
- The review shows "Discard this unfinished adoption" in the paused state, which covers the resume gate and the `sources-changed` outcome. It opens an inline confirmation ("Keep this adoption" / "Discard and review again"); focus moves into it and returns to the trigger on Keep. After a successful archive the app inspects the folder again (`onRediscover` is `retryGate`), so a valid manifest opens the workspace or a fresh review re-plans. Notes already written stay in the folder and are counted as the folder's own items in that review, so they can appear as conflicts with the same browser notes; the confirmation text says so. Nothing is removed from the folder or the browser.
- Cancel still leaves the folder as it is, and the next launch shows the same gate. Discard is the only way out of a journal that can no longer resume.

**Empty manifest after a failed write**

- A failed manifest write leaves a zero-byte `workspace.json`. The core cannot remove it (no removal is a core rule), so `readManifest` reports `malformed` with `empty: true` for a blank file, and `inspectFolder` treats an empty file as no manifest. With an unfinished journal that gives the resume gate, and resume fills the file (`performManifest` already accepts an empty one). With no journal it gives a fresh review.
- Deviation from the review text: a manifest with content that does not parse is not routed to resume. It still shows the damaged-manifest panel and is never overwritten, because it may hold data.

**Decisions**

- A completed adoption, including a resumed one, saves `journal.plan.decisions` against the checksums in `journal.inventory` (`rememberAdopted`). Resume previously saved nothing.
- Stored `leave` and `export` decisions are restored into the review as selections. A stored `adopt` is settled: `inspectFolder` leaves that source out of the review inventories while its checksum is unchanged (`settledSources`), so adopted notes do not appear as conflicts with their own copies. If its checksum changed it is new data and starts undecided, not pre-selected.
- `resumeAdoption` compares and re-plans only the sources named in `journal.inventory`, so a source settled earlier or one that gained data later is not part of the resumed plan.

**Ids that become paths**

- `isSafeId` (`records.ts`) is the note id rule, also rejecting `.` and `..`. Discovery applies it to browser collection and conversation ids, and an unsafe one is reported as corrupt by name, blocking only its source. `buildOperations` throws `AdoptionError("blocked")` for an unsafe `itemId` or `reidFrom` before anything is written.
- Deviation: folder collection and conversation records are not checked. Their file names already exist in the folder and adoption never builds a path from them.

**Focus**

- The primary button in the review is one element across review, paused and running, with the label "Adopting\u2026" and `aria-disabled` while running. Pressing Resume therefore keeps focus; it no longer falls to `<body>`.

**Not verified**

- As above: real File System Access behaviour, and focus in a real browser, are exercised only in jsdom and Storybook.

## QA traceability

Coverage is judged by what a failing test would catch. "Library" means `src/workspace/*.test.ts`; "App" means `src/App.adoption.test.tsx` (the whole `App` on `createMemoryFs`); "Review" means `src/components/AdoptionReview.test.tsx`.

| #   | Criterion                                                                                           | Tests                                                                                                                                                                                                                                                                                                                                                             | Gaps                                                                                                                 |
| --- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| 1   | Preview lists sources, names corrupt records                                                        | Library `discover.test.ts` (lists notes/collections/conversations, names every corrupt file, names corrupt record by index, unresolved references, chapters in order); Review "source details"; App "records that cannot be read" (browser index and folder file named in the review)                                                                             | Real directory listings with thousands of files                                                                      |
| 2   | No assignment by title, name, handle or id alone; id conflicts need a decision                      | Library `plan.test.ts` (title-only, file-name-only, conflicts block); `adopt.test.ts` (keep-existing, keep-both); Review "conflicts"; App "the same id in the folder and the browser" (blocked until resolved, keep both, keep existing, same title with another id is no conflict)                                                                               | None                                                                                                                 |
| 3   | Verified distinct backup before any mutation                                                        | Library `backup.test.ts` (workspace folder and subfolder refused, denied, quota, verify); `useAdoptionSession.test.ts`; App "a backup location that is the workspace itself" (folder and subfolder, nothing written, then recovery), "exports for later… byte for byte"                                                                                           | Real disk-full and a real folder picker returning the wrong folder                                                   |
| 4   | Journal, resume verifies both sides, no duplicates                                                  | Library `journal.test.ts`, `adopt.test.ts` (`resumeAdoption`, paused/resume, changed sources); App "an adoption that is interrupted" (resume in a later session with no `-2.md`, cancel, second failure, sources changed)                                                                                                                                         | Two tabs resuming at once                                                                                            |
| 5   | Workspace identity and generation on every store and result                                         | Library `scope.test.ts`, `identity.test.ts`; `App.workspaceScope.test.tsx`; `useNotes.saveStatus.test.ts` (A's failure not shown in B)                                                                                                                                                                                                                            | None                                                                                                                 |
| 6   | Browser data never implicitly owned; "Browser-only workspace" label                                 | `useStorageBackend.test.ts` (no fallback on denied or deleted folder, explicit open only); `StorageControl.test.tsx`; App "permission to the folder is not granted" (reconnect screen shows no browser notes, explicit open, granted reconnect goes to review)                                                                                                    | None                                                                                                                 |
| 7   | Open and preview write no note bytes; adoption is lossless                                          | Library `discover.test.ts` ("discovery writes nothing"), `adopt.test.ts` (names, bodies, dates, tags, unknown metadata, order), `records.test.ts`; App "opening and previewing write no bytes" (no folder file writes and no browser record writes while reviewing, expanding details, cancelling, and opening a remembered workspace), "long and special titles" | The stores create empty `books/` and `chats/` folders on open (pre-existing, no bytes; the test allows `mkdir` only) |
| 8   | Failure leaves destination incomplete with remaining ops; originals kept                            | Library `adopt.test.ts` ("a write that fails part-way", quota); `useAdoptionSession.test.ts`; Review "when adoption pauses"; App "interrupted" (originals byte for byte, no removals)                                                                                                                                                                             | Real quota exhaustion in `localStorage`                                                                              |
| 9   | Specific recovery for denied, malformed, unsupported, unavailable, unreadable; no empty replacement | Library `manifest.test.ts`, `flow.test.ts`; `useStorageBackend.test.ts`; `FolderGate.test.tsx`; `App.loadError.test.tsx`; App "a manifest that cannot be used" (malformed and unsupported: manifest never replaced, Try again writes nothing, "Keep the current workspace" returns)                                                                               | Real `showDirectoryPicker` rejections and permission prompts                                                         |
| 10  | Pending saves keep their workspace; Unsaved changes, Saving…, Saved, Save failed                    | `useNotes.saveStatus.test.ts` (10 tests; QA found and fixed a stale "Unsaved changes" after an edit made while a write was in flight); `App.saveStatus.test.tsx` (the status line moves Unsaved changes, Saving…, Saved; Save failed with retry; Save failed survives opening another note and coming back); `scope.test.ts` (write queued under A goes to A)     | Pending save across a real folder swap in the UI                                                                     |
| 11  | Retrieval, collections, conversations only against the adopted workspace                            | `App.workspaceScope.test.tsx`; `scope.test.ts`; Library `plan.test.ts` (collection citing a note that is not adopted is blocked)                                                                                                                                                                                                                                  | None beyond jsdom                                                                                                    |
| 12  | Keyboard-only: inspect, choose, resolve, cancel, resume, reach errors                               | Review "AdoptionReview by keyboard" (tab order, arrow keys on radios, blocked button stays tabbable and announces why instead of acting, Cancel, Resume, Review backup, failure takes focus and keeps it through progress); App "can be done with the keyboard alone"                                                                                             | Screen readers, real focus rings, see below                                                                          |

**Cannot be tested in jsdom**

- Real File System Access: permission prompts, `showDirectoryPicker` rejections, a really deleted folder through `values().next()`, and the IndexedDB handle store (mocked).
- VoiceOver and NVDA announcements. The tests check `role`, `aria-live` and focus, not what a screen reader says.
- 320px reflow, 44px targets and wrapping of very long titles (`overflow-wrap` is set on `.adoption`).
- Real disk-full, `localStorage` quota and file-name length limits (`createMemoryFs` has none; note file names are capped at 60 characters of slug plus the id).
- Two tabs adopting the same folder.
