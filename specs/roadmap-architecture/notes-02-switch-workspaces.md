# Notes 02: Open, manage, and switch between independent glassboxes (issue #30). Architecture contract

**Source of truth:** [`specs/roadmap/notes-02-switch-independent-workspaces.md`](../roadmap/notes-02-switch-independent-workspaces.md) and its mockup [`images/notes-02.png`](../roadmap/images/notes-02.png). This contract fixes what the spec leaves open: where recent locations live, how a folder is recognised, what relocation and copying write, how a switch is fenced, where recovery drafts go, and the exact copy. Built on [Notes 01](./notes-01-workspace-adoption.md) (workspace UUID, manifest, scope guard, adoption) and [Notes 04](./notes-04-ordinary-markdown.md) (document registry, revisions). Where this contract and the code disagree after the build, the code wins and this file is fixed in the same change.

Code modules this milestone adds carry `// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md`.

## Today (verify before building)

- `src/storage/handleStore.ts` remembers **one** handle: IndexedDB database `glassbox`, version 1, object store `handles`, key `"directory"`. Exports `saveDirectoryHandle`, `loadDirectoryHandle` (checks `kind === "directory"`), `clearDirectoryHandle` and `isIndexedDbAvailable`. There is no list of locations.
- `src/hooks/useStorageBackend.ts` owns the open workspace. `activate(workspaceId, handle | null)` calls `guard.advance(workspaceId)` and builds all four stores together (`buildBrowserWorkspace` / `buildFolderWorkspace`), each wrapped by `scopeNotesStore`, `scopeBookStore`, `scopeConversationStore` and `scopeProvenanceStore` from `src/workspace/scope.ts`. `present(handle)` runs `inspectFolder` (`src/workspace/flow.ts`) and either activates or raises a `WorkspaceGate` (`adoption`, `folder-problem`, `unavailable`). The bootstrap only calls `queryPermission`; `connectFolder` (picker) and `reconnectFolder` (`requestPermission`) run on a click. `disconnectFolder` clears the handle and advances the guard to `"no-workspace"`. `openBrowserOnly` is session-only and never a fallback.
- `src/workspace/scope.ts`: `WorkspaceScope { workspaceId, generation }`, `createWorkspaceGuard`, `StaleWorkspaceError`, `scopeKey(scope) = "${workspaceId}#${generation}"`. Reads that resolve after a swap throw `StaleWorkspaceError`. Writes always land in the store they were built for. `scopeConversationStore.put` stamps `workspaceId`; `list` drops records stamped for another workspace into `skipped`.
- `src/workspace/manifest.ts`: `.glassbox/workspace.json` `{ schema: 1, workspaceId, name, createdAt, …unknown }`. `createManifest` refuses if any manifest state exists (`ManifestExistsError`). `writeManifest` refuses to change `workspaceId`. Nothing today can change a workspace's UUID.
- `src/App.tsx` renders `<AppReady key={scopeKey(scope)}>`, so every swap remounts the app and its hooks. An effect navigates to `/` with `replace` when `scopeKey` changes after the first open. The router is a `HashRouter` (`src/main.tsx`). Routes: `/`, `/chat/:id`, `/note/:id`, `/book/:id`, `/books`. `handleSubmit` and `handleHelp` return early when `!guard.isCurrent(scope)`; `getIndex` caches by `scopeKey`. The loading text "Loading your notes…" is a `role="status"` `aria-live="polite"` region.
- `src/hooks/useNotes.ts`: each `NoteWriteState` captures its `store` when the edit is queued. On a store change, unfinished states move to `detachedStates` and still finish against their own store. `flushPending()` resolves `void` and reports nothing. `isDirty(id)` is internal. A failed write sets `state.failed` and `saveStatusFor(id) === "failed"`.
- Folder stores open `notes/`, `books/` and `chats/` with `getDirectoryHandle(…, { create: true })` on first read (`fileSystemStore.ts:86`, `bookStore.ts:83`, `conversationStore.ts:106`). `openRegistry(root, readOnly)` (`src/document/registry.ts`) already has a read-only mode. The folder provenance store stamps `workspaceId` on commit and does not refuse a mismatched stamp. The local provenance store does refuse one.
- The document registry `.glassbox/documents.json` maps relative paths to ids. Collections reference note ids. Conversations reference note ids and carry `workspaceId`. All of these are relative to the folder, so a byte copy of a folder keeps its internal relationships.
- The rail masthead is `.notes-rail__mast` / `.notes-rail__brand` ("Glassbox") in `src/components/NotesRail.tsx:574`. `SettingsModal` holds `StorageControl` (Connect / Change / Disconnect / Reconnect). `DocumentProblems` is the precedent for a lazy rail panel. `ConfirmDialog` and `SettingsModal` are the dialog precedents (Escape, focus return).
- Tests: `src/test/memoryFs.ts` fakes handles, including `isSameEntry`, `queryPermission`/`requestPermission` (`denyPermission`) and failure injection. App tests mock `handleStore` with `vi.spyOn`. No IndexedDB fake is installed. `e2e/documents.spec.ts` stubs `window.showDirectoryPicker` with an OPFS directory (`navigator.storage.getDirectory()`) and seeds a manifest.
- Bundle: the latest baseline in `bench/editor/baselines/bundle.json` is **166,580 B** gzip (js 150,820, css 15,760). The budget is +3,072 B, so the ceiling is **169,652 B**.

## Vocabulary

| Term           | Meaning                                                                                                                                | Lives in                   |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| workspace id   | Portable UUID from the manifest (Notes 01). Travels with the folder.                                                                   | `.glassbox/workspace.json` |
| location       | One remembered directory in this browser: a `FileSystemDirectoryHandle` plus a local `entryId`. Not portable.                          | IndexedDB `workspaces`     |
| entry id       | Random UUID for a location. Never written to disk. The same workspace id can be met at two locations, so locations need their own key. | IndexedDB `workspaces`     |
| display name   | Manifest `name`, else the folder's `handle.name`. Notes 03 makes it editable.                                                          | manifest / handle          |
| generation     | Transient swap counter from `WorkspaceGuard`. Never persisted.                                                                         | memory                     |
| switch request | Transient id for one user-initiated open. A newer request abandons an older one before it commits.                                     | memory                     |
| recovery draft | An unsaved buffer kept in this browser, keyed by workspace id and note id.                                                             | IndexedDB `drafts`         |

## Module plan

