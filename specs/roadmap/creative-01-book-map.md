# [Creative · Crawl 01/10] See how far each book has come

**Creative practice lane · Crawl · Milestone 01 of 10 · Proposed**

![Book map for The Salt Road reading 6 of 14 chapters Drafted or Done and 41,200 words, with a status control per chapter, placeholder rows, one Chapter unavailable row, an open five-status list and the save and reload messages.](images/creative-01.png)

*Static UI proposal, synthetic content. Check that each status is told by text and a distinct shape, and that the unavailable chapter adds no words.*

Prerequisites: [Notes Step 7](notes-07-find-and-open-documents.md), [Notes Step 5](notes-05-write-in-one-editor.md)

## Roadmap position

Proposed, Crawl, Creative step 1 of 10. Requires [Notes Step 7](notes-07-find-and-open-documents.md), which keeps collections intact, and [Notes Step 5](notes-05-write-in-one-editor.md) for the save lifecycle. Read next [Creative Step 2](creative-02-breadcrumb-and-resume.md). Nothing described here is implemented.

## Goal

Let a writer see how far each book has come, giving a long project a visible shape.

## User stories and synthetic example

As a writer who drafts two chapters and then loses the thread, I want to sketch the whole book and read one honest line on how much is drafted. Synthetic example: 'The Salt Road' holds 14 chapters: five 'Drafted', one 'Done', three 'Drafting', and five 'Idea' placeholders, one between chapters 2 and 3. The note of one of the three 'Drafting' chapters was deleted by hand outside the app, so it is unavailable, not Drafted, and '6 of 14' holds.

## Value proposition and investment case

A list of titles hides momentum. Writer-set statuses and counts derived from them give a calm picture without scores. The app never changes a status silently, because a guessed status would be a claim the writer did not make; the cost is keeping statuses by hand.

## Scope

In: a 'Book map' view over an existing book (collection); chapter statuses 'Idea', 'Drafting', 'Drafted', 'Revising', 'Done'; progress and word totals; the shared word count, defined and tested here; placeholder chapters; status-preserving reorder; missing-chapter handling; storage in the book record. Out: breadcrumbs ([Creative Step 2](creative-02-breadcrumb-and-resume.md)); goals, timers and 'Mark as Drafted?' ([Creative Step 6](creative-06-sitting-goals.md)); snapshots ([Creative Step 7](creative-07-draft-snapshots.md)); completion and export ([Creative Step 9](creative-09-finish-and-export.md)); deadlines, chapter targets and charts.

## Content and interaction contract

The book page gains a 'Book map' view beside the existing contents. Each row shows the chapter number if numbered, its title, a status control and its word count. The summary reads '6 of 14 chapters Drafted or Done' then '41,200 words'; placeholders and unavailable chapters count in the 14, with '1 chapter unavailable' on a second line when needed.

A status is chosen from a labelled list of five and takes effect at once. A note added to a book receives 'Drafting' if it has body text and 'Idea' if not. An existing book gets that default once, on first opening its map, with 'Statuses were set from chapter text. Change any of them.' and 'Undo'.

'Add placeholder chapter' asks for a title and inserts a row at the chosen position, status 'Idea', with 'Start writing this chapter', which opens an unsaved buffer headed with the title through the Notes Step 5 first-save flow and becomes that document in place. A placeholder is a line in the book record, not a file.

Reordering uses 'Move up' and 'Move down', with dragging as an addition; status, numbering and story divisions stay with the chapter. A chapter whose note no longer exists shows 'Chapter unavailable', its last known title and 'Remove from book'; it adds no words and is never auto-removed.

Statuses and placeholders live in the existing book record, a human-readable file in the workspace folder, never in note frontmatter and never read by retrieval, search or AI. The status section is parsed on its own, tolerant and versioned. If unreadable, chapter order still loads with default statuses, 'Chapter statuses could not be read' appears with 'Show book record', and nothing is rewritten until the writer acts.

