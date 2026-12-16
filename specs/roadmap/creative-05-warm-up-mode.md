# [Creative · Walk 05/10] Warm up without committing to a piece

**Creative practice lane · Walk · Milestone 05 of 10 · Proposed**

![Warm-up editor in the Warm-ups folder with a slim bar showing About 8 minutes left, Promote to note, Let it go and Saved, no word count, beside the timer choices, finish message, promote dialog and earlier warm-ups.](images/creative-05.png)

*Static UI proposal, synthetic content. Check that no word count, goal or total of warm-ups appears and that the finished timer message is quiet.*

Prerequisites: [Creative Step 3](creative-03-start-screen.md), [Notes Step 5](notes-05-write-in-one-editor.md)

## Roadmap position

Proposed, Walk, Creative step 5 of 10. Requires [Creative Step 3](creative-03-start-screen.md), which hides 'Warm up' until now, and [Notes Step 5](notes-05-write-in-one-editor.md) for the save lifecycle. Nothing here is implemented.

## Goal

Give a writer a low-stakes place to put words down before deciding what they are for, with no title, no book and no pressure to keep the result.

## User stories and synthetic example

As a writer who freezes at a blank page, I want to type loosely for a few minutes without choosing a document. As an owner, I want what I wrote to be an ordinary file I can keep or discard. Synthetic example: in 'Field notebook' a writer chooses 'Warm up', sets a 10-minute timer, writes a rambling paragraph about a ferry crossing, then either promotes it as 'Ferry crossing' or lets it go.

## Value proposition and investment case

Many writers start by writing badly on purpose. Reusing the ordinary editor and save path keeps the cost small and the output portable. Warm-ups accumulate as files; the app neither hides nor counts them, and offers 'Let it go'.

## Scope

In: the warm-up view, an optional timer, automatic saving into a 'Warm-ups' folder, 'Promote to note', 'Let it go', and a short list of earlier warm-ups. Out: prompts, exercises, generated text, word targets and sitting goals ([Creative Step 6](creative-06-sitting-goals.md)), streaks or any count of warm-ups, and snapshots ([Creative Step 7](creative-07-draft-snapshots.md)). Quoting a passage works in a warm-up like any document, through [Creative Step 4](creative-04-seeds-from-your-archive.md).

## Content and interaction contract

'Warm up' appears on the start screen and, as the command 'Start a warm-up', in the [Editor Step 8](editor-08-command-palette-and-shortcuts.md) registry when present. It opens an untitled editor, the same editor as any document, with a slim bar reading 'Warm-up', 'Timer: Off', 'Promote to note' and 'Let it go', plus the Notes 05 save state. No word count is shown. Typing begins at once; nothing is saved until the buffer contains a non-space character.

Saving is automatic through the normal save path, after about two seconds without typing and on leaving, with exactly the Notes 05 states: 'Unsaved changes', 'Saving…', 'Saved', 'Draft kept in this browser' and 'Save failed'. The app names the file from the local date and time, such as 'warm-up 2026-12-16 0910.md', never overwrites, adds ' 2' on collision, and creates the 'Warm-ups' folder at the workspace root if absent. A warm-up is defined only by living in that folder; the file has no special frontmatter, so moving it out makes it an ordinary note.

'Timer: Off' opens 'Off', '5 minutes', '10 minutes' and '15 minutes'. The timer is off by default and each warm-up starts with it off. While running it shows 'About 8 minutes left', updated once a minute, with 'Pause' or 'Resume' and 'Turn off timer'. It uses timestamps, not ticks, so a backgrounded tab stays correct, and it is not stored: closing the workspace ends it. When time is up it shows 'The timer has finished. You can keep writing.' once, without sound, colour change or locking.

'Promote to note' opens the Notes 05 name and destination dialog with a suggested filename taken from the first line of the text, trimmed and made safe; where [Notes Step 8](notes-08-handle-external-changes.md) rename exists, its affected-links choice comes first. Confirming moves the file out of 'Warm-ups'. 'Let it go' deletes the file and shows 'Warm-up deleted.' with 'Undo', which recreates the file with the same text through the save path. 'Earlier warm-ups' lists up to the 10 most recent files by name and date, with no total shown.

