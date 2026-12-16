# [Creative · Run 09/10] Finish a book and take it with you

**Creative practice lane · Run · Milestone 09 of 10 · Proposed**

![The Books page with In progress and Complete groups, the mark-as-complete confirmation, and the Before you export dialog listing a missing chapter, a placeholder chapter and unsaved changes, with a print view preview.](images/creative-09.png)

*Static UI proposal, synthetic content. Inspect how the pre-flight names every chapter that will be left out before any file exists.*

Prerequisites: [Creative Step 1](creative-01-book-map.md), [Creative Step 7](creative-07-draft-snapshots.md)

## Roadmap position

Proposed, Run, Creative step 9 of 10. Requires [Creative Step 1](creative-01-book-map.md) for chapter statuses, placeholder and missing chapters, and the book record, and [Creative Step 7](creative-07-draft-snapshots.md) for snapshots. Nothing here is implemented; a book has no completed state and no export today.

## Goal

Let a writer say a book is finished and carry it out as one Markdown file or a print-ready page, without changing a word of any chapter.

## User stories and synthetic example

As a writer at the last chapter, I want to mark the book complete and keep each chapter as it stood. As a writer sending a manuscript to a friend, I want one file in chapter order and a warning about empty chapters. Synthetic example: 'Harbour Notes' has 14 chapters; 'Epilogue' is a placeholder with status 'Idea', and the note behind chapter 9 was deleted outside the app. 'Before you export' names both.

## Value proposition and investment case

A long project needs an ending as well as a middle. Completion closes a book quietly, and export shows the writing can leave. The investment is small: serialising committed text in order, plus one print stylesheet. Glassbox makes no PDF and promises no page numbers; the browser's 'Save as PDF' does that work, and the app says so.

## Scope

In: 'Mark book as complete' and 'Reopen book'; a 'Complete' state shown in the Books page without hiding the book; an optional snapshot of every chapter; 'Export as Markdown file'; 'Open print view'; a pre-flight that flags missing, placeholder and unsaved chapters. Out: publishing, hosting, share links, EPUB, DOCX and generated PDF; page numbers and typesetting; copying images and assets ([Notes Step 8](notes-08-handle-external-changes.md)); changing chapter statuses (Creative Step 1); the snapshot mechanism (Creative Step 7); the quiet-stretch exclusion, which [Creative Step 8](creative-08-stall-check-in.md) owns and which reads the Complete state this milestone writes; release evidence (Creative Step 10).

## Content and interaction contract

'Mark book as complete' opens 'Mark “Harbour Notes” as complete?' with 'Your chapters do not change. You can reopen this book whenever you like.' If chapters are not 'Done' it adds '2 chapters are not marked Done. They stay as they are.' A checkbox, on by default, reads 'Save a snapshot of every chapter'. Buttons are 'Mark as complete' and 'Cancel'. Afterwards the book shows 'Complete', 'Marked complete on 14 March 2027.' and 'Reopen book'. The Books page lists complete books in an open 'Complete' group beneath 'In progress'; the book stays editable. The state and date live in the Creative Step 1 book record, never in chapter frontmatter.

'Export book' offers 'Export as Markdown file' and 'Open print view'. Both open 'Before you export', which says 'Ready to export 12 of 14 chapters.' and lists, when they apply, 'Missing chapters' ('The note for this chapter can no longer be found.'), 'Placeholder chapters' ('Title only, no text yet.') and 'Unsaved changes' ('The export uses the saved version.' with 'Save first'). A choice offers 'Leave out' (default) or 'Keep title only' for placeholders; missing chapters are always left out. Buttons are 'Export' and 'Cancel'.

The Markdown file is UTF-8 with LF line endings and no byte order mark. It opens with the book title as a level-one heading, then each chapter under a level-two heading, 'Chapter 1. Title' when the book shows numbering, numbered over exported chapters only. Text comes from committed revisions without frontmatter; a leading level-one heading repeating the chapter title is dropped, other headings move down one level, and chapters are separated by a horizontal rule. Wikilinks become their display text, standard links are unchanged, and lines in verse-tagged chapters end with two spaces so line breaks survive. Relative images are not copied; the result says 'N images use relative paths and will not travel with this file.' A file saved in the workspace is never added to the book.