```
src/storage/workspaceDb.ts          IndexedDB v2: workspaces, drafts, meta; v1 migration. Replaces handleStore.ts.
src/workspace/recents.ts            Pure: location matching, pick classification, location hints, entry sort.
src/workspace/identityChange.ts     Journalled "independent copy" re-identification + resume. Lazy.
src/workspace/readOnly.ts           ReadOnlyWorkspaceError + wrappers that refuse writes before I/O.
src/workspace/manifest.ts           + reidentifyManifest (only identityChange.ts may call it).
src/hooks/useStorageBackend.ts      Registry-backed bootstrap, switchTo / openFolder / createWorkspace / forget / regainAccess.
src/hooks/useNotes.ts               flushPending returns FlushResult; + unsavedNotes(), discardPending(ids).
src/hooks/useWorkspaceSwitch.ts     The dirty-switch decision in AppReady (save / keep draft / cancel).
src/components/WorkspaceButton.tsx  Masthead trigger. Eager.
src/components/WorkspacesPanel.tsx  The panel, identity dialogs, create flow, forget confirmation. Lazy.
src/components/SwitchDialog.tsx     Dirty-switch alertdialog. Lazy.
src/components/RecoveryDrafts.tsx   "Restore draft" notice. Lazy, rendered only when drafts exist.
src/test/memoryWorkspaceDb.ts       In-memory WorkspaceDb for hook and App tests.
```

`src/storage/handleStore.ts` and its spies in App tests are deleted. Its callers move to `workspaceDb.ts`.

## Decisions

### D1. Recents registry in IndexedDB

Same database `glassbox`, bumped to **version 2**. `FileSystemDirectoryHandle` is structured-cloneable, so it is stored as-is. Nothing else in the record is secret. No document text is stored here except in `drafts` (D7).

```ts
// src/storage/workspaceDb.ts
export const DB_NAME = "glassbox";
export const DB_VERSION = 2;

/** Object stores. "handles" is the v1 store, kept only so migration can read it. */
// workspaces: keyPath "entryId"; index "byWorkspaceId" on "workspaceId" (non-unique).
// drafts:     keyPath ["workspaceId", "noteId"]; index "byWorkspaceId" on "workspaceId".
// meta:       out-of-line keys. Key "current" → { entryId: string } | null.

export interface LocationEntry {
  schema: 1;
  entryId: string; // crypto.randomUUID(), local only
  workspaceId: string | null; // last manifest id read here; null until first successful open
  name: string; // display name when last opened (manifest name, else folderName)
  folderName: string; // handle.name when added
  handle: FileSystemDirectoryHandle;
  addedAt: string; // ISO
  lastOpenedAt: string | null; // ISO, set only on a committed switch (D6)
}

export interface WorkspaceDb {
  listLocations(): Promise<LocationEntry[]>;
  putLocation(entry: LocationEntry): Promise<void>;
  removeLocation(entryId: string): Promise<void>;
  getCurrent(): Promise<string | null>;
  setCurrent(entryId: string | null): Promise<void>;
  /** Writes `entry` and sets it current in one readwrite transaction. */
  commitOpen(entry: LocationEntry): Promise<void>;
  putDraft(draft: RecoveryDraft): Promise<void>; // resolves after tx.oncomplete and a read-back (D7)
  listDrafts(workspaceId: string): Promise<RecoveryDraft[]>;
  countDrafts(workspaceId: string): Promise<number>;
  removeDraft(workspaceId: string, noteId: string): Promise<void>;
}

export const openWorkspaceDb: () => Promise<WorkspaceDb | null>; // null when IndexedDB is unavailable
```

Rules:

1. **Upgrade (v1 → v2)** runs in `onupgradeneeded`. It creates `workspaces`, `drafts` and `meta`, and does nothing asynchronous: a versionchange transaction cannot await the filesystem.
2. **Legacy migration** runs once in `openWorkspaceDb` after open. If `handles` has `"directory"` and `workspaces` is empty, it writes one `LocationEntry` (`workspaceId: null`, `name` and `folderName` set to `handle.name`), sets `meta.current` to that entry, and deletes `handles/"directory"`, all in one transaction. The bootstrap opens that entry as before. The first successful open fills in `workspaceId` and `name`. A returning user sees no change.
3. **Invariant:** at most one location per non-null `workspaceId`. Relocation (D3) replaces a location and never adds a second one. `putLocation` refuses with `DuplicateWorkspaceError` if another entry already holds that `workspaceId`. A refusal is a bug, not a state the UI handles.
4. `workspaceId` on an entry is a cache of the last manifest read at that location. It is refreshed on every committed open. If a location now holds a different id (its contents were replaced), the entry follows the folder and takes the new id, unless that breaks the invariant, in which case D3 applies.
5. **No cap and no automatic eviction.** Removing a location is always the user's "Forget location" (D8). Silent eviction would skip the drafts warning that AC10 requires.
6. **Browser-only is never stored here.** It is synthetic (D9). `meta.current` points only at folder entries. `null` means the chooser, exactly as today when no handle is stored.
7. `openWorkspaceDb` returns `null` when IndexedDB is unavailable or blocked (private modes). Folders can still be opened for the session. The panel says "This browser cannot remember folders. Choose the folder again next time." "Keep draft and switch" is then unavailable (D7).

### D2. Same-directory detection

Identity comes from the handle, never from the name.

```ts
// src/workspace/recents.ts
export type LocationMatch =
  | { kind: "same"; entry: LocationEntry }
  | { kind: "none" }
  | { kind: "unknown"; entries: LocationEntry[] }; // isSameEntry threw for these

export const matchLocation: (
  picked: FileSystemDirectoryHandle,
  entries: readonly LocationEntry[],
) => Promise<LocationMatch>;
```

- For every folder entry, `await entry.handle.isSameEntry(picked)`, each in its own `try/catch`. `isSameEntry` needs no permission. The first `true` is `same`. If any call threw and none returned `true`, the result is `unknown`, and the pick then continues as `none`, with the uncertainty passed on to D3.
- `same`: the entry is reused. Its `handle` is replaced with `picked`, because the fresh pick carries the grant. Its `entryId` is unchanged. No second row appears.
- Two different folders with the same `handle.name` are two entries. Location hints set them apart (`locationHint(entry, all)`), because the browser exposes no absolute path. The mockup's `/Volumes/Archive/...` paths are illustrative and cannot be built. The hint is built from what is known, in this order, and stops as soon as the rows differ:
  1. display name;
  2. `Folder "<folderName>"`, when it differs from the display name;
  3. `ID <first 4 hex of workspaceId>`;
  4. `Added <date>` / `Last opened <date>` (`Intl.DateTimeFormat` with `dateStyle: "medium"`).

  Same-name rows always show hints 3 and 4. Other rows show only what they need.

### D3. Known workspace at a different location: relocate or copy

This applies when the picked folder is not `same` as any location, its manifest is `ok`, and an existing entry `E` has the same `workspaceId`. The verdict comes from what can be checked **without a prompt**. Inside a pick there is no gesture budget left for prompting about a second folder, and prompting for a folder the user did not pick is confusing.

```ts
export type PriorLocation =
  | "missing" // E.handle granted and the listing probe threw NotFound (folderIsGone)
  | "elsewhere" // E.handle granted, readable, and its manifest no longer has this id
  | "present" // E.handle granted, readable, and its manifest has this same id
  | "unverified"; // E.handle not granted, the probe failed, or D2 returned "unknown"
```

