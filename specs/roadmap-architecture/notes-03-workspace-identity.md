# Notes 03: give each glassbox its own name and identity (issue #31). Architecture contract

**Source of truth:** [`specs/roadmap/notes-03-name-each-workspace.md`](../roadmap/notes-03-name-each-workspace.md) (12 acceptance criteria) and its mockup [`images/notes-03.png`](../roadmap/images/notes-03.png). This contract fixes what the spec leaves open:

- where the name and tagline live, and what is only a cache of them;
- the one resolver every surface uses to display them;
- how identity relates to Notes 02 matching, relocation and independent copies, and to Editor 03's per-workspace index;
- what existing workspaces need (nothing is rewritten);
- validation, the revision-aware save, external changes and failure copy;
- the settings UI, the masthead, unsaved-edit decisions and accessibility;
- budgets, tests and scope.

It builds on [Notes 01](./notes-01-workspace-adoption.md) (manifest, workspace UUID, scope guard) and [Notes 02](./notes-02-switch-workspaces.md) (recents registry, switch boundary, read-only and lost access). Where this contract and the code disagree after the build, the code wins and this file is fixed in the same change.

Code modules this milestone adds carry `// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md`.

## Today (verify before building)

- **The manifest already holds a name.** `.glassbox/workspace.json` is `{ schema: 1, workspaceId, name, createdAt, …unknown }` (`src/workspace/types.ts`). `parseManifest` (`src/workspace/manifest.ts`) rejects a manifest whose `name` is missing, not a string, **or empty** as `malformed`. New and adopted workspaces get `name = handle.name` (`createManifest(root, picked.name)` in `WorkspacesPanel`, `workspaceName ?? root.name` in `adopt.ts`). Nothing can change the name after creation.
- **Writing is lazy and merge-only.** `manifestWrite.ts` holds `writeManifestText` (one `createWritable`, abort on failure) and `writeManifest` (re-reads, refuses a missing or foreign manifest, merges `{ ...onDisk, ...next }`, so it can add or replace keys but never remove one). `reidentifyManifest` (`identityChange.ts`) spreads the on-disk manifest, so an independent copy keeps every key except `workspaceId`.
- **The display name is resolved in four places, all as `manifest.name || handle.name`:** `backendFlow.ts` (~132, `present`; ~268, `openAdopted`), `useStorageBackend.ts` (~718, `workspaceName`), and the `LocationEntry.name` cache written by `openedLocation` in `workspaceDb.ts`. Panel rows, `locationHint`, `sortLocations`, `FolderUnavailable`, the identity question dialog and `SwitchDialog` read `entry.name` directly. `RecoveryDraft.workspaceName` is a snapshot taken when the draft was kept.
- **The rail masthead is the app's, not the workspace's.** `NotesRail.tsx` (~593) renders `.notes-rail__brand` "Glassbox" (30 px serif), then `WorkspaceButton` (one line, `nowrap` + ellipsis, accessible name "Workspaces, {name} open"), then `<p class="notes-rail__tagline">{COPY.railTagline}</p>` where `COPY.railTagline` is the fixed "Notes, mostly unfinished." (`src/engine/copy.ts:193`). `NotesRail.collapse.test.tsx` asserts that fixed tagline. Below 900 px (`SMALL_QUERY`) and when collapsed, the rail is replaced by a fixed 40 × 40 "Open sidebar" button with no workspace name.
- **Settings** (`SettingsModal.tsx`, owned by `NotesRail`) is a 28 rem modal dialog with sections "Where notes are kept" (`StorageControl`: Connect, Change, Disconnect, Reconnect), "Appearance" and "Index" (lazy `DocumentIndexPanel`). It makes `#root` inert and traps Tab. There is no "About Glassbox" anywhere.
- **Names never key anything.** Notes 02 matches locations by `isSameEntry` and known workspaces by `workspaceId`. Editor 03's cache is the IndexedDB database `glassbox-index:<workspaceId>` with `meta.workspaceId`. `WorkspaceScope` is `{ workspaceId, generation }`. `workspaceKey()` scopes localStorage keys by id.
- **Access:** `useStorageBackend` exposes `access: "readwrite" | "read" | "lost"`, `reportAccessLost()` and `regainAccess()`; `READ_ONLY_REASON` is the shared read-only text.
- **Budgets:** the latest bundle baseline (`bench/editor/baselines/bundle.json`, commit ee40cf5) is **165,901 B** gzip (js 150,134, css 15,767). The ceiling for this milestone is **168,973 B**. The P1, P2 and P3a benches run against the Browser-only workspace with an injected corpus.

## Vocabulary

| Term                | Meaning                                                                                                          | Lives in                            |
| ------------------- | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| workspace id        | Portable UUID (Notes 01). The only identity key. Never changed by this milestone.                                | `.glassbox/workspace.json`          |
| stored name         | The manifest's `name` string exactly as on disk. May be `""`.                                                    | `.glassbox/workspace.json`          |
| stored tagline      | The manifest's optional `tagline`. Absent, or any JSON value if hand-edited.                                     | `.glassbox/workspace.json`          |
| display name        | `displayName(stored name)`: the stored name, or "Untitled workspace" when it is blank.                           | computed                            |
| display tagline     | `displayTagline(stored tagline)`: a non-blank string, else `null` (no line rendered).                            | computed                            |
| identity            | Stored name + stored tagline. Display data only, never a key.                                                    | manifest                            |
| location name cache | `LocationEntry.name`: the stored name last read at that location, so rows can be labelled without folder access. | IndexedDB `workspaces` (Notes 02)   |
| folder name         | `handle.name`. A location hint, never an identity.                                                               | handle / `LocationEntry.folderName` |
| base                | The stored name and tagline the identity form loaded. Save compares the disk with it before writing (D6).        | form memory                         |

## Module plan

