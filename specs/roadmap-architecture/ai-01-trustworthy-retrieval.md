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

## Build notes

### Date basis: `created`

The notes rail groups by `createdAt` (`src/utils/groupByYear.ts`), so the Ask pane's dates agree with what the reader sees in the rail. `updatedAt` also moves on every edit, so a note written last year and fixed today would count as "recently", which is not what the reader means. `DATE_BASIS = "created"` is declared once in `request.ts`, and every date limitation names it ("by the day each note was created").

### Deviations, with reasons

1. **The end is capped at the captured instant, inclusive.** Every interval is still half open, but its end is capped at `now + 1 ms` (`ceilingOf`) rather than at `now`. With `[from, now)`, a note saved at the same millisecond as the question was missing from "what did I write today". AI 02 case q081 caught this: its only note is stamped exactly at the bench's `now`. Anything dated even 1 ms later is still excluded, and a test pins both sides. An open-ended From filter gets the same cap, so "From Mar 1" never admits future-dated notes.
2. **"last month" is the previous calendar month**, as this contract specifies under supported phrases. The AI 02 fixture labels it as "the 30 days before now" (q030). I kept the contract's meaning. See q030 below for the cost.
3. **Ambiguous phrases only count at the end of a sentence.** "earlier", "before" and "last time" become `clarify-date` only when they end the question. In mid-sentence they are ordinary words ("what did I decide before the move"), and treating them as dates would turn ordinary searches into clarifications.
4. **`last <x>` is limited to time words.** `last night`, `last year`, seasons, weekdays and months are unsupported, so they give `clarify-date`. Other uses, such as "last time" (ambiguous, above) or "the last chapter", are left alone.
5. **`Month YYYY` is supported** ("in May 2025" covers the whole calendar month). A month without a year ("in May") is still `clarify-date`, as specified.
6. **`decide(results)` takes no request.** The gate never reads the request, so the parameter would have been unused.
7. **"Why these appeared" sits below the passages, following the mockup.** It used to sit above the quoted text. `ChatMessage.order.test.tsx` was updated on purpose to match.
8. **`trace.reason` and the intent pill are no longer rendered.** The reason string described the engine's routing ("quoted the highest scoring passage"). It overlapped with the new matched-terms, provenance and limitations sections and implied a judgment of support. The data is still persisted in the trace.
9. **Removing a phrase's date chip doesn't run anything.** It puts the question back in the input without its date phrase (topic and `#tag`), focused, so the reader chooses when to ask again. This follows the "Search again restores" pattern and avoids replacing the answer being read.
10. **Scope changes apply to the next question.** From/To and chip removals don't rerun. The one exception is Search this meaning, which reruns as specified. Changing a date field therefore never replaces the answer on screen while the reader is typing.
11. **Search this meaning appears only on clarify-meaning cards.** On a `passages` answer there is no choice of meaning to make.
12. **A why-question rerun through Search this meaning still clarifies.** Rule (a) holds for every why-question, so the rerun narrows the candidates to the chosen meaning but doesn't turn them into an answer. This follows the spec: "Neither action converts an uncertain match into a supported answer automatically". The e2e test asserts the narrowed single card.
13. **`QuotedSource.tsx`/`.css` were deleted.** `CandidateCard` replaces them for both passages and clarify.
14. **Cards and provenance show dates with the year** ("Jan 10, 2026"). The archive spans years, so "Jan 10" alone is ambiguous.
15. **Candidate rows in "Candidates checked" are named by their visible text** rather than by an `aria-label`. The new Storybook a11y gate flagged the old pattern under WCAG 2.5.3 Label in Name (`label-content-name-mismatch`): the label omitted the visible snippet.
16. **Display helpers moved to `src/utils/answerView.ts`.** These are `decisionsOf`, `shownOf`, `verdictOf` and `MATCH_LABEL`. Component files now export only components, so no new `only-export-components` lint warnings are added.

