# Creative practice lane: shared contract (architect output)

Fourth swimlane for the Glassbox roadmap. Lane key `creative`, display name "Creative practice". Ten milestones. All PROPOSED, none implemented. Files live flat in `specs/roadmap/` as `creative-NN-<slug>.md`.

## Why this lane exists (decided by Anindya)

Glassbox is meant to be a creative space for one writer who makes a mix of essays and long-form writing, verse, fiction and journaling. Two stated problems: **starting** (a blank page and no momentum) and **finishing** (writes two chapters, then loses momentum on the book). The lane treats both as one problem: sustaining momentum across a long project. It sits alongside Notes, AI and Editor lanes and reuses them; it is a practice layer, not a feature pile.

Design stance (every spec must respect it): no streaks, no guilt counters, no notifications, no gamification, no telemetry, no generated text. Encouragement is shown only in the app, in plain words, on the writer's own initiative or at app open. Everything the lane stores about a writer's work is user-authored or plainly derived, visible, portable and deletable.

## Current codebase facts (read-only grounding; do not contradict)

- React 19 + TypeScript + Vite. Notes are one Markdown file each with optional YAML frontmatter in a user-chosen folder (File System Access API, Chrome/Edge only). No sync, no mobile.
- Books already exist: "Books are ordered sequences of existing notes" (src/hooks/useBooks.ts, BooksPage, BookStage, BookContentsPanel, BookIndex). A book holds note ids (chapters); notes hold nothing about the book. Chapters can have optional numbering. Deleting a book never touches a chapter. A dangling chapter id (note deleted outside the app) is a missing chapter, not a crash. Notes 07 calls these ordered "collections"; in this lane use "book" for the app object, "chapter" for a member note, and say "book (collection)" once in Creative 01.
- Verse is a reserved tag (Notes 06). Notes 09 owns focus and resume of reading/writing sessions; this lane must not duplicate it, and must say which parts it extends.
- Retrieval (AI lane) is lexical TF-IDF with an explainable gate, consumes COMMITTED revisions only and honours AI exclusions and authorship annotations; no LLM by default. AI 10 owns saved questions with a local cadence checked on app open and no background jobs or notifications; this lane's stall check-in reuses that model and must not build a second scheduler.
- Editor lane: Editor 09 owns templates (folder of plain Markdown, variables {{title}}, {{date}}, {{time}}) and daily notes; Editor 08 owns the command palette; Editor 06 Live Preview; Notes 05 owns the save lifecycle ('Unsaved changes' / 'Saving…' / 'Saved' / 'Draft kept in this browser' / 'Save failed'), conflict detection and scoped draft recovery. Never contradict them; cite them.
- Notes 10 owns a portable-state inventory and recovery drills: any new persisted state in this lane must be added to that inventory by name, live in the workspace folder as ordinary files (JSON or Markdown, human-readable, documented), and rebuild or degrade safely if missing or corrupt. Browser-only hidden state is not allowed for anything a writer authored.

## Terms (use exactly)

- "workspace" = a chosen folder (a glassbox in UI). "document" = one .md file. "book" = an ordered sequence of documents. "chapter" = a document in a book. "buffer" = unsaved text. "committed revision" = on disk.
- "breadcrumb" = one short user-authored line saying what to do next, stored with the book (or a single document outside a book). Plain text, 280 characters max, never generated.
- "chapter status" = one of 'Idea', 'Drafting', 'Drafted', 'Revising', 'Done'. Default 'Idea' for a placeholder, 'Drafting' for a chapter with text. The writer sets it; the app never changes it silently, though it may suggest ('Mark as Drafted?') after a sitting.
- "sitting" = a contiguous writing session in one document, from first edit to a pause of 30 minutes or leaving the document.
- "placeholder chapter" = a chapter with a title and no body, status 'Idea', allowed in any order.
- "seed" = one passage from the writer's own committed archive shown as a starting point, always with its source note, its date and a plain 'Why this seed' reason (a matched term, an age, a shared tag). Never generated, never edited, never inserted unless the writer chooses 'Quote this seed', which inserts a blockquote with a link to the source note.
- "snapshot" = a named, immutable copy of a document's full text at a moment, kept in the workspace folder, never used by retrieval.
- "start screen" = the one surface offered when opening a workspace with no document focused, and from the command palette 'Start writing'.
- Word count = words in the body excluding frontmatter, fenced code and HTML comments, using Unicode word segmentation; the same function everywhere in the lane. Creative 01 owns the module, its definition (Han, Hiragana and Katakana characters one word each; link destinations and reference definitions excluded; bare URLs one word; wikilink alias handling) and its test vectors (including '' is 0); later milestones cite it as the Creative Step 1 word count.
- Persisted lane files live in `.glassbox/` and are named in the Notes 10 inventory (or the Creative 10 list where Notes 10 is not delivered): 'Creative settings file' (Creative 03 creates it; start-screen setting and Creative 08 check-in settings keyed by book identity), 'Seed history file' (Creative 04 seeds.json, a history log kept separate), 'Snapshots folder' (Creative 07, `.glassbox/snapshots/` with README.txt, category 'Optional private history', 'Include snapshots' off by default in app-assisted export; a plain folder copy still carries them). Discovery, Notes 07 search, AI retrieval and Editor 03 skip `.glassbox/`.
- One corrupt-file rule (Creative 03, 04, 08): leave the file unchanged, show 'Defaults are in use.', replace only on the writer's action. The book record's status section is parsed independently, so a lost status section degrades to defaults while chapter order loads.
- Optional dependencies follow Editor 09 criterion 13: commands register with the Editor Step 8 registry when present and stay reachable through visible controls otherwise; the visible control and the registration are separate criteria.
- Creative 05 extends Notes 05 criterion 2 (a warm-up is the only document type whose first save is app-named). Creative 08 never treats a book with a complete state as quiet; Creative 09 writes that state and never offers a check-in to a complete book. Creative 10 draws on the Notes 10 inventory without requiring its delivery.