```
src/workspace/displayName.ts           NEW, eager, tiny. UNTITLED_WORKSPACE, displayName, displayTagline, identityOf.
src/workspace/identityEdit.ts          NEW, lazy. Limits, grapheme count, validateIdentity, saveIdentity (CAS + write + read-back).
src/workspace/manifest.ts              CHANGE. parseManifest accepts an empty name; WorkspaceManifest gains tagline?: unknown.
src/workspace/types.ts                 CHANGE. WorkspaceManifest type (tagline).
src/workspace/recents.ts               CHANGE. locationHint and sortLocations compare display names.
src/hooks/backendFlow.ts               CHANGE. Pass the stored name and tagline to activate; no "|| handle.name".
src/hooks/useStorageBackend.ts         CHANGE. ActiveWorkspace.tagline; workspaceName via displayName; workspaceTagline;
                                       identityTarget(); applyIdentity(scope, identity).
src/components/WorkspaceButton.tsx     CHANGE. Masthead typography, <bdi>, two-line clamp.
src/components/NotesRail.tsx           CHANGE. Workspace masthead replaces the wordmark and fixed tagline; Open sidebar name.
src/components/SettingsModal.tsx       CHANGE. Lazy "Workspace identity" section first, "About Glassbox" last, leave decision.
src/components/WorkspaceIdentityForm.tsx  NEW, lazy. Form, preview, conflict and leave-decision views.
src/components/workspaceIdentityCopy.ts   NEW, lazy. Every string in D13 except the eager ones.
src/styles/WorkspaceIdentity.css       NEW, lazy (imported by the form).
src/styles/NotesRail.css               CHANGE. Masthead name and tagline rules.
src/components/WorkspacesPanel.tsx, WorkspaceOverlays.tsx, FolderUnavailable.tsx, RecoveryDrafts.tsx
                                       CHANGE. Every name goes through displayName.
src/engine/copy.ts                     CHANGE. railTagline kept only for the no-backend masthead (D10).
README.md                              CHANGE. One bullet: the folder carries its name and tagline in .glassbox/workspace.json.
```

No new runtime or dev dependency. `Intl.Segmenter` is built in.

## Decisions

### D1. Identity lives in the manifest. Everything else is a cache (AC 3, 10)

- **Name and tagline live only in `.glassbox/workspace.json`**, as the keys `name` (already required) and `tagline` (new, optional). That is the only place that travels with the folder, which AC 10 and the spec's "portable configuration" require. IndexedDB, localStorage and `.glassbox/` files other than the manifest hold no identity.
- **`schema` stays 1.** `tagline` is an additive optional key. Every Notes 01 and Notes 02 build already preserves unknown keys on rewrite, so an older build that opens a renamed folder keeps the tagline. Bumping the schema would make older builds refuse the folder as `unsupported` for a cosmetic change.
- **Identity is not workspace ownership.** Renaming never touches `workspaceId`, `createdAt`, `copiedFrom`, documents, `documents.json`, `provenance.json`, `books/`, `chats/`, backups or journals (AC 3).
- **The location name cache** (`LocationEntry.name`, Notes 02 D1) now means "the stored name last read at this location", which may be `""`. It is refreshed on every committed open (as today) and after a successful save (D6). It is never read back into a manifest and never wins over a manifest that can be read. It needs no IndexedDB version bump: the field and its type are unchanged.
- **The tagline is not cached** in IndexedDB. Only the current workspace shows one, and its manifest is read on open.

### D2. One resolver for every surface (AC 1, 6, seams)

```ts
// src/workspace/displayName.ts
export const UNTITLED_WORKSPACE = "Untitled workspace";
/** The stored name, or the fallback when it is blank. Never trims or rewrites what it shows. */
export const displayName = (stored: string | null | undefined): string =>
  typeof stored === "string" && stored.trim() !== ""
    ? stored
    : UNTITLED_WORKSPACE;
/** A tagline to render, or null for no line at all. A non-string is ignored, not shown. */
export const displayTagline = (stored: unknown): string | null =>
  typeof stored === "string" && stored.trim() !== "" ? stored : null;
export const identityOf = (
  m: WorkspaceManifest,
): { name: string; tagline: unknown } => ({
  name: m.name,
  tagline: m.tagline,
});
```

- **Callers store raw values and resolve at render.** `backendFlow` passes `manifest.name` and `manifest.tagline` unchanged to `activate`. `useStorageBackend.workspaceName` becomes `displayName(active.name)` for folders and stays `BROWSER_ONLY_LABEL` for the Browser-only workspace. It gains `workspaceTagline: string | null` (`displayTagline(active.tagline)`, always `null` for Browser-only).
- **The old fallback to the folder name is removed.** It was reachable only through a hand-edited manifest, since `parseManifest` rejected an empty name. A blank stored name now shows "Untitled workspace" (spec). The folder name is still shown as a location hint, never as the name.
- **Every surface uses it:** masthead, Workspaces panel rows and their buttons and announcements, `locationHint` and `sortLocations` (compare display names, so two blank names count as the same name), the identity question dialog, `SwitchDialog`, `FolderUnavailable`, the App status region ("Opening {name}…", "{name} is open."), the Ask eyebrow, the settings form and its preview.
- **Recovery drafts** show the current display name of the open workspace rather than `draft.workspaceName`, since a draft is only shown in its own workspace (Notes 02 D7) and the snapshot may predate a rename. The stored field is unchanged; the forget confirmation, which names a workspace that is not open, keeps using the cache.

### D3. Existing workspaces: nothing is rewritten (migration)

- **Opening never writes the manifest.** Existing manifests already hold a non-empty `name` (the folder name at creation or adoption) and no `tagline`. They display exactly as before: the stored name, no tagline line. There is no migration step, no journal and no write on open, so opening a folder read-only, or in an older build afterwards, behaves as today.
- **`parseManifest` changes in one place:** `name` must still be a string, but `""` is accepted. A missing or non-string `name` stays `malformed` (Notes 01 behaviour: a damaged manifest is never opened or replaced). `tagline` is never validated at parse time: identity must not make a workspace unopenable.
- **Legacy location entries** (`workspaceId: null`, `name = handle.name` from the Notes 02 v1 migration) keep showing the folder name until their first open reads the manifest, as today.
- **Over-limit legacy values** (a hand-edited 500-character name) open, display (clamped, D10) and survive every save that does not edit that field (D5).
- **Older builds** reject a manifest with `name: ""` as malformed and show the Notes 01 damaged-manifest panel without writing. That is a safe failure, recorded as R2.

### D4. Identity never keys anything (Notes 02, Editor 03, scope)

