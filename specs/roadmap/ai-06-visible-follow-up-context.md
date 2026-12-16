# [AI · Walk 06/10] Ask follow-ups with visible context

**AI lane · Walk · Milestone 06 of 10 · Proposed**

![Proposed delegation conversation preserves the previous result's executed 2021 scope while a follow-up proposes editable 2020 work-note filters, awaiting confirmation before another search.](images/ai-06.png)

*Static UI proposal, synthetic content. A follow-up proposes visible scope without relabeling earlier results or searching before confirmation.*

## Roadmap position

Proposed milestone, Walk, AI step 6 of 10. Prerequisites: [AI Step 1: Make Ask's retrieval more trustworthy](ai-01-trustworthy-retrieval.md) for honest routing, [AI Step 4: Explore a topic across time](ai-04-evidence-across-time.md) for structured temporal filters, and [AI Step 5: Evaluate optional on-device semantic retrieval](ai-05-optional-semantic-retrieval.md) for the provider/capability contract and evaluation decision. Reading order: previous [AI Step 5: Evaluate optional on-device semantic retrieval](ai-05-optional-semantic-retrieval.md), next [AI Step 7: Keep Ask responsive as archives grow](ai-07-responsive-archive-search.md). Semantic enablement is not required for an individual user.

## Goal

Let readers refine an archive question conversationally while always seeing what topic, dates, and filters the app is carrying forward.

## User stories and example

- As a reader, I want to ask a short follow-up so that I can explore without rewriting every constraint.
- As an owner, I want to correct or clear conversational scope so that earlier context does not invisibly bias a new question.

Explicitly synthetic exchange: 'What did I write about delegation in 2021?' followed by 'Before that, only work notes.' The app proposes delegation, the preceding calendar year, and work-tagged notes as the next scope. It displays the actual dates and waits for confirmation before searching; it does not search for the phrase 'before that' or treat the chat as archive evidence.

## Value proposition and investment case

Follow-ups turn search into a navigable investigation rather than a sequence of isolated queries. The hypothesis is that editable context reduces repetitive input while retaining user control. The risk is hidden scope: a conversational interface can look helpful while quietly excluding the correct evidence. Visible structure and bounded resolution are more valuable here than simulated conversational fluency.

## Scope

In: structured session context, deterministic supported refinements, explicit topic changes, one-question clarification, scope reset, saved-context inspection, and provider-independent behavior. Out: unrestricted conversational generation, automatically inferred preferences, cross-session personal memory, authoring notes, and treating model or user chat messages as source material.

## Content and interaction contract

Show 'Searching your archive' with editable scope chips for topic, dates, tags/collections, and retrieval mode. Offer 'Start a new search' and 'Clear carried context'. A full new topic replaces the old topic unless the user explicitly combines them. For ambiguous references use 'What should "that" refer to?' with labeled candidate periods or topics and 'Enter a new scope'. For 'before that', propose the immediately preceding equal-length calendar interval when exactly one bounded period is active; show actual dates and require confirmation. Do not silently search the open note; a note-only scope must be explicitly selected and labeled. Keep the input draft when clarification opens or is cancelled.

## Acceptance criteria

1. Each executed turn stores its resolved topic, filters, date semantics, retrieval mode, and source revisions independently of the visible conversational wording. Attach a read-only scope snapshot to each historical result so editing the current chips does not relabel an earlier answer. Clearing a carried chip edits the next query, not past results; the existing results remain labeled with their executed scope until 'Apply filters' or a new submission reruns them. Show 'Scope changed; apply to search' while edits are pending.
2. Supported follow-ups include a tag/collection restriction, a date change, and an explicit topic replacement; the resulting scope is visible before interpreting the results.
3. 'Before that' with one bounded interval shows and confirms the preceding interval; month/year intervals use calendar arithmetic, and custom-day intervals use the same local calendar-day count.
4. References with multiple plausible antecedents ask one focused clarifying question and do not execute a guessed search. Further unresolved ambiguity falls back to explicit scope controls.
5. 'Start a new search' clears carried topic and filters, preserves saved historical turns, and restores the user's enabled retrieval mode without enabling a model.
6. Clearing a single scope chip removes only that constraint; empty scope never accidentally becomes a search restricted to the currently open note. Clearing the last date bound restores AI step 1's no-date-filter state, including otherwise eligible unknown-date records, for the next explicit search; historical executed scopes remain unchanged. A remaining one-sided bound still excludes records lacking the selected date. Unsupported or ambiguous date words ask for clarification, never silently clear a carried constraint.
7. Clarification text, user questions, and any prior generated output are excluded from the archive corpus and cannot be cited as authored evidence.
8. Reopening a saved conversation restores inspectable historical scopes; rerunning a turn uses current source revisions and clearly flags changed or missing evidence.
9. A lexical-only device supports the same structured refinement and clarification flow without downloading or invoking a language model.
10. New submissions supersede obsolete pending results; keyboard users can answer clarification, edit scope, or cancel and return to the input with predictable focus and announcements. Render clarification inline rather than as an unsolicited modal. Move focus to its labeled question only when clarification replaces the submitted pending search; cancellation returns focus to the preserved input. Selecting an option confirms a visible scope and explicitly runs that search; cancelling leaves earlier results unchanged and starts no guessed query.
11. Give each submission a monotonic request ID plus executed-scope and corpus-revision snapshot. On cancel, clarification, superseding submission, consent revocation, source edit, or exclusion, ignore obsolete completions and recheck evidence against the current corpus before display or save. Clearing context cancels pending context-dependent work but never rewrites historical scope snapshots.

## Proposed technical seams

Add a pure context reducer with explicit supported intent types, an ambiguity result, and a bounded previous-turn reference. Feed its resolved query into existing structured filtering and provider interfaces. Version saved-conversation context; legacy conversations remain readable and require explicit scope confirmation before a context-dependent rerun. Keep conversational state separate from notes, source evidence, and model consent. UI disclosure must be generated from the executed query object, not separately reconstructed copy.

## Engineering delivery contract

Resolve references only within the documented bounded session context, not a latent cross-session memory or a model-written answer. A candidate scope is separate from an executed scope; pending chip edits never relabel existing results. If the preceding interval or referenced collection is missing, display the explicit scope controls and wait. AI Step 5 may end in a dense no-go: the same refinement flow must still work with the accepted keyword provider.

## Validation and success measures

Use synthetic multi-turn fixtures with topic switches, two candidate periods, empty history, date rollover, removed collections, deleted sources, and reopened legacy conversations. Proposed release targets: no hidden filter differences between displayed and executed scope, and every ambiguous reference fixture asks rather than guesses. Add an evaluation slice for context-resolution errors separate from retrieval-ranking errors. Exercise keyboard-only flow, screen reader clarification announcements, and narrow layouts. No transcripts are collected remotely.

Delay two query completions so the older one returns last; edit a cited note while clarification is open; revoke capability consent mid-query; reopen a legacy turn without structured scope. Cover no-date queries retaining unknown-date records, From-only and To-only carried filters, bounded ranges, and clearing the last date bound before Apply filters; historical scope snapshots remain unchanged. An ambiguous date follow-up still asks for clarification. None may generate a guessed search, stale evidence, or relabeled historical result.

## Delivery boundary

Deliver controlled conversational retrieval, not a general chatbot. A follow-up is ready only when an owner can inspect, correct, and reset its effective meaning without losing the source trail.

---

Previous: [AI milestone 05 — Optional semantic retrieval](ai-05-optional-semantic-retrieval.md) · Next: [AI milestone 07 — Responsive archive search](ai-07-responsive-archive-search.md) · [All milestones](README.md#ai)
