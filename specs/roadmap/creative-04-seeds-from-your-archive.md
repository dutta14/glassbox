# [Creative · Walk 04/10] Begin from a passage you once wrote

**Creative practice lane · Walk · Milestone 04 of 10 · Proposed**

![Seed panel beside the open Ferry scene document, showing one passage from Harbour walk with its source line, a Why this seed reason, four actions, the quote preview, a repeat window and the empty, sparse and building states.](images/creative-04.png)

*Static UI proposal, synthetic content. Check that every seed carries a source and a reason, and that nothing is inserted until Quote this seed is chosen.*

Prerequisites: [Creative Step 3](creative-03-start-screen.md), [AI Step 1](ai-01-trustworthy-retrieval.md), [AI Step 2](ai-02-retrieval-evaluation.md), [Notes Step 4](notes-04-open-ordinary-markdown.md)

## Roadmap position

Proposed, Walk, Creative step 4 of 10. Requires [Creative Step 3](creative-03-start-screen.md), which hides 'Get a seed' until now; [AI Step 1](ai-01-trustworthy-retrieval.md) and [AI Step 2](ai-02-retrieval-evaluation.md) for explainable retrieval over committed revisions; and [Notes Step 4](notes-04-open-ordinary-markdown.md). Nothing here is implemented.

## Goal

Let a writer facing a blank page ask for one passage from their own committed archive, with its source, date and reason, and begin from it only by choice.

## User stories and synthetic example

As a writer, I want something of my own to begin from, and to know why it appeared. Synthetic example: 'Field notebook' holds 'Harbour walk' (March 2021), 'Rain, again' (tagged verse), 'Interview transcript' (declared other author), 'Draft with assistant' (tagged ai-generated), 'Private' (excluded from AI), a scratch file in 'Warm-ups', and a book 'Winter essays' whose breadcrumb reads 'Return to the ferry scene'.

## Value proposition and investment case

The writer's own earlier sentences are the best available prompt and carry no risk of invented content. The investment is a small selection layer over existing lexical retrieval.

## Scope

In: one seed at a time on request, selection, the reason line, four actions, an optional seed word, a repeat window, a hidden-notes list, and a history file. Out: any model ([AI Step 5](ai-05-optional-semantic-retrieval.md) owns optional semantic retrieval), generated prompts, paraphrase, other workspaces, unasked seeds. [Creative Step 8](creative-08-stall-check-in.md) reuses this selection for one book.

## Content and interaction contract

'Get a seed' appears on the start screen and, as a command, in the [Editor Step 8](editor-08-command-palette-and-shortcuts.md) registry when present; a visible control opens the same panel otherwise. The panel named 'Seed' opens beside the open document if there is one. The card shows the passage unchanged, a source line such as 'From “Harbour walk”, March 2021' (the date is the authored date, otherwise labelled 'File date'), and a reason such as 'Why this seed: shares the word “ferry” with your breadcrumb.' or 'Why this seed: written 3 years ago.' Actions: 'Quote this seed', 'Another seed', 'Open source note', 'Never show this note as a seed'.

A passage is one paragraph of 15 to 150 words by the Creative Step 1 word count, or, in a verse document, one stanza with its line breaks. Headings, blockquotes, lists, code and comments are not passages, and only committed revisions are read. Signals in order: the optional 'Seed word' field, named in the reason; terms from the latest breadcrumb, used only as a local query term; the non-reserved tags of the most recent document (reason: 'shares the tag “rain” with your last document'); then age, meaning notes at least 30 days old. Candidates are ranked by the existing TF-IDF score, ties broken by document identity, and one of the top ten is picked by a hash of workspace identity, local date and refresh count. Term and tag signals require a shared term; with none of the first three signals, every eligible passage from notes at least 30 days old is a candidate, ordered by that hash.

Never seeded: documents excluded from AI, tagged ai-generated, declared as another person's writing, or carrying an unknown future annotation version; the 'Warm-ups' folder; snapshots; book records. Authorship annotations arrive through Notes Step 4 criterion 10; notes with no declared author stay eligible and show 'Author not recorded'. 'Quote this seed' inserts a blockquote at the caret, one line per source line with a Markdown hard break, ending with a link to the source; with no document open it opens a new unsaved buffer ([Notes Step 5](notes-05-write-in-one-editor.md)). 'Never show this note as a seed' affects seeds only. States: 'No seeds yet. Seeds come from notes older than 30 days in this workspace.' and, under 10 passages, 'Your archive is small, so seeds may repeat.'