- **Notes 02 matching is unchanged.** `matchLocation` uses `isSameEntry`; the known-workspace check (D3 there) compares `workspaceId`. Two folders with the same name are two locations; a renamed folder is the same location. Names are never compared to decide identity.
- **Relocate** moves a `LocationEntry` to a new handle and writes no file, so the name and tagline come from whichever manifest is opened. **Open as independent copy** keeps `name` and `tagline` (`reidentifyManifest` spreads the on-disk manifest; add a test). The copy and the original then share a name, which is valid (AC 6); the panel's location hints set them apart (`ID xxxx`, dates). Glassbox does **not** append "(copy)" or otherwise write a name the owner did not choose.
- **Editor 03** keys its database by `workspaceId` (`glassbox-index:<id>`, `meta.workspaceId`). A rename touches neither, so no index rebuild, orphan sweep or `deleteDatabase` follows. An independent copy gets a new id and a new index, as already specified.
- **Scope and generation.** Saving identity does **not** call `activate` or `guard.advance`. `scopeKey` is unchanged, `AppReady` does not remount, the editor buffer, save states, Ask, the index scheduler and `workspaceKey` localStorage entries are untouched. `applyIdentity(scope, identity)` updates `active.name` and `active.tagline` in place, and ignores a scope that is no longer current.
- **Identity collision behaviour** (two locations claiming one `workspaceId`) stays Notes 02's `DuplicateWorkspaceError` and identity dialog, regardless of names.

### D5. Validation (AC 6, 8, 9)

All in `identityEdit.ts`, pure, run on Preview, on Save, on blur, and on every input once a field has shown an error.

1. **Normalisation on save:** leading and trailing whitespace is trimmed (`String.prototype.trim`). Internal spacing, Unicode, quotes, emoji and bidirectional characters are kept exactly; no NFC/NFD normalisation. A whitespace-only name saves as `""` and displays "Untitled workspace". A blank tagline removes the `tagline` key.
2. **Length** counts grapheme clusters of the trimmed value with `new Intl.Segmenter(undefined, { granularity: "grapheme" })`. Name ≤ **120**, tagline ≤ **240**. Without `Intl.Segmenter`, count code points (`[...s].length`): it can only over-count, so it never admits an over-limit value. Exactly 120 passes; 121 fails.
3. **Characters:** reject Unicode control characters (`\p{Cc}`, which includes line breaks and tabs) and lone surrogates (`!s.isWellFormed()`, with a regex fallback). A lone surrogate would be written as U+FFFD by `createWritable`, so the read-back would differ (AC 8). Bidi controls (`\p{Cf}`, e.g. U+202E) are allowed; D10 isolates them on render.
4. **Legacy over-limit values:** a field whose trimmed value equals its loaded base is never length-checked. The form shows a notice under that field instead (D13). Editing the field applies the limit to the whole value (AC 9). Nothing is ever clipped: an over-limit value stays in the field with an inline error.
5. **Duplicates are valid.** No uniqueness check against other locations; the form carries the static line "Names do not have to be unique…" (D13).
6. **Errors** name the field, the permitted length and the current count, keep the input, set `aria-invalid`, and block Save and Preview's update until fixed. Validation never touches the disk.

### D6. Save: revision-aware, confirmed, in place (AC 3, 5, 11)

```ts
// src/workspace/identityEdit.ts (lazy)
export interface IdentityBase {
  workspaceId: string;
  name: string;
  tagline: unknown;
}
export interface IdentityDraft {
  name: string;
  tagline: string;
}
export type SaveIdentityOutcome =
  | { kind: "saved"; name: string; tagline: string | undefined }
  | { kind: "invalid"; errors: IdentityErrors }
  | { kind: "changed-elsewhere"; disk: { name: string; tagline: unknown } }
  | { kind: "other-workspace" }
  | {
      kind: "failed";
      reason: "permission" | "quota" | "unavailable" | "write" | "verify";
      detail: string;
    };

export const saveIdentity: (
  root: FileSystemDirectoryHandle,
  base: IdentityBase,
  draft: IdentityDraft,
) => Promise<SaveIdentityOutcome>;
```

Order:

1. `validateIdentity(draft, base)`; `invalid` stops here with no I/O.
2. The caller checks `guard.isCurrent(scope)` and `access === "readwrite"` first; the form disables Save otherwise (D8).
3. **Re-read** with `readManifest(root)`. `missing`, `malformed`, `unsupported` or `unreadable` → `failed` (`unavailable`, or `permission` for `NotAllowedError`/`SecurityError`). Nothing is created or replaced (Notes 01 rule).
4. **Different workspace:** on-disk `workspaceId !== base.workspaceId` → `other-workspace`. Never written.
5. **Compare-and-swap on identity:** on-disk `name` and `tagline` (compared with `JSON.stringify` of the raw values) differ from `base` → `changed-elsewhere` with the disk values. Changes to any other key (for example `copiedFrom`) are not a conflict; they are kept.
6. **Patch only what changed:** start from the parsed on-disk object (all keys, original order). Set `name` only if the draft name differs from `base.name`; set or delete `tagline` only if the draft tagline differs from the loaded value. Write with `writeManifestText`. Chromium's `createWritable` writes to a swap file and replaces the original atomically on `close()`, so an interrupted or aborted write leaves the previous manifest intact; there is no torn state to recover.
7. **Read back** and compare with `manifestText(next)`; a mismatch → `failed` (`verify`).
8. Errors map: `NotAllowedError`/`SecurityError` → `permission`; `QuotaExceededError` → `quota`; anything else → `write`.

After `saved`, the form (not the module):

- calls `backend.applyIdentity(scope, { name, tagline })` (D4), so the masthead changes only now (AC 4, mockup);
- best effort `workspaceDb.putLocation({ ...entry, name })` for the current entry; a failure is ignored because the manifest is the truth and the next open refreshes the cache;
- sets the new base, so the form is clean, and announces "Workspace identity saved." once.

On `failed`: the form keeps every edited value, shows "Could not save workspace identity. Reconnect or try again." (`role="alert"`) with the detail sentence below, and focus stays on Save. `permission` also calls `backend.reportAccessLost()`, so the Notes 02 banner and Reconnect path appear; after `regainAccess()` the same form can save again without reloading.

The window between step 3's read and step 6's write is a few milliseconds and the File System Access API has no conditional write. Two writers racing inside it is accepted (R1); the CAS catches every change made before Save was pressed, which is the case AC 11 describes.

### D7. External changes and copied-workspace conflicts (AC 11)

- **The form loads a fresh base** with `readManifest` when the identity section mounts, not from the cached `active` values. If the disk differs from what the masthead shows (another tab, a sync tool, a hand edit), `applyIdentity` updates the masthead and the form starts from the disk. Nothing is in the form yet, so nothing is overwritten.
- **On `changed-elsewhere`** the form shows an inline panel (`role="alert"`, focus moves to its heading) titled "Workspace identity changed elsewhere", listing the identity now in the folder, and keeps the proposed values in the fields:
  - **"Use the saved identity"** (reload): replaces the fields and the base with the disk values, calls `applyIdentity`, closes the panel, focus to the name field. The local proposal is discarded by this explicit choice only.
  - **"Keep my changes"** (review): sets the base to the disk values and keeps the fields, closes the panel, focus to Save. The next Save overwrites the disk values on purpose.