### The ambiguity heuristic, measured (AI 02 dev, 80 cases)

11 cases now give `clarify-meaning`:

- **Rule (a), explanation questions:** q001, q003 and q061, all three answerable.
  - Before, q001 and q003 were **false answers** in substance: they quoted the neighbour's parcel note `n-parcel-kestrel`, labelled "Wrong selected passage".
  - q061 quoted the right note (`n-car-mot`, rank 1).
  - All three are now counted as false refusals. That is the intended trade: term overlap cannot establish a reason, so the reader is shown the candidates instead.
- **Rule (b), tie with identical matched terms:** 8 cases.
  - 5 are ambiguous: q010, q026, q052, q110 and q111. "Ambiguous answered" goes from 12/12 to 7/12; these are reported for review, with no direction.
  - 3 are unanswerable: q031, q059 and q066, which were all false answers before.
  - **It never fired on an answerable case.**

### AI 02 deltas (dev only, comparator `tfidf-d70c4eb-20261220-dev`)

| Metric                       | Before        | After         | Δ                        |
| ---------------------------- | ------------- | ------------- | ------------------------ |
| Recall@5                     | 0.762 (32/42) | 0.738 (31/42) | −1 case (q086)           |
| Mean reciprocal rank         | 0.639         | 0.682         | +0.043                   |
| False-answer rate            | 0.654 (17/26) | 0.423 (11/26) | −6 false answers         |
| False-refusal rate           | 0.333 (14/42) | 0.452 (19/42) | +5 refusals              |
| Ambiguous questions answered | 1.000 (12/12) | 0.583 (7/12)  | −5 (now clarify)         |
| Valid citations              | 1.000 (57/57) | 1.000 (41/41) | fewer answers, all valid |
| Supported answers            | Not evaluated | Not evaluated | no adjudications         |

Gate rows:

- **No new false answer: Pass** (0 new across 26 unanswerable cases).
- Supported-cases-retained: **Not evaluated**, unchanged from baseline, because none of the comparator's 23 candidates is adjudicated.
- The gate exits 2, as it did at baseline.

Every changed case:

- **False answers removed (6):**
  - q031, q059, q066 → clarify-meaning (rule b);
  - q051 "in May" → clarify-date, because a month without a year is unsupported;
  - q084 "today about the allotment" and q085 "yesterday about Juno" → no-match. The date now scopes the search, and the topic is kept. Before, the topic was dropped and every note from that day was listed.
- **New false refusals (5):**
  - q001, q003, q061: rule (a), above.
  - q023 "whats been happening with the boiler lately": the date scope is right and `n-boiler-2026` ranks 1, up from 3. The query's content terms are `what` (from the apostrophe-less "whats"), `happen` and `boiler`, so coverage is 1/3, below the unchanged 0.5 gate. Before, "lately" dropped the topic and listed recent notes.
  - q086 "What did I write about Hettie recently?": the 30-day scope contains `n-hettie-dinner`, but the unchanged tokenizer stems "Hettie's" to `hetty` and "Hettie" to `hettie`, so nothing in scope matches. Before, the topic was dropped and the list happened to include the note. This is the Recall@5 loss and a tokenizer limitation, left for a later step because the tokenizer must not change here.
- **Changed, still refused:** q030 "anything new … in the last month". "Last month" is February 2026 (deviation 2), and no Tidewatch note was created then. Before, it was refused with the supporting note at rank 9. A 30-day reading would have found `n-tidewatch-pellmoor` (Mar 3).
- **Improved ranking, still answered:**
  - q022 "recently about the boiler pressure": now selects `n-boiler-2026` (grade 2, rank 1). Before, it selected `n-boiler-2025` (grade 1, rank 2).
  - q082 "yesterday" and q083 "last week": these are lists, and the grade-2 note moved to rank 1 (from 2 and 4), because the list is now exactly the calendar interval.