Copy (`IdentityDialog` in `WorkspacesPanel`, `role="dialog"`):

- Heading: "This workspace is already in your list"
- Body: "**{picked.name}** has the same workspace ID as **{E.name}**." Then one of:
  - `missing`: "Its previous location can no longer be found."
  - `elsewhere`: "Its previous location now holds a different workspace."
  - `present`: "Its previous location still holds it, so this folder is probably a copy."
  - `unverified`: "Glassbox cannot check the previous location without access, so it cannot tell whether this folder was moved or copied."
- Fine print, always shown: "Folders are never merged. This browser only knows the locations it has opened, so it cannot detect every earlier copy."
- Actions: "Relocate this workspace", "Open as independent copy", "Cancel". The primary is "Relocate this workspace" for `missing` and `elsewhere`, and "Open as independent copy" for `present` and `unverified`. Initial focus is on the primary. Escape is Cancel. Cancel changes nothing.

**Relocate** (AC3: confirmation, same UUID, prior location retired):

- Confirmation step, same dialog: "Move {E.name} to {picked.name}?" / "Glassbox will open this workspace from the new folder and stop using the previous one. Files in both folders stay as they are." Actions: "Relocate" and "Back".
- Effect: `E.handle = picked`, `E.folderName = picked.name`, `E.entryId` unchanged, then a committed switch to `E` (D6). This is one IndexedDB `put`, which is atomic and so recoverable by construction. No file is written. Drafts keyed by the workspace id stay attached.
- If the previous folder is opened again later, it is a known id at a different location, so this dialog appears again. That is the honest outcome.

**Open as independent copy** (AC3, AC4): the picked folder gets a new UUID. Its internal relationships survive untouched, because ids and paths are folder-relative. Only the places that carry the workspace id change. This is a journalled operation in `src/workspace/identityChange.ts` (lazy) and needs `readwrite`. Without write access the action is disabled with the text "Making a copy needs write access to this folder."

```ts
export const IDENTITY_JOURNAL_PATH = ".glassbox/identity-journal.json";

export interface IdentityJournal {
  schema: 1;
  kind: "independent-copy";
  fromId: string;
  toId: string; // crypto.randomUUID(), fixed when the journal is first written
  startedAt: string;
  done: { conversations: boolean; provenance: boolean; manifest: boolean };
}

export const makeIndependentCopy: (
  root: FileSystemDirectoryHandle,
  fromId: string,
) => Promise<string>; // → toId
export const resumeIdentityChange: (
  root: FileSystemDirectoryHandle,
) => Promise<"none" | "resumed">;
```

Order, each step idempotent and checked against `fromId`:

1. Write the journal. If a journal already exists, resume it instead and never start a second one.
2. **Conversations:** for each `chats/*.json` whose `workspaceId === fromId`, set `workspaceId = toId`, keep unknown keys and formatting (`JSON.stringify(…, null, 2)` plus a trailing newline, as `conversationStore` writes), and write through `createWritable` with abort on failure. Unstamped threads and threads stamped with any other id are left alone. Without this rewrite, `scopeConversationStore.list` would hide every copied thread as `skipped`.
3. **Provenance:** if `.glassbox/provenance.json` exists with `workspaceId === fromId`, restamp it to `toId`. Revision and entries stay unchanged.
4. **Manifest:** `reidentifyManifest(root, { from: fromId, to: toId })` sets `workspaceId = toId`, adds `copiedFrom: fromId` and `copiedAt`, and keeps the name, `createdAt` and unknown keys. It refuses unless the on-disk id equals `from` or already equals `to` (idempotent). This is the only exception to `writeManifest`'s fixed id.
5. Delete the journal.

The copy never touches Markdown, `notes/*`, `books/*`, `.glassbox/documents.json` or backups. Collections carry no workspace id and need no change.

**Resume:** `useStorageBackend.present(handle)` calls `resumeIdentityChange(root)` before `inspectFolder` whenever the journal file exists. The check is one `getFileHandle`, and the module is loaded only when the file is found. If resuming fails, the gate is a `folder-problem` with subject "identity", message "Making this folder an independent copy did not finish.", and actions "Try again" and "Choose another folder". The folder is never opened with half-changed ids.

After the copy, a new `LocationEntry` is created for the picked folder (`workspaceId = toId`, `name` from the manifest) and switched to. `E` is untouched.

### D4. Permissions

- **No gesture, no prompt.** At bootstrap and when the panel opens, each folder entry is checked with `queryPermission({ mode: "readwrite" })`. If that is not `"granted"`, it is checked with `queryPermission({ mode: "read" })`. Entries are checked in parallel, each with a 2 s timeout that counts as "unavailable". `requestPermission` is called **only** inside a click handler ("Switch to", "Reconnect folder", "Open folder", "Create workspace"), and it is the **first** `await` in that handler, so transient activation is not spent.
- On a click, `requestPermission({ mode: "readwrite" })`. If the result is not `"granted"`, `queryPermission({ mode: "read" })`. If read is granted, the workspace opens **read-only** (below). Otherwise the switch stops and the old workspace stays current.
- A granted handle is still probed with `folderIsGone` before inspecting. Only `NotFound` means missing. Missing is never shown as empty (AC9).

Row status (panel) and copy:

| State                         | Status line                                            | Actions                                                   |
| ----------------------------- | ------------------------------------------------------ | --------------------------------------------------------- |
| current, `readwrite`          | "Folder connected · write access"                      | (badge "Current")                                         |
| other, `readwrite`            | "Folder connected · independent workspace"             | "Switch to {name}", "Forget location"                     |
| `read` only                   | "Folder connected · read-only"                         | "Switch to {name}", "Reconnect folder", "Forget location" |
| `prompt` / `denied` / timeout | "Folder access is unavailable."                        | "Reconnect folder", "Forget location"                     |
| missing (granted, NotFound)   | "Folder not found. It may have been moved or deleted." | "Reconnect folder", "Forget location"                     |
| switch in progress            | badge "Opening…" (mockup: "Switch requested")          | "Cancel"                                                  |

"Reconnect folder" on a non-current row is a click: it calls `requestPermission`. If granted, the row refreshes and the app does **not** switch. Switching is a separate, deliberate action. If not granted, the row is unchanged. The picker never runs for "Reconnect folder". To point at a moved folder, the user picks it with "Open folder" and D3 handles it.

**Losing access mid-session** (AC8). A write fails with `WriteFailure "permission"` (`useNotes`), or a scoped read throws `NotAllowedError`, or a conversation/book/provenance write is refused. Then `useStorageBackend.reportAccessLost()` sets `access: "lost"`. The app does **not** swap stores, remount or fall back to browser keys. Buffers and failed save states stay on screen. A banner above the editor (`role="alert"`, once per loss) says **"Folder access is unavailable. Reconnect to continue."** with the button "Reconnect folder". `regainAccess()` calls `requestPermission({ mode: "readwrite" })` on the **current** handle. If granted, it sets `access: "readwrite"` **without advancing the guard**, because the same handle and stores regain permission in place, and then calls `retrySave(id)` for every failed note. Mutations stay disabled while `access === "lost"`, with the same reason used for read-only.