- **On `other-workspace`** (the folder was replaced, or made an independent copy elsewhere while the form was open): the same heading, the body from D13, no write and no reload action. Save stays `aria-disabled` for this form instance; the values stay in the fields until the owner cancels or closes Settings. Reopening the folder goes through Notes 02.
- **No polling or file watching.** External changes made while no form is open show on the next open of the workspace or of the form. Live detection is Notes 08.

### D8. The settings UI (AC 4, 5, 12; mockup)

The editor is the first section of `SettingsModal`, loaded lazily like `DocumentIndexPanel` (`lazy(() => import("./WorkspaceIdentityForm"))`, `Suspense fallback={null}`). Settings is per workspace already (its Index section is), so it is the place for workspace configuration. The mockup's separate page and two-column preview become a stacked layout inside the 28 rem dialog. The section order becomes: Workspace identity, Where notes are kept, Appearance, Index, About Glassbox.

`SettingsModal` gains props `identity: { kind: "folder" | "browser-only"; target: IdentityTarget | null; pending: string | null; access; readOnlyReason; onSaved; onAccessLost }`, where `IdentityTarget = { root, scope, entryId, folderName, isCurrent(): boolean }` comes from `useStorageBackend.identityTarget()`.

The folder form, top to bottom:

1. `<h3>` "Workspace identity" and the intro line.
2. `<form>` with "Workspace name" (`<input type="text" dir="auto" autocomplete="off" spellcheck="false">`) and its counter; "Tagline (optional)" (`<textarea rows="2" dir="auto">`, vertical resize) and its counter; the helper sentence.
3. "Folder location · unchanged" with `folderName` and the duplicate-names line. The browser exposes no absolute path (Notes 02 D2), so the folder name is the location shown.
4. Actions: "Preview", "Save identity" (primary, `type="submit"`, so Enter in the name field saves), "Cancel". The dirty line "Unsaved identity changes · only this workspace" shows while the fields differ from the base.
5. After the first Preview: a preview region labelled "Preview only · not applied", showing the masthead (name, tagline) through the same presentational component as the rail, with the fallback text when blank, and the footnote. It follows the fields live after the first press. It never changes the rail, the panel, the tab title or anything outside the dialog.
6. The fallback note ("An empty name displays…") under the form.

Behaviour:

- **Cancel** restores the base values, clears errors and the preview, and keeps focus on Cancel. It does not close Settings.
- **Save** while not dirty is `aria-disabled` (not `disabled`, so focus is never dropped). While saving, its label is "Saving…", it is `aria-disabled`, and the fields are `readOnly`.
- **Read-only or lost access:** fields and Preview work; Save is `aria-disabled` with `aria-describedby` pointing at `READ_ONLY_REASON` and the existing "Reconnect folder" action.
- **Pending switch** (Notes 02 phase 1 in progress when Settings opens): the form renders its values read-only with "Opening {name}. Identity can be edited once it is open." A switch that commits remounts `AppReady` and the form with it; Save also refuses when `!target.isCurrent()`.

### D9. Unsaved identity edits and leaving (AC 4)

An identity draft is not a document, so it does not go through `useWorkspaceSwitch` or recovery drafts. While Settings is open the rest of the app is inert, so the only ways to leave the form are inside the dialog: Close, Escape, a backdrop click, and `StorageControl`'s Connect, Change and Disconnect (each a switch). `SettingsModal` routes all of them through `leaveIdentity(action)`:

- Clean form: run `action` at once.
- Dirty form: an inline decision replaces the action row (not a nested modal; focus moves to its heading): "Save your identity changes?" with **"Save identity"** (initial focus; runs D6 and continues only on `saved`, otherwise stays with the D6 error), **"Discard changes"** (drops the draft, runs `action`), **"Keep editing"** (closes the decision, focus returns to the control that triggered it; Escape does the same).
- The destination workspace never receives the draft. A save always targets the captured `target.root` and `target.scope`.
- While dirty, a `beforeunload` listener asks the browser to confirm a tab close or reload, the same way Notes 05 guards a dirty document.

### D10. Masthead and other surfaces (AC 1, 2, 7, 8)

- **The workspace is the masthead.** When a workspace is open, `NotesRail` drops the "Glassbox" wordmark and the fixed `COPY.railTagline`. `WorkspaceButton` takes the masthead type (serif, 26 px/1.15, `--color-text`) with the chevron, and is the first element of `.notes-rail__identity`. Below it, `<p class="notes-rail__tagline" dir="auto">` renders `workspaceTagline`, or nothing when it is `null` (no empty line, no placeholder). When no backend exists (unit tests, the legacy path), the old wordmark and fixed tagline render as today.
- **Glassbox stays recognisable as the app:** "About Glassbox" is a Settings section (D13), the Workspaces panel keeps its "GLASSBOX" eyebrow, the tab title keeps "… · Glassbox", and `<main aria-label="Glassbox">` is unchanged.
- **Long names:** the name wraps with `overflow-wrap: anywhere` and clamps to two lines (`-webkit-line-clamp: 2`, ellipsis). The tagline clamps to two lines. The button's accessible name carries the full name. The keyboard way to inspect the full value is the button itself: it opens the Workspaces panel, whose current row shows the full name unclamped (`overflow-wrap: anywhere`), and Settings shows it in the field. `title` tooltips are not used (not keyboard reachable).
- **Narrow and collapsed:** the drawer (below 900 px) shows the same masthead. Below 480 px the tagline is hidden in the drawer, so the switcher keeps its room; the editor's save status is in the stage and unaffected. The collapsed "Open sidebar" button's accessible name becomes "Open sidebar, {name}"; it gains no visible text (O3).
- **The panel and every other surface** use `displayName` (D2). Picker rows keep Notes 02's location hints; `locationHint` now adds the folder whenever it differs from the display name, which a rename makes the common case.
- **Text only.** Names and taglines render as React text nodes. No `dangerouslySetInnerHTML`, no Markdown rendering, no `href` built from them. Visible names in sentences are wrapped in `<bdi>`; standalone names and inputs get `dir="auto"`, so a right-to-left name or an embedded U+202E cannot reorder the surrounding UI.
- **Not retrieval data.** The tagline and name are never passed to `searchNotes`, the TF-IDF index, Ask's request, explore, provenance, document titles or tags. The Ask eyebrow shows the display name as a label only.

