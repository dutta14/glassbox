# [Creative · Walk 07/10] Keep and compare drafts

**Creative practice lane · Walk · Milestone 07 of 10 · Proposed**

![A word-level comparison of the chapter The long way round against its snapshot Before the cut, with labelled Added and Removed text, Next change and Previous change, a restore confirmation, and a newest-first snapshot list with origins.](images/creative-07.png)

*Static UI proposal, synthetic content. Inspect how additions and removals are marked by text and underline or strikethrough, never colour alone.*

Prerequisites: [Creative Step 1](creative-01-book-map.md), [Notes Step 5](notes-05-write-in-one-editor.md), [Notes Step 8](notes-08-handle-external-changes.md)

## Roadmap position

Proposed, Walk, Creative step 7 of 10. Requires [Creative Step 1](creative-01-book-map.md) for the 'Done' status and the word count, [Notes Step 5](notes-05-write-in-one-editor.md) and [Notes Step 8](notes-08-handle-external-changes.md). Nothing here is implemented.

## Goal

Let a writer keep a named copy of a document before a big change, compare it with the current text, and restore it without weakening any Notes 05 guarantee.

## User stories and synthetic example

As a writer cutting a long chapter, I want to keep the draft as it stands so that I can cut freely. As a writer who regrets a cut, I want to see what changed and take the old text back. Synthetic example: the 14,000-word chapter 'The long way round' is saved as 'Before the cut', three scenes are removed, and the writer compares and restores while another editor changes the file.

## Value proposition and investment case

Long pieces stall on fear of losing what already works. A named, immutable copy makes cutting reversible. The investment is a few plain files, a word-level comparison, and a restore on the existing save path. The tradeoff is that snapshots keep text the writer may later want gone, so they are listed, deletable, and travel with the folder.

## Scope

In: named snapshots; automatic snapshots before a restore and before a status change to 'Done'; a per-document list; comparison with the current text or another snapshot; restore through the normal save path; ordinary files in the workspace folder; deletion only by explicit action. Out: timed snapshots, branching, merging, cloud history, any use of snapshots by retrieval, seeds, or check-ins, and all-chapter snapshots on book completion (owned by [Creative Step 9](creative-09-finish-and-export.md)). The 'Done' status comes from [Creative Step 1](creative-01-book-map.md).

Snapshots live in `.glassbox/snapshots/`, inside the folder [Notes Step 1](notes-01-adopt-the-existing-archive.md) proposes for workspace state, with a `README.txt` that explains the folder. Document discovery, [Notes Step 7](notes-07-find-and-open-documents.md) search, AI retrieval and [Editor Step 3](editor-03-derived-document-index.md) skip `.glassbox/`. The [Notes Step 10](notes-10-verify-portability-and-recovery.md) inventory lists it as 'Snapshots folder' under 'Optional private history'; 'Include snapshots' defaults to off in app-assisted export, while a plain folder copy still carries them.

## Content and interaction contract

The document menu and, when present, the [Editor Step 8](editor-08-command-palette-and-shortcuts.md) palette offer 'Save snapshot', 'Snapshots', and 'Compare with snapshot'. The dialog takes an optional name of 80 characters at most, defaulting to 'Snapshot 16 Dec 2026, 09:14', and says 'Snapshots keep earlier text, including text you later delete, and travel with the folder.' The list, newest first, shows name, local date and time, origin ('Saved by you', 'Before restore', 'Before marking Done'), and size. A file that no longer matches its recorded checksum shows 'Changed since it was saved'. Empty state: 'No snapshots of this document yet. Save one before a big edit.'

Comparison shows a word-level diff of body text, with 'Next change' and 'Previous change', and a summary such as '312 words added, 148 words removed'. Identical text says 'No differences in the text.' Frontmatter is kept but not compared: 'Properties are not compared.' Restore asks 'Restore the text of this snapshot? Your current text is kept as a snapshot first. Tags and other properties stay as they are now.' with 'Restore text' and 'Cancel'. Deleting says 'Delete snapshot? This cannot be undone.'

## Acceptance criteria