## Proposed budgets (Creative 10 validates; others cite by number). Reference machine and corpus as in the Editor lane contract (5,000 notes, one 20,000-word document, indexes ready).

- C1 start screen interactive <= 1 s after the workspace is ready, with no model or network work.
- C2 book map renders <= 150 ms for a 100-chapter book.
- C3 seed selection <= 500 ms p95 over 5,000 notes with the retrieval index ready; falls back to a visible 'Seeds are unavailable while the index is building' state, never blocks typing.
- C4 snapshot create <= 200 ms and snapshot comparison <= 1 s for a 20,000-word document.
- C5 export of a 100-chapter book <= 5 s without freezing typing.
  Keystroke latency budgets P1-P7 from the Editor lane still apply; this lane must not regress them.

## Accessibility and input bar (every milestone)

WCAG 2.1 AA, keyboard-only operable, visible focus, screen-reader names and live-region announcements for status changes, timers and goal progress (never auto-announcing every second), IME composition never hijacked, prefers-reduced-motion respected, light and dark themes, usable at 320 px width. Timers and goals must be pausable and dismissible, with no flashing or countdown pressure by default. Copy is calm and plain; no exclamation marks, streak language, or comparison to other people.

## Milestones (fixed file names and titles)

Phase Crawl 01-03, Walk 04-07, Run 08-10.

| #   | File                                   | Title                                  | Prerequisites                       |
| --- | -------------------------------------- | -------------------------------------- | ----------------------------------- |
| 01  | creative-01-book-map.md                | See how far each book has come         | Notes 07, Notes 05                  |
| 02  | creative-02-breadcrumb-and-resume.md   | Leave a breadcrumb and resume from it  | Creative 01, Notes 09               |
| 03  | creative-03-start-screen.md            | Start from a page that is already open | Creative 02, Editor 09              |
| 04  | creative-04-seeds-from-your-archive.md | Begin from a passage you once wrote    | Creative 03, AI 01, AI 02, Notes 04 |
| 05  | creative-05-warm-up-mode.md            | Warm up without committing to a piece  | Creative 03, Notes 05               |
| 06  | creative-06-sitting-goals.md           | Set a small goal for this sitting      | Creative 01, Creative 02            |
| 07  | creative-07-draft-snapshots.md         | Keep and compare drafts                | Notes 05, Notes 08, Creative 01     |
| 08  | creative-08-stall-check-in.md          | Return after a quiet stretch           | Creative 02, Creative 04, AI 10     |
| 09  | creative-09-finish-and-export.md       | Finish a book and take it with you     | Creative 01, Creative 07            |
| 10  | creative-10-practice-gate.md           | Certify that the practice works        | Creative 01-09                      |