## Acceptance criteria

1. A visible 'Warm up' choice on the start screen opens an untitled, editable empty buffer in one action within the P2 budget (300 ms), with no model or network work, and typing stays within P1.
2. No file is created until the buffer contains a non-space character. Leaving an empty warm-up writes nothing and shows no message.
3. Notes Step 5 criterion 2 is extended, not replaced: a warm-up is the only document type whose first save is app-named, and every other Notes Step 5 assertion holds. The first save creates 'Warm-ups' at the workspace root if needed and writes an ordinary Markdown file named from the local date and time; collisions add ' 2' and never overwrite, and the app adds no frontmatter.
4. Saving follows the Notes 05 lifecycle, with 'Saved' shown only after a successful commit. Failure, quota exhaustion, a read-only folder and a deleted 'Warm-ups' folder keep the buffer, show 'Save failed' or 'Draft kept in this browser', and offer 'Try again' and 'Copy Markdown'.
5. The timer is off by default and each warm-up starts with it off. Choosing '5 minutes', '10 minutes' or '15 minutes' starts it, and 'Pause', 'Resume' and 'Turn off timer' each work by keyboard and take effect at once.
6. The visible remaining time changes at most once a minute. The live region announces only start, pause, resume, turning off, and 'The timer has finished. You can keep writing.' once, never each tick.
7. When the timer finishes the editor stays editable with no sound, flashing, colour change, modal or focus movement, and honours prefers-reduced-motion. A suspended tab or sleeping machine leaves the timer correct on return.
8. No word count, goal, streak or tally of warm-ups appears in the warm-up view or the start screen.
9. Words in 'Warm-ups' are never added to any book total or book map; they count only if the file is added to a book as a chapter.
10. 'Promote to note' suggests a filename from the first line, validates name and destination in the Notes Step 5 name and destination dialog, never overwrites, and moves the file out of 'Warm-ups'. Where Notes Step 8 rename exists and other documents link to it, its affected-links choice comes first, and cancelling changes nothing.
11. 'Let it go' deletes only a file inside 'Warm-ups', shows 'Warm-up deleted.' with 'Undo', and 'Undo' restores the same text. If the file changed outside Glassbox since its last save, nothing is deleted and 'File changed outside Glassbox' is shown. A failed delete says 'Could not delete this warm-up. It is still saved.'
12. 'Earlier warm-ups' lists at most 10 files with their dates, opens each as an ordinary document under the dirty-buffer rule, and shows 'No earlier warm-ups' when empty. External edits and removals show on the next open.
13. The view is operable by keyboard with visible focus, a labelled timer control, an IME-safe editor, both themes, and a layout usable at 320 px. Focus view ([Notes Step 9](notes-09-focus-and-resume.md)) keeps the bar, save state and exit visible.
14. The command 'Start a warm-up' registers with the Editor Step 8 registry when present and opens the same buffer; without the registry the visible choice still works.

## Proposed technical seams

A warm-up is a thin mode over the one editor and save controller, not a second editor or buffer. The timer is a small pure state machine over a monotonic clock, testable with an injected clock. Folder creation, naming and deletion use existing workspace storage operations and revision checks, and the list is read from the folder. No setting is stored, so the only addition to the Notes 10 portable-state inventory is the 'Warm-ups' folder of ordinary files, which travels with the workspace.

## Validation and success

Use a synthetic workspace with an existing 'Warm-ups' folder, a name collision, a read-only folder, an external edit before 'Let it go', a promoted file with an incoming link, an IME session, and an injected-clock timer test including a 30-minute suspension. Proposed gate: no keystroke is lost across timer events, every save state matches Notes 05, and no warm-up text enters any book total.

## Delivery boundary

Deliver the warm-up as a way to begin, not a record of effort. Seeds ([Creative Step 4](creative-04-seeds-from-your-archive.md)) skip the 'Warm-ups' folder; warm-ups stay ordinary notes for search and Ask.

---

Previous: [Creative practice milestone 04 — Begin from a passage you once wrote](creative-04-seeds-from-your-archive.md) · Next: [Creative practice milestone 06 — Set a small goal for this sitting](creative-06-sitting-goals.md) · [All milestones](README.md#creative-practice)