1. 'Save snapshot' works by keyboard, button, and palette; the dialog has a labelled name field, Enter submits, Escape cancels, and Enter during IME composition does not submit. A snapshot of the 20,000-word document meets C4 (200 ms), does not breach P1, and announces 'Snapshot saved' once politely.
2. A snapshot of a clean document is byte-identical to the committed file, including frontmatter, CRLF, and BOM. A snapshot of a dirty document is byte-identical to the buffer and labelled 'Includes unsaved changes'. Neither writes the document, changes its save state, clears its draft, or shows 'Saved'.
3. Snapshot files are new and collision-safe, never overwritten or edited by Glassbox, with a name fixed after creation: a Markdown copy plus a small JSON record of name, document identity, time, origin, and checksum, in `.glassbox/snapshots/` beside its `README.txt`; copying only the workspace folder to a fresh browser lists the same snapshots.
4. Snapshot files and `.glassbox/` never appear in the Documents list, quick open, Notes Step 7 search, the palette, the Editor 03 index, backlinks, AI retrieval, seeds, or check-in passages. A phrase present only in a snapshot returns 'No matching passages found in this scope.' Creating or deleting one raises no 'File changed outside Glassbox'.
5. Comparison with 'Current text' (the buffer when dirty, labelled) or a second snapshot meets C4 (1 s) for 20,000 words, never freezes typing, and can be cancelled. Additions and removals use text markers and underline or strikethrough, never colour alone, in both themes. The summary counts words with the Creative Step 1 word count applied to the added and removed spans; the differ only decides the spans.
6. Comparison works by keyboard with 'Next change' and 'Previous change', names each change for screen readers as 'Added' or 'Removed' without announcing all automatically, stacks at 320 px, and Escape returns focus to the opener. Verse keeps its line breaks.
7. Restore first saves a 'Before restore' snapshot, then replaces only the body in the buffer as one undoable edit, leaving current frontmatter bytes untouched, then requests a save through the Notes 05 save controller with its captured base and buffer revisions. Cancelling changes nothing.
8. If the restore save fails or meets an external change, the restored text stays in the buffer with 'Save failed' or 'File changed outside Glassbox' and nothing on disk is overwritten. During a Notes 08 conflict, restore is disabled with 'Resolve the file change first.'
9. When a manual snapshot cannot be written, the document is unchanged and 'Snapshot not saved' is shown with 'Try again' and 'Copy Markdown'. When an automatic snapshot fails, the restore or status change waits for 'Continue without a snapshot' or 'Cancel'. A partial snapshot is never listed as complete.
10. Nothing is pruned automatically. The list shows 'Snapshots use 4.2 MB in this workspace'; at a proposed 100 MB it adds 'Nothing is removed automatically.' 'Delete snapshot' needs confirmation and removes only that snapshot.
11. The list follows stable document identity, so renamed or externally edited documents keep their snapshots, and shows the empty state when none exist. A document deleted externally leaves them with 'Open as new document' via the Notes 05 unsaved-buffer flow.
12. A missing record shows 'Unnamed snapshot', a missing copy shows 'Snapshot text is missing' with only delete, a snapshot marked 'Changed since it was saved' can still be compared and restored, and an unreadable record never blocks the list.
13. When Creative Step 1 is delivered, changing a chapter to 'Done' first saves a 'Before marking Done' snapshot, with the explicit choice from criterion 9 if the write fails. The app never changes the status by itself.

## Proposed technical seams

A snapshot store separate from the notes store, verifying the checksum after each write. One word-level differ over Unicode word segmentation, run off the main thread, decides the changed spans; the Creative Step 1 word count measures them. Restore is one editor transaction handed to the existing Notes 05 save controller; no second save path exists.

## Validation and success

Use a 20,000-word document, CRLF with BOM, a verse document, a dirty buffer, a full destination, an external edit mid-restore, and corrupt records. Proposed gate: C4 and P1 hold and every restore ends in a Notes 05 state. No telemetry.

## Delivery boundary

Deliver deliberate snapshots, comparison, and restore. Book completion snapshots belong to [Creative Step 9](creative-09-finish-and-export.md); portability drills belong to [Notes Step 10](notes-10-verify-portability-and-recovery.md) and [Creative Step 10](creative-10-practice-gate.md). No scheduled history, merging, or generated change summaries.

---

Previous: [Creative practice milestone 06 — Set a small goal for this sitting](creative-06-sitting-goals.md) · Next: [Creative practice milestone 08 — Return after a quiet stretch](creative-08-stall-check-in.md) · [All milestones](README.md#creative-practice)