**Read-only** (AC9). `UseStorageBackendResult` gains `access: "readwrite" | "read" | "lost"`. For `"read"`, the folder stores are built with `{ readOnly: true }`:

- `lazyFileSystemStore(handle, { readOnly })`, `createFolderBookStore(handle, { readOnly })` and `createFolderConversationStore(handle, { readOnly })` open their directories with `create: false`. `NotFound` for `notes/`, `books/` or `chats/` is an empty, successful read. Any other error is a load error, never an empty list.
- `openRegistry(root, true)` is used, so the existing read-only path never writes the registry.
- `src/workspace/readOnly.ts` wraps the four scoped stores so that `put`, `remove` and `commit` reject with `ReadOnlyWorkspaceError` **before any I/O**.
- UI: the editor is `readOnly`, and New note, Import, Delete, collection edits and draft creation are disabled. Each disabled control gets `aria-describedby` pointing to one rail notice: "This folder is open read-only. Reconnect with write access to make changes." with the button "Reconnect folder". Search and Ask run. An Ask conversation is shown but not saved, and the Ask pane says "This conversation is not saved because the folder is read-only."

Glassbox never says changes are safe because a picker closed. "Saved" appears only after the store's write resolved (D7).

### D5. Create workspace in a chosen destination

"Create workspace" flow:

1. `showDirectoryPicker({ mode: "readwrite" })` (a gesture). `AbortError` changes nothing and is not an error.
2. `matchLocation`. If `same`: "This folder is already in your list." with "Switch to {name}" and "Cancel".
3. Enumerate the root with `for await (const _ of root.values())`, stopping at the first entry. If enumeration **throws**, the gate is `folder-problem` ("Glassbox could not read this folder."), never treated as empty.
4. If there are no entries: `createManifest(root, picked.name)`, then a new `LocationEntry`, then a committed switch (D6). Nothing else is written up front. The stores create `notes/` and friends on first write.
5. If there are entries and the manifest is `ok`: "This folder already holds a Glassbox workspace." with "Open workspace" (goes to the "Open folder" path, D3 included) and "Cancel".
6. If there are entries and no manifest (or `malformed`/`unreadable`): heading "This folder is not empty", body "Glassbox will not treat existing files as a blank workspace. Review them first, and nothing changes until you confirm." Actions: **"Review existing folder"** (calls `present(handle)`, which raises the Notes 01 adoption or folder-problem gate exactly as "Open folder" does), "Choose another folder" and "Cancel".

"Open folder" is the old `connectFolder`, in this order: picker, `matchLocation` (D2), `readManifest`, known-id check (D3), then `present`.

### D6. Switching is an operation boundary

```ts
// useStorageBackend
switchTo(target: { entryId: string } | { browserOnly: true }): Promise<SwitchOutcome>;
type SwitchOutcome = "committed" | "gated" | "cancelled" | "superseded" | "failed";
```

There are two phases. The old workspace stays current, visible and fully working until phase 2 begins.

**Phase 1, resolve** (old workspace still current):

- `const request = ++switchRequest.current`. After **every** `await`, `if (request !== switchRequest.current) return "superseded"`.
- Permission (D4), `folderIsGone`, `resumeIdentityChange`, `inspectFolder`. Nothing is activated.
- Any failure (denied, missing, problem, cancel) leaves the old workspace current. The row shows its status, and the old corpus stays on screen (AC7).
- An `adoption` or `folder-problem` result raises the gate as today. `cancelGate` returns to the old workspace, whose `scopeKey` is unchanged.
- Rapid A→B→A: each click bumps `switchRequest`. Only the last request may enter phase 2. Clicking the current workspace's row bumps the request and does nothing else, which cancels a pending switch away from it.
- The panel row's "Cancel" bumps `switchRequest` too.

**Phase 2, commit** (synchronous until the first render):

1. `activate(workspaceId, handle, access)` calls `guard.advance`, so every scoped read of the old generation now throws `StaleWorkspaceError` and the stores of the next workspace are built.
2. `workspaceDb.commitOpen({ ...entry, workspaceId, name, lastOpenedAt: now })`. A failure here does not undo the switch. The panel says "Glassbox could not remember this folder for next time."
3. `<AppReady key={scopeKey}>` remounts. The previous corpus (notes, collections, conversations, index, Ask) is gone from the DOM before the next workspace's first read resolves (AC1).
4. The App-level status region (the existing `role="status"`) reads "Opening {name}…". When `useNotes.loaded` turns true, it reads "{name} is open." No note titles or bodies are ever announced (AC12).

**What the boundary guarantees, with the existing mechanisms named:**

| In flight at commit               | Outcome                                                                                                                                          | Mechanism                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| Debounced or in-flight note save  | Lands in the **old** store or fails there. It can never write through the new store or relabel itself.                                           | `NoteWriteState.store` captured at enqueue; `detachedStates` |
| Note/collection/conversation list | Dropped.                                                                                                                                         | `StaleWorkspaceError` in scoped `list`                       |
| Index build                       | Dropped. The cache is keyed by `scopeKey`.                                                                                                       | `getIndex`                                                   |
| Ask / queued Ask                  | The result is never rendered in the new workspace. A conversation `put` already issued persists to the **old** folder (it was authorised there). | `guard.isCurrent(scope)` in `handleSubmit`; scoped `put`     |
| Provenance commit                 | Lands in the old workspace's file.                                                                                                               | `scopeProvenanceStore.commit` bound store                    |

Because AppReady has unmounted, a late failure of a detached save would be invisible. That is why the dirty-switch decision (D7) must finish **before** phase 2. Phase 2 is never entered while `unsavedNotes()` is non-empty, unless the user chose "Keep draft and switch".

`disconnectFolder` (Settings, "Disconnect") keeps its meaning: it closes the current workspace and sets `meta.current = null`, which leads to the chooser. It no longer deletes the location, which stays in the list. It also runs the D7 decision first.

### D7. Dirty-switch decisions and recovery drafts

**Who decides.** `useWorkspaceSwitch` lives in `AppReady`, which owns `useNotes`. Every switch entry point (panel row, Open folder result, Create workspace result, Disconnect, the Browser-only row) calls `requestSwitch(target)`. If `unsavedNotes()` is empty, it calls `switchTo` straight away. Otherwise it opens `SwitchDialog`. The old workspace stays current while the dialog is open (mockup footer).

`useNotes` changes:

