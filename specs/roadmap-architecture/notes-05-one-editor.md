# Notes 05: Create a dependable Markdown editing experience (issue #33). Architecture contract

**Source of truth:** [`specs/roadmap/notes-05-write-in-one-editor.md`](../roadmap/notes-05-write-in-one-editor.md) (12 acceptance criteria) and its mockup [`images/notes-05.png`](../roadmap/images/notes-05.png). This contract fixes what the spec leaves open:

- what "one editor" means for Glassbox notes and plain Markdown documents;
- the Read / Write / Preview modes, and what survives a switch between them;
- the buffer model, the save lifecycle and what each save captures;
- the IME, shortcut, formatting and undo guarantees;
- new documents, the first save, file names and the no-overwrite rule;
- metadata edits (title and tags) as loss-aware front matter patches, separate from text edits;
- BOM, CRLF, the final newline and front matter on save;
- the minimum conflict handling, errors, drafts and leaving a dirty document;
- the exact copy, accessibility, budgets and tests;
- the boundary with the Editor lane.

It builds on [Notes 01](./notes-01-workspace-adoption.md) (scoped stores, save status), [Notes 02](./notes-02-switch-workspaces.md) (recovery drafts in IndexedDB, the switch boundary, `SwitchDialog`), [Notes 04](./notes-04-ordinary-markdown.md) (the document envelope, byte preservation, the write guard `DocumentChangedOnDisk`, the document registry, `metadataLocked`, the safe renderer) and [Editor 01](./editor-01-quality-bar.md) (the gating benchmark). Where this contract and the code disagree after the build, the code wins and this file is fixed in the same change.

Code modules this milestone adds carry `// Contract: specs/roadmap-architecture/notes-05-one-editor.md`.

