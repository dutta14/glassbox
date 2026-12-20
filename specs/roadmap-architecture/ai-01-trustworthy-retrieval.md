# AI 01: make Ask's retrieval more trustworthy (issue #39). Architecture contract

This contract governs `specs/roadmap/ai-01-trustworthy-retrieval.md` (12 acceptance criteria; mockup `specs/roadmap/images/ai-01.png`). It is the first retrieval change measured by AI 02 (`bench/retrieval/`, baseline `tfidf-d70c4eb-20261220-dev`).

The milestone ships a corrected, inspectable retrieval contract. It does not promise understanding. **Keep the TF-IDF thresholds (`GATE` 0.15 / 0.5), the top-5 pool and the tokenizer unchanged.** Changing any of them requires separate evaluation evidence, and that is out of scope here.

## Today (verify before building)

- `src/engine/router.ts` `route(query, notes, index, now)` → `Answer` (`src/types.ts`).
  - `classify()` checks intents in this order: greeting, help, count, tag, recent, search.
  - Failures this milestone must fix:
    1. **(criterion 2)** `HELP` matches the word "help" anywhere in the question.
    2. **(criterion 3)** `recent` is chosen only for queries of four tokens or fewer, and it **drops the topic**, so "Postgres recently" lists every recent note.
    3. **(criterion 4)** `parseRecentWindow` uses `86_400_000` ms arithmetic with an open upper bound, so "yesterday" includes today and the future, and daylight-saving days shift.
    4. **(criterion 5)** `search` refuses when the **top** candidate fails `passesGate`, even if the second passes.
    5. **(criterion 1)** Any eligible lexical match is shown as the answer, so the Amazon package passage "answers" "Why did I leave Amazon?".
- **UI:**
  - `App.tsx` `handleSubmit` calls `route()`.
  - `ChatMessage.tsx` renders `answer.sources[0]` through `QuotedSource`, or otherwise falls back to `message.text`.
  - `ReasoningDisclosure.tsx` shows "High/Medium/Low confidence" and "N of M passages", and `CandidateRow.tsx` shows the score, a bar and "NN% match". Those are confidence-like numbers, which criterion 3 of the content contract rules out.
  - Copy lives in `src/engine/copy.ts`. Its `tooltipConfidence` says "1.00 is a perfect match".
- **Saved conversations** persist `Answer` objects (`useConversations`). Old records must still render, so every new field is **optional** on read.
- **AI 02 adapter** `bench/retrieval/adapter.ts` maps `Answer` to selection, refusal and ranking. It must be updated for the new result kinds; that is a bench change and is allowed.

## Engine design (`src/engine/`)

Keep each module pure, with no DOM and no storage.

1. **`clock.ts`.** `interface Clock { now: Date; timeZone: string }`, plus calendar helpers that use `Intl.DateTimeFormat` with `timeZone`:
   - `startOfLocalDay(instant, tz)` and `addLocalDays(dayStart, n, tz)`. These work in calendar dates, never in multiples of 86,400,000 ms, so 23-hour and 25-hour days are correct.
   - The app passes `{ now: new Date(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }`, captured once per request. Tests inject both values.