```ts
export interface UnsavedNote { id: string; title: string; note: Note; failed: boolean }
export interface FlushResult { failed: { id: string; reason: WriteFailure }[] }

unsavedNotes(): UnsavedNote[];          // current-store states with pending, running or failed
flushPending(): Promise<FlushResult>;   // was Promise<void>; existing callers ignore the value
discardPending(ids: readonly string[]): void; // clears timers and pending for current-store states; never touches running writes
```

**SwitchDialog** (`role="alertdialog"`, `aria-labelledby` heading, `aria-describedby` body), with the mockup copy:

- Eyebrow: "BEFORE OPENING {TARGET NAME}" (uppercase through CSS, not in the string).
- Heading: "Keep this draft in its notebook." (plural: "Keep these drafts in their notebook.")
- Body: "**{title}** has unsaved changes in **{workspace}**." Plural: "**{n} notes** have unsaved changes in **{workspace}**." Second line: "Save and switch waits for this folder to confirm the save. Keep draft and switch waits for this browser to confirm a recovery copy." Browser-only says "this browser's storage" instead of "this folder".
- Buttons, in this order: "Save and switch" (primary, initial focus), "Keep draft and switch", "Cancel".
- Footer: "Still active: {workspace}. Its search, Ask and pending writes keep their original scope. A failed save keeps this workspace open."

**Save and switch** (AC5): the buttons are disabled and the primary reads "Saving…". Then `const { failed } = await flushPending()`, awaited against each state's captured store. If `failed` is empty and nothing is unsaved, `switchTo(target)`. Otherwise the dialog stays open, the old workspace stays active, the editor stays open behind it, and an inline `role="alert"` says "{title} could not be saved, so {workspace} is still open. {reason}". `reason` comes from `saveMessageFor` or the `WriteFailure` text. Both actions stay available, so the user can then keep a draft instead.

**Keep draft and switch** (AC6). The action is available only after a recovery copy is confirmed. The click writes, and the switch happens only after the write is confirmed:

```ts
export interface RecoveryDraft {
  schema: 1;
  workspaceId: string; // scope.workspaceId ("browser-only" for the browser workspace)
  noteId: string;
  workspaceName: string;
  title: string;
  body: string;
  format: NoteFormat;
  baseRevision: string | null; // note.source.revision for folder notes; null for browser notes
  baseUpdatedAt: number; // note.updatedAt of the last saved version
  savedAt: string; // ISO
}
```

- `putDraft` resolves only after `tx.oncomplete` **and** a `get` read-back that matches `body` and `savedAt`. `QuotaExceededError`, any other IndexedDB error, a mismatched read-back, or `openWorkspaceDb() === null` all count as failure.
- On success for every unsaved note: `discardPending(ids)`, so the folder is not written, then `switchTo(target)`. A write that is already running cannot be recalled and finishes in its own store. The draft is still kept.
- On failure: nothing switches. The drafts written so far in this attempt are removed. The inline `role="alert"` says "This browser could not keep a recovery copy, so {workspace} is still open. {reason}". "Keep draft and switch" is disabled for the rest of this dialog with `aria-describedby` pointing at that alert. When IndexedDB is unavailable, the button is disabled from the start with "This browser cannot keep recovery copies."

**Cancel** / Escape: closes the dialog, changes nothing, and returns focus to the element that requested the switch (or the masthead button if that element is gone).

**Restore draft** (AC6). After a committed switch, `AppReady` calls `countDrafts(scope.workspaceId)`, which is eager and cheap. If the count is above 0, the lazy `RecoveryDrafts` notice renders at the top of the list pane:

- "Recovery draft: **{title}**, kept {savedAt, medium date + short time} from {workspaceName}. Based on the version saved {baseUpdatedAt}" plus " (revision {baseRevision.slice(0, 7)})" when `baseRevision` is set.
- If the note exists and its revision (or `updatedAt` for browser notes) equals the base: "Restore draft" applies `title` and `body` through `updateNote`, which is normal autosave. The draft is removed only once `saveStatusFor(id) === "saved"`.
- If the note is missing or its revision differs: "Restore as new note" creates a note with the draft text and the title "{title} (recovered)". An existing note is never overwritten by a stale draft.
- "Discard draft" removes the draft after a `ConfirmDialog` ("Discard this recovery draft? The text exists only in this browser.").
- In read-only mode the notice shows, but Restore is disabled with the read-only reason.

Drafts are never read or shown for any other workspace id.

### D8. Forget location

- Available on every **non-current** folder row. The current row has no "Forget location". Switch away first, or use Settings → "Disconnect" and then forget. This keeps "forget" from ever being a switch.
- The click opens an inline confirmation in the row (focus moves to its heading):
  - Heading "Forget {name}?"
  - Body "Forgetting removes this location from this browser. Files are not deleted."
  - If `countDrafts(entry.workspaceId) > 0`, also: "This browser also keeps {n} recovery draft(s) for this workspace." and the actions "Forget and keep drafts", "Forget and discard drafts", "Cancel". Otherwise the actions are "Forget location" and "Cancel".
- The effect is `removeLocation(entryId)` and, only if the user chose it, `removeDraft` for each draft. Nothing on disk is touched: no manifest, Markdown, `.glassbox/` or backups. Nothing in other workspaces is touched. `workspaceKey`-scoped localStorage keys (such as the last open note) stay, so re-adding the folder restores them.
- After forgetting, the status region says "{name} was removed from this browser." Focus moves to the next row's primary action, or to "Open folder".
- Kept drafts for a forgotten workspace come back when that workspace (same id) is opened again.
- The panel footer is always visible: "Forgetting removes this location from this browser. Files are not deleted. A disconnected folder is never replaced with browser storage."

### D9. The Browser-only workspace in the list

- It is one synthetic row (`BROWSER_ONLY_WORKSPACE_ID`, label `BROWSER_ONLY_LABEL` "Browser-only workspace"), status "Stored in this browser only". It is listed when it is current, when `discoverBrowser` finds data in the base keys, or when folders are unsupported. Otherwise it is not listed and `openBrowserOnly` remains reachable from the chooser as today.
- Its only action is "Switch to Browser-only workspace", through `requestSwitch`. It has no Reconnect and no Forget: its data is the browser's storage, and erasing that is out of scope.
- It is never remembered as `meta.current` and never chosen automatically (Notes 01 rule). A reload after using it shows the last folder, or the chooser.

### D10. Unsupported browsers

When `isFolderStoreSupported()` is false, the masthead still opens "Workspaces". The panel shows:

- "This browser cannot open folders. Notes can live in this browser's storage instead. They stay in this browser only and are not saved as files."
- The Browser-only row only.
- No "Open folder" or "Create workspace", and no claim of native-folder persistence or kept permissions (AC11).

When folders are supported but `openWorkspaceDb()` is `null`, folders open for the session only, as in D1 rule 7.

### D11. Routing and URLs