A file named seeds.json in the workspace's `.glassbox/` folder is a history log of the repeat window (7, 30, 90 or 365 days, or 'Allow repeats'; default 30), hidden notes by document identity, and seeds shown with note identity, text fingerprint, date and refresh count. It joins the Notes 10 inventory as 'Seed history file', under 'Optional private history'. If unreadable it is left unchanged, 'Defaults are in use.' is shown, and it is replaced only by a writer's action.

## Acceptance criteria

1. Selection completes within C3 (500 ms p95 over 5,000 notes, index ready). While the index is building the panel shows 'Seeds are unavailable while the index is building' and typing stays within P1.
2. Seeds come only from committed revisions. Unsaved buffers, snapshots, book records and the 'Warm-ups' folder are never sources.
3. Documents excluded from AI, tagged ai-generated, declared as another person's writing, or with an unknown future annotation version are never seeded; notes with no declared author show 'Author not recorded'.
4. A passage is one paragraph of 15 to 150 words by the Creative Step 1 word count, or one stanza of a verse document with every line break kept, and is displayed byte-identical to its source.
5. Every card shows the source title, the date with its basis and a 'Why this seed' line naming the matched term, tag or age; a card without a reason is never shown.
6. Inputs are the workspace, local date, context, refresh count, repeat history and committed revisions; equal inputs give the same seed. 'Another seed' moves to a different passage, and reopening the panel today shows today's first seed.
7. A shown passage is not shown again within the configured window (default 30 days), except that today's first seed and any 'Another seed' result shown today stay reachable today; the window applies from the next local day. 'Allow repeats' removes the limit, and 'Clear seed history' asks first.
8. 'Never show this note as a seed' announces 'This note will not be shown as a seed' and offers 'Undo'; the hidden list can be reviewed and restored, and Ask, search and AI eligibility are unchanged.
9. 'Quote this seed' inserts one blockquote and a relative Markdown source link as a single undo step; the Editor Step 4 'Link style' applies where it exists, and with no document open nothing is written until the owner saves.
10. If the source passage changed since the card was chosen, or its note was deleted or renamed, 'Quote this seed' inserts nothing and says 'This passage has changed. Get another seed.' 'Open source note' follows the Notes Step 5 save, keep draft or cancel rule.
11. An empty archive, a sparse archive, a missing seeds.json and an unreadable seeds.json each produce the stated state with defaults in use; an unreadable file is left unchanged, shows 'Defaults are in use.' and is replaced only by a writer's action.
12. When Creative Step 3 is delivered, 'Get a seed' appears as the last of its four choices and is absent before this milestone; the command registers with the Editor Step 8 registry when present, and the visible control works without it.
13. The panel is keyboard-operable with visible focus, keeps focus on 'Another seed' after use, announces 'Seed from “Harbour walk”' politely, never intercepts IME composition in the 'Seed word' field, and respects reduced motion, both themes and 320 px width.
14. Selection uses no network, model or telemetry and writes nothing outside seeds.json; nothing is inserted or opened unless the writer chooses an action.

## Proposed technical seams

A pure selection function takes committed passages, a context, a date, a refresh count and the history, and returns a passage with a typed reason, reusing the tokenizer, TF-IDF scoring and eligibility filter of [AI Step 1](ai-01-trustworthy-retrieval.md). A passage is identified by document identity, revision fingerprint and exact span, so a stale passage is rejected, not relocated.

## Validation and success

Use 5,000 synthetic notes plus the 'Field notebook' fixtures and an injected clock. Add a negative gate to the [AI Step 2](ai-02-retrieval-evaluation.md) harness: no excluded passage is ever selected. Proposed gate: C3 holds and equal inputs give equal seeds.

## Delivery boundary

Deliver on-request seeds from one workspace.

---

Previous: [Creative practice milestone 03 — Start from a page that is already open](creative-03-start-screen.md) · Next: [Creative practice milestone 05 — Warm up without committing to a piece](creative-05-warm-up-mode.md) · [All milestones](README.md#creative-practice)