2. **`request.ts`.** `interpret(raw, clock, scope?) → StructuredRequest` (criterion 11):
   ```ts
   type CommandKind = "help" | "greeting" | "count" | "tag" | "none";
   type DateBasis = "created" | "updated"; // pick the one the rail groups by; record it
   interface DateConstraint {
     basis: DateBasis;
     timeZone: string;
     precision: "day";
     capturedNow: string; // ISO of the clock
     from: string | null;
     to: string | null; // ISO instants, half-open [from, to); null = open side
     label: string; // "yesterday", "recently", "Mar 1 – Mar 14", "From Mar 1"
     source: "phrase" | "filter";
   }
   interface StructuredRequest {
     raw: string; // preserved verbatim
     command: CommandKind;
     topic: string; // the question with the date phrase removed
     topicTerms: string[]; // tokenize(topic)
     contextTerms: string[]; // from "Search this meaning", visible and editable
     tag: string | null;
     date: DateConstraint | null; // null = no date filter, unknown-date notes stay eligible
     dateProblem: {
       phrase: string;
       reason: "unsupported" | "ambiguous";
     } | null;
   }
   ```
   - **Commands.** A command is recognised only when it is the whole input, not a word inside a question. The forms are: `/help`, `help`, `help?`, `what can you do`, `how do I use this`, the greeting patterns, and the count pattern. Prose containing "help", such as "What did I write about asking for help?", gets `command: "none"` and is searched. The pane's **Help** control dispatches `command: "help"` directly, without parsing any text.
   - **Supported date phrases.** Every bound is a local calendar day in `tz`, the interval is `[from, to)`, and the end is capped at the captured now:
     - `today`: [start of today, min(start of tomorrow, now)].
     - `yesterday`: [start of yesterday, start of today).
     - `recently` / `lately` / `recent`: the past 30 local calendar dates, including today: [start of today − 29 days, now). This is the spec's proposed default.
     - `this week`: the Monday-start local week containing today, up to now.
     - `last week`: the previous Monday-start week, both ends finite.
     - `this month` / `last month`: the same idea by calendar month.
   - **Clarifying date phrases.** These set `dateProblem` and never become `date: null`: `the other day`, `a while ago`, `earlier`, `some time ago`, `last time`, `before`, `back then`, and unrecognised `last <x>` or `in <month>` forms. The exception is a month name followed by a year, which may be supported if it is trivial; otherwise it clarifies too.
   - **Scope.** `scope` carries explicit filter bounds from the UI. Each bound is a local date, and the To date is inclusive in the UI but stored as the start of the next day. A From-only or To-only bound is a one-sided constraint. Clearing the last bound yields `date: null`. When both a phrase and a filter are present, the filter wins, and the label says so.
3. **`select.ts`.** `decide(results, request)` → `CandidateDecision[]` (criteria 5 and 12):
   ```ts
   interface CandidateDecision {
     chunk: ScoredChunk;
     rank: number;
     scorePass: boolean;
     coveragePass: boolean;
     eligible: boolean;
     rejections: ("score-below-threshold" | "coverage-below-threshold")[];
   }
   ```
   - Each candidate in the declared pool (top 5 after scope) is evaluated independently, using the unchanged `GATE`.
   - The first **eligible** candidate leads.
   - Every rejection is recorded.
   - The pool's recall limit ("only the top 5 candidates are checked") is stated in the trace limitations.
4. **`router.ts`.** `route(raw, notes, index, clock, scope?)` = `execute(interpret(raw, clock, scope), notes, index)`. Keep a compatible export, defaulting the clock to now and the system timezone, so existing callers compile. **Scope is applied before ranking** (criterion 12):
   - filter `answerable(notes)` by date (half-open interval, on the declared basis);
   - notes whose basis date is missing or invalid are excluded from any non-null date constraint, but kept when there is none;
   - then rank **only** within the filtered note ids. Either add a `noteIds` filter parameter to `search()` that skips other chunks **before** the top-k cut, or build a scoped index on demand. Never filter after the top-5 cut.

   `Answer` gains optional fields:

   ```ts
   type ResultKind =
     | "passages"
     | "clarify-meaning"
     | "clarify-date"
     | "no-match"
     | "list"
     | "command";
   interface Answer {
     text;
     sources;
     trace;
     kind?: ResultKind;
     request?: StructuredRequest;
     decisions?: CandidateDecision[];
     limitations?: string[];
     interval?: string; /* display */
   }
   ```

   Each kind is determined in the engine, never inferred from copy:
   - `command`: help, greeting or count. The existing copy is kept, apart from help's examples (see Content).
   - `clarify-date`: `dateProblem` is set. Nothing is searched. The phrase is named, and the reader is offered a supported phrase or the From/To filter.
   - `list`: tag-only, or date-only with no topic terms ("what did I write yesterday"). These are notes in scope, newest first, on the basis date.
   - `no-match`: no eligible candidate in the scoped pool. `sources` is `[]`. `decisions` still lists the rejected candidates, so the reader can inspect them, but they are **never** shown as the answer (criterion 7).
   - `clarify-meaning`, when **any** of the following holds (criteria 1 and 6). It shows up to 3 eligible candidates from distinct notes, and **none is selected as the answer** (`sources` stays `[]`). The candidates live in `decisions`.
     - (a) The question asks for an explanation (`^why\b`, `what made me`, `the reason`, `how come`) and it has eligible candidates. Term overlap cannot establish a reason, as the delivery contract says.
     - (b) At least 2 eligible candidates come from distinct notes, the runner-up's score is at least 0.8 times the leader's, and their matched-term sets are the same. Same words, different notes, no lexical way to choose. This is documented as a heuristic, not a meaning detector.
   - `passages`: otherwise. The eligible candidates, leader first, are "Matching passages". The leader's text is quoted verbatim. Up to 3 eligible passages from distinct notes are shown.

