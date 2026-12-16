# [Creative · Run 08/10] Return after a quiet stretch

**Creative practice lane · Run · Milestone 08 of 10 · Proposed**

![A single non-modal check-in card for The Salt Road showing the breadcrumb, the last written paragraph and a passage from chapter 2 with its reason, with Continue, Snooze for 7 days and Dismiss, beside the check-in settings.](images/creative-08.png)

*Static UI proposal, synthetic content. Inspect how the card offers a way back with the writer's own words and a plain opt-out.*

Prerequisites: [Creative Step 2](creative-02-breadcrumb-and-resume.md), [Creative Step 4](creative-04-seeds-from-your-archive.md), [AI Step 10](ai-10-controlled-rediscovery.md)

## Roadmap position

Proposed, Run, Creative step 8 of 10. Requires [Creative Step 2](creative-02-breadcrumb-and-resume.md), [Creative Step 4](creative-04-seeds-from-your-archive.md), and [AI Step 10](ai-10-controlled-rediscovery.md) for cadence semantics. Nothing here is implemented.

## Goal

Help a writer who has set a book down find the way back in, with their own words, at an interval they choose, without a notification or a reproach.

## User stories and synthetic example

As a writer who stopped after two chapters, I want to be reminded where I was when I next open Glassbox. As a writer who has moved on, I want to silence a book for good. Synthetic example: 'Harbour Light' has had no edits for nine days. On opening the workspace, one card shows the breadcrumb 'Rowan decides to go back for the letter', the last paragraph, and a passage from chapter 2.

## Value proposition and investment case

Momentum on a long project is lost quietly. The hypothesis is that the writer's own breadcrumb and an earlier passage lower the cost of returning more than a generic prompt would. The risks are nagging and surprise activity, so it ships with an off switch, per-book control, and no background work.

## Scope

In: a quiet interval per book; a due check on app open or return to the tab; one dismissible card; snooze; per-book opt-out; one passage from the book; settings in the Creative settings file. Out: notifications, email, background execution, a second scheduler, streak or history displays, generated text, and any model. The start screen is owned by [Creative Step 3](creative-03-start-screen.md), sitting goals by [Creative Step 6](creative-06-sitting-goals.md), and marking a book complete by [Creative Step 9](creative-09-finish-and-export.md).

## Content and interaction contract

The card is headed with the book title and says 'Last worked on 4 December.' It shows the breadcrumb, 'Last written' (the last paragraph, read-only, as [Creative Step 2](creative-02-breadcrumb-and-resume.md) shows it), and 'From chapter 2' with the passage and 'Why this passage: shares the word “letter” with your breadcrumb.' Actions: 'Continue', 'Snooze for 7 days', 'Dismiss', and 'Do not remind me about this book'. Empty parts: 'No breadcrumb yet.', 'This book has no text yet.', 'No passage to show from this book.', and, while the index builds, 'Passages are unavailable while the index is building'.

Settings: 'Show check-ins when I open Glassbox' (on by default), and per book 'Check in after' (1 to 90 days, default 7) and 'Remind me about this book' (default on). The help text says 'Check-ins appear only when you open or return to Glassbox, in your local time zone. Nothing runs while the app is closed.' A book becomes quiet when no chapter and no book record has changed for the interval, counted in local calendar days. Copy never uses 'overdue', 'behind', 'missed', 'lapsed', 'still', 'streak', 'haven't', or exclamation marks, and never compares the writer with anyone.

## Acceptance criteria