**No new editor engine.** Notes 05 keeps the native `<textarea>` the bench measured. Choosing and swapping the engine is [Editor 02](../roadmap/editor-02-editor-engine-foundation.md) (#52), which must keep every string and guarantee fixed here.

## Today (verify before building)

### The editor (`src/components/NoteEditor.tsx`)

- One component already edits both document kinds. It has:
  - a title `<textarea aria-label="Note title">`, read-only when `lockedReason(note.source)` is set or the workspace is read-only, described by `titleDescription(source)`;
  - a body `<textarea aria-label="Note body">` under a decorative literal `ReadingView` mirror (drop cap, verse optical centring, caret mapping through `data-offset`), toggled by an `editing` state on focus and blur;
  - a `role="status"` save line driven by `SAVE_STATUS_TEXT` (`unsaved`, `saving`, `saved`, `failed`) with a "Try saving again" button, and `saveMessage`;
  - an `editor__bar` reading `COPY.editorBarNewVerse` / `editorBarNewProse` / `editorBarEditing` ("… · saved as you write") and a `COPY.editorDone` "Done" button.
- There is no tag UI, no toolbar, no Preview and no explicit save.

### Saving (`src/hooks/useNotes.ts`)

- `AUTOSAVE_MS = 500` per note. `NoteWriteState` holds the store, timer, pending, running, failed and failure. `flushState` loops until nothing is pending and sets `saved` only after `put` resolved. That part is correct and stays.
- `updateNote` ignores `title` for `metadataLocked` documents and skips no-op patches. `setNoteFormat` refuses locked documents.
- **`mergeTags` is destructive.** On every body edit it rebuilds `tags` from the new body. A tag that the front matter declares _and_ the old body also mentioned is dropped the moment its hashtag is deleted, although the file still declares it. That is the "destructive re-extraction" the spec names.
- `createDraft(format)` adds an in-memory note that is written on its first edit. New notes are still the `glassbox` kind, slug-plus-id file names with Glassbox front matter.
- `reconcile` on window focus compares `updatedAt` and pushes `externalConflicts`. App shows a banner: "…changed on disk while you were editing it. Your unsaved edits are kept."
- `holdPending`, `flushPending` → `FlushResult`, `unsavedNotes` (with `savedRevision`) and a `beforeunload` flush exist. `retrySave` and `saveMessageFor` exist. `DocumentChangedOnDisk` maps to `CHANGED_ON_DISK_MESSAGE`. A mixed-newline document gets `NEWLINES_NORMALISED_MESSAGE`.

### App (`src/App.tsx`)

- `/note/:id?edit=1` → `NoteRoute` → `NoteStage` → `NoteEditor`.
- A window `keydown` handler closes the editor on Escape **without checking `isComposing`**. That is the recorded `ime-escape` failure.
- Cmd/Ctrl+N calls `handleCreateNote(format)` → `createDraft`. `closeEditor`, `handleSelectNote` and other navigations call `void flushPending()` and move on: nothing asks the owner when a write is pending or failed. Only a workspace switch asks (`useWorkspaceSwitch` → `SwitchDialog`).
- `NewNoteMenu` is a split control: "New" (prose) plus a disclosure with prose, verse and Import. The row menu (`NoteRowMenu`) toggles a legacy note's format.

### Documents and the folder store (`src/document/`, `src/storage/`)

- `DocumentEnvelope` holds `bom`, `newline` (`lf` / `crlf` / `mixed`), `finalNewline`, `frontMatter` (`raw`, `state` `parsed` / `partial` / `unclosed` / `duplicate-keys`, `fields`, `diagnostics`), `gap`, `body`, `rawBody` (mixed files only), `revision`, `bytesFingerprint` (FNV-1a over the bytes) and `meta`.
- `serialiseDocument(envelope, nextBody)` writes BOM + `frontMatter.raw` + `gap` + body (CRLF restored, an unchanged mixed body from `rawBody`) + final newline.
- `parseLooseFrontMatter` gives fields with line numbers, within 256 lines, 64 KiB and 4 KiB per scalar.
- `fileSystemStore.putDocument` re-reads the bytes, compares the fingerprint the edit was based on, writes, and re-keys `loadedFrom` to the new envelope. A `glassbox` note goes through `serialiseNote` and `noteFilename` (`<slug>-<id>.md`), **renaming the file whenever the title changes**.
- `list()` reads **only the top level of `notes/`**. It does not recurse. Anything in a subfolder is invisible to Glassbox today.
- The registry (`.glassbox/registry.json`) maps path → id with `idFor`, `peek`, `has` and `save`. It has no move.
- `RecoveryDraft` (IndexedDB `drafts`, Notes 02) holds `workspaceId`, `noteId`, `title`, `body`, `format`, `baseRevision`, `baseUpdatedAt` and `savedAt`. Writes are read back (`DraftNotConfirmedError`).

### Benchmarks and bundle

- The initial route is **172,193 B gzip** (`bench/editor/baselines/bundle.json`, AI 04). The ceiling for this milestone is **175,265 B** (+3,072).
- The CI smoke tier compares P1-small, P2 and P3a against a base built on the same runner and fails at **p95 > 20 % and > 5 ms**.
- The absolute textarea baseline fails `ime-escape` (Escape closes the editor mid-composition) and `ime-autosave` (the 500 ms debounce writes mid-composition). P1-small p95 is about 31 ms. P2 fails at 5,000 notes because of the feed, not the editor.
- Bench selectors are `textarea[aria-label="Note body"]`, the "Note title" textbox, the "Done" button and `?edit=1`. `bench/editor/scenarios/modes.ts` lists one mode, "Source (plain textarea)".

## Vocabulary

- **Document.** Any note the editor opens: a `markdown`-kind file (Notes 04), a legacy `glassbox`-kind note, or a browser-workspace record.
- **Buffer.** The body text in the body textarea. Front matter is never in the buffer.
- **Buffer revision.** A counter, per open document, incremented on every change to the buffer (`input` event, toolbar action, undo, redo, reload, restore).
- **Base.** What the last successful commit or load produced: `{ revision, bytesFingerprint }` for a file, `updatedAt` for a record.
- **Commit.** A write that the store resolved. Only a commit makes a document **Saved**.
- **Text transaction.** A change to the body. **Metadata transaction.** A change to the title or tags, applied as a front matter patch. They are never mixed in one write.
- **Named document.** A document that has a file (or a browser record). A **new document** has neither until its first save.

## Editor lane boundary

| Concern                                                                                                                                      | Owner                     | Notes 05 does                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine choice and ADR (CodeMirror 6, ProseMirror or textarea), the narrow editor interface, its lazy chunk (P7 ≤ 300 KB)                     | Editor 02 (#52)           | Keeps the native textarea. Puts every engine-touching call behind `src/editor/surface.ts` (D6) so Editor 02 swaps one module.                                 |
| Clipboard fidelity (HTML paste as plain text, "Pasting files is not supported yet")                                                          | Editor 02                 | Nothing. The textarea already pastes plain text.                                                                                                              |
| Find in document (Cmd/Ctrl+F), large-document notice, "The editor could not load"                                                            | Editor 02                 | Nothing. Cmd/Ctrl+F stays the browser's.                                                                                                                      |
| Live Preview, renaming Write to Source, folding Preview into Read, Ctrl/Cmd+E mode cycling, per-workspace mode persistence                   | Editor 06                 | Ships Read / Write / Preview as plain tabs (D2), mode kept per open editor only. Adds no mode shortcut.                                                       |
| Command palette, shortcut remapping                                                                                                          | Editor 08                 | A read-only "Keyboard shortcuts" sheet (D5). No remapping.                                                                                                    |
| Outline, wikilinks, backlinks                                                                                                                | Editor 07, Editor 04 / 05 | Nothing.                                                                                                                                                      |
| Verse format and annotation metadata (`glassbox.annotationVersion`, "Add verse tag")                                                         | Notes 06                  | Never writes `format` to a Markdown file. Keeps the legacy-note format toggle exactly as it is.                                                               |
| Quick open                                                                                                                                   | Notes 07                  | Nothing.                                                                                                                                                      |
| Rename with link review, rich conflict review ("Your draft and this file both changed"…), "Check for external changes", rescan on visibility | Notes 08                  | A minimal "Rename file" in the same folder that never updates links and says so (D8). A minimum conflict notice with read-only review, copy and reload (D12). |
| Focus view, restoring layout                                                                                                                 | Notes 09                  | Nothing.                                                                                                                                                      |

Editor 02 inherits from Notes 05, and must keep: the mode tabs and their behaviour, the toolbar and its accessible names, the save states and their copy, the save capture (D4), the IME guarantees (D5), the separation of text and metadata transactions (D9), and the conflict, draft and leave dialogs. The editor lane spec already promises that "existing drop cap, Read/Write/Preview controls and toolbar actions keep working".

## Module plan

```
src/editor/                             new folder: editor behaviour that is not a component
  surface.ts            eager   the only code that touches the textarea's editing API:
                                replaceSelection, wrapSelection, undo, redo, selection
                                and scroll snapshot/restore (D6). Editor 02 replaces this.
  formatting.ts         eager   pure: bold, italic, link, list, code edits on (text, selection)
  saveCapture.ts        eager   pure: SaveCapture type, isStillCurrent(capture, latest) (D4)
  shortcuts.ts          eager   the editor's key table and the IME guard isComposingKey(e) (D5)
  fileName.ts           eager   pure: validateFileName, suggestAlternative (D7). Small, shared
                                by the save and rename dialogs and the store.

src/document/
  metaPatch.ts          lazy    pure: planTitlePatch, planTagsPatch → Patch | Blocked (D9)
  write.ts              change  serialiseDocument gains an optional front matter override (D10)
  messages.ts           change  METADATA_LATER removed; patch and lock copy added (D16)

src/storage/
  fileSystemStore.ts    change  createDocument (no overwrite), putMeta, renameDocument,
                                legacy notes keep their file name (D7, D8, D9)
  types.ts              change  NotesStore gains optional createDocument / putMeta / renameDocument
  lazyFileSystemStore.ts change forwards the three new methods
  localStorageStore.ts  change  createDocument for the browser workspace (no file name)
  ../document/registry.ts change move(from, to) keeps the id (D8)

src/hooks/useNotes.ts   change  buffer revisions, capture-aware save status, IME-aware autosave,
                                stored vs derived tags, no autosave for new documents,
                                saveNow, saveNew, patchMeta, reloadFromDisk, keepDraft
src/hooks/useLeaveGuard.ts  new eager   decides save / keep draft / cancel before any
                                navigation away from a dirty or failed document (D15)

src/components/
  NoteEditor.tsx        change  mode tabs, toolbar, save chip and button, footer, details
  editor/EditorToolbar.tsx    eager
  editor/EditorModes.tsx      eager   the Read / Write / Preview tablist
  editor/EditorFooter.tsx     eager
  editor/EditorPreview.tsx    lazy    wraps the existing lazy MarkdownView / ReadingView
  editor/DocumentDetails.tsx  lazy    tags, title source, read-only metadata source (D9)
  editor/SaveDocumentDialog.tsx lazy  first save (D7)
  editor/RenameFileDialog.tsx lazy    (D8)
  editor/ChangedOnDiskNotice.tsx eager, small; ReviewVersions.tsx lazy (D12)
  editor/LeaveDialog.tsx      lazy    generalises SwitchDialog's choices (D15)
  editor/ShortcutsSheet.tsx   lazy
  NewNoteMenu.tsx       change  one "New document" button plus Import (D7)

src/engine/copy.ts      change  COPY.editor.* (D16); the three editorBar strings go
bench/editor/scenarios/modes.ts change  adds "preview" so P1 measures typing with Preview open (D18)
```

`src/editor/*.ts` modules carry the contract header. Each new component gets a story with light and dark variants.

## Decisions

### D1. One editor for every document (AC1)

1. `NoteEditor` stays the single editing surface. It opens `markdown` documents, legacy `glassbox` notes (prose and verse) and browser-workspace records. No route, mode or component exists for one kind only.
2. The **buffer is the body**. Front matter is never shown in the textarea and is never typed over. It is visible read-only in Document details (D9). This is what keeps text and metadata transactions separate.
3. Legacy verse keeps its literal mirror (drop cap, optical centring) in Write mode. A Markdown document with `format: verse` front matter is shown as verse the same way. Neither writes `format` (Notes 06).
4. The title field stays above the body for every kind, as a field for the _title_, not the file name:
   - legacy `glassbox` note: editable as today, written by `serialiseNote`;
   - `markdown` document with `titleSource: "front matter"` and a patchable block: editable, saved as a metadata transaction (D9);
   - `markdown` document whose title comes from the first heading, the file name or nothing: read-only, described by `titleDescription` (unchanged copy) plus the "Set title in metadata" button (D9);
   - a blocked block: read-only, described by "This metadata needs review before it can be changed here."
5. The heading never renames the file. **Legacy notes stop renaming on a title change** (D8), so "Heading edits do not rename the file." is true for every kind.

### D2. Read, Write and Preview (AC4)

1. A `role="tablist"` labelled "Editor mode" holds three tabs: **Read**, **Write**, **Preview**. Write is the default when the editor opens (`?edit=1`).
2. The mode is state of this open editor. It is not in the URL and not persisted (persistence is Editor 06). Opening another document starts in Write.
3. **The body textarea stays mounted in every mode.** Read and Preview hide it (`hidden`), never unmount it, so the native undo history, the selection and the value survive. Before hiding, `surface.snapshot()` records `selectionStart`, `selectionEnd`, `selectionDirection` and `scrollTop`. Returning to Write restores them and focuses the textarea. The rendered panes keep their own `scrollTop` in the same way.
4. **Read** renders the **buffer**, not the last commit, through the same renderer the reading route uses: the lazy Notes 04 `MarkdownView` for `markdown` documents and `ReadingView` for legacy notes. It is labelled "Reading the unsaved buffer" when dirty. Nothing in it is editable.
5. **Preview** at ≥ 992 px is the mockup's split: the textarea on the left labelled "Markdown source · edited buffer", the rendered buffer on the right labelled "Reading preview · unsaved buffer" (the "unsaved" word only when dirty). Below 992 px, Preview shows the rendered buffer only; the textarea stays mounted and hidden.
6. The preview re-renders from the buffer on a `requestIdleCallback` (fallback `setTimeout(…, 150)`) after typing stops, never synchronously per keystroke. Scroll is not synchronised between the panes in this milestone.
7. The renderer is the Notes 04 safe renderer with its link policy. Raw HTML stays inert, remote images stay blocked. No new sanitiser.
8. "Done" keeps its name and meaning: it leaves the editor for the reading route, through the leave guard (D15). Read is a mode _inside_ the editor; Done leaves it.

### D3. The buffer and its revisions (AC6, AC8)

1. `useNotes` keeps, per open document, `bufferRevision` (a counter) and `committedRevision` (the buffer revision of the last commit that is still current).
2. The document is **dirty** while `bufferRevision !== committedRevision`. Undoing back to the committed text does not make it clean (the counter moved). The save that follows is a no-op at the byte level (D10) and then marks it clean.
3. Nothing ever replaces the buffer except: the owner typing, a toolbar action, undo or redo, an explicit "Reload file" (D12), or restoring a draft (D14). A failed save, a conflict, a lost permission or a quota error never touches it (AC8).
4. `reconcile` on focus never overwrites an open dirty document. For a clean open document whose file changed, it reloads the buffer and gives the textarea a new `key` (so its undo history starts fresh, rather than undoing into text the file no longer holds).

### D4. The save lifecycle and what a save captures (AC2, AC6)

**States**, shown in a chip next to the Save button and announced by the existing `role="status"` line:

| State                      | When                                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| Unsaved changes            | Dirty, no write in flight, nothing failed. Also every new document before its first save. |
| Saving…                    | A commit is in flight for this document.                                                  |
| Saved                      | The last commit resolved and its capture is still current.                                |
| Draft kept in this browser | The folder could not take the text and a recovery draft was written and read back (D14).  |
| Save failed                | The last commit failed and no draft holds the text.                                       |

1. **"Saved" means a commit resolved.** It is never set by a timer, by a debounce firing, by a draft being written, or by a write that is still queued.
2. **Every commit captures** `SaveCapture = { workspaceId, workspaceGeneration, noteId, path, base, bufferRevision, kind: "text" | "meta" }`, taken synchronously when the write is queued:
   - `workspaceId` and `workspaceGeneration` come from the Notes 02 switch boundary. A capture from an older generation is never written into the new workspace's store; it becomes a recovery draft in its own workspace (the Notes 02 rule).
   - `path` and `base` come from the document's source. The store's write guard compares `base` with the bytes on disk (D12).
   - When the commit resolves, the document becomes Saved **only if** `capture.bufferRevision === bufferRevision` now. Otherwise it stays **Unsaved changes** and the next save is scheduled. "Later typing stays dirty."
3. **Autosave stays for named documents.** A text change schedules a commit after `AUTOSAVE_MS` (500 ms) of quiet, as today. It is IME-aware (D5). The owner can save at once with Cmd/Ctrl+S or the Save button.
4. **New documents are never autosaved.** They stay "Unsaved changes" until the first save dialog (D7) succeeds. A new document that is closed while empty is discarded without asking, as `discardNote` does for an unedited draft today.
5. Saving a document that is not dirty does nothing and announces "Saved" (the no-op save, AC5).
6. The write queue, `holdPending` and `flushPending` keep their semantics. `flushPending` keeps returning a `FlushResult`. The leave guard (D15) awaits it instead of the current `void flushPending()`.

### D5. Keyboard, IME and shortcuts (AC3)

1. **Editor shortcuts**, handled in the body textarea's `onKeyDown` (not on `window`) and listed in the "Keyboard shortcuts" sheet:

   | Keys                                 | Action                                     |
   | ------------------------------------ | ------------------------------------------ |
   | Cmd/Ctrl+S                           | Save now (or open the first-save dialog)   |
   | Cmd/Ctrl+B                           | Bold                                       |
   | Cmd/Ctrl+I                           | Italic                                     |
   | Cmd/Ctrl+K                           | Link                                       |
   | Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z, Ctrl+Y | Undo, redo (native; never intercepted)     |
   | Escape                               | Leave the editor (through the leave guard) |

   Cmd/Ctrl+S is also handled when focus is anywhere inside the editor section (title, toolbar, details), because the browser's own "Save page" is never wanted there. It calls `preventDefault()` only when the editor handles it.

2. **The IME guard.** `isComposingKey(e)` is `e.isComposing || e.keyCode === 229`. Every editor shortcut and the App-level Escape handler return early when it is true. This fixes the recorded `ime-escape` failure and keeps Cmd/Ctrl+S during composition from saving half-composed text (`ime-save-shortcut`).
3. **No autosave during composition.** The textarea tracks `compositionstart` / `compositionend`. While composing, the autosave timer is not started and an expiring timer re-arms instead of writing. `compositionend` schedules the normal 500 ms autosave. This fixes `ime-autosave`. A Cmd/Ctrl+S that arrives during composition is ignored, not queued: the owner presses it again after committing the candidate.
4. **No shortcut is taken from assistive technology or the browser beyond these.** Not intercepted: Tab (moves focus out of the textarea as today), Cmd/Ctrl+F, Cmd/Ctrl+E, Alt-based screen reader keys, Ctrl+Option (VoiceOver), Insert/CapsLock combinations (NVDA/JAWS), and any key while a modifier other than the ones above is held. Cmd/Ctrl+B/I/K are handled only when focus is in the body textarea.
5. The existing Cmd/Ctrl+N binding stays and now creates a new document (D7). It is ignored while composing.

### D6. Formatting and undo (AC3)

1. The toolbar (`role="toolbar"`, label "Formatting", roving `tabindex`, arrow keys move between buttons) has: **Bold**, **Italic**, **Link**, **List**, **Code**, then **Undo**, **Redo**, then the hint "Markdown · ⌘S Save" (Ctrl+S on non-Mac). It is shown in Write and Preview, hidden in Read, and disabled with the textarea when the document is read-only.
2. Each action changes **only the selected span** (or inserts at the caret) through `src/editor/formatting.ts`:
   - Bold `**…**`, Italic `*…*`, Code `` `…` `` (a fenced block when the selection spans lines), Link `[…](url)` with the caret left inside the parentheses and the text `url` selected, List: prefix `- ` to each selected line (or remove it when every selected line has it).
   - With an empty selection, the markers are inserted and the caret placed between them.
   - The result is a replacement of `[start, end)` plus a new selection. `formatting.ts` is pure and unit-tested on (text, selection).
3. **Undo stays native and coherent.** `surface.replaceSelection` applies the replacement with `document.execCommand("insertText", false, text)` on the focused textarea, which Chrome records in the textarea's own undo stack, so Cmd/Ctrl+Z undoes a toolbar action exactly like typing. If `execCommand` returns `false`, it falls back to `setRangeText` and dispatches an `input` event; undo then may not cover that action, which is recorded as a known limitation, not hidden.
4. The Undo and Redo buttons call `execCommand("undo")` / `execCommand("redo")` with the textarea focused. They are never disabled on a guess (the textarea exposes no undo depth); a press with nothing to undo does nothing.
5. Toolbar buttons use `onMouseDown={e => e.preventDefault()}` so the textarea keeps focus and selection. After a keyboard activation, focus returns to the textarea.
6. A metadata transaction (D9) never enters the textarea's undo history. A reload or draft restore remounts the textarea (D3), starting a fresh history.
7. `surface.ts` is the only module that calls `execCommand`, `setRangeText`, `selectionStart` or `scrollTop` on the body. Editor 02 replaces it.

### D7. New document and the first save (AC2)

1. The rail's split control becomes one **"New document"** button (accessible name "New document") plus the existing Import entry in its disclosure. There is no prose/verse choice. Cmd/Ctrl+N does the same.
2. A new document opens at once in Write with an empty title field showing the placeholder "Untitled" and an empty buffer. It is in memory only. It is not written, not autosaved, not indexed, not in Ask and not in the feed until its first save succeeds.
3. **First save** (Cmd/Ctrl+S, the Save button, or "Save" in the leave dialog) opens the lazy **Save document** dialog:
   - **File name**, prefilled `untitled.md`, or a slug of the first heading when there is one (`slugify` from `storage/markdown.ts`, then `.md`), with the base name selected.
   - **Folder**, a read-only line: `notes/` (the only folder Glassbox reads today; see Owner decisions).
   - Buttons **Save** and **Cancel**. Cancel returns to the editor with the buffer untouched.
4. **File name rules** (`src/editor/fileName.ts`, the same function the store re-checks):
   - trimmed; empty → "Enter a file name."
   - no `/` or `\` → "File names can't contain / or \. Folders inside notes/ aren't supported yet."
   - none of `: * ? " < > |` or control characters → "File names can't contain : * ? \" < > | or control characters."
   - not `.`, `..`, and not starting with `.` → "File names can't start with a dot."
   - no trailing space or dot before the extension → "File names can't end with a space or a dot."
   - a name without an extension gets `.md` appended. Any other extension → "Use the .md extension. Glassbox reads .md files only."
   - at most 200 characters → "That name is too long. Use 200 characters or fewer."
   - Windows reserved names (`con`, `prn`, `aux`, `nul`, `com1`–`com9`, `lpt1`–`lpt9`, case-insensitive) → "That name is reserved on some systems. Choose another."
   - The error is shown under the field (`aria-describedby`, `aria-invalid="true"`) and Save stays enabled; pressing it re-validates and focuses the field.
5. **Never overwrite.** `NotesStore.createDocument(name, body)`:
   - checks `getFileHandle(name)` without `create`. If it resolves, throws `DocumentExists`. Comparison is case-insensitive against the last listing too, because the disk may be.
   - otherwise creates the file and writes the body only (no front matter, LF, final newline when the body has one), records the path in the registry with a fresh id (`idFor` + `save`), reads the bytes back into an envelope and returns the `markdown`-kind `Note` with its `source`.
   - The check and the create are not atomic in the File System Access API. The window is a few milliseconds; it is an open risk, not a guarantee.
6. On `DocumentExists` the dialog stays open and says "A file named map.md already exists in notes/. Choose another name." with a button "Use map-2.md" (the first free `-N` suffix by the last listing) and Cancel. It never offers to replace.
7. After a successful create, the note takes the new id and source, the route becomes `/note/<id>?edit=1` with `replace`, the state is Saved, and later edits autosave (D4).
8. **New documents are `markdown` kind.** Notes 05 creates no new `glassbox`-kind files. Existing legacy notes stay legacy and keep working.
9. **Browser-only workspace.** There is no folder, so the first save commits the record without the dialog (`createDocument` on the local store ignores the file name). The state rules are the same.
10. A read-only or permission-lost workspace cannot create files. The first save writes a recovery draft instead (D14) and says why.

### D8. File names stay; a minimal Rename file

1. **The file name never follows the title.** `fileSystemStore.put` for a legacy note writes to the name it already has (`filenamesById`) and uses `noteFilename` only for a note that has never been written. This retires the rename-on-title-change and its delete-the-old-file path.
2. The footer says "Heading edits do not rename the file." and offers **Rename file**, which opens the lazy Rename file dialog:
   - the same field, rules and no-overwrite behaviour as D7, prefilled with the current name;
   - the line "Links to this file from other documents are not updated." always shown;
   - buttons **Rename** and **Cancel**.
3. `renameDocument(id, newName)` saves any pending text first, then: creates the new file (no overwrite) with the current bytes, `registry.move(old, new)` (the id stays, so the document keeps its identity, provenance and recovery drafts), saves the registry, then removes the old file. If removal fails, the old file stays on disk and the Notes 04 duplicate-id rule gives it a registry id on the next load; the owner sees "Renamed, but the old file could not be removed." Nothing is lost.
4. Rename is offered only for named documents in a writable folder workspace, and not while the document is in conflict (D12).
5. Link review, undo of a rename and moving between folders are Notes 08.

### D9. Metadata transactions: title and tags (AC11)

1. **Separate transactions.** A metadata edit is planned by `metaPatch.ts`, written by `NotesStore.putMeta(note, patch)`, and never carries body changes. A text save never carries metadata changes. Each has its own capture (D4, `kind`). Both go through the same per-note queue, so they never race.
2. **Patchable means:** the document has front matter in state `parsed` (not `partial`, `unclosed` or `duplicate-keys`), and no Notes 04 block diagnostic. Otherwise every metadata control is read-only with "This metadata needs review before it can be changed here." and **body editing continues** (AC11, the spec's seam).
3. **Allowed edits, and nothing else:**
   - **Title.** Replace the value of an existing top-level `title:` whose value is a single-line plain or quoted scalar on the key's line. If there is no `title:` key, "Set title in metadata" appends `title: <value>` as the last line of the block. If there is no block, it creates one (item 5).
   - **Tags.** Add or remove ordinary tags in an existing top-level `tags:` that is either a one-line flow sequence (`tags: [a, b]`) or a block sequence of plain `- item` lines directly under it. A one-line scalar list (`tags: a, b` or `tags: a b`) is kept in its style. If there is no `tags:` key, "Add tag" appends `tags: [x]` as the last line of the block.
   - **Format** is never written to a `markdown` document. The legacy-note format toggle in the row menu stays exactly as it is.
4. **Blocked value regions.** A `title:` or `tags:` whose value spans lines in any other way, uses a block scalar (`|`, `>`), an anchor or alias, a YAML tag (`!`), a flow mapping, or has a comment **inside** the region being changed, is blocked with the same message. A trailing comment after a flow sequence on the same line is kept verbatim and is not inside the region.
5. **Creating a block** happens only on an explicit "Set title in metadata" or "Add tag" in a document with no front matter: `---`, the key, `---`, then one blank line before the existing body, in the file's newline style, after the BOM if there is one. The body bytes are unchanged.
6. **Serialisation of a patch.** A patch is `{ start, end, text }` over `frontMatter.raw`:
   - Only the value region changes. Every other byte of the block, including key order, comments, blank lines, indentation, unknown keys and quoting of other keys, is preserved.
   - The value keeps its quoting style. A new or plain value is written plain when YAML would read it back unchanged as a string; otherwise in double quotes with `\"` and `\\` escaped. Tags are validated by the existing `parseTags` rules; a tag those rules would change is refused with "Tags can use letters, numbers and hyphens."
   - New lines use the file's newline style (CRLF stays CRLF). A `mixed` file uses the newline of the line being changed.
   - Before writing, the planner re-parses the patched block and checks that every other field reads back identically and the changed field reads back as intended. If not, the patch is blocked (never written) with the same message.
7. **Protected tags.** `ai-generated`, `no-ask` (`PROVENANCE_TAGS`), authorship and exclusion keys (`exclude`, `glassbox-exclude`) are shown but cannot be removed here. They show "Set by import. Kept unchanged."
8. **Unsupported metadata** (every other key) is listed read-only in Document details, with "Other metadata is kept unchanged." and a "Show metadata source" disclosure showing `frontMatter.raw` as preformatted text.
9. Legacy `glassbox` notes keep writing title and tags through `serialiseNote` (Glassbox owns that format). `metadataLocked` stays `true` for `markdown` documents; `lockedReason` now returns the "needs review" message for blocked blocks and `null` for patchable ones. `METADATA_LATER` is removed.

### D10. Bytes on save: BOM, newlines, final newline, front matter (AC5)

1. A text commit writes exactly `serialiseDocument(envelope, buffer)`:
   - the BOM if the file had one;
   - `frontMatter.raw` verbatim (or the patched raw, for a metadata commit), then `gap` verbatim;
   - the body with the file's newline style: LF stays LF, CRLF is restored on every line (the textarea holds LF);
   - a `mixed` file whose body is unchanged writes `rawBody` verbatim; a changed mixed body is written in the file's dominant style and shows `NEWLINES_NORMALISED_MESSAGE` once (Notes 04 behaviour);
   - the final newline exactly as found: present stays present, absent stays absent. Typing a trailing newline in the buffer is body content and is kept.
2. **No-op saves write nothing.** If the serialised string equals the decoded original (BOM included), `put` resolves with the existing revision and no `createWritable` is opened. The same applies to a metadata patch that changes nothing.
3. A metadata commit writes `BOM + patchedRaw + gap + bodyFromDisk`: the body bytes are the ones the base was read from, never the buffer.
4. New files: no BOM, LF, no front matter, a final newline when the buffer ends with one (the textarea's value as typed).
5. The footer shows what will be kept: "Untouched metadata kept · LF · UTF-8", with `CRLF` or `Mixed line endings` instead of `LF`, and `· BOM` appended when there is one. "Untouched metadata kept" is omitted when there is no front matter.

### D11. Tags: stored versus derived (AC11)

1. `Note` gains `storedTags: string[]`: the tags the file or record declares. For a `markdown` document it is the front matter's tags, changed only by a metadata transaction. For a legacy note it is the stored set minus the tags its body produces (the steady state of today's merge).
2. `note.tags` is derived on every body change as `union(storedTags, bodyTags(body))`, in that order, without duplicates. Body hashtag extraction **adds**; it never removes a stored tag. `mergeTags` is deleted.
3. Removing a stored tag is only possible through Document details (D9). Deleting a hashtag from the body removes only the body-derived tag. For a legacy note, `serialiseNote` writes `storedTags ∪ bodyTags`, as today's files hold.
4. Search, the feed, exclusions and Ask read `note.tags` as before. No index format changes.

### D12. External changes and conflicts, the minimum (AC7)

1. **Detection** is the Notes 04 write guard and nothing new: every text or metadata commit compares the capture's `base.bytesFingerprint` with the bytes on disk, and a mismatch (or a missing or unreadable file) throws `DocumentChangedOnDisk` before any byte is written. Focus reconciliation (`reconcile`) keeps its current role.
2. A guard failure sets the document's state to **Save failed** with the notice **"File changed outside Glassbox"**, shown in the editor above the body (`role="alert"` once, then static):
   - "This file changed on disk after you opened it. Your text is still here and was not saved over it."
   - **Review versions** opens a lazy, read-only side-by-side of the file now and the buffer, each labelled ("On disk now", "Your text"). No merge, no per-line choice.
   - **Copy Markdown** copies the buffer (D13).
   - **Reload file** replaces the buffer with the file on disk. If the buffer is dirty it first asks: "Replace your text with the file on disk?" with **Keep a draft and reload** (writes a recovery draft, D14, then reloads), **Reload without a draft**, and **Cancel**.
3. While the notice is shown, autosave and Cmd/Ctrl+S do not write (they show the notice again). Typing continues. There is no "overwrite the file" action in Notes 05.
4. The existing App-level conflict banner is replaced by this notice for the open document. A conflict on a document that is not open keeps today's banner.
5. Everything richer (a three-way review, "Your draft and this file both changed", "Check for external changes", rescans on visibility) is Notes 08.

### D13. Errors keep the buffer (AC8)

1. Any failed commit (permission lost, quota, I/O, conflict, read-only) leaves the buffer, the selection and the undo history untouched.
2. **Save failed** shows the store's message (`saveMessageFor`) and three actions: **Try again** (re-runs the commit with a fresh capture), **Copy Markdown**, and **Keep a draft in this browser** (D14). A second line offers **Download .md**, which saves the buffer as a file through a Blob link named after the document (`untitled.md` for a new one). Downloading is the export of last resort and works without any workspace.
3. **Copy Markdown** writes the buffer (body only for a new document; for a named document, the full serialised file, so front matter is not lost) with `navigator.clipboard.writeText`. Success announces "Markdown copied." On failure: "Couldn't copy. Select the text and copy it yourself." and the textarea's text is selected.

### D14. Recovery drafts (AC9)

1. Reuse the Notes 02 `drafts` store and `RecoveryDraft` (schema 1), keyed by `workspaceId` + `noteId`. A new document's draft uses its in-memory id and `baseRevision: null`.
2. A draft is written **only** when the folder cannot take the text: a failed commit that the owner chooses to keep as a draft, a read-only or permission-lost workspace, the leave dialog's "Keep draft in this browser", or a reload that asked to keep one. Never on every keystroke.
3. The draft write is read back (`DraftNotConfirmedError`). Only a confirmed draft sets **Draft kept in this browser**. A quota or IndexedDB failure keeps **Save failed** and shows "Couldn't keep a draft in this browser: storage is full. Copy your Markdown or download it before leaving." with Copy Markdown and Download .md.
4. Restoring is the Notes 02 `RecoveryDrafts` flow and compares `baseRevision` with the file's current revision. A match restores into the editor as Unsaved changes. A mismatch keeps both and says the file changed since the draft (Notes 02 copy). Rich merging is Notes 08.
5. A successful commit of the same document deletes its draft.

### D15. Leaving a dirty document (AC10)

1. `useLeaveGuard` wraps every in-app navigation away from the open document: Done, Escape, selecting another note, New document, opening Ask, Explore or settings, the browser back button (a `popstate` check that restores the editor URL and then asks, because `useBlocker` needs a data router and the app uses `HashRouter`) and a workspace switch (which keeps its own `SwitchDialog`, now reusing the same choices).
2. If the document is clean, or its only pending write is in flight and resolves within the guard's wait, navigation proceeds. The guard awaits `flushPending()` for up to 1 s, showing "Saving…".
3. Otherwise the lazy **Leave dialog** asks:
   - title "Save changes to map.md?" (or "Save this new document?");
   - body "Your changes aren't saved to the folder yet.";
   - **Save** (for a new document opens the Save document dialog, then continues), **Keep draft in this browser**, **Cancel** (default focus, returns to the editor with focus on the textarea).
   - There is no "Discard" in this milestone. A new document with an empty buffer and empty title is discarded without asking (D4).
4. **Tab close** is best-effort: `beforeunload` calls `preventDefault()` and sets `returnValue` only while a document is dirty, failed or in conflict, and still flushes what it can. The spec accepts that browsers may ignore it.

### D16. Copy (exact; in `COPY.editor`)

| Key                     | Text                                                                                                                                                                                          |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `modes`                 | "Editor mode"; tabs "Read", "Write", "Preview"                                                                                                                                                |
| `readDirty`             | "Reading the unsaved buffer"                                                                                                                                                                  |
| `previewSource`         | "Markdown source · edited buffer"                                                                                                                                                             |
| `previewRendered`       | "Reading preview · unsaved buffer" / "Reading preview" when clean                                                                                                                             |
| `previewEmpty`          | "Nothing to preview yet."                                                                                                                                                                     |
| `toolbar`               | "Formatting"; buttons "Bold", "Italic", "Link", "List", "Code", "Undo", "Redo"                                                                                                                |
| `toolbarHint`           | "Markdown · ⌘S Save" (Mac) / "Markdown · Ctrl+S Save"                                                                                                                                         |
| `save`                  | button "Save", with "⌘S" / "Ctrl+S" as `aria-keyshortcuts`                                                                                                                                    |
| `status.unsaved`        | "Unsaved changes"                                                                                                                                                                             |
| `status.saving`         | "Saving…"                                                                                                                                                                                     |
| `status.saved`          | "Saved"                                                                                                                                                                                       |
| `status.draft`          | "Draft kept in this browser"                                                                                                                                                                  |
| `status.failed`         | "Save failed"                                                                                                                                                                                 |
| `failedActions`         | "Try again", "Copy Markdown", "Keep a draft in this browser", "Download .md"                                                                                                                  |
| `copied` / `copyFailed` | "Markdown copied." / "Couldn't copy. Select the text and copy it yourself."                                                                                                                   |
| `draftQuota`            | "Couldn't keep a draft in this browser: storage is full. Copy your Markdown or download it before leaving."                                                                                   |
| `oneDocument`           | "One Markdown document · filename stays {name}"                                                                                                                                               |
| `footerKept`            | "Untouched metadata kept · {LF\|CRLF\|Mixed line endings} · UTF-8{ · BOM}"                                                                                                                    |
| `footerHeading`         | "Heading edits do not rename the file."                                                                                                                                                       |
| `footerActions`         | "Rename file", "Keyboard shortcuts"                                                                                                                                                           |
| `newDocument`           | rail button "New document"; title placeholder "Untitled"; body placeholder "Write in Markdown. Use #tags to group related notes."                                                             |
| `newBar`                | "New document · not saved yet"                                                                                                                                                                |
| `saveDialog`            | title "Save document"; "File name"; "Folder"; "notes/"; "Save"; "Cancel"                                                                                                                      |
| `fileNameErrors`        | the eight messages in D7.4                                                                                                                                                                    |
| `exists`                | "A file named {name} already exists in notes/. Choose another name."; button "Use {suggestion}"                                                                                               |
| `renameDialog`          | title "Rename file"; "Links to this file from other documents are not updated."; "Rename"; "Cancel"                                                                                           |
| `renamePartial`         | "Renamed, but the old file could not be removed."                                                                                                                                             |
| `changedOnDisk`         | title "File changed outside Glassbox"; "This file changed on disk after you opened it. Your text is still here and was not saved over it."; "Review versions", "Copy Markdown", "Reload file" |
| `review`                | "On disk now", "Your text"                                                                                                                                                                    |
| `reloadConfirm`         | "Replace your text with the file on disk?"; "Keep a draft and reload", "Reload without a draft", "Cancel"                                                                                     |
| `leave`                 | "Save changes to {name}?" / "Save this new document?"; "Your changes aren't saved to the folder yet."; "Save", "Keep draft in this browser", "Cancel"                                         |
| `details`               | "Document details"; "Tags"; "Add tag"; "Remove tag {tag}"; "Set title in metadata"; "Show metadata source"; "Other metadata is kept unchanged."                                               |
| `metaBlocked`           | "This metadata needs review before it can be changed here."                                                                                                                                   |
| `metaProtected`         | "Set by import. Kept unchanged."                                                                                                                                                              |
| `tagInvalid`            | "Tags can use letters, numbers and hyphens."                                                                                                                                                  |
| `readOnly`              | The Notes 02 read-only copy, unchanged; plus "Changes are kept as a draft in this browser."                                                                                                   |

`COPY.editorBarNewVerse`, `editorBarNewProse` and `editorBarEditing` are removed. "Done", "Note title" and "Note body" keep their names (the bench, e2e and a11y matrix use them).

### D17. Accessibility and layout (AC12)

1. Landmarks and names: the editor stays `<section aria-label="Note editor">`. The tablist, toolbar and footer are inside it. Tabs use `aria-controls` on the panes; the active tab has `aria-selected="true"`, arrow keys move between tabs and activation is automatic.
2. Toolbar buttons have visible text or an accessible name matching their tooltip, `aria-keyshortcuts` where one exists, and the toolbar uses roving `tabindex` (one Tab stop).
3. Tab order: title → mode tabs → toolbar → Save → body → details → footer actions. Done stays reachable from the keyboard and still leaves the editor (the a11y matrix check).
4. Status: the save state is in the existing `role="status"` line (polite). "Save failed" and "File changed outside Glassbox" are announced once with `role="alert"`. "Markdown copied." is announced politely. Typing never causes an announcement.
5. Dialogs (save, rename, leave, reload, review, shortcuts) are native `<dialog>` with `showModal()`, a labelled heading, initial focus on the first field (save, rename) or on Cancel (leave, reload), Escape closes as Cancel (never during IME composition), and focus returns to the control that opened them.
6. Errors in fields are tied with `aria-describedby` and `aria-invalid`. No information is conveyed by colour alone: state chips have text.
7. Targets are at least 44 × 44 px at narrow widths (24 × 24 px minimum hit area with spacing at desktop for the toolbar, matching the Editor 01 matrix).
8. **Narrow widths.** Below 768 px the toolbar scrolls horizontally inside its own row (it never wraps onto the text), the Undo/Redo pair stays visible, the hint text is hidden, and the footer stacks. Below 480 px the Save button keeps its text. Preview is single-pane below 992 px (D2).
9. **Themes.** Every new element uses existing tokens. The split's divider, chips and toolbar are checked in both themes by Storybook and the Playwright visual baselines.
10. `prefers-reduced-motion`: no new animation; the chip changes text, not position.

### D18. Performance and bundle

1. **Bench gates (CI smoke, same runner):** P1-small, P2 and P3a p95 must not regress beyond 20 % _and_ 5 ms. The per-keystroke path gains only: one counter increment, one `requestIdleCallback` schedule when Preview or Read is open, and no React state change that re-renders the rail (`bufferRevision` lives in a ref; the save chip subscribes to the per-note status, as `saveStatus` does today).
2. **P1 with Preview open.** `bench/editor/scenarios/modes.ts` gains a `preview` entry ("Write with Preview open") that clicks the Preview tab. Its p95 must stay within the P1 budget of the editor quality bar; the idle-time re-render (D2.6) is what makes that possible.
3. **IME:** `ime-escape`, `ime-autosave` and `ime-save-shortcut` must pass after this milestone. The other IME scenarios must not regress.
4. **P2** must not regress: the editor's added eager code is small and nothing renders Markdown on open in Write mode.
5. **Bundle.** The initial route may grow by at most **3,072 B gzip**, to **175,265 B**. Eager: `surface.ts`, `formatting.ts`, `saveCapture.ts`, `shortcuts.ts`, `fileName.ts`, `useLeaveGuard`, the tabs, toolbar, footer, chip and conflict notice. Lazy: `metaPatch.ts` with Document details, the Save, Rename, Leave, Reload and Shortcuts dialogs, Review versions, and the Preview pane (it reuses the existing lazy `MarkdownView` chunk). Removing the prose/verse menu and the three editor-bar strings offsets part of the cost. The build records the new size in `bench/editor/baselines/bundle.json` with a justification line.
6. Large documents: Preview of a document over 1 MB renders only after "Show preview" is pressed, with "This document is large. Preview renders on request." (Editor 02 owns the general large-document notice.)

## Validation

**Unit (Vitest):**

- `src/editor/formatting.test.ts`: every action on an empty selection, a word, a multi-line selection, a selection that already has the markers (List toggles off), surrogate pairs and CRLF-free input; the returned selection.
- `src/editor/fileName.test.ts`: every D7.4 rule, case-insensitive collision, `suggestAlternative` skipping taken `-N` names.
- `src/editor/saveCapture.test.ts`: a commit whose capture is stale leaves the document Unsaved; a capture from an older workspace generation is never current.
- `src/editor/shortcuts.test.ts`: `isComposingKey` for `isComposing` and `keyCode 229`; no handler for Tab, Cmd/Ctrl+F or Cmd/Ctrl+E.
- `src/document/metaPatch.test.ts` (golden bytes): title replace (plain, single- and double-quoted), title append, tags add/remove in flow, block and scalar-list styles, creating a block, a trailing comment kept, CRLF and BOM files byte-identical outside the region, key order and comments unchanged, every blocked shape in D9.4, partial and duplicate-key blocks blocked, protected tags refused, the re-parse check rejecting a patch that would change another field.
- `src/document/write.test.ts`: no-op save writes nothing; final newline kept present and absent; metadata commit uses disk body, not buffer.
- `src/storage/fileSystemStore.test.ts`: `createDocument` refuses an existing name (exact and case-only difference), registers the id; `renameDocument` keeps the id, refuses to overwrite, survives a failed remove; a legacy note's title change no longer renames its file; `putMeta` runs the write guard.
- `src/document/registry.test.ts`: `move` keeps the id and survives a reload.
- `src/hooks/useNotes.test.ts`: stored tags survive deleting their hashtag (the regression `mergeTags` caused); body tags are added and removed; new documents are not autosaved; no write while composing and one after `compositionend`; a commit resolving after more typing stays Unsaved; a guard failure keeps the buffer and blocks autosave; draft quota leaves Save failed.

**App-level (Vitest + Testing Library, `src/App.test.tsx` or `src/components/NoteEditor.test.tsx`):**

- New document → type → Cmd/Ctrl+S → dialog with `untitled.md` → Save → Saved; the note appears in the rail only now.
- Invalid names show the exact messages; a collision offers "Use map-2.md" and never overwrites.
- Read/Write/Preview keep the value, selection and the same textarea element (identity check).
- Toolbar actions change only the selection; Undo button reverts a toolbar action.
- Escape during composition does not close the editor; Cmd/Ctrl+S during composition does not save.
- "File changed outside Glassbox" appears on a guard failure with its three actions; Reload asks first when dirty.
- Leaving dirty (Done, selecting another note, back) shows the leave dialog; Cancel returns focus to the textarea; Keep draft shows "Draft kept in this browser".
- Tags: add and remove through Document details on a patchable file; a blocked file shows the review message and still accepts typing.
- Accessibility assertions: tablist/tab/tabpanel roles, toolbar role and roving tabindex, dialog labelling and focus return, `aria-invalid` on a bad name.

**E2e (Playwright, new `e2e/one-editor.spec.ts`; `e2e/editor.spec.ts` keeps passing):**

- A real folder (the existing OPFS/handle fixtures): edit the body of an LF file, a CRLF file, a BOM file, a file with comments and unusual key order, and a file with no final newline; the bytes outside the body are identical, and a no-op save leaves the file's `lastModified` unchanged.
- Change a tag through Document details on a CRLF file with comments; every other byte is identical.
- Modify the file outside the page between load and save; "File changed outside Glassbox" appears and the file is not overwritten.
- New document, first save, collision, rename keeping the id (provenance still attached).
- Narrow (390 px) and wide viewports in both themes: visual baselines for Write, Preview split, the save dialog and the conflict notice.

**Storybook:** stories for the toolbar, the mode tabs, the footer, each save state, the save, rename, leave and reload dialogs, the conflict notice and Document details (patchable, blocked, no front matter), each in light and dark.

**Benches:** `npm run bench:editor:smoke` in CI against the same-runner base; `npm run bench:editor -- --ime` locally with the three fixed scenarios passing; `npm run bench:bundle` under 175,265 B. Results go in Build notes.

**Gates:** `npm run check` (lint, format, typecheck, coverage), `npm run test:storybook`, `npm run test:e2e`, `npm run build`, `npm run bench:bundle`.

## Non-negotiables

1. "Saved" only after a commit resolved and its capture is still current.
2. No failure, conflict or reload without confirmation ever replaces or clears the buffer.
3. No write overwrites a file Glassbox did not read, and no create overwrites an existing file.
4. Bytes outside the changed region (BOM, front matter, comments, key order, newline style, final newline) are preserved; a no-op save writes nothing.
5. Body hashtag extraction never removes a stored tag.
6. No shortcut fires during IME composition, and Escape mid-composition goes to the input method.
7. The textarea is never unmounted by a mode switch.
8. P1, P2, P3a and the IME matrix do not regress; the initial route stays at or under 175,265 B.

## Out of scope

- A new editor engine, syntax highlighting, Live Preview, find, paste handling, the command palette and shortcut remapping (Editor lane).
- Folders inside `notes/`, moving documents between folders, recursive listing (see Owner decisions).
- Rename with link review, merges, three-way conflict review, external-change polling (Notes 08).
- Verse format and annotation metadata for Markdown documents, any `format` write (Notes 06).
- Editing metadata keys other than `title` and `tags`; editing nested, multi-line or anchored YAML.
- Discarding unsaved changes from the leave dialog; multi-document tabs; persisting the editor mode.
- Converting legacy `glassbox` notes to plain Markdown.

## Open risks

1. **`execCommand` is deprecated.** It is the only way to keep the textarea's native undo stack coherent with programmatic edits, and Chrome supports it. If it is removed or returns `false`, the fallback keeps text correct but undo may skip that action. Editor 02's engine makes this moot.
2. **Check-then-create is not atomic.** Another program can create the same name in the milliseconds between the check and `getFileHandle({ create: true })`. The registry and the write guard limit the damage; the risk is stated, not solved.
3. **Rename is three writes** (new file, registry, remove). A crash in between leaves two files with one id, which the Notes 04 duplicate rule already resolves on load.
4. **Bundle headroom.** About 3 KB is tight for tabs, toolbar, capture, IME, leave guard and notice. If the build exceeds it, the first things to make lazy are the footer and the conflict notice, then the toolbar on first focus.
5. **Autosave and "Saved means committed".** Autosave commits within 500 ms of quiet, so "Unsaved changes" flickers briefly while typing. If owners read that as noise, the chip can delay showing "Unsaved changes" by the same 500 ms without changing what Saved means.
6. **Hiding the textarea in Read and Preview** may reset `scrollTop` in some Chrome versions; the snapshot/restore in `surface.ts` covers it and an App test checks it.
7. **Legacy rename retirement.** Existing users may rely on file names tracking titles. Old files keep their names; only future title edits stop renaming.

## Owner decisions needed

1. **Autosave versus explicit save.** This contract keeps 500 ms autosave for named documents (made IME-safe) and uses explicit save only for a new document's first save. The alternative is explicit save everywhere, which makes "Unsaved changes" honest but risks lost text on crashes.
2. **Destination folder.** Glassbox only lists the top level of `notes/`, so the first-save destination is fixed to `notes/` and subfolders are refused with an explanation. The mockup shows `drafts/map.md`. Supporting subfolders means recursive listing, which touches load (P2), the registry and Notes 07's scope.
3. **Rename file in Notes 05.** This contract ships a minimal same-folder rename that keeps the id and says links are not updated. The alternative is to show "Rename file" only as an explanation until Notes 08 ships link review.
4. **Tag editing in Notes 05.** This contract allows title and tags patches. Deferring tags to Notes 06 alongside verse metadata would shrink scope and the lazy chunk.
5. **Retiring rename-on-title-change for legacy notes.** Required for "Heading edits do not rename the file." to hold for every kind; it changes long-standing behaviour.
6. **Preview split breakpoint.** 992 px for side by side, preview-only below.
7. **Browser-only workspace first save** commits without a file-name dialog, because there is no file.

## Build notes

### Owner decisions

The owner accepted the architect's defaults for all seven open questions:

1. Autosave stays for named documents (IME-safe, 500 ms quiet). Explicit save is used only for a new document's first save.
2. New documents go only in top-level `notes/`. Subfolders are refused with an explanation.
3. The minimal same-folder Rename file ships. It keeps the id and does not update links.
4. Tag editing ships here, alongside title patches.
5. Legacy notes stop renaming their file when the title changes. Existing file names are kept.
6. Side-by-side Preview starts at 992 px. Below that, Preview replaces the source.
7. In a browser-only workspace, the first save commits without the file-name dialog.

### Deviations

- **More lazy splits than the eager list in D18.**
  - Lazy: `hooks/notesDocumentOps` (create, rename, patch), `hooks/editorActions`, `engine/editorCopy` (`EDITOR_COPY`), `components/editor/LazyEditorDialogs`, and the adoption gate (AdoptionGate, AdoptionReview, useAdoptionSession, adopt).
  - The adoption gate is not editor code. Lazy-loading it is what brought the initial route well under budget. Risk item 4 (lazy footer and notice) was not needed.
- **Dialogs use the portal plus `useModalDialog` pattern,** not `<dialog>`, to match the existing ImportDialog and RecoveryDrafts. Escape is IME-guarded (`isComposing` / keyCode 229).
- **The toolbar sits on its own row** under the modes and Save, as in the mockup. DOM and tab order: modes, Save, toolbar. In narrow Preview the toolbar is hidden.
- **`source.path` is a bare file name** relative to `notes/`. `storedTags` lives on `DocumentSource`, or is derived through `storedTagsOf`.
- **The save generation counter belongs to the `useNotes` hook,** not the store. Saved means the saved bytes match the buffer at that generation.
- **Front matter output on new files:**
  - A title typed into a new document becomes a `title:` front matter block.
  - New files end in a single `\n` unless the body is empty.
  - Existing files keep their own bytes (BOM, CRLF, comments, key order, final newline).
- **Unusual YAML blocks patching.** A trailing comment on a flow list (`tags: [a] # comment`) blocks patching with an explanation, the same as anchors, multi-line values and duplicate keys.
- **New documents appear in the rail only after their first save.**
  - Leaving a new document, Discard, or Keep as draft (recoverable through Recovery drafts) removes it from memory.
  - Keep as draft with no workspace DB shows the draft-quota notice and stays put.
  - A non-empty new document left through an unguarded path (for example a workspace switch) stays in memory until reload.
- **`createDocument` returns the new id.** The app then replace-navigates to it (`savedAsRef`), so Back does not return to `/new`.
- **Restored new-document drafts** still go through the legacy `createNote` path.
- **A copy key was renamed:** `useSuggestion` became `suggestionLabel`, because the hooks lint rule misread the `use` prefix.
- **Test file names differ from this contract:**
  - `e2e/editor-one.spec.ts` instead of `one-editor.spec.ts`;
  - new behaviour lives in `useNotes.notes05.test.ts`, `fileSystemStore.notes05.test.ts`, `App.editorOne.test.tsx` and `NoteEditor.session.test.tsx`, rather than extending the existing large files.
- **The bundle baseline was not updated with `--update`** (the owner's instruction). The initial route shrank, so no update is needed.
- **The verse layout fix:** `.editor-panes__source` is a flex column, so verse `margin-inline: auto` centring survives the new pane wrapper.

### Results

- **Bundle:** initial route **164,886 B gzip**. The baseline is 172,193 B and the budget 175,265 B, so this is 7,307 B under the baseline.
- **Bench smoke:** base 00403fd and head were run back-to-back on the same machine. The gate passes.

  | Measure | Base | Head | Change |
  |---|---|---|---|
  | P1-small p95 | 31.8 ms | 31.1 ms | −2% |
  | P2 p95 | 139.2 ms | 113.7 ms | −18% |
  | P3a p95 | 166.4 ms | 169.8 ms | +2% |

  - **P1-small at head, by mode** (start / middle / end): Source 30.9 / 31.2 / 31.1 ms; Write with Preview open 30.8 / 31.2 / 31.5 ms.
  - **IME:** at base, `ime-escape` and `ime-autosave` fail. At head, all 7 scenarios pass, including `ime-escape`, `ime-autosave` and `ime-save-shortcut`.
  - **A11y:** passes at both base and head.
- **`bench:editor:validate`** passes. The stub editors have no Preview tab, so `p1-validation.test.ts` collects P1 in source mode only.
- **Unit tests:** vitest 167 files and 2,414 tests pass. Coverage passes its thresholds (87.44% statements, 79.21% branches, 88.37% functions, 89.79% lines).
- **Storybook:** `test:storybook` 15 files, 90 tests pass. New stories: `EditorDialogs.stories.tsx` and `EditorChrome.stories.tsx`.
- **Playwright:** 88 tests pass. `editor-one.spec.ts` and `editor.spec.ts` also passed 3 repeats.
  - The new spec covers toolbar Bold plus a single undo, Read/Write/Preview, Cmd+S and the leave dialog.
  - Over a real OPFS folder it also covers: BOM/CRLF bytes preserved, a no-op save writing nothing, a file changed on disk not being overwritten, and a first-save collision.
- **Other gates:**
  - oxlint: 26 warnings, 0 errors (limit 30).
  - tsc clean; prettier clean.
  - `eval:retrieval` unchanged against the comparator.
- **Snapshots:** `editor-light-chromium-darwin.png` and `editor-dark-chromium-darwin.png` were updated, because the new controls rows replace "Editing · saved as you write".

### Existing tests changed (intentional behaviour changes)

- **App level:** App.routing, App.saveStatus, App.indexcost, App.workspaceSwitch.
- **Components:**
  - NewNoteMenu was rewritten ("New document").
  - ImportDialog, provenanceSurfaces.
  - NotesRail.search, NotesRail.collapse.
  - NoteEditor.document and NoteEditor.date (the new status line; no rename on title change).
- **e2e:**
  - `editor.spec.ts`: the new-note label and status, the new-post flow (saved on first Save), and Escape.
  - `rail.spec.ts` and `import.spec.ts`: the "New document" labels.
- **Bench:** `p1-validation.test.ts` (source mode only).

### Known limitations

- Toolbar undo cannot be tested in jsdom (it uses `execCommand` and the native undo stack), so it is covered in e2e only.
- No visual baselines were added for the narrow layout or for Preview. Stories are not duplicated per theme.
- Rename does not update links that point to the file (Notes 08).
- Subfolder destinations are refused (owner decision 2).

### Review fixes

1. **Case-only Rename file is refused (high severity).**
   - **The bug:** `renameDocument` skipped the no-overwrite checks when the new name differed only in case.
     - On a case-sensitive disk, `Map.md` → `map.md` overwrote an unrelated `map.md` and left `Map.md` behind.
     - On a case-insensitive disk, `getFileHandle(create: true)` opened `Map.md` itself, while the registry recorded `map.md`. The next load then minted a fresh id, losing provenance, books and drafts.
   - **The fix:**
     - Every rename now lists the folder and refuses with `DocumentExists` if any entry other than exactly `from` matches the new name, ignoring case.
     - A case-only rename is then refused with `EDITOR_COPY.fileNameErrors.caseOnly`. The rename dialog shows that message and nothing is written.
     - The old-file removal is no longer skipped for case-only names, because that path can't be reached.
   - **Why refuse rather than rename in two steps through a temporary name:** refusal never writes, removes or moves a registry entry. The two-step version has crash windows that leave a temporary file or a half-moved id, and it can't be checked reliably across case-sensitive and case-insensitive backends. Case-only renames are rare, and the message points the writer to their file manager.
2. **A new document never inherits a deleted file's id (medium severity).**
   - **The bug:** `createDocument` used `registry.idFor(name)`. That returned the id still registered to a deleted file at the same path, so the new document inherited its provenance, metadata revision, drafts and tombstone.
   - **The fix in the registry:** `DocumentRegistry` gains two methods.
     - `assign(path)` always mints a fresh id, replacing any entry at that path; `createDocument` uses it.
     - `vacate(path, id)` forgets a path only while it still holds that id; `remove()` calls it after the file is actually gone.
     - If the removal fails for a reason other than NotFound, the entry is kept, so a file that is still there keeps its id.
   - **Registry `save()` now applies changes in this order:** vacated paths, then paths added in this session (if not already on disk), then moved or assigned entries. As a result, an id added for a path vacated in the same session is not dropped against the old on-disk entry.
     - `known()` likewise returns an id added this session for a vacated path.
   - **Delete and tombstone flows are unchanged.** Tombstones are keyed by note id and are written before `store.remove`. Vacating only means a later file at that path is a different document.
   - **Files deleted outside Glassbox:** a stale entry is replaced by `assign` when Glassbox creates a document there. A file that simply reappears at the path keeps the old id, as before.
3. **Regression tests:**
   - `fileSystemStore.notes05.test.ts`:
     - case-only rename refused on case-sensitive and simulated case-insensitive disks, with no mutations and the id kept across reload;
     - an unrelated `map.md` beside `Map.md` gives `DocumentExists`;
     - a case-variant name that appeared after listing is refused;
     - delete vacates the registry entry;
     - a document created at a deleted path gets a fresh id across reloads;
     - a stale entry from a deletion outside Glassbox is replaced;
     - a file that reappears at a deleted path gets one stable new id;
     - an entry is kept when removal fails.
   - `App.editorOne.test.tsx`: the rename dialog explains a case-only rename, keeps focus in the field and changes nothing on disk.
   - Six of the new store tests fail against the pre-fix code.
4. **Gates after the fixes:**
   - tsc clean; oxlint 26 warnings; prettier clean.
   - vitest 2,424 tests pass. Two files timed out under machine load in the parallel run and pass when rerun serially.
   - Storybook 90 tests pass.
   - Initial route 164,885 B gzip.
   - e2e editor specs (`editor.spec.ts`, `editor-one.spec.ts`): 33 tests pass.