5. **Authorship (criterion 8).** No AI 03 metadata exists yet. `limitations` always includes "Authorship isn't recorded for these notes; notes tagged ai-generated are excluded." Self-attribution questions ("what did I write", "my …") add nothing else, and nothing is silently filtered. Leave a typed hook (`authorship?: "owner" | "other" | "unknown"` on the decision) that is unset today.

## UI design

Match the mockup's information order. Use existing components, styles and tokens; don't add new colours.

- **Heading line,** small caps style, as in the existing reason summary:
  - `passages`: "Matching passages".
  - `clarify-meaning`: "Matching passages · clarification needed", then `h3` "Which meaning did you intend?" and the line "These passages share your words. None is presented as an answer to your question."
  - `no-match`: "No matching passages found in this scope. Try different wording or change the filters."
- **Candidate card** (new `CandidateCard.tsx`, reused for passages and clarify): source title · date, then a short **unmodified** excerpt.
  - The excerpt is a contiguous slice of the chunk, cut at word boundaries, with an ellipsis outside the quotation marks.
  - Buttons: **Open source** opens only the note, using the existing `onJumpToNote`. **Search this meaning** sets `contextTerms` to the up to 3 highest-IDF content terms of that excerpt that are not already in the topic, then reruns with the same raw question. It is never automatically an answer.
  - No invented category labels such as "An employer". Use the source title only (criterion 6).
- **Why these appeared** (refactor `ReasoningDisclosure`). Three separate parts (criterion 8):
  - **Matched terms:** "Shared terms: left, amazon", including the stem arrow as today.
  - **Source provenance:** title, date and date basis.
  - **Known limitations:** the keyword disclaimer **"Match strength reflects shared terms, not factual correctness."**, "Keyword pool: top 5 candidates.", the authorship line, and the applied interval and date precision when a date is set.
  - Plus a per-candidate decision list: each pool candidate with its rank, a qualitative match label, "Shares N of M words" and its rejection reasons in words, such as "Too few of your words" or "Weak term match".
  - **Remove** "High/Medium/Low confidence", the numeric score from rows and labels, "% match", the confidence bar, and `tooltipConfidence`.
  - The qualitative labels are "Strong term match", "Partial term match" and "Weak term match", derived from the existing `TIERS`. They are not probabilities, and their wording says terms.
- **Scope bar** above the input (new `AskScope.tsx`, criteria 3, 6 and 11):
  - It shows the applied interval chip ("Recently: Feb 13 – Mar 14", "From Mar 1") and the context-terms chip ("Meaning: friday, box, thank"). Each chip has a remove button and an accessible name.
  - A "Dates" disclosure holds `From` and `To` `<input type="date">`.
  - Clearing the last bound removes the date filter. Scope is per pane session; it is not persisted beyond the stored `request` on each answer.
- **Search again** restores `request.raw` into the input, focused, with the caret at the end. **Help** is a text button that dispatches the help command. Both sit under the result, as in the mockup.
- **Footer** under the input: "Keyword search · no model enabled".
- **Accessibility (criterion 9).**
  - Result and status changes are announced through the pane's existing live region. If there isn't one, add a single polite live region; don't add one per message.
  - Focus is never lost: after Search this meaning or Search again, focus moves to the input; after removing a chip, it moves to the next chip or the input.
  - Visible focus works in both themes. No control relies on hover. The layout reflows at 320 px.