- **Ambiguous, now clarify (5):** q010, q026, q052, q110, q111 (rule b). They remain "Needs human judgment".

No baseline was recorded, and the held-out partition was not read.

### Verification

- `npm run check`: lint (no new warnings), prettier, `tsc -b`, and 1761 unit tests in 126 files (1738 before the review fixes).
- `npm run build` and `npm run build-storybook` pass.
- `npm run test:storybook`: 36 stories, a11y gate on.
- `npx playwright test`: 67 tests. No visual snapshot changed, because the existing baselines cover the editor, favicon and rail and none captures the Ask pane.
- Port 5199 was held by an unrelated local app, so e2e ran through a throwaway config on port 5299 that was deleted afterwards.

### Review fixes

1. **Days that begin after a midnight gap.** In zones where DST starts at midnight (America/Santiago 2026-09-06, America/Havana 2026-03-08, Atlantic/Azores, Asia/Beirut), local midnight does not exist. `localMidnight`'s second pass landed on 23:00 of the previous day. That made "today" empty and "yesterday" two days long.
   - The fix: it now tries each offset candidate and returns the earliest instant on the target date whose previous millisecond falls on an earlier date. If no candidate qualifies, it binary-searches for the first instant after the gap.
   - Tests: fixtures in `clock.test.ts`, plus five router cases in `router.scope.test.ts` (Santiago today and yesterday, on and after the transition day; Havana today and yesterday). These fail against the old code.
2. **Legacy saved answers.** Old answers stored the whole top-5 pool in `sources`, including gate failures and repeats of the same note.
   - For answers without a `kind`, `answerView.shownOf` now shows only sources that pass `GATE`, the first per note, at most 3.
   - If none pass, the answer renders as its saved text, with no "Matching passages".
   - Tests: a 5-source legacy fixture in `ChatMessage.kinds.test.tsx`.
3. **Example prompts keep the visible scope.** `ChatPanel` now calls `onExamplePrompt(text, askScope)`, and `App` passes that scope to `handleSubmit`. A test in `ChatPanel.scope.test.tsx` sets From, clicks an example, and checks the scope that was submitted.
4. **Ranges with no day to search.** These now produce `clarify-date` instead of an inverted interval with a misleading label. `DateProblem.reason` gains two values:
   - `"future"`: a month-year phrase, or a From date, that starts at or after the captured now once capped;
   - `"inverted"`: From is after To. This is checked in `filterBounds`, and a filter still wins over any phrase.
   - New copy: `COPY.clarifyDateFuture(phrase)` ("That range is in the future, so no note is dated "March 2027" yet. Try dates up to today, or clear From and To.") and `COPY.clarifyDateInverted` ("From is after To, so no day is in that range. Swap the two dates, or clear one.").
   - Labels now carry the year when a range crosses years or is not in the year of the captured now. `formatLocalDay` takes a `withYear` flag, and `scopeLabel` now takes the `Clock` instead of only the time zone.
   - Tests: in `request.test.ts` and `router.scope.test.ts`.
5. **"Last month" stays the previous calendar month** (deviation 2). AI 02 fixture q030 assumes a rolling 30 days, which is why it is still refused. If the fixture is meant to define the product, that is a decision for the eval owner, not a silent change here.

**Re-run after the fixes:**

- `npm run eval:retrieval` (dev): every metric is identical to the run above, and all 80 cases have the same outcomes, with 0 changes. The eval runs in UTC, with no midnight-gap days, no From/To filters, and no future month-year questions, so none of the fixes reach it.
- Checks: `npm run check` (1761 tests), `npm run build`, `npm run build-storybook`, `npm run test:storybook` (36), and `npx playwright test` (67, no snapshot changes) all pass.
- Two timing-sensitive App tests failed once under full-suite load and passed alone and on the re-run: the keyboard-only workspace test, and "shows nothing of the first workspace once the second is open".