The print view has a title page, 'Contents' (titles, no page numbers), a page break before each chapter and no app chrome, in light colours in either theme, and says 'In the print dialog, choose Save as PDF as the destination.' Success reads 'Exported 12 chapters to harbour-notes.md. 2 chapters left out.'

## Acceptance criteria

1. 'Mark book as complete' shows the confirmation above, and only 'Mark as complete' changes anything; 'Cancel' and Escape write nothing. Completion writes no chapter file and stores the state and date only in the book record.
2. Completion never changes a chapter status: with two chapters not 'Done', the confirmation says so and both are unchanged.
3. With the checkbox on, one snapshot is made per chapter that has text, none for placeholder or missing chapters; each stays within C4, and cancelling midway keeps snapshots already made and leaves the book unmarked.
4. A complete book appears under 'Complete' with its date and progress, stays editable, and 'Reopen book' returns it to 'In progress' with no chapter, status or snapshot altered.
5. 'Before you export' lists every missing, placeholder and unsaved chapter by title and position before any output exists. 'Save first' uses the Notes Step 5 save path; a failed save leaves the chapter flagged.
6. The Markdown export has chapters in book order, numbered over exported chapters, from committed revisions only. Frontmatter, statuses, breadcrumbs, snapshots and goals never appear, and a fixture with CRLF, BOM, tabs, and CJK, RTL and combining-mark text is unchanged apart from the documented rules.
7. Byte comparison of every chapter file, the book record and the snapshot store before and after an export, and after opening the print view, shows no difference; export never creates, renames or deletes a chapter document.
8. A 100-chapter book exports within C5, and typing during export stays within P1. 'Exporting chapter 40 of 100' appears with 'Cancel', announced politely at the start, each quarter and the end; cancelling leaves no file reported as complete.
9. A chapter changed on disk mid-export produces 'Chapter 4 changed while exporting. Export again to include the change.' A chapter deleted before export is reported as missing, not a crash.
10. The print view starts each chapter on a new page, keeps verse line breaks, hides app controls in print, is light in dark theme, and is readable at 320 px on screen.
11. Both dialogs and the print view work by keyboard alone: focus enters the dialog and returns to 'Export book' on close, with visible focus in both themes, accessible names, and reduced motion respected.
12. Enter and Escape are ignored in any field reached from these flows while IME composition is active. A book titled in Japanese, Chinese or Korean exports with titles unchanged.
13. An empty book and a book whose chapters are all missing show 'There is nothing to export yet.' and disable 'Export'; a book of only placeholders does the same when 'Leave out' is chosen and exports titles only when 'Keep title only' is chosen. A failed write, revoked permission or full disk shows 'Export failed. Nothing in your book was changed.' with the reason.
14. A book marked complete is never offered a check-in; 'Reopen book' makes it eligible again with its previous per-book check-in setting unchanged.

## Proposed technical seams

One pure function turns ordered committed chapter texts and the book's numbering into export text, so the file and the print view share chapter order and rules. Chapters are read in chunks that yield to input. Completion writes only the Creative Step 1 book record and calls the Creative Step 7 snapshot path; it adds no file kind.

## Validation and success

Use synthetic books of 14 and 100 chapters with placeholders, missing and verse chapters, unsaved buffers and a chapter edited mid-export, in Chrome and Edge, with checksums before and after. Proposed success: every source byte is unchanged and the exported order matches the book map.

## Delivery boundary

Deliver completion, export and the print view over existing books and snapshots. Evidence belongs to [Creative Step 10](creative-10-practice-gate.md).

---

Previous: [Creative practice milestone 08 — Return after a quiet stretch](creative-08-stall-check-in.md) · Next: [Creative practice milestone 10 — Certify that the practice works](creative-10-practice-gate.md) · [All milestones](README.md#creative-practice)