The word count is one pure function of text, owned here; every later milestone calls it. In order: remove a leading BOM and frontmatter (a first line of '---' through the next '---' or '...' line; unclosed, nothing is removed); remove fenced code (three or more backticks or tildes through a matching fence, or to the end if unclosed; indented and inline code count); remove HTML comments, across lines (an unclosed one is text); drop what is inside the parentheses after an inline link or image and drop reference-definition lines, count each bare URL as one word, and count a wikilink as its alias, else its target text; count each Han, Hiragana or Katakana character as one word and remove it; segment the rest by Unicode word boundaries (UAX #29) and count segments containing a letter or number. Apostrophes and underscores inside a word, and full stops or commas between digits, do not split it; hyphens, slashes and dashes do. Punctuation, symbols, emoji and Markdown marks are not words. Thai, Lao, Khmer and Myanmar use the platform segmenter and sit outside the vectors.

Vectors: '' is 0; 'It's a well-known e-mail, isn’t it?' is 8; 'snake_case and 3.14 and 1,000' is 5; 'U.S.A. is here' is 3; '# Heading' is 1; '😀 :) — … --' is 0; 'Hello世界' is 3; '日本語のテキストです。' is 10; '한국어 문장 입니다' is 3; 'See https://example.com/a now' is 3; '[the harbour](https://example.com/a/b)' is 2; '[[Maya|my sister]]' is 2; '[[Maya]]' is 1; frontmatter then 'Two words' is 2; a fenced block then 'after' is 1.

## Acceptance criteria

1. The Book map for a 100-chapter book renders within C2 (150 ms); counts not yet ready show 'Counting…' without delaying rows.
2. The summary reads '6 of 14 chapters Drafted or Done' for the example, counts placeholders and unavailable chapters, and never counts 'Revising' as Drafted.
3. Each chapter offers exactly the five statuses in a labelled keyboard-operable list; a choice is announced as 'Chapter 3 marked Drafted' in a polite live region.
4. Editing, saving, importing or externally changing a note never changes its status; only the writer's choice, the add-time default and the first-open defaults write one.
5. Word totals call the word count defined here, which returns every stated vector value, including '' as 0, identically in Chrome and Edge and for CRLF, LF, a leading BOM and NFC or NFD text; the open document uses its buffer, others committed text.
6. 'Add placeholder chapter' inserts at the chosen position with status 'Idea' and no file; 'Start writing this chapter' follows Notes Step 5 (no overwrite) and keeps position and status; cancelling changes nothing.
7. 'Move up', 'Move down' and dragging carry status, numbering and story divisions with the chapter; a keyboard move announces 'Moved to position 4 of 14'.
8. A deleted or renamed-outside note shows 'Chapter unavailable' with its last known title, counts toward '1 chapter unavailable', never crashes the page, and goes only by 'Remove from book'.
9. Deleting a book never touches a chapter note, and neither statuses nor placeholders reach frontmatter, retrieval or the search index.
10. If the book record changed on disk since it was loaded, the Notes Step 5 criterion 7 revision check blocks the write and shows 'The book record changed outside Glassbox. Reload it before changing statuses.' with 'Reload'.
11. An unreadable status section shows 'Chapter statuses could not be read', still loads chapter order with default statuses, leaves every file unchanged, and is replaced only by an explicit writer action; a failed write shows 'Save failed' with 'Try again'.
12. Status is conveyed by text and a distinct shape, never colour alone, in both themes; at 320 px rows stack without hiding the status control; focus is visible; reduced motion removes row-move animation; IME composition in the placeholder title is never interrupted.

## Proposed technical seams

Extend the book record with a versioned status section: a status per chapter and an ordered list that may hold placeholder entries, so older readers keep chapter order. Writes use the existing single-write book path and the Notes Step 5 criterion 7 revision check. The record joins the [Notes Step 10](notes-10-verify-portability-and-recovery.md) inventory as 'Book records: chapter statuses and placeholder chapters', essential and portable.

## Validation and success

Use synthetic books of 14 and 100 chapters with a dangling id, a placeholder, a verse chapter, CRLF and BOM files and a corrupt status section, and run the vectors in Chrome and Edge. Proposed gate: every criterion passes, C2 is measured or reported as 'Not measured', P1 does not regress, and a copied folder in a fresh browser shows the same statuses.

## Delivery boundary

Deliver the map, statuses, placeholders, progress, word count and storage; nothing later in the lane exists yet.

---

Next: [Creative practice milestone 02 — Leave a breadcrumb and resume from it](creative-02-breadcrumb-and-resume.md) · [All milestones](README.md#creative-practice)