Milestone summaries:
01 Book map over the existing Books: chapter statuses, per-book progress ('6 of 14 chapters Drafted or Done', word totals using the shared word count, which this milestone defines and tests), placeholder chapters in any order, reorder without losing status, dangling-chapter handling, status stored in the book record in the workspace folder, never in note frontmatter, never visible to retrieval. Foundation for the rest. Budget C2.
02 Breadcrumb: write one next-step line when leaving a chapter or via 'Leave a breadcrumb'; opening a book or chapter shows breadcrumb plus the last paragraph written (read-only, from the committed or draft buffer), with 'Continue' placing the caret at the end. Extends Notes 09 resume (position and focus) with intent. Stale-breadcrumb handling, empty state, conflicts with external edits.
03 Start screen: one calm surface with up to four ordered choices: 'Continue' (breadcrumb of the most recent book or document), 'Start from a kit' (starter kits for essay, poem, story, journal as plain Markdown templates using Editor 09 variables, with a short structural skeleton and no prose to overwrite), 'Open today's note' (Editor 09), 'Warm up' (Creative 05, hidden until delivered), 'Get a seed' (Creative 04, hidden until delivered). Never shown over an open document; reachable by palette; budget C1; can be turned off.
04 Seeds: pick a passage from committed revisions using lexical retrieval over the writer's own archive with an explainable reason; respects AI exclusions, verse tag (preserve line breaks), authorship annotations (never seed AI-generated text), workspace scope; 'Another seed', 'Quote this seed', 'Open source note', and 'Never show this note as a seed'; deterministic per day plus explicit refresh; no repeat within a configurable window; empty and sparse-archive states; budget C3; no model.
05 Warm-up: a short untitled sitting, optional gentle timer (5, 10, 15 minutes, off by default), saves automatically as an ordinary note in a 'Warm-ups' location, 'Promote to note' (names it, moves it) or 'Let it go' (delete with undo), never counted toward any book total unless promoted into a chapter, no word-count pressure. Timer and a11y rules apply.
06 Sitting goals: set one optional goal for this sitting (words, minutes, or 'finish this chapter's draft'), progress shown quietly in the status line, a plain finish-line message when met ('That is the goal for this sitting. Stop here or keep going.'), 'Mark as Drafted?' suggestion, no streaks, no history beyond the book map, goal never blocks or locks the editor. Adopts the Creative Step 1 word count and keeps only goal behaviour.
07 Snapshots: 'Save snapshot' with a name, automatic snapshot before restore and before a status change to 'Done', list per document, comparison (word-level diff) between a snapshot and the current text or two snapshots, restore as a new revision through the normal save path (Notes 05 guarantees preserved), storage in the workspace folder as ordinary files, size limits and pruning only by explicit user action, interaction with external edits (Notes 08). Budget C4.
08 Stall check-in: on app open, if a book has been untouched for a configurable quiet interval (default 7 days, per-book, off switch), show a dismissible card with the breadcrumb, the last paragraph, and one passage from that book ('From chapter 2'), and a 'Continue' action; at most once per book per interval; snooze and 'Do not remind me about this book'; reuses AI 10 cadence semantics (local, on open, no notifications, no background execution); no shame language.
09 Finish and export: 'Mark book as complete' (confirms, offers a snapshot of every chapter), completed books shown in their own state without hiding them; export a book to a single Markdown file in chapter order with numbering, and to a print-ready view for the browser's 'Save as PDF'; exports never modify sources; missing and placeholder chapters flagged before export; budget C5; no publishing, hosting, EPUB or DOCX in this milestone.
10 Release gate: re-run accessibility audit, IME matrix, Chrome/Edge verification, regression of Notes 05 guarantees and Editor budgets; verify C1-C5; verify the portable-state inventory entries and recovery drills for every new file kind; a personal-use evidence protocol (the owner records, in a plain Markdown log in the workspace, sittings, starts from the start screen and chapters moved to Drafted over a four-week trial, with no telemetry); honest-claims rule: it may be claimed that the app offers these tools, never that it makes anyone finish.

## Spec format (mirror existing specs exactly)

Read `specs/roadmap/editor-04-wikilinks.md` and `specs/roadmap/notes-09-focus-and-resume.md` for tone and structure first.
H1: `# [Creative · Crawl 01/10] <Title>` (Crawl, Walk or Run; two-digit NN/10; literal square brackets; middle dot).
Then a bold line: `**Creative practice lane · Crawl · Milestone 01 of 10 · Proposed**`
Then `Prerequisites: [Creative Step 1](creative-01-book-map.md), [Notes Step 5](notes-05-write-in-one-editor.md)` (link text `Creative Step N` / `Editor Step N` / `Notes Step N` / `AI Step N`; relative `.md` links with the real file names; `none` if none).
Sections in order, exact headings: `## Roadmap position`, `## Goal`, `## User stories and synthetic example`, `## Value proposition and investment case`, `## Scope`, `## Content and interaction contract`, `## Acceptance criteria` (one numbered list, no blank lines inside it, 12-14 items, each specific and testable, cite budgets C1-C5 or P1-P7 by number, include a11y, IME, keyboard, dark theme, 320 px, empty, failure and external-edit states; prefix any criterion that depends on an undelivered prerequisite with 'When Creative Step N is delivered,' on just the dependent sentence), `## Proposed technical seams`, `## Validation and success`, `## Delivery boundary`. No images. Use exact UI strings in single quotes. Dense prose paragraphs; bullet lists only for acceptance criteria. Every spec states what is NOT included and which milestone owns it. Plain Markdown only: no tables, no code fences, no HTML, no nested lists, no italics.
Footer: `---` then `Previous: [Creative practice milestone NN — Title](creative-NN-slug.md) · Next: [Creative practice milestone NN — Title](creative-NN-slug.md) · [All milestones](README.md#creative-practice)` (omit Previous for 01, omit Next for 10; em dash).
Length 900-1400 words. Plain, precise, honest. No marketing language, no exclamation marks, no claim that anything exists. Do not mention Obsidian. Do not invent file paths in src/ beyond those listed above; describe seams by responsibility.
Never edit files other than your assigned specs. Do not commit.