1. A book is quiet when its newest committed chapter change or book-record change is at least the interval's local calendar days old; the default is 7 and the range 1 to 90. A book whose record carries a complete state is never quiet and is not counted in "N check-ins ready". Fixtures for month ends, daylight-saving changes, and a time-zone change give the correct result, and settings show 'Days are counted in your local time zone'.
2. The check runs only on workspace open and on return to a visible tab on a new local day. It uses no timer, service worker, notification permission, network, or model, and does not delay opening. When AI Step 10 is delivered, it uses that milestone's injected-clock due resolver rather than a second one.
3. At most one card is shown per open, for the longest-quiet book. Other due books are reachable from a 'N check-ins ready' control, and several missed intervals collapse into one card. A book is checked in at most once per interval, even across two tabs.
4. Showing the card counts as its once per interval, whether dismissed or acted on. 'Snooze for 7 days' defers that book by seven local calendar days. Changing any chapter restarts the quiet interval. No count of dismissals or snoozes is stored or shown.
5. 'Do not remind me about this book' turns that book's check-ins off and says 'Check-ins are off for this book. You can turn them on again in its settings.' The per-book switch and the global switch each fully disable the check without changing other settings.
6. On first delivery, and when a book is created, the quiet interval counts from the later of its last change and the day check-ins became available, so no backlog of old books appears.
7. When Creative Step 2 is delivered, the card shows that milestone's breadcrumb and 'Last written' paragraph unchanged, with its 'Draft' or 'Saved' label. 'Continue' opens the book where Creative 02 resumes with the caret at the end, after the Notes 05 save, keep draft, or cancel decision if a buffer is dirty.
8. When Creative Step 4 is delivered, the passage comes from that book's chapters only, from committed revisions, by Creative 04's rules: lexical, explainable reason, AI exclusions, authorship annotations, verse line breaks, 'Never show this note as a seed', deterministic for the local day, and no repeat inside its window. The latest breadcrumb is read only as a local query term, and AI-generated chapters are never chosen.
9. The reason line names a matched term, an age, or a shared tag, and the label gives the chapter's position. If only AI-generated, excluded, or placeholder chapters exist, the card shows 'No passage to show from this book.' and still appears. Selection meets C3 (500 ms at p95), never blocks the card or typing, and uses no model.
10. The card is non-modal. It never takes focus, never covers an open document, and never moves the caret or interrupts composition. If a document is open at start, a 'Check-in ready' button in the status line opens it instead. A polite live region announces 'Check-in ready for Harbour Light' once.
11. The card is a labelled region reachable by Tab with visible focus, Escape dismisses it when focus is inside, nothing animates under prefers-reduced-motion, and it is usable at 320 px in light and dark themes.
12. The settings live inside the 'Creative settings file' of [Creative Step 3](creative-03-start-screen.md) in `.glassbox/`, keyed by book identity: interval, switch, snooze date and last-shown date, never book text. An unreadable file is left unchanged, shows 'Defaults are in use.' and is replaced only by a writer's action.
13. If the file cannot be written, the card still appears and is remembered for the session only. Chapters edited by another editor count as changed after the Notes 08 rescan, missing chapters are ignored, and a book with no chapters present produces no card.

## Proposed technical seams

Reuse the AI 10 due resolver and its cross-tab coordination, adding a book-quiet predicate and no scheduler. Derive last change from committed chapter revisions and the book record, never from keystrokes. Call the Creative 04 selector with the book as scope and the Creative 02 recap for breadcrumb and paragraph. Settings writes sit outside the Notes 05 document save path.

## Validation and success

Use synthetic clock fixtures for month ends, daylight-saving shifts, time-zone changes, long absences, and two tabs, plus a book of only AI-generated chapters, a verse book, a corrupt settings file, and a read-only folder. Proposed gate: no card outside app open, zero model starts, every string passes the copy audit, and C3 holds. The owner judges usefulness in the Creative 10 log; no telemetry.

## Delivery boundary

Deliver the quiet-stretch card and its controls. The start screen and its own 'Continue' belong to [Creative Step 3](creative-03-start-screen.md); portability drills for the settings file belong to [Notes Step 10](notes-10-verify-portability-and-recovery.md) and [Creative Step 10](creative-10-practice-gate.md). No encouragement, scoring, or progress claims are included.

---

Previous: [Creative practice milestone 07 — Keep and compare drafts](creative-07-draft-snapshots.md) · Next: [Creative practice milestone 09 — Finish a book and take it with you](creative-09-finish-and-export.md) · [All milestones](README.md#creative-practice)