- Workspaces are **not** in the URL. A note route such as `/note/17` means "note 17 in the current workspace". Putting a workspace in the URL is out of scope.
- The existing effect in `App` (navigate `/`, `replace: true`, on `scopeKey` change) stays, and now runs on every committed switch. `replace` keeps Back from reaching `#/note/17` of the previous workspace and opening the next workspace's document 17. That is the leak the spec's synthetic example describes.
- A reload resolves `meta.current` and then the hash route, as today.

### D12. UI and accessibility

- **Masthead trigger** (`WorkspaceButton`, eager): `.notes-rail__brand` stays as the "Glassbox" wordmark. Under it, a `<button type="button" class="notes-rail__workspace">` shows the display name (or "Choose a workspace") and a chevron (`aria-hidden`). It has `aria-haspopup="dialog"`, `aria-expanded`, `aria-controls="workspaces-panel"` and the accessible name "Workspaces, {name} open". The rail footer gains "Search & Ask: this workspace only" (mockup). The Ask eyebrow reads "{NAME} ONLY" and the input placeholder "Ask this workspace".
- **Panel** (`WorkspacesPanel`, lazy, `React.lazy` + `Suspense` with no fallback, triggered by the first click). It follows `SettingsModal`'s dialog pattern: `role="dialog"`, `aria-modal="true"`, `aria-labelledby` set to the heading "Workspaces", eyebrow "GLASSBOX", subtitle "Separate folders. Separate writing, collections, search and AI context.", and a "Close" button. It is anchored under the masthead at 768 px and wider, and a full-height sheet below 768 px.
- **Rows:** a `<ul>`, one `<li>` per entry, current first, then by `lastOpenedAt` descending, then Browser-only last. Each row has the name (a heading-free `<span>`), the location hint (D2), a status line (D4) and its actions as buttons. The current row has a "Current" badge (text, not only colour).
- **Keyboard:** Tab and Shift+Tab move through all controls, and focus is trapped while open. Up and Down move between the rows' primary buttons, a convenience in a list pattern, not a menu. Enter and Space activate. Escape closes an inline confirmation first, then the panel. On close, focus returns to the masthead button. On open, focus goes to the first row's primary action, or to "Open folder" when there are no rows. All controls use the existing `:focus-visible` ring.
- **Live regions:** one polite region in the panel for row results ("Reading room is not available. Folder access is unavailable.", "{name} was removed from this browser."). The App-level status region handles switching (D6). Errors in dialogs use `role="alert"`. Nothing announced includes a note title or body. The dirty dialog shows titles visually but does not announce them beyond its `aria-describedby` body.
- **Motion:** the panel opens with a 150 ms opacity and translate, and none under `prefers-reduced-motion`.
- **Dark mode:** uses existing variables only. Badges use the existing status tokens, with no new colours.

### D13. Bundle

- Eager additions: `WorkspaceButton`, the `switchTo` lifecycle in `useStorageBackend`, `workspaceDb.ts` (needed at bootstrap, replaces `handleStore.ts`), `recents.ts`'s `matchLocation` (small), `readOnly.ts`, the `useNotes` additions, `useWorkspaceSwitch`, and the eager `countDrafts` call.
- Lazy chunks: `WorkspacesPanel` (with its identity, create and forget sub-views), `SwitchDialog`, `RecoveryDrafts` and `identityChange.ts`.
- Initial route must stay at or below **169,652 B** gzip (166,580 + 3,072). Append a baseline entry to `bench/editor/baselines/bundle.json` from a clean `npm ci` build with the justification "Notes 02 (#30): workspaces registry, switch boundary, read-only, recovery drafts (+N B)".

## Validation

**Unit (Vitest)**

- `src/storage/workspaceDb.test.ts`, using the dev dependency `fake-indexeddb` (exact version pinned, imported only in this test file). It covers: v1→v2 upgrade keeps v1 data; legacy `"directory"` migrates to one entry plus current, and the legacy key is gone; `DuplicateWorkspaceError`; `commitOpen` atomicity; drafts compound key per workspace; a `putDraft` quota error (stub `IDBObjectStore.prototype.put` to throw `QuotaExceededError`) rejects; a read-back mismatch rejects. Handles are stand-in plain objects `{ kind: "directory", name }`. Real handle cloning is covered by e2e.
- `src/workspace/recents.test.ts` (memoryFs): a same handle is `same`; two memoryFs folders both named `field-notebook` are distinct; `isSameEntry` throwing gives `unknown`; `locationHint` disambiguates same-name rows; `PriorLocation` is computed for missing, elsewhere, present and unverified (with `denyPermission`).
- `src/workspace/identityChange.test.ts`: the copy restamps only `fromId` chats (unknown keys kept, others untouched) and the provenance stamp; the manifest gets `toId`, `copiedFrom` and `copiedAt`; `.md` files, `books/*` and `documents.json` stay **byte-identical**; failure injected after each step, then `resumeIdentityChange` completes with the same `toId`; a second journal is never started.
- `src/workspace/manifest.test.ts`: `reidentifyManifest` refuses an unexpected `from` and is idempotent at `to`.
- `src/workspace/readOnly.test.ts`: `put`/`remove`/`commit` reject with zero filesystem calls; read-only folder stores list a missing `notes/` as empty without creating it; an enumeration error is a load error, not empty.
- `src/hooks/useNotes.test.ts`: `flushPending` returns failures per note; `unsavedNotes` covers pending, running and failed; `discardPending` leaves running writes alone.
- `src/hooks/useStorageBackend.test.ts` (memoryWorkspaceDb + memoryFs): A→B→A rapid clicks commit only A with one guard advance; cancel during phase 1 keeps A's `scopeKey`; denied permission keeps A; read-granted-only opens `access: "read"`; `regainAccess` does not advance the guard; Disconnect keeps the entry; Forget never touches the filesystem.

**App-level** (`src/App.workspaceSwitch.test.tsx`, next to `App.workspaceScope.test.tsx`, same helpers): two memoryFs folders, "Field notebook" and "Reading room", each holding document id 17 with different bodies.

1. A delayed save started in Field notebook, then switch (saved first through Save and switch): Field notebook's file gets the text, Reading room's file is byte-unchanged, and Reading room shows its own 17.
2. An Ask started in Field notebook and resolved after the switch: not rendered in Reading room; its conversation exists only in Field notebook's `chats/`.
3. Save and switch with injected write failure: the dialog stays, Field notebook stays current, the alert text matches, and no `guard.advance`.
4. Keep draft and switch: the draft is recorded with workspace id, note id, base revision and buffer; Field notebook's file is not written; reopening Field notebook shows "Restore draft" with the workspace and revision. Quota failure leaves the button disabled and no switch.
5. The same folder picked twice gives one row; two same-name folders give two rows with hints.
6. A copied UUID folder shows the identity dialog. Relocate keeps the id and replaces the location. Independent copy gets a new id, and its copied conversations are listed (not `skipped`).
7. Permission revoked mid-session: the exact banner "Folder access is unavailable. Reconnect to continue." appears; the buffer stays; no localStorage notes keys are written.
8. A read-only folder shows search results; New note and the editor are disabled with the reason.
9. Missing folder: the row says "Folder not found…", and switching keeps the current workspace.
10. Forget with drafts offers keep or discard; files are untouched.
11. Unsupported browser: capability text, Browser-only row only.
12. Keyboard: Escape returns focus to the masthead; the switch announcement contains the workspace name and no note title.

