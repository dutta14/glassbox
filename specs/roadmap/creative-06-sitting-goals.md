# [Creative · Walk 06/10] Set a small goal for this sitting

**Creative practice lane · Walk · Milestone 06 of 10 · Proposed**

![Chapter 4 of The Salt Road in the editor with a quiet status line reading 300 of 300 words and the goal-met message with Dismiss, beside a Goal for this sitting panel offering Words, Minutes and Finish this chapter's draft.](images/creative-06.png)

*Static UI proposal, synthetic content. Inspect how progress and the finish-line message sit in the status line without blocking the text.*

Prerequisites: [Creative Step 1](creative-01-book-map.md), [Creative Step 2](creative-02-breadcrumb-and-resume.md)

## Roadmap position

Proposed, Walk, Creative step 6 of 10. Requires [Creative Step 1: See how far each book has come](creative-01-book-map.md) for chapter statuses and the word count, and [Creative Step 2](creative-02-breadcrumb-and-resume.md). Read next [Creative Step 7: Keep and compare drafts](creative-07-draft-snapshots.md). Nothing described here is implemented today.

## Goal

Let a writer set one small, optional goal for this sitting, see quiet progress, and be told plainly when it is met.

## User stories and synthetic example

As a writer, I want a goal small enough to begin on and no penalty if I miss it. Synthetic example: in 'Winter essays', chapter 3 'The ferry' is 'Drafting' at 1,000 words. The writer sets 300 words, writes to 1,300, sees 'That is the goal for this sitting. Stop here or keep going.' and keeps going.

## Value proposition and investment case

A concrete finish line makes a sitting easier to start and end. The cost is one status-line control; the risk is pressure, so goals live only for the sitting, keep no history and never block anything.

## Scope

In: the goal panel, three goal types, quiet progress, the finish-line message and the 'Mark as Drafted?' suggestion. Out: the word count definition ([Creative Step 1](creative-01-book-map.md) owns it), streaks, history, daily targets, reminders, notifications, comparison, sitting summaries, goals in warm-ups ([Creative Step 5](creative-05-warm-up-mode.md)), and chapter or book targets.

## Content and interaction contract

'Set a goal' in the status line opens a panel 'Goal for this sitting', as does the command of that name when the [Editor Step 8](editor-08-command-palette-and-shortcuts.md) registry is present. It offers 'Words', 'Minutes' and, only in a chapter, 'Finish this chapter's draft', then 'Set goal' and 'Cancel'. Words offers 100, 250 and 500 or 1 to 50,000. Minutes offers 10, 25 and 45 or 1 to 480. Nothing is preselected.

Progress sits beside the save state: '120 of 300 words', 'About 12 of 25 minutes', or 'Goal: finish this chapter's draft' with 'I have finished'. Words progress is the buffer's count now minus the count when the goal was set, never below zero, so deleting lowers it and undo restores it. Minutes are elapsed time from the first edit after the goal is set, not typing time, shown once a minute, with 'Pause' and 'Resume'. When met, the status line says 'That is the goal for this sitting. Stop here or keep going.' once, with 'Dismiss'. 'I have finished' shows the same message, then 'Mark as Drafted?' with 'Mark as Drafted' and 'Not now', only for 'Idea' or 'Drafting' and once per sitting; it changes the status through the Creative 01 chapter status control and never silently. A goal ends silently when the sitting ends (30 minutes without edits, or leaving the document) or on reload, and 'Clear goal' ends it at any time. It is never stored, so this milestone adds nothing to the Notes 10 inventory.

Goal words are counted by the word count module introduced in [Creative Step 1](creative-01-book-map.md), which defines the count and its vectors; this milestone adds no counting rules and calls that one function for the buffer and for the baseline.

## Acceptance criteria

1. A visible 'Set a goal' control in the status line opens the panel, which offers only the stated types and ranges with nothing preselected, hides 'Finish this chapter's draft' outside a chapter, and is keyboard-operable.
2. The command 'Set a goal for this sitting' registers with the Editor Step 8 registry when present and opens the same panel; without the registry the visible control still works.
3. Word progress equals current words minus words at setting, floored at zero. With a baseline of 1,000 and a buffer of 1,120 the status reads '120 of 300 words', and paste, delete and undo change it consistently.
4. Minute progress counts elapsed time from the first edit after setting, survives a suspended tab, pauses and resumes by keyboard, and updates visibly once a minute at most.
5. When met, 'That is the goal for this sitting. Stop here or keep going.' appears once in the status line, is announced politely once, and offers 'Dismiss'. No modal, sound, flashing, colour change or focus movement occurs.
6. 'I have finished' shows the same message and, only for chapters with status 'Idea' or 'Drafting', offers 'Mark as Drafted?' once per sitting. 'Mark as Drafted' changes the status through the Creative 01 record, 'Not now' changes nothing, and a failed write leaves the status unchanged with an error.
7. A goal never blocks, locks, limits or reorders editing, and does not alter Notes 05 saving. Goal controls are absent from warm-ups.
8. A goal ends without any message after 30 minutes without edits, on leaving the document, or on reload. Nothing about goals or words written is stored or shown later, and no streak or comparison exists.
9. Every consumer present at delivery calls the one Creative Step 1 word count function, so goal progress and the book map report the same number.
10. Recounting runs after about 250 ms idle, never inside keystroke handling, and keeps P1 within budget on a 20,000-word document. Text under IME composition counts once committed.
11. If the file changes outside Glassbox during a sitting and is reloaded, word progress restarts from the new text with 'The file changed outside Glassbox, so word progress started again from here.' and the goal is kept.
12. A polite live region announces only setting, meeting, pausing, resuming and clearing a goal, never each word or minute, and a 'Goal progress' control reads the current value. The panel works in both themes, with reduced motion and at 320 px width.

## Proposed technical seams

A goal state machine over an injected clock and the Creative Step 1 word count module. Chapter status writes go through the Creative 01 book record.

## Validation and success

Run line-ending checks, a 20,000-word typing test for P1, and goal sequences covering undo, paste, pause, reload and sitting end. Proposed gate: every goal criterion passes in Chrome and Edge.

## Delivery boundary

Deliver optional sitting goals. Snapshots and export belong to [Creative Step 7](creative-07-draft-snapshots.md) and [Creative Step 9](creative-09-finish-and-export.md), and the claims gate to [Creative Step 10](creative-10-practice-gate.md).

---

Previous: [Creative practice milestone 05 — Warm up without committing to a piece](creative-05-warm-up-mode.md) · Next: [Creative practice milestone 07 — Keep and compare drafts](creative-07-draft-snapshots.md) · [All milestones](README.md#creative-practice)