### D11. The Browser-only workspace and unsupported browsers

- **The Browser-only workspace keeps the fixed name "Browser-only workspace" and has no tagline (O1).** Notes 01 made that exact label the safeguard that tells a writer their notes are not in a folder; letting it read "Small observations" would hide that. It has no manifest and nothing portable to carry a name.
- Its identity section shows the name as text, no inputs, and: "The Browser-only workspace keeps this name, so it is never mistaken for a folder. Open a folder workspace to give it a name of its own." Unsupported browsers (no File System Access) see the same.
- No localStorage key is added for identity.

### D12. Accessibility (AC 7, 12)

- **Labels and descriptions:** each field has a `<label>`; `aria-describedby` lists, in order, the error (when present), the counter, and the helper or legacy notice. The counter is not a live region and is not announced per keystroke.
- **Errors:** on Save or Preview with invalid fields, focus moves to the first invalid field, which has `aria-invalid="true"`; its error text names the field and the limit. No error summary is needed for two fields.
- **Announcements:** one polite `role="status"` region in the section says "Workspace identity saved." once per save and is cleared on the next edit. Failures and conflicts use `role="alert"`. The preview region is `role="region"` with an accessible name, and is not live.
- **Focus:** Save keeps focus through saving, success and failure (`aria-disabled`, never `disabled`). Cancel keeps focus on Cancel. The leave decision and the conflict panel take focus on their heading (`tabIndex={-1}`) and return it as D7 and D9 say. Escape closes an open decision or conflict panel before the dialog.
- **Keyboard path:** Tab reaches name, tagline, Preview, Save, Cancel, the folder location text (static), then the rest of Settings including "About Glassbox". Enter in the name field submits; Enter in the tagline inserts a line break, which validation then reports (O4).
- **Visual:** existing tokens only, light and dark; 44 × 44 px targets for the three actions; the existing `:focus-visible` ring; reflow at 320 px (stacked, no horizontal scroll); no animation, so nothing to reduce.

### D13. Copy (exact)

Eager (in `src/workspace/displayName.ts` or `copy.ts`): "Untitled workspace"; "Open sidebar, {name}".

Lazy (`workspaceIdentityCopy.ts`):

| Where                | Text                                                                                                                                                                                                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Section heading      | Workspace identity                                                                                                                                                                                                                                                                        |
| Intro                | A name for this notebook, wherever its folder goes.                                                                                                                                                                                                                                       |
| Labels               | Workspace name · Tagline (optional)                                                                                                                                                                                                                                                       |
| Counter              | {n} / 120 characters · {n} / 240 characters                                                                                                                                                                                                                                               |
| Helper               | Changes the name shown in Glassbox. Your folder name stays the same.                                                                                                                                                                                                                      |
| Location eyebrow     | Folder location · unchanged (uppercase by CSS)                                                                                                                                                                                                                                            |
| Duplicates           | Names do not have to be unique. Location hints distinguish workspaces with the same name.                                                                                                                                                                                                 |
| Actions              | Preview · Save identity · Cancel; while saving: Saving…                                                                                                                                                                                                                                   |
| Dirty line           | Unsaved identity changes · only this workspace                                                                                                                                                                                                                                            |
| Preview label        | Preview only · not applied (uppercase by CSS)                                                                                                                                                                                                                                             |
| Preview footnote     | Only the name and tagline change. Files, collection order, conversations and workspace ownership stay the same. The masthead changes only when the save succeeds.                                                                                                                         |
| Fallback note        | An empty name displays "Untitled workspace". An empty tagline leaves no placeholder line.                                                                                                                                                                                                 |
| Saved                | Workspace identity saved.                                                                                                                                                                                                                                                                 |
| Failed               | Could not save workspace identity. Reconnect or try again.                                                                                                                                                                                                                                |
| Failed detail        | permission: Glassbox no longer has access to this folder. · quota: There is no space left to save the change. · unavailable: The workspace file could not be read, so nothing was written. · write / verify: The change could not be confirmed on disk, so the previous identity is kept. |
| Name too long        | Workspace name can be up to 120 characters. It has {n}.                                                                                                                                                                                                                                   |
| Tagline too long     | Tagline can be up to 240 characters. It has {n}.                                                                                                                                                                                                                                          |
| Control characters   | Remove line breaks and control characters from the {workspace name \| tagline}.                                                                                                                                                                                                           |
| Unpaired surrogate   | The {workspace name \| tagline} contains a character that cannot be saved. Delete it and type it again.                                                                                                                                                                                   |
| Legacy notice        | This {name \| tagline} is longer than {120 \| 240} characters. It is kept as it is unless you edit it.                                                                                                                                                                                    |
| Conflict heading     | Workspace identity changed elsewhere                                                                                                                                                                                                                                                      |
| Conflict body        | The folder now says: {name}{, "tagline" \| , no tagline}. Your changes are still in the form.                                                                                                                                                                                             |
| Conflict actions     | Use the saved identity · Keep my changes                                                                                                                                                                                                                                                  |
| Other workspace body | This folder now holds a different workspace, so nothing was saved. Your changes are still in the form. Open the folder again from Workspaces.                                                                                                                                             |
| Pending switch       | Opening {name}. Identity can be edited once it is open.                                                                                                                                                                                                                                   |
| Browser-only         | The Browser-only workspace keeps this name, so it is never mistaken for a folder. Open a folder workspace to give it a name of its own.                                                                                                                                                   |
| Leave decision       | Save your identity changes? / The name and tagline you edited for {name} have not been saved. / Save identity · Discard changes · Keep editing                                                                                                                                            |
| About heading        | About Glassbox                                                                                                                                                                                                                                                                            |
| About body           | Glassbox is a local-first Markdown notebook. It shows why it finds what it finds, and it uses no language model. Your workspace's name belongs to your folder; Glassbox is the app that opens it.                                                                                         |

No emoji, no exclamation marks, no "sync".

### D14. Performance and bundle

- **Eager additions only:** `displayName.ts`, the `tagline` plumbing and `applyIdentity`/`identityTarget` in `useStorageBackend`, the masthead markup and CSS, the `parseManifest` change, the `SettingsModal` lazy import and leave routing, the Open-sidebar name. Expected under +1,000 B gzip.
- **Lazy:** `WorkspaceIdentityForm`, `identityEdit.ts` (with `Intl.Segmenter` use), `workspaceIdentityCopy.ts`, `WorkspaceIdentity.css`. Reported, not gated; target ≤ 5 KB gzip.
- **No new work on hot paths.** The manifest is already read once per open; this milestone reads the same object. Nothing runs per keystroke in the editor. Grapheme counting runs per keystroke only inside the identity form, on at most a few hundred characters. A save writes one small file and triggers no remount, no list reload and no index work (D4).