**Storybook:** `WorkspacesPanel.stories.tsx` (current + other + disconnected + missing + same-name + read-only + unsupported + empty) and `SwitchDialog.stories.tsx` (single, plural, save failed, draft failed, IndexedDB unavailable), each with light and dark.

**E2E** (`e2e/workspaces.spec.ts`, Chromium): `page.addInitScript` makes two OPFS directories (`field-notebook` and `reading-room`, both with a manifest and a `notes/17.md`) and stubs `window.showDirectoryPicker` to return `window.__glassboxNextPick`, which the test sets before each pick. It covers: open both; switch through the masthead; isolation of document 17; reload keeps both rows and the current one (real IndexedDB, real handle cloning); picking the same OPFS directory again reuses the row; keyboard open, arrows, Escape and focus return. OPFS handles report `"granted"`, so denied and read-only stay in the App-level tests, and the spec file says so in a comment.

**Gate:** no fixture displays or commits one workspace's payload as another's, conversation history and collection numbering included. `npm run check`, `npm run test:storybook`, `npm run test:e2e` and `npm run bench:bundle` all pass.

## Non-negotiables

- No write ever goes through a store other than the one captured when it was queued. No code path reads a "current folder" global. AI and Ask take `scope` from their call site.
- A disconnected, denied or missing folder is never replaced with browser storage, and is never shown as empty.
- `requestPermission` and `showDirectoryPicker` run only inside a click handler.
- Switching never begins phase 2 with unsaved notes, unless every one of them is in a read-back-confirmed recovery draft.
- Nothing in this milestone edits Markdown. Only the independent-copy operation changes a workspace id, and only through its journal.
- "Saved" is shown only after the store confirms the write.
- Folders are never merged automatically.

## Out of scope

- Workspace names and the identity editor (Notes 03). This milestone shows the manifest name or the folder name.
- Workspace in the URL, multiple windows coordinating a switch, and opening two workspaces at once.
- Cross-workspace search, Ask or moving notes between workspaces. Synchronisation.
- Automatic discovery of folders, and background access to folders not granted.
- Deleting browser-only data, or exporting it to a folder (Notes 01 adoption covers that).
- Absolute paths in location hints (the browser has no such API).
- Recovering drafts from a browser other than this one. A conflict UI for restoring onto a changed note beyond "Restore as new note" (Notes 05, Notes 08).

## Open risks

- **Identity is limited to this browser.** A fresh browser, cleared site data or a forgotten location cannot recognise an earlier copy. The dialog says so, and the contract does not try to do better.
- **`isSameEntry` across permission states.** Chromium answers without permission today. If a browser throws instead, D2 degrades to `unknown`, which D3 handles as `unverified`.
- **The read-permission path is rarely exercised.** Chromium usually grants read and write together. Read-only is mostly reached through mid-session loss and is covered by fakes, not real browsers.
- **Detached save failures after a switch** are invisible, because AppReady has unmounted. D7 makes this unreachable through the UI, but a `beforeunload` or tab close can still race. That is unchanged from today.
- **`fake-indexeddb`** is a new dev dependency. If it is unwanted, test `workspaceDb.ts` through `memoryWorkspaceDb` parity tests and leave the real IndexedDB to e2e.
- **The bundle:** the eager registry, switch lifecycle and read-only gating are the largest eager additions. If the ceiling is threatened, move `recents.ts` hint logic and `readOnly.ts` UI text into the panel chunk first.

## Build notes

<!-- For the engineer: record deviations from this contract, and why, as you build. -->

### What was built

- **Registry and bootstrap:** `src/storage/workspaceDb.ts` (IndexedDB v2: locations, current, drafts; replaces `handleStore.ts`, migrates the legacy `"directory"` key), with `src/test/memoryWorkspaceDb.ts` as the in-memory twin.
- **Locations:** `src/workspace/recents.ts` (`matchLocation`, `classifyOpen`, `classifyCreate`, `PriorLocation`, `locationHint`, `checkLocation`, `requestAccess`, `forgetLocation`) and `src/workspace/access.ts` (`queryAccess`, `folderIsGone`).
- **Read-only:** `src/workspace/readOnly.ts`.
- **Identity:** `src/workspace/identityChange.ts` (journalled independent copy, `resumeIdentityChange`, `reidentifyManifest`, `finishIdentityChange`) and `src/workspace/manifestWrite.ts`.
- **Switch boundary:** `useStorageBackend` (`switchTo`, `cancelSwitch`, `regainAccess`, `reportAccessLost`, access state) with the lazy `src/hooks/backendFlow.ts`. `useNotes` gained `flushPending`, `unsavedNotes`, `discardPending` and `onAccessLost`. `useWorkspaceSwitch` and the lazy `switchDecisions.ts` handle the save and keep-draft paths.
- **UI:**
  - eager: `WorkspaceButton` (rail masthead), the scope footer, read-only and access-lost banners, the switch announcement;
  - lazy: `WorkspaceOverlays` (panel, identity dialog, `SwitchController`), `WorkspacesPanel` (rows, create, forget, identity dialog), `SwitchDialog`, `RecoveryDrafts`;
  - shared: `useModalDialog`.

### Deviations

- **D13 eager list:**
  - The `switchTo` lifecycle (`present`, `commitFolder`, `switchFolder`, `connectPicked`, `openAdopted`) lives in the lazy `backendFlow.ts`, reached through a `FlowKit` of refs and setters.
  - `workspaceDb.ts` is also loaded lazily, and `flow.ts` (inspectFolder) is lazy now too.
  - These keep the initial route under the ceiling. The cost is that boot for a folder user fetches two small chunks before the folder opens.
  - `pickFolder` and `regainAccess` stay eager, so `showDirectoryPicker` and `requestPermission` remain the first await in the click.
- **Module splits** keep write paths out of the eager chunk:
  - `createManifest`, `writeManifest`, `writeManifestText` and `ManifestExistsError` moved from `manifest.ts` to `manifestWrite.ts`;
  - `queryAccess` and `folderIsGone` moved to `access.ts`;
  - `reidentifyManifest` and `finishIdentityChange` live in `identityChange.ts`;
  - `openedLocation` lives in `workspaceDb.ts`.