- **Legacy answers.** When `kind` is absent, render as today but with the new labels. A source means a passages-style view of that single source; no source means `message.text`.

## Content (`copy.ts`)

Add and replace these strings. Keep the voice of the existing comments, which explain each string's reason:

- `notFound` → "No matching passages found in this scope. Try different wording or change the filters."
- `matchingPassages` "Matching passages"
- `clarifyHeading` "Which meaning did you intend?"
- `clarifyBody` "These passages share your words. None is presented as an answer to your question."
- `keywordDisclaimer` "Match strength reflects shared terms, not factual correctness."
- `poolLimit` "Keyword pool: top 5 candidates."
- `searchAgain` "Search again"
- `searchThisMeaning` "Search this meaning"
- `openSource` "Open source"
- `helpAction` "Help"
- `engineFooter` "Keyword search · no model enabled"
- `clarifyDate(phrase)` "I can't tell which dates \"{phrase}\" means. Try today, yesterday, this week, last week, this month, recently, or set From and To."
- Update `help` so its examples stay accurate (e.g. "postgres recently").
- Update `archiveContract` so it no longer promises an "answer". For example: "Every passage shown is one you wrote, quoted exactly."

## Validation

- **Engine unit tests** (deterministic, with an injected clock and timezone):
  - all five named failures, asserting **both** the structured request and the result kind and text;
  - the Amazon employer and pickup fixture, which gives `clarify-meaning` with both candidates and no `sources`;
  - "why" with a single eligible candidate, which also gives `clarify-meaning`;
  - "What did I write about asking for help?", which gives a search, while `/help` and the Help action give `command`;
  - "Postgres recently", which keeps the topic, has a 30-day interval, excludes unrelated recent notes and excludes future-dated notes;
  - "yesterday" across the US spring-forward and fall-back days (America/Los_Angeles 2026-03-08 and 2026-11-01) and in UTC, which includes only the previous calendar day and excludes today and future dates;
  - a failing first candidate with an eligible second, where the second leads and the first's rejection is recorded;
  - no-match, which preserves the query and has empty sources;
  - an empty archive;
  - a no-date query, which keeps unknown-date notes;
  - From-only, To-only, both, and clearing the last bound back to no filter;
  - unsupported and ambiguous date phrases, which give `clarify-date` and never broaden the search;
  - scope before ranking, where an out-of-scope note that would rank first does not consume a pool slot.
- **Component tests:**
  - each result kind renders its heading;
  - no confidence or percentage text appears anywhere in the Ask pane (assert the text is absent);
  - Open source versus Search this meaning;
  - Search again restores the question;
  - the scope chips add and remove, with focus handled;
  - a live-region announcement;
  - a legacy saved answer renders.
- **e2e:** extend the existing Ask spec with the Amazon clarify flow and "Postgres recently". The visual baselines will change, so note it; I regenerate them through `visual-baselines.yml` and run the macOS snapshot update.
- **AI 02:**
  - Update `bench/retrieval/adapter.ts`:
    - `clarify-meaning` and `clarify-date` count as **not answered**, and ambiguous questions remain 'Needs human judgment';
    - `passages` selects the leader;
    - `list` stays a list;
    - the ranking comes from the scoped pool.
  - Run `npm run eval:retrieval` against `tfidf-d70c4eb-20261220-dev` and report every metric delta, including false refusals.
  - **Bar:** no new false answers, and every changed case explained in Build notes. Do not record a baseline; I record it after committing. Do not read the held-out partition.

## Non-negotiables

- Thresholds, the pool size and the tokenizer stay unchanged. Retrieval runs offline, with no network and no model.
- Quoted text is never altered.
- No `any`. Use erasable TypeScript only.
- `npm run check`, `npm run build`, `npm run test:e2e` (or the repo's e2e command) and Storybook build must pass. Stories are updated for the new states.
- Existing behaviour of reading, writing, collections and saved conversations is unchanged (criterion 10).
- Append `## Build notes` covering the deviations, the date basis chosen and why, the ambiguity heuristic's measured effect, and the AI 02 deltas.