## Budgets

| Budget               | Limit                                                                       | Gate                                                |
| -------------------- | --------------------------------------------------------------------------- | --------------------------------------------------- |
| Initial-route bundle | ≤ +3,072 B gzip over 165,901 B, so **≤ 168,973 B**. Target ≤ +1,000 B.      | `npm run bench:bundle`                              |
| Lazy identity chunk  | ≤ 5 KB gzip (JS + CSS); reported                                            | `bench:bundle` report                               |
| P1, P2, P3a          | No regression under the smoke gate (> 20 % **and** > 5 ms worse p95 fails)  | `npm run bench:editor:smoke`                        |
| Open path I/O        | No additional filesystem call on workspace open (manifest still read once)  | Unit test on `createMemoryFs` mutation and read log |
| Save path            | Exactly one file written (`.glassbox/workspace.json`); zero other mutations | App test (mutation log)                             |
| Remounts on save     | Zero: `scopeKey` unchanged, `guard.advance` not called                      | `useStorageBackend` test                            |

Append a `bench/editor/baselines/bundle.json` entry from a clean `npm ci` build with the justification "Notes 03 (#31): workspace identity masthead and lazy identity form (+N B)", or record in Build notes why it was left to the maintainer, as Notes 02 did.

## Validation

**Unit (Vitest):**

