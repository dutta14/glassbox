# [Creative · Crawl 02/10] Leave a breadcrumb and resume from it

**Creative practice lane · Crawl · Milestone 02 of 10 · Proposed**

![Book page for The Salt Road with a recap above the map: the breadcrumb line, Left in Chapter 3 on 9 March, a read-only Last written paragraph labelled Saved and Continue, beside the Leave a breadcrumb field and its messages.](images/creative-02.png)

*Static UI proposal, synthetic content. Check that the recap shows only the writer's own words and that Continue is the single primary action.*

Prerequisites: [Creative Step 1](creative-01-book-map.md), [Notes Step 9](notes-09-focus-and-resume.md)

## Roadmap position

Proposed, Crawl, Creative step 2 of 10. Requires [Creative Step 1](creative-01-book-map.md) for the book record and [Notes Step 9](notes-09-focus-and-resume.md) for position restoration. Nothing described here is implemented.

## Goal

Let a writer end a sitting with one line about what comes next, and meet that line, with the last thing they wrote, on returning to the book or chapter.

## User stories and synthetic example

As a writer who stops mid-book, I want to tell my future self where to pick up and, on returning, see my own words rather than a blank page. Synthetic example: after a sitting in chapter 3 of 'The Salt Road' the writer types 'Marta finally reads the letter; start with the stove going cold.' A week later opening the book shows that line and the last paragraph of chapter 3. A document outside any book, 'Harbour notes', has its own breadcrumb.

## Value proposition and investment case

[Notes Step 9](notes-09-focus-and-resume.md) restores where the cursor was, not what the writer meant to do next, and that intent evaporates over a gap. The investment is one field, one stored line per book, and a read-only recap. The tradeoff is a small act of writing at the end of a sitting; it is optional, asked at most once, and never generated.

## Scope

In: writing, editing and clearing one breadcrumb for a book or single document; the prompt after a sitting; the recap; 'Continue'; stale, conflict and failure handling; storage. Out: the start screen ([Creative Step 3](creative-03-start-screen.md)); sitting goals ([Creative Step 6](creative-06-sitting-goals.md)); return cards ([Creative Step 8](creative-08-stall-check-in.md)); history, several breadcrumbs per book and reminders. Cursor and scroll restoration remain Notes Step 9's.

## Content and interaction contract

A breadcrumb is plain text, one line, at most 280 characters, never interpreted as Markdown or HTML. Pasted line breaks become spaces, and pasting past the limit keeps the first 280 characters. A live count appears only within 20 characters of the limit.

'Leave a breadcrumb' is a visible control on the book page and in the editor, and its command registers with the [Editor Step 8](editor-08-command-palette-and-shortcuts.md) registry when present. It opens a small non-modal field labelled 'What will you do next?' with 'Save breadcrumb' and 'Cancel'. When the writer leaves a chapter after editing it in this sitting, the destination page shows once 'You edited Chapter 3. Leave a breadcrumb for it?' with the same field and 'Not now', which writes nothing; the Notes Step 5 save, keep draft or cancel decision comes first. A book holds one breadcrumb and the chapter it was left in; a document outside a book holds one of its own. Saving replaces the old line, 'Clear breadcrumb' removes it, and there is no history.

Opening a book shows a recap above the map: the breadcrumb, 'Left in Chapter 3 on 9 March', and the last paragraph written in that chapter, labelled 'Last written' and read-only. Opening a chapter or document with a breadcrumb shows the same recap above the editor. The last paragraph is the last non-empty block of body text, from the draft buffer when a draft is kept and otherwise from the committed revision, labelled 'Draft' or 'Saved'. Verse keeps its line breaks; long paragraphs show their last 600 characters. 'Continue' closes the recap and places the caret at the end of the text; 'Return to your place' stays Notes Step 9's.

A breadcrumb records the chapter text it was written against. When the text has since changed, the recap adds 'Written before this chapter changed' with 'Keep', 'Replace' and 'Clear'. If the chapter it was left in is no longer in the book, the recap says 'Left in a chapter that is no longer in this book.'