- **WorkspaceOverlays** is one lazy module that owns the panel closures. `SwitchController` owns the dialog state, cancel and finish. `useWorkspaceSwitch` stays eager and minimal: `{requestSwitch, ask, options, current, settle, run}`.
- **Copy before decision:** for "Open as independent copy", the copy and manifest are written before the dirty-notes decision. The copy touches only the picked folder, never the open one.
- **Trailing newlines:** the copy's restamp keeps each JSON file's original trailing newline, so the only bytes that change are the ids.
- **Duplicate ids:** a `DuplicateWorkspaceError` on commit is shown as the panel's `rememberError`, not as a thrown error.
- **The identity question at the gate** (no workspace open) renders at App level as `IdentityQuestionDialog`. Inside the panel, it renders in the panel chunk.
- **Unreadable create:** an unreadable folder in Create goes through `requestSwitch`, then `present`, so the existing folder-problem panel explains it.
- **Settings:** Connect and Disconnect go through the same dirty-notes decision as the panel. The Disconnect target is named "the workspace list".
- **`UnsavedNote.savedUpdatedAt`** was added so a recovery draft records the base revision the store last confirmed.
- **RecoveryDrafts** takes `createDraft(format)` and builds the "(recovered)" title itself.
- **`useModalDialog`:**
  - It keeps a nest-safe counter, so the app stays inert when one dialog hands over to another.
  - `focusAfterDialogs()` moves focus back only after the last dialog has unmounted and `inert` is gone. The e2e spec found this: in Chromium, an inert button silently refuses focus, so Escape lost focus. jsdom does not enforce `inert`.
- **The Ask placeholder** reads "Ask this workspace".
- **The bundle baseline entry** in `bench/editor/baselines/bundle.json` is not appended here. The maintainer records it from a clean `npm ci` build.

### Fixed during validation

- **Read-only editor:** the note editor route did not receive `readOnlyReasonId`, so a read-only folder's editor stayed editable. Typing was dropped, but the field looked editable. `NoteStageProps` now carries it through to `NoteEditor`. Covered by App test 8.

### Known limitations

- **Access-lost banner:** only note writes report access loss (`reportAccessLost`). A refused conversation, collection or provenance write shows that store's own error, not the banner.
- **Held edits on a superseded switch:** if "Keep draft and switch" is replaced by another switch that then commits, the held edits are dropped rather than queued again. They are already in the recovery draft, and the workspace they belong to is no longer open.
- **Reconnect from read-only** reopens the folder as a new generation, so the notes list is read again and the screen briefly shows the previous list.
- **SettingsModal:** its own inert handling alongside `SwitchDialog`, when both are open, is not verified in a real browser.
- **Settings "Connect folder":** it does not surface `openPickedFolder`'s message or a `"failed"` outcome. The panel does.
- **`browserHoldsData`** is computed once, when the overlay chunk mounts.
- **The Ask scenario (App test 2)** checks that a question asked in Field notebook, and its saved conversation, never appear in Reading room. An answer still in flight across the switch is covered by the guard test in `App.workspaceScope.test.tsx`, because `route()` answers synchronously.
- **Rail visual baselines:** the darwin rail baselines were updated for the masthead button and scope footer. The `-linux.png` rail baselines need the `visual-baselines` workflow.

### Results

- **Bundle:** initial route **169,153 B gzip** (+2,573 over 166,580; ceiling 169,652).
- **Typecheck:** `tsc -b` passes.
- **Lint:** oxlint reports 23 warnings (≤30).
- **Prettier:** clean.
- **Vitest:** 149 files, **2,119 tests** pass. New:
  - `workspaceDb` 12, `recents` 15, `identityChange` 4, `readOnly` 4;
  - `App.workspaceSwitch` 14;
  - additions to `useNotes`, `useStorageBackend` and `manifest`.
- **Storybook:** `test:storybook` passes, 67 tests, including 22 new stories with a11y in light and dark.
- **E2E:** Playwright Chromium passes, 72 tests including 3 in `workspaces.spec.ts`.

### Review fixes

Six code-review findings were fixed. Each has a test that fails without its fix.

1. **Restore as new note never applied the draft.** `useNotes.createNote(content?)` now creates a note with its title, body (tags taken from the body) and format in one step, and queues it through `scheduleWrite`. `RecoveryDrafts` takes `createNote` instead of `createDraft` plus `updateNote`.
   - Test: `App.workspaceSwitch` "restores a draft whose note moved on as a new recovered note…".
2. **`baseRevision` was the load-time revision.** `NotesStore.put` may now resolve to `{ revision }`, and `fileSystemStore` returns the revision of the document it wrote. `useNotes` keeps a `savedRevision` map, seeded at load and updated on every confirmed put; `UnsavedNote.savedRevision` feeds the draft's `baseRevision`.
   - Test: "offers an in-place Restore draft for a Markdown document that autosaved before Keep draft and switch".
3. **Reconnect from read-only did nothing until a reload.** `ActiveWorkspace` records `readOnly`. In `regainAccess`, a read-only workspace whose write grant succeeds is opened again through `openIfPresent` with `access: "readwrite"`, as a new generation (the switch request is bumped), so the stores are rebuilt without the read-only wrappers. Lost access is still regained in place.
   - Test: "makes a read-only workspace writable without a reload…".
4. **A failed draft could delete an earlier draft.** `WorkspaceDb.putDraft` is replaced by `putDrafts(drafts)`: one readwrite transaction that reads every draft back inside it and aborts on a mismatch. It writes all of them or none, so there is no rollback. The memory test double is atomic too.
   - Tests: `workspaceDb.test.ts` "writes several drafts all or none…", and App "keeps an earlier recovery draft for the note when a later Keep draft and switch is refused".
5. **Edits were dropped before the switch was known.** `discardPending` is replaced by `holdPending(ids)`, which pauses the queued writes and returns `settle(discard)`. `DecisionContext.finish` now returns the switch outcome (or `"stale"`). Keep draft drops the held edits only on `"committed"`; on a failed draft or any other outcome they are queued again, and they save as usual. A held edit whose workspace is no longer open is dropped, because its draft holds it.
   - Tests: `useNotes.test.ts` "writes a held edit once it is released instead of discarded", and App "still saves the edit to Field notebook when … the switch fails".
6. **Relocate was offered for a half-made copy.** `classifyOpen` returns `{ kind: "new" }` when the picked folder has an identity journal. That covers both `openPickedFolder` and `connectPicked`, which call it. `present()` then finishes the copy (`finishIdentityChange`) and opens it under the journal's new id. Relocate is never offered.
   - Test: "finishes a half-made independent copy as a new workspace instead of offering to relocate Field notebook".

After the fixes:

| Check                               | Result                                          |
| ----------------------------------- | ----------------------------------------------- |
| Bundle                              | 169,325 B (+2,745 over 166,580; budget 169,652) |
| `tsc -b`                            | Passes                                          |
| oxlint                              | 23 warnings                                     |
| Prettier                            | Passes                                          |
| Affected vitest files, run serially | 39 files, 558 tests                             |
| `App.workspaceSwitch.test.tsx`      | 20 tests                                        |
| `e2e/workspaces.spec.ts`            | 3 passed                                        |