- `src/workspace/displayName.test.ts`: `""`, spaces, tabs-only and NBSP-only names → "Untitled workspace"; internal double spaces, emoji, combining marks, RTL text and quotes returned unchanged; tagline `""`, whitespace, number, object, `null`, absent → `null`.
- `src/workspace/identityEdit.test.ts` (`createMemoryFs`):
  - grapheme counts: family emoji ZWJ sequence = 1, flag = 1, `e` + U+0301 = 1, Hangul jamo sequence = 1; 120 passes, 121 fails, likewise 240/241; the code-point fallback with `Intl.Segmenter` stubbed out never admits 121;
  - trim on save, whitespace-only → `""`, blank tagline deletes the key, internal spacing kept;
  - `\n`, `\t`, U+0000 rejected; lone surrogate rejected; U+202E, `<img src=x onerror=alert(1)>`, `[x](javascript:alert(1))`, `"quotes"` and `\` accepted and round-trip byte-exactly through the manifest;
  - legacy 500-character name: saving only a tagline change keeps the name byte-identical; editing the name reports the limit and keeps the input;
  - save writes only `.glassbox/workspace.json` (mutation log), keeps unknown keys and key order, never changes `workspaceId`/`createdAt`/`copiedFrom`;
  - `changed-elsewhere` when the disk name or tagline differs from the base; no conflict when only an unknown key changed (and that key is kept);
  - `other-workspace` on a different id; `missing`/`malformed`/`unsupported` manifest → `failed` with zero writes and no `createManifest`;
  - `denyPermission("writes")` → `permission`; `failQuota` → `quota`; `failNextWrite` → `write` and the previous manifest still parses with the old name; a tampered read-back → `verify`.
- `src/workspace/manifest.test.ts`: `name: ""` is `ok`; missing or non-string `name` still `malformed`; a non-string `tagline` is `ok`.
- `src/workspace/recents.test.ts`: two entries with names `""` and `"   "` get same-name hints; a renamed entry shows `Folder "…"`; `sortLocations` orders by display name.
- `src/workspace/identityChange.test.ts`: an independent copy keeps `name` and `tagline` byte-for-byte.
- `src/hooks/useStorageBackend.test.ts`: open reads tagline into `workspaceTagline` with no extra read; `applyIdentity` updates `workspaceName` without changing `scopeKey` or advancing the guard; a stale scope is ignored; the location cache is updated, and a `putLocation` rejection does not fail anything; opening the same folder with an empty `memoryWorkspaceDb` (another browser) shows the stored name and tagline and no recents, drafts or decisions.

**Components (Vitest + Testing Library):**

- `WorkspaceIdentityForm.test.tsx`: exact labels, helper and counters; Preview labelled "Preview only" changes the preview and not the rail; Cancel restores the base and keeps focus; invalid Save focuses the first invalid field with `aria-invalid` and the error in its description; success announced exactly once and focus stays on Save; each failure shows the exact message, keeps both values, and `permission` calls `onAccessLost`; conflict panel: both actions behave as D7 and focus moves as specified; `other-workspace` keeps values and leaves Save `aria-disabled`; read-only access: Save `aria-disabled` with the read-only reason; pending switch text; Browser-only view has no inputs.
- `SettingsModal.test.tsx`: section order including "About Glassbox"; with a dirty form, Escape, Close, backdrop, Connect and Disconnect each show the leave decision; Save identity continues only on success; Discard runs the action without writing; Keep editing returns focus; a clean form never asks.
- `NotesRail.collapse.test.tsx` (intentional change): the masthead shows the workspace name and its tagline in the old tagline position, before New and Search; a `null` tagline renders no `.notes-rail__tagline` element; no "Glassbox" wordmark when a workspace button is passed; the wordmark and fixed tagline remain when it is not. "Open sidebar, {name}" is the collapsed button's name.

**App-level** (`src/App.workspaceIdentity.test.tsx`, same helpers as `App.workspaceSwitch.test.tsx`, two `createMemoryFs` folders):

1. Rename "field-notebook" to "Small observations" with a tagline: the masthead, the panel's current row, the Ask eyebrow and the switch announcement all show the new name; an unsaved editor buffer and its save state survive the save; `.md` files, `documents.json`, `books/`, `chats/` and `provenance.json` are byte-identical; no `glassbox-index:*` database is deleted or rebuilt.
2. Two folders both named "Small observations": both rows listed with distinguishing hints; switching between them works.
3. The manifest is edited on disk while the form is dirty: Save shows "Workspace identity changed elsewhere"; both actions behave as D7.
4. Permission revoked before Save: the failure message, both values kept, the Notes 02 access banner, and after Reconnect the same form saves.
5. Dirty identity, then Disconnect from Settings: the leave decision; Discard disconnects with the manifest unchanged; Save identity writes then disconnects.
6. A tagline whose words appear in no note: searching or asking for them returns no hit from the tagline.
7. A blank name: masthead "Untitled workspace", manifest `name: ""`, reopen still opens.
8. Names with `<script>`, Markdown link syntax and RTL text render as literal text; no element other than the expected text node is created.

**Storybook:** `WorkspaceIdentityForm.stories.tsx` (filled, blank with fallback, preview shown, name too long, legacy over-limit, saving, failed, changed elsewhere, other workspace, read-only, pending switch, Browser-only), and rail masthead stories (long name, RTL name, no tagline, long tagline), each in light and dark and at 320 px, with the a11y addon at `error`.

**E2E** (`e2e/workspaces.spec.ts`, Chromium, OPFS stub as in Notes 02): rename through Settings by keyboard only, reload, the masthead keeps the name; the OPFS `workspace.json` holds the new `name` and `tagline` and the old `workspaceId`; the notes file is byte-identical. Rail visual baselines are updated for the new masthead (darwin locally; linux through the `visual-baselines` workflow).

**Gates:** `npm run check` (oxlint ≤ 30 warnings, prettier, `tsc -b`, Vitest with coverage), `npm run build`, `npm run test:storybook`, `npm run test:e2e`, `npm run bench:bundle`, `npm run bench:editor:smoke`.

## Non-negotiables

- Identity is never a key: no code path compares names to decide which workspace, location, index or scope something belongs to.
- Saving identity writes exactly one file, `.glassbox/workspace.json`, and changes only `name` and `tagline` in it. It never creates, replaces or re-identifies a manifest.
- "Workspace identity saved." appears only after the write was read back and matched.
- An external change is never overwritten without the owner choosing "Keep my changes".
- Edited values are never cleared by a failure, a conflict or validation.
- Opening a workspace never writes its manifest.
- Names and taglines are text, never HTML, Markdown, URLs, retrieval input or AI instructions.
- Saving identity never remounts the app or advances the workspace guard.

## Out of scope

- Renaming the folder, a unique-name rule, logos, colours, custom CSS or any theme setting.
- Naming the Browser-only workspace (O1).
- Identity in the tab title, the URL, exports or published output.
- Live detection of external manifest changes, and multi-tab coordination beyond the save-time CAS (Notes 08).
- A visible workspace name in the collapsed or narrow stage (O3).
- An "Edit identity" shortcut in the Workspaces panel (O6).
- Account profiles, synchronisation, and identity for AI swimlane features beyond displaying the name.

## Open risks

- **R1. No conditional write.** Another writer can change the manifest between the CAS read and the write. The window is milliseconds; detection covers everything before Save. A real fix needs a lock file, which is not worth it for a display label.
- **R2. Older builds and a blank name.** A pre-Notes 03 build reports `name: ""` as a damaged manifest (safely, without writing). The app is served from one origin, so this only affects a tab left open on an old build or a self-hosted older copy. If the owner rejects that, O5's alternative avoids it.
- **R3. Hand-formatted manifests.** A save re-serialises with two-space JSON, so custom whitespace in a hand-edited `workspace.json` is lost (keys, values and order are kept).
- **R4. Grapheme rules differ by engine version.** `Intl.Segmenter` follows the engine's Unicode version, so a rare new emoji sequence may count differently between browsers. The limit is generous and legacy values are never re-checked unless edited.
- **R5. Visual baselines.** The rail masthead changes, so every rail screenshot baseline changes; linux baselines need the workflow run.

## Owner decisions needed

| #   | Decision                                                                                                 | Recommended default                                                                                                                                   |
| --- | -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| O1  | Can the Browser-only workspace be named?                                                                 | No. It keeps "Browser-only workspace", the Notes 01 safety label, and has no tagline.                                                                 |
| O2  | Remove the "Glassbox" wordmark and the fixed "Notes, mostly unfinished." tagline from the rail masthead? | Yes, as in the mockup. The app stays identified by About Glassbox in Settings, the panel eyebrow and the tab title.                                   |
| O3  | Show the workspace name visibly beside the collapsed or narrow "Open sidebar" button?                    | No. Its accessible name becomes "Open sidebar, {name}"; the drawer shows the full masthead. Revisit with Notes 09 (focus and resume).                 |
| O4  | Line breaks in the tagline?                                                                              | Rejected with an inline error; the tagline is one line that wraps. The textarea is for wrapping only.                                                 |
| O5  | How is a blank name stored?                                                                              | As `name: ""`, which the spec asks for, and display "Untitled workspace". Alternative: store the folder name instead, which older builds accept (R2). |
| O6  | Where the editor lives                                                                                   | The first section of Settings, lazy. No separate route and no "Edit identity" button in the Workspaces panel in this milestone.                       |
| O7  | Trim leading and trailing whitespace on save?                                                            | Yes. Internal spacing and every other character are kept exactly.                                                                                     |

## Build notes

<!-- For the engineer: record owner decisions, deviations from this contract and why, results, and review fixes as you build. -->

### Owner decisions

All seven accept the architect's defaults:

- **O1:** the Browser-only workspace can't be renamed. Settings shows its fixed name and the `browserOnly` note, with no inputs.
- **O2:** the "Glassbox" wordmark and the fixed "Notes, mostly unfinished." tagline are removed from the masthead whenever a workspace button is shown. The no-backend masthead is unchanged.
- **O3:** in the narrow or collapsed view, the name appears only in the button's screen-reader name, "Open sidebar, {name}".
- **O4:** line breaks in the tagline are rejected with an inline error. The textarea is there only for wrapping.
- **O5:** a blank name is stored as `name: ""` and displayed as "Untitled workspace".
- **O6:** the editor is the first section of Settings and is lazy. There is no route and no button in the Workspaces panel.
- **O7:** leading and trailing whitespace is trimmed on save. Everything else is kept exactly.

### Deviations and choices the contract left open

- **Location-cache refresh:** it lives in the hook's `applyIdentity`. The form calls it after a successful save and after its fresh read on mount, so a stale cached name is corrected without any write to the folder.
- **Saved tagline type:** the `saved` outcome carries the tagline as `unknown`, as read from disk. Display goes through `displayTagline`, so a non-string value never renders.
- **Unchanged fields:**
  - `validateField` skips every check for a field that is unchanged after trimming. This is how legacy over-limit values pass untouched.
  - A save that changes nothing does not write.
- **Lone surrogates:** detected with the `\p{Cs}` regex.
- **Key order:** a new `tagline` key is appended at the end of the manifest key order. Existing keys keep their order.
- **Leave-decision focus:** focus starts on the decision's heading (D12), not on "Save identity". D9 and D12 read differently here, and the heading gives the screen-reader context first.
- **Eager vs lazy copy:** the "Workspace identity" heading and the "About Glassbox" copy are eager in `SettingsModal`, so the section has a heading while the form chunk loads. All other identity copy is lazy, in `workspaceIdentityCopy.ts`.
- **Tagline placement:** the rail tagline sits inside `.notes-rail__identity`, after the button, rather than as a sibling after the mast. It is in the same visual position and keeps the masthead as one group.
- **Reconnect button:** the form shows a "Reconnect folder" button next to the read-only reason, so access can be regained without leaving Settings.
- **Unreadable manifest:** if the manifest is unreadable when the form loads, it shows an alert and no fields. It never offers to create or replace the file.
- **No target:** a folder workspace with no identity target, for example mid-swap, renders nothing.
- **Blur validation:** errors are reported on blur without moving focus, as well as on Preview and Save. This was missing from the first pass and was found by the "name too long" story; a unit test now covers it.
- **Bundle:** the initial route is 166,915 B gzip, +1,014 B over the 165,901 B baseline and inside the 168,973 B budget.
  - `scripts/check-bundle.mjs` fails on any growth, and `--update` was not allowed for this build, so no `bench/editor/baselines/bundle.json` entry was added. This is left to the maintainer, as in Notes 02.
  - The suggested justification is "Notes 03 (#31): workspace identity masthead and lazy identity form (+1,014 B)".
  - The lazy form chunk is about 4.8 kB JS plus 0.9 kB CSS gzip.

### Results

- **Gates:**
  - typecheck passes.
  - oxlint: 26 warnings, unchanged.
  - Prettier passes (`format:check`).
  - `test:storybook`: 124 stories pass, including 24 new ones.
  - Playwright: 92 pass on a temporary config, including the new rename e2e test.
- **Full Vitest (no coverage):** 2,705 of 2,729 passed in the parallel run on a heavily loaded machine.
  - The 24 failures were in App, BookStage and bench files that time out or stay on "Loading your notes…".
  - Every one of those files passes when run on its own.
  - Base b864cb1 also fails in the same combined serial run (1 failure).
  - `test:coverage` was not run.
- **Retrieval:** `npm run eval:retrieval` is unchanged. Every metric equals the comparator (Recall@5 0.738, MRR 0.682, false-answer 0.423, false-refusal 0.452).
- **Bench (`bench:editor:smoke`):** base b864cb1 and head were run back to back on the same loaded machine. No regression.

  | p95      | base     | head     |
  | -------- | -------- | -------- |
  | P1-small | 32.3 ms  | 32.1 ms  |
  | P2       | 419.7 ms | 218.7 ms |
  | P3a      | 201.6 ms | 163.8 ms |

- **Visual baselines:** six darwin rail baselines were updated for the new masthead: `rail-{expanded,header,notes-collapsed}-{light,dark}`. The linux baselines need the `visual-baselines` workflow (R5).
- **Existing tests:** none needed an intentional change. The no-backend masthead path is unchanged. New cases were added to `NotesRail.collapse.test.tsx`, `SettingsModal.test.tsx`, `useStorageBackend.test.ts`, `manifest.test.ts`, `recents.test.ts` and `identityChange.test.ts`.

### Known limitations

- **Storybook "saving" state:** there is no story for it. The in-memory folder cannot hold a write open, and the state is covered by the form unit tests.
- **Story variants:** dark and 320 px variants exist for a representative subset of stories (filled, preview, too long, conflict, Browser-only, masthead), not for every state.
- **App scenario 2:** it renames one folder to match the other ("Reading room") rather than renaming both to "Small observations". The hint and switch behaviour under test is the same.
- **App scenario 6:** it checks rail search only. Ask's retrieval never receives the tagline by construction (D10), and that is not separately exercised at App level.

### Review fixes

1. **Reconnect could drop an unsaved identity (D6, D9).** Granting write access to a read-only folder reopens the workspace. That advances the guard and remounts the app, which closed Settings and silently discarded the draft.
   - In the form, "Reconnect folder" now goes through the leave decision when access is `read` and the form is dirty.
   - When access is `lost`, the workspace stays open, so Reconnect still runs at once and the draft is kept.
   - In "Where notes are kept", Reconnect is now routed through `leaveIdentity`, like Connect and Disconnect. A clean form proceeds at once.
   - In the read-only decision, Save is blocked, so the choices are Discard changes and Keep editing.
   - Tests:
     - `WorkspaceIdentityForm.test.tsx`: a clean form reconnects at once; a dirty read-only form asks first, and Discard then reconnects; lost access reconnects without asking.
     - `SettingsModal.test.tsx`: Reconnect in "Where notes are kept" asks while the form is dirty.
     - `App.workspaceIdentity.test.tsx`: a read-only folder asks, Keep editing keeps the draft, and Discard makes the workspace writable with `workspace.json` unchanged.
2. **A blank cached name was announced raw.** The live status read `Opening ${pendingSwitch.name}…`, so a blank cached name was announced as "Opening …". It now uses `displayName()`.
   - A grep found no other D2 workspace-name renders left raw. `picked.name` and `handle.name` are folder names, and `backend.workspaceName` is already display-normalised in the hook.
   - App test: switching to a location cached with `name: ""` announces "Opening Untitled workspace…".
3. **Focus was lost after a failed save from the leave decision.** When that save did not succeed, the decision closed and unmounted its focused button, so focus fell to `<body>`.
   - A flag now makes a `useLayoutEffect` focus "Save identity" in the same commit, unless focus has already moved to a field error or the conflict heading.
   - Keep editing uses the same path when the original element is gone.
   - Form test: a permission failure while saving from the decision leaves focus on "Save identity", keeps the value and does not leave.

Each new test was confirmed to fail with its fix reverted.

**Intentionally changed existing test:** "lets a read-only folder edit and preview, but not save, and points at the reason" no longer clicks Reconnect after typing. A dirty read-only Reconnect now asks first, and that is covered by the new tests.

**Gates after the fixes:**

- typecheck passes.
- oxlint: 26 warnings.
- Prettier passes.
- Affected Vitest files: 384 of 384.
- All App test files, run serially: 147 of 147.
- `test:storybook`: 124 of 124.
- `e2e/workspaces.spec.ts` and `e2e/rail.spec.ts`: 33 of 33.
- Bundle: 166,913 B gzip, +1,012 B over the baseline and within the 168,973 B budget. `check-bundle` still exits 1 on any growth, and `--update` was not used.