Storage: a book's breadcrumb is a field of the book record from [Creative Step 1](creative-01-book-map.md); breadcrumbs for single documents are a human-readable 'Breadcrumbs file' in the workspace folder, keyed by document identity with the relative path beside it. Neither is written into a note. Breadcrumbs are never indexed or returned as passages by search or retrieval; Creative Steps 4 and 8 may read the latest breadcrumb only as a local query term.

## Acceptance criteria

1. Visible 'Leave a breadcrumb' controls on the book page and in the editor open a field labelled 'What will you do next?' with focus inside it; 'Cancel' or Escape returns focus to the invoker.
2. The command registers with the Editor Step 8 registry when present and opens the same field; without the registry the visible controls still work.
3. The field accepts at most 280 visible characters (an emoji counts as one), converts pasted line breaks to spaces, announces 'Trimmed to 280 characters.' when it trims, and shows a live count only near the limit.
4. After a sitting with edits, leaving a chapter shows 'You edited Chapter 3. Leave a breadcrumb for it?' once at the destination; 'Not now' writes nothing; leaving without edits never shows it, and it never blocks navigation.
5. Saving writes the line, its chapter, a timestamp and a content hash to the book record or the Breadcrumbs file and replaces any earlier line; 'Clear breadcrumb' removes it; no previous line is retained.
6. Opening a book or chapter with a breadcrumb shows the line, 'Left in Chapter 3 on 9 March' and 'Last written', with the editor usable within the P2 budget (300 ms) without waiting for the recap.
7. The last paragraph comes from the draft buffer when a draft is kept and otherwise from the committed revision, is labelled 'Draft' or 'Saved', is read-only, keeps verse line breaks, and shows only the last 600 characters when longer; an empty chapter shows 'This chapter has no text yet.'
8. 'Continue' places the caret at the end of the text without changing any Notes Step 9 saved position, and 'Return to your place' still behaves as Notes Step 9 defines.
9. When the committed text has changed since the breadcrumb was written, including by an external editor, the recap adds 'Written before this chapter changed' with 'Keep', 'Replace' and 'Clear', and none edits the document.
10. A breadcrumb whose chapter was removed from the book shows 'Left in a chapter that is no longer in this book.', and a book with a missing chapter id still opens.
11. If the book record or Breadcrumbs file changed on disk since it was read, the Notes Step 5 criterion 7 revision check blocks the write; saving shows 'Breadcrumbs changed outside Glassbox.' with 'Reload' and 'Copy my line', keeps the typed text, and never overwrites the external change.
12. Missing storage shows no recap; unreadable storage shows 'Breadcrumbs could not be read. Your documents are not affected.' and rewrites nothing; a failed write shows 'Save failed' with 'Try again' and keeps the typed line.
13. Typed Markdown and HTML appear literally, and neither the line nor the recap is indexed or returned as a passage by search or retrieval.
14. Keyboard-only operation, screen-reader names, a polite 'Breadcrumb saved' announcement, visible focus, both themes, 320 px width, reduced motion and uninterrupted IME composition (Enter during composition never saves) hold, and P1 does not regress.

## Proposed technical seams

A breadcrumb is a small record of text, chapter or document identity, timestamp and a content hash of the text it was written against. The recap reads the paragraph through the buffer-or-committed accessor of [Notes Step 9](notes-09-focus-and-resume.md). Writes use the Notes Step 5 criterion 7 revision check. The [Notes Step 10](notes-10-verify-portability-and-recovery.md) inventory entries are 'Book records: breadcrumbs' and 'Breadcrumbs file for single documents', both essential and portable, rebuilding as empty if absent.

## Validation and success

Use a synthetic book with a verse chapter, an empty chapter, a removed chapter, an externally edited chapter and an unreadable record. Proposed gate: every criterion passes in Chrome and Edge, and a copied folder in a fresh browser shows the same breadcrumbs.

## Delivery boundary

Deliver one breadcrumb, the recap and 'Continue'; later milestones add everything else.

---

Previous: [Creative practice milestone 01 — See how far each book has come](creative-01-book-map.md) · Next: [Creative practice milestone 03 — Start from a page that is already open](creative-03-start-screen.md) · [All milestones](README.md#creative-practice)
