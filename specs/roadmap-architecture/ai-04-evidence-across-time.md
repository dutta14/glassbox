# AI 04: Explore a topic across time (issue #42). Architecture contract

**Source of truth:** [`specs/roadmap/ai-04-evidence-across-time.md`](../roadmap/ai-04-evidence-across-time.md) (11 acceptance criteria) and its mockup [`images/ai-04.png`](../roadmap/images/ai-04.png). This contract fixes what the spec leaves open:

- where Explore lives and how Ask reaches it;
- how typed dates are resolved per note and per basis;
- the shared interval resolver;
- the new date phrases;
- how passages are filtered, gated, grouped, deduplicated and ordered;
- period comparison and overlap;
- the missing-date view;
- source open and return;
- the exact copy, budgets and tests.

It builds on [AI 01](./ai-01-trustworthy-retrieval.md) (structured request, half-open local intervals, scope before ranking, per-candidate gate), [AI 02](./ai-02-retrieval-evaluation.md) (the eval harness), [AI 03](./ai-03-safe-archive-import.md) (typed dates, `dateUnknown`, authorship, revision-aware evidence, excluded tags) and [Notes 04](./notes-04-ordinary-markdown.md) (the document envelope). Where this contract and the code disagree after the build, the code wins and this file is fixed in the same change.

Code modules this milestone adds carry `// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md`.

**No model, no generation.** Explore shows quoted passages and record dates. It never summarises, never infers when an event happened, and never states that a belief changed.

## Today (verify before building)

### Requests and dates (`src/engine/request.ts`, `src/engine/clock.ts`)

`src/engine/request.ts`:

- `DATE_BASIS = "created"` is a constant. `RequestScope { from, to, contextTerms }` holds `YYYY-MM-DD` strings with To inclusive, and `EMPTY_SCOPE` is its empty value.
- `interpret(raw, clock, scope)` returns a `StructuredRequest { raw, command, topic, topicTerms, contextTerms, tag, date, dateProblem }`. The tag is a single `#tag` (`TAG`).
- **Phrase lists:**
  - `SUPPORTED_PHRASES`:
    - today, yesterday;
    - this week and last week (Monday to Sunday);
    - this month, and last month as the previous calendar month;
    - recently and lately, both meaning 30 local days;
    - month and year (`MONTH_YEAR`).
  - `AMBIGUOUS_PHRASES` and `UNSUPPORTED_PHRASES` (for example `last <time word>`, or `in <month>` with no year) raise a clarify.
  - Year phrases ("in 2019", "between 2019 and 2021") are **not** parsed today. They stay as topic words.
- **Filter bounds.** The private `filterBounds(scope, clock)` turns the From and To controls into `{ from, to, label, inverted }`, with To at local midnight of the following day. `ceilingOf(now) = now + 1 ms` caps every end. An inverted or future range sets `dateProblem` to `"inverted"` or `"future"`.
- **Other helpers:** `scopeLabel`, `describeInterval` and `commandRequest`.

`src/engine/clock.ts` provides `Clock { now, timeZone }`, `systemClock()`, `localMidnight` (handles DST gaps), `startOfLocalDay`, `addLocalDays`, `startOfLocalWeek`, `startOfLocalMonth`, `parseLocalDate`, `formatLocalDay` and `localDateOf`.

### Routing and ranking (`src/engine/router.ts`, `tfidf.ts`, `select.ts`)

`src/engine/router.ts`:

- `basisTime(note)` reads `createdAt` and returns null when `dateUnknown` is set.
- `answerable(notes)` drops notes carrying `EXCLUDED_TAGS` (`ai-generated`, `no-ask`), taken from `src/provenance/evidence.ts`.
- `inScope(request, notes)` applies the tag and the half-open interval. A missing date is excluded only when a date constraint exists.
- `rankScoped` passes the scoped `noteIds` into `searchTerms`, so scope comes before the top-k cut.
- `execute` and `route` produce the answer kinds; `createIndex(notes, authorship)` builds the index.

`src/engine/tfidf.ts`:

- `chunkNote` produces paragraph chunks (`para-v1`). Each chunk has a `revision`, a `metaRevision`, a `locator { start, end }` (offsets into the LF-normalised body) and a `spanHash`.
- `searchTerms(index, terms, topK, { noteIds })` sorts by score descending, then by title.

`src/engine/select.ts`:

- `GATE = { minScore: 0.15, minCoverage: 0.5 }`, and `passesGate(chunk)` is per chunk and absolute, so it does not depend on the pool.
- `POOL_SIZE = 5`. `decide`, `eligibleByNote` and `excerptOf` are also exported.

### Types and provenance (`src/types.ts`, `src/provenance/`, `src/document/`)

`src/types.ts`:

- `DateBasis = "created" | "updated"`.
- `DateConstraint { basis, timeZone, precision: "day", capturedNow, from, to, label, source }`.
- `Answer` holds optional `kind`, `request`, `decisions`, `limitations` and `interval`. Saved conversations persist answers, so every new field must be optional.
- Collections are `Book { chapterIds }`.

`src/provenance/` (AI 03):

- `TypedDate { value, type: "published" | "created" | "modified", origin, precision: "day" | "instant" }`. A day-precision value is stored at 12:00 local time.
- `ImportRecord` has `sourceDate`, `otherDates`, `importedAt` and `authorship`.
- `src/import/source.ts` types `published` and `date` as **published**, `created` as created, and `updated` and `modified` as modified.
- **The bug AI 04 fixes:** an import's source-date precedence is published > date > created, and it writes the chosen value into `Note.createdAt`. So a published-only import currently passes for Source created.
- An undated import gets `createdAt = importedAt` and `dateUnknown: true`.
- `effectiveRecord(doc, noteId)`, `authorshipMapOf`, and `evidenceStatus(chunk, notesById, doc)`, which returns `current`, `changed`, `deleted`, `excluded` or `legacy`.
- `useProvenance` exposes `doc` and `authorship`. `useProvenanceView` exposes `statusOf` and `recordFor`.

`src/document/envelope.ts` (Notes 04):

- `SOURCE_DATE_KEYS = ["createdat", "published", "date", "created"]`. The first key present becomes `createdAt`, and **which key it was is not recorded**.
- A missing or unreadable date gives `dateUnknown: true` with `createdAt` and `updatedAt` both set to the file's mtime.
- `DocumentSource` has no date-type field.

### App, Ask UI and copy

`src/App.tsx`:

- **Index.** `getIndex()` builds the index lazily on the first question and caches it on the notes array, `scopeId` and `provenance.authorship`. `App.indexcost.test.tsx` counts the builds.
- **Ask.** `handleSubmit(text, askScope)` queues while provenance loads, then calls `route(…, systemClock(), askScope, provenance.authorship)`.
- **Routes.** `HashRouter` routes are `/`, `/chat/:id`, `/note/:id`, `/book/:id`, `/books` and `*`, rendered inside `showSearchFeed ? <NoteFeed> : <Routes>`.
- **Opening a note.** `handleJumpToNote(id)` sets `pendingScrollOffset` and navigates to `noteEditPath(id)`. `NoteEditor`'s `scrollToOffset` places the caret and scrolls to it.
- **Lazy precedents:** `ImportDialog`, `WorkspaceOverlays`, `IdentityQuestionDialog`, `RecoveryDrafts`.

Ask components:

- `ChatPanel` owns `askScope` (`EMPTY_SCOPE`) and renders `AskScope`, which has date chips and From and To `<input type="date">` fields.
- `ChatMessage` renders `CandidateCard`s with `dateIso={note.dateUnknown ? undefined : note.createdAt}`, plus `ReasoningDisclosure`.
- `CandidateCard` shows the title and date, the quote and the evidence notices, with the buttons Open source, Open current version and Search this meaning.

Copy lives in `src/engine/copy.ts` (`COPY`).

### Eval, bundle and benches

- **Eval (`bench/retrieval/`):**
  - `npm run eval:retrieval` runs the dev partition with `--compare`. The latest dev comparators are `tfidf-503b0c8-20261220-dev` (AI 03) and `tfidf-d70c4eb-20261220-dev`.
  - The fixed now is `2026-03-14T12:00:00Z` in UTC.
  - Dev temporal queries are q022, q023, q030, q063, q081–q087 and q106. **None uses a year or a year range.**
  - q030 labels "the last month" as the 30 days before now; the router uses the previous calendar month.
  - `judgments/judgments.json` holds 49 judgments with `adjudicated: false`, which are AI-assisted drafts awaiting owner review.
- **Bundle:** the latest baseline in `bench/editor/baselines/bundle.json` is **169,325 B** gzip (Notes 02, commit `1e637ea`; js 153,367, css 15,958). The budget is +3,072 B, so the ceiling is **172,397 B**. Run `npm run bench:bundle`.
- **Editor benches:** P1–P3 (`npm run bench:editor:smoke`; P1-small p95, P2, P3a) must not regress. Explore does not touch the editor or the rail render path.

## Vocabulary

| Term              | Meaning                                                                                                                                                             | Lives in                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| basis             | Which record date a range applies to: Source created, Source published or Last modified. A basis alone never filters.                                               | `DateBasis`             |
| typed date        | One date of one kind for one note: `{ instant, precision, origin }`, or null when the note has none of that kind. Never substituted.                                | `src/engine/dates.ts`   |
| interval          | The resolved half-open `[from, to)` in a declared time zone with day precision and a captured clock. Either end may be open.                                        | `DateConstraint`        |
| explore scope     | Topic + From + To + basis + tags + collections + time zone + captured clock (+ optional periods A and B). Serialised in the URL and in `Answer.explore`.            | `ExploreScope`          |
| eligible passage  | A chunk of an answerable, in-scope note that passes `passesGate`. Eligibility does not depend on which other passages exist.                                        | `src/engine/explore.ts` |
| group             | The passages shown under one heading: the whole range, Period A, Period B or the missing-date view.                                                                 | `ExploreGroup`          |
| missing-date view | The notes with eligible passages that lack a usable value for the selected basis. They keep the topic, tags and collections. Relevance order; never placed in time. | `view=missing`          |

## Module plan

```
src/engine/interval.ts          NEW  resolveInterval: date-only bounds → half-open DateConstraint; shared by interpret, Explore, periods
src/engine/dates.ts             NEW  datesOf(note, record) → { created, published, modified }; basisInstant(dates, basis)
src/engine/explore.ts           NEW  pure: runExplore(scope, notes, books, index, records, clock) → ExploreResult; exploreOffer(request)
src/engine/exploreUrl.ts        NEW  parseExploreUrl / explorePath; total, never throws
src/engine/request.ts           EDIT filterBounds → interval.ts; year phrases (D5); optional known-tags vocabulary
src/engine/router.ts            EDIT basisTime via dates.ts; inScope(request, notes, dates?) shared with Explore; Answer.explore offer
src/engine/copy.ts              EDIT COPY.explore.* (D13)
src/document/envelope.ts        EDIT record every typed source date found (D2), not only the first
src/document/types.ts           EDIT DocumentSource.sourceDates?: TypedDate[] (in memory, never written)
src/types.ts                    EDIT DateBasis += "published"; ExploreScope, ExplorePeriod; Answer.explore?
src/App.tsx                     EDIT lazy route /explore; getIndex passed down; ExploreReturn mounted when location.state has it
src/components/ChatMessage.tsx  EDIT ExploreLink under an answer that carries an offer
src/components/ChatPanel.tsx    EDIT "Explore across time" link carrying the current Ask scope
src/components/explore/         NEW  lazy chunk:
  ExplorePage.tsx                    page shell, URL ↔ state, live region, focus
  ExploreFilters.tsx                 Topic/From/To/Date based on/Tags/Collections/time zone, Apply/Clear
  AppliedScope.tsx                   applied line + boundaries + rules
  EvidenceGroup.tsx                  one section: heading, counts, cards, Show more
  PassageCard.tsx                    wraps CandidateCard with date-field + provenance line
  MissingDatesNotice.tsx             count + link to the missing-date view
  ComparePeriods.tsx                 Period A/B editors, overlap chip
  ExploreReturn.tsx                  "Back to results" bar over the editor (own lazy chunk)
  explore.css, *.stories.tsx
e2e/explore.spec.ts             NEW
```

Explore takes no new dependency.

## Decisions

### D1. One interval resolver (AC3, AC4, AC11)

Move `filterBounds` and its capping out of `request.ts` into `src/engine/interval.ts`:

```ts
export interface DateBounds {
  from: string | null; // YYYY-MM-DD, inclusive
  to: string | null; // YYYY-MM-DD, inclusive as typed
}
export type IntervalResult =
  | { kind: "none" } // both ends empty: no date constraint
  | { kind: "ok"; date: DateConstraint }
  | { kind: "invalid"; problem: "unreadable" | "inverted" | "future" };
export const resolveInterval = (
  bounds: DateBounds,
  basis: DateBasis,
  clock: Clock,
  source: DateConstraint["source"],
): IntervalResult;
```

**Who calls it.** `interpret` (filter path), the AI 01 phrase path (for its finite day endpoints), Explore's main range and each comparison period all go through this one function. Nothing else builds a `DateConstraint`.

**Resolution.**

- From becomes `localMidnight(From, tz)`.
- To becomes `localMidnight(To + 1 calendar day, tz)`. It is built with `addLocalDays`, never by adding 24 hours.
- From equal to To is exactly one local calendar day, including 23-hour and 25-hour days.
- An omitted end is `null`, meaning visibly unbounded.
- `to` is capped at `ceilingOf(capturedNow)` as in AI 01, and the label says "now" when the cap applies.

**What gets serialised.** `basis`, `timeZone`, `precision: "day"` and `capturedNow`, which is already in `DateConstraint`.

**Invalid input.** An `invalid` result never runs a query: not unbounded, not the previous query. The UI shows **"Choose an end date on or after the start date"** for `inverted`. For `unreadable`, for example an impossible `2021-02-30` typed by hand, it shows the same message. The `<input type="date">` value is empty in that case, so the message is anchored to the To field. A `future` problem keeps AI 01's clarify copy.

`DateConstraint` keeps its shape. Only the `basis` union widens (D3).

### D2. Typed dates per note (AC5, AC6)

`src/engine/dates.ts` is pure:

```ts
export interface ResolvedDate {
  instant: string;
  precision: "day" | "instant";
  origin: string;
}
export interface NoteDates {
  created: ResolvedDate | null;
  published: ResolvedDate | null;
  modified: ResolvedDate | null;
}
export const datesOf = (
  note: Note,
  record: ImportRecord | null,
): NoteDates;
export const basisInstant = (
  dates: NoteDates,
  basis: DateBasis,
): ResolvedDate | null;
```

Precedence, first match wins per note:

1. **An import record exists (AI 03).**
   - created = the `type: "created"` entry among `record.sourceDate` and `record.otherDates`, else null.
   - published = the `type: "published"` entry, else null.
   - `Note.createdAt` is **not** read for imported notes, so a published-only import has no Source created date.
2. **Folder Markdown (`note.source?.kind === "markdown"`).**
   - Read from `note.source.sourceDates` (below).
   - `createdat` and `created` give created; `published` and `date` give published. This matches the AI 03 typing.
   - A missing or unreadable field gives null. The file mtime is never a source date.
3. **Glassbox-native.** created = `note.createdAt` with origin "Glassbox", unless `dateUnknown`. Published is null.

**Last modified.** For every note this is `note.updatedAt`, with an origin that says what it is:

- "Saved in Glassbox" for a native note;
- "File modified time" for folder Markdown;
- "Import time" when the note has a record and has not been edited since (`updatedAt === record.importedAt`).

A front-matter `modified` or `updated` value appears in date provenance but is **not** the Last modified basis. Last modified is the record date in this notebook.

**Notes 04 envelope change.** `readEnvelope` still sets `createdAt` exactly as today, so Ask and the rail are unchanged. It now also records every readable typed date it saw in `DocumentSource.sourceDates: TypedDate[]`, using the same key-to-type table as `src/import/source.ts`. That table moves to a shared `src/provenance/dateKeys.ts` so the two cannot drift. The field is in memory only and is never written back.

**Day precision.** A day-precision value (stored at 12:00 importer-local time) is compared by its calendar date. That date is `localDateOf(instant, tz)` in the selected zone, mapped to `localMidnight` before comparison, so it lands on its stated day whatever the hour. See the open risk for zones more than 12 hours from the importer's.

**Router change, disclosed.** `basisTime(note)` in `router.ts` becomes `basisInstant(datesOf(note, record), basis)`. For Ask, the basis stays `"created"`. The only behaviour change is that an imported or Markdown note whose only date is a **published** date stops counting as Source created. It is no longer kept by "last week" and the like, and the listing shows its date as unknown. This fixes AC5, and the PR states it. The AI 02 synthetic corpus is Glassbox-native, so its results should not move (verified in D14).

`datesOf` is memoised per `(note, record)` identity in a `WeakMap` and is never computed at boot.

### D3. Date basis (spec content contract)

`DateBasis` widens additively to `"created" | "published" | "updated"`. The existing values stay, so saved answers still read.

| Value       | Label (exact)    | Disabled reason (exact)                                   |
| ----------- | ---------------- | --------------------------------------------------------- |
| `created`   | Source created   | never disabled                                            |
| `published` | Source published | "No notes in this notebook have a Source published date." |
| `updated`   | Last modified    | "No notes in this notebook have a Last modified date."    |

**Selection rules.**

- **Initial selection.** Source created is always the initial selection, even when no eligible note has that date. The missing-date notice then reports the count (D9).
- **Enabling another basis.** A basis other than created is enabled only when at least one answerable note in the current workspace has a usable value for it. This is checked against `answerable(notes)`, not the filtered set, so the option does not flicker as filters change.
- **Disabled options** are `<option disabled>` with the reason in the field's description (`aria-describedby`).
- **No silent change.** The basis is never changed silently. A URL naming a disabled basis keeps it, and shows zero dated passages plus the missing-date notice.
- **A basis alone never filters.** With no From and no To there is no `DateConstraint`, whatever the basis.

### D4. Explore scope is the structured query (AC1, AC2, AC11)

```ts
export interface ExplorePeriod {
  from: string | null;
  to: string | null;
}
export interface ExploreScope {
  topic: string;
  from: string | null;
  to: string | null;
  basis: DateBasis;
  tags: string[]; // sorted, unique
  collections: string[]; // Book ids, sorted, unique
  timeZone: string; // IANA
  capturedNow: string; // ISO; set on Apply
  compare: { a: ExplorePeriod; b: ExplorePeriod } | null;
}
```

`toRequest(scope, clock)` builds the AI 01 `StructuredRequest`:

- topic and terms come from `tokenize` exactly as `interpret` does;
- the date comes from `resolveInterval`, with source `"filter"`;
- tags are carried as an array.

**One eligibility function.** `inScope` in `router.ts` becomes the one note-eligibility function for both paths:

```ts
inScope(request, notes, { tags, collections, dates });
```

- tags are any-of;
- collections are any-of over the union of the selected `Book.chapterIds`;
- the date is half-open on `basisInstant`;
- `answerable` is applied first, always.

Ask passes a one-element tag list and no collections. "Identical eligibility through UI and engine paths" is tested on this one function (D15).

**Topic.** The topic is required and never replaced by a filter. An empty topic shows "Enter a topic to see passages." in place of results and runs nothing.

**Combining filters.** Across kinds, filters are conjunctive. Within tags and within collections they are any-of, and the line **"Match any selected tag"** is shown beside the Tags control whenever two or more tags are chosen. "Match any selected collection" appears the same way.

### D5. Natural-language dates and detection (AC2)

New supported phrases in `request.ts`. Each resolves through D1 to day bounds, so all of them end up as editable From and To values.

| Phrase                                                    | From       | To (inclusive)              |
| --------------------------------------------------------- | ---------- | --------------------------- |
| "in 2019", "during 2019"                                  | 2019-01-01 | 2019-12-31                  |
| "between 2019 and 2021", "from 2019 to 2021", "2019–2021" | 2019-01-01 | 2021-12-31 (inclusive year) |
| "since 2019", "after 2018"                                | 2019-01-01 | open                        |
| "before 2020"                                             | open       | 2019-12-31                  |

The phrase rules:

- **What counts as a year.** Only a 4-digit year between 1900 and the captured year, after one of these prepositions, is a date. "the 2019 budget" stays a topic word.
- **Bad years.** A reversed range gives the inverted problem. A future year gives the existing `future` clarify.
- **"last N days/weeks/months"** stays unsupported and clarifies, as today.
- **"last month"** keeps AI 01's previous-calendar-month meaning. See q030 in D14.

**Tags in prose.** "only in work notes", "in my work notes" and "tagged work" become a tag **only** when `work` is an existing tag in the workspace. `interpret` gains an optional `vocabulary: { tags: ReadonlySet<string> }`. Otherwise the words stay in the topic, unchanged, and nothing is clarified. Collections come from the controls only.

**Detection and the offer.** Ask never navigates by itself. `exploreOffer(request)` in `explore.ts` returns an `ExploreScope` when:

- the request has topic terms;
- it is not a command; and
- either:
  - it carries a date constraint spanning more than 31 days (a year or year range, a month span or a typed range); or
  - its raw text matches the cue `EXPLORE_CUE`: `over time`, `over the years`, `across (the) years|time`, `how (has|have|did) … (change|evolve)`, `evolv…`.

`execute` stores the result as `Answer.explore`, which is optional, plain data and persisted with the conversation. It is the saved scope, so a reopened thread can re-run it exactly. `ChatMessage` renders the eager `ExploreLink` **"See these passages across time"** under the answer. Ask's own answer for the same question is unchanged.

The spec example gives a link to `/explore?topic=asking+for+help&from=2019-01-01&to=2021-12-31&basis=created&tag=work&tz=…&at=…`. The filters it shows are the interpretation, so AC2 is met before the user runs anything.

`ChatPanel` gains a quiet link **"Explore across time"** beside the scope chips. It carries the current Ask From and To values and the typed text as the topic (possibly empty).

### D6. Route, URL and entry (AC9, AC11)

**Route.** Add `/explore` to the `Routes` in `App.tsx`:

```tsx
const ExplorePage = lazy(() => import("./components/explore/ExplorePage"));
```

It renders in the main column inside `<Suspense fallback={<p role="status">Loading…</p>}>`. It is not in the rail and not in the Ask pane; Explore needs the width for side-by-side groups. The reading rail does not change (spec: no global rail changes). While `/explore` is the path, `showSearchFeed` is false.

**URL is the state.** `exploreUrl.ts` is total: unknown or invalid parameters are dropped, and it never throws.

```
/explore?topic=<text>&from=YYYY-MM-DD&to=YYYY-MM-DD&basis=created|published|updated
        &tag=<t>&tag=<t>&col=<bookId>&tz=<IANA>&at=<ISO>
        [&a=YYYY-MM-DD..YYYY-MM-DD&b=YYYY-MM-DD..YYYY-MM-DD]   (either side of .. may be empty)
        [&view=missing]
```

- **Applying.** Applying filters pushes a new history entry, so browser Back steps through scopes. Typing does not change the URL; only Apply does.
- **Results come from the URL, recomputed.** There is no saved result list, so a return recomputes the same result from the same `at` (D11).
- **Defaults.**
  - `tz` defaults to `systemClock().timeZone`, and the picker is a `<select>` of `Intl.supportedValuesOf("timeZone")` inside the lazy chunk.
  - `at` is set to now on Apply.
  - Opening a URL without `at` runs with now and then replaces the URL to record it.
- **Workspace.** The URL does not carry a workspace. The scope-key effect already navigates to `/` on a switch, and a collection id unknown in the open workspace is dropped with the notice "A collection in this link isn't in this notebook."
- **"Back to reading"** (top right, as in the mockup) navigates to `location.state.from` captured on entry, else `/`.

### D7. Results: gate, dedupe, group, order (AC1, AC6, AC7)

`runExplore` is pure. It takes `(scope, notes, books, index, recordFor, clock)`:

1. **Non-date scope.** Take `answerable(notes)`, then tags and collections. Deleted notes are not in `notes`, and excluded tags never pass.
2. **Rank inside the scope.** Call `searchTerms(index, topicTerms, depth = chunkCount(noteIds), { noteIds })`. Every chunk in scope is scored: there is **no `POOL_SIZE` cut** in Explore, and the depth is the scoped chunk count.
3. **Gate.** Keep the chunks that pass `passesGate`, the same per-chunk absolute gate as Ask (AI 01). It does not depend on the pool, so a passage is eligible or not identically in every group and in the missing-date view.
4. **Dedupe.** Keep one passage per note per group: the highest score, then the lowest `locator.start`. The card says "Also matches N more passages in this note" when N > 0. Showing a note once stops one long note from looking like repeated evidence.
5. **Partition by the basis.** Split the notes into three sets:
   - _dated in range_;
   - _dated out of range_, which is not shown and not counted on screen;
   - _missing basis value_.

   With no date constraint, everything stays in one group, and a note with a missing value is shown with the date "Unknown".

6. **Order.**
   - **With a date constraint:** ascending by basis instant (day-precision values at their local midnight), then `noteId`, then `locator.start`. The note under the groups reads "Keyword search · chronological within each group".
   - **Without one:** score descending, then `noteId`, then `locator.start`. `noteId` replaces `searchTerms`' title tie-break so the order is stable across renames. The note reads "Keyword search · most matching first". Unknown dates are never sorted as if they were dated.
7. **Paging.** Show the first 20 per group, then "Show 20 more". The count is always the full count.

The result type (`ExploreResult`):

```ts
{
  request: StructuredRequest;
  groups: ExploreGroup[];
  missing: { count: number; basis: DateBasis };
  overlap: ExploreOverlap | null;
  problem: "no-topic" | "invalid-date" | null;
}
```

Each group carries `{ id: "all" | "a" | "b" | "missing", interval, passages, total }`.

**Invariant, tested.** For one scope: dated-in-range + dated-out-of-range + missing = all eligible notes. No note is in both a dated group and the missing set.

### D8. Compare periods (AC8)

- **Turning it on.** "Compare periods" is a toggle in the scope card. When it is on, Period A and Period B each get their own From and To, resolved by D1 with the same basis, time zone, `capturedNow`, tags and collections. Each period needs at least one bound. Without one, it shows "Choose a From or To date for this period." and that group does not run; the other still does.
- **Default split** when turned on with a bounded range. Whole years: the first `ceil(n/2)` years against the rest (2019–2021 gives 2019–2020 and 2021, as in the mockup). A range under two years splits by whole months the same way. A one-day or one-sided range splits nothing: both periods start as copies, and the user edits them.
- **Headings.** **"Passages from [period]"**, where [period] is a calendar label: "2019–2020", "2021", "Mar 2021", "Mar 3–Apr 9, 2021" or "since 2019". The group label reads `Period A · <tags or "All tags"> · <collections or "All collections">`, and the count line reads "2 matching passages · Jan 1, 2019–Dec 31, 2020". Never "What you believed", "then vs now" or "changed".
- **Overlap.** Computed on the resolved intervals.
  - Disjoint periods show the chip **"Periods do not overlap"**.
  - Otherwise the chip reads **"Periods overlap: [dates]"**, and each passage in both groups gets the tag "Also in Period B" (or A). The count lines add "N passages appear in both periods". No line anywhere implies change between the periods.
- **Layout.** Two columns at ≥ 992px; stacked in A then B order below that (D12).

### D9. Unknown dates and the missing-date view (AC6)

**With a date constraint**, the notice under the groups reads:

> "[N] notes have no [Basis] date. Undated notes are outside this date range." [View missing [Basis]]
>
> "The missing-date view keeps this topic and these filters. No import or modification date will be substituted."

Here N counts the **topic-matching** eligible notes lacking the value, not all notes. With N = 0 the notice is not shown. Singular: "1 note has no Source created date."

**`view=missing`** adds only that parameter.

- **Heading:** **"Missing [Basis]"**, for example "Missing Source created".
- **What it keeps:** the topic, tags and collections. It drops neither the From nor the To values in the URL: they are kept, unused, so that **"Back to dated results"** removes `view` and restores the exact prior range and `at`.
- **Contents:** only notes lacking a usable value for the basis, in relevance order. Each card shows "[Basis]: Unknown" and never a substitute date.
- **Comparison:** while it is open, compare groups are hidden, and returning shows them again.

**With no date constraint**, there is no notice and no missing view. Unknown-date notes stay in the single group with "Unknown".

### D10. Per-passage transparency (AC5)

`PassageCard` wraps `CandidateCard` (title, quote, Open source). It replaces the date line with two lines, following the mockup:

- `"[Title] · [Basis] [date]"` (for example `Source created Nov 6, 2019`) or `"[Basis]: Unknown"`;
- `"[Authorship] · [date origin]"`, for example `Owner-authored · source metadata`.
  - The origin comes from `ResolvedDate.origin`: "source metadata", "Glassbox", "File modified time" or "Import time".
  - The authorship comes from AI 03's `authorshipMapOf` labels.

The mockup's "r2" is dropped: revision counters are not user vocabulary.

**Date details.** An "About these dates" `<details>` per card lists every typed date the note has: created, published and modified, each with its origin and precision, and "None" for an absent kind. Keyboard users reach it as a native disclosure (AC10). Precision reads "day" or "exact time".

**The time zone.** A date is formatted with `formatLocalDay(instant, tz, true)` in the selected zone. A day-precision value is formatted from its calendar date, never shifted.

### D11. Opening a source and returning (AC9)

`onOpen` on a card:

1. Re-check the passage against the live notes with `evidenceStatus(chunk, notesById, doc)`.
2. **`current`:** set `pendingScrollOffset = chunk.locator.start` and navigate to `noteEditPath(noteId)` with the state `{ exploreReturn: <current /explore URL>, focus: <noteId>#<group> }`. The editor reveals and selects-at the cited passage through the existing `scrollToOffset`.
3. **`changed`**, if the note changed between render and click: open the note at the top with `exploreReturn` and the state `stale: true`. The bar then shows **"This passage has changed since these results were shown. The note is open at the top."**
4. **`deleted` or `excluded`:** do not navigate. The card shows AI 03's existing notice copy.

**The return bar.** `ExploreReturn` is its own small lazy chunk, mounted by `App` only when `location.state.exploreReturn` is present. It is a `role="region"` labelled "Explore", showing **"Back to results"** and the stale message when relevant.

- Activating it navigates to the stored URL.
- Browser Back works too, because it is the same history entry.
- On return, `ExplorePage` recomputes from the URL and moves focus to the Open button of the card named by `focus`. If the card is no longer present, focus goes to the results heading and the live region says "That passage is no longer in these results."

### D12. Accessibility and layout (AC10)

**Landmarks and headings.**

- The page is a `<main>` region with an `<h1>` (`"[Topic], across time"`, or "Evidence across time" with no topic).
- The scope card is a `<form>` with an `<h2 class="visually-hidden">Scope</h2>`. Each group is a `<section aria-labelledby>` with an `<h2>`, and each card is an `<article>`.

**Focus and announcements.**

- On Apply, focus moves to the results heading.
- One `aria-live="polite"` region announces: "[N] passages in [scope label]"; the empty state; "Choose an end date on or after the start date"; and overlap changes. The date error is also tied to the To field with `aria-invalid` and `aria-describedby`.

**Keyboard.**

- **Tab order:** scope fields, Apply, Clear, Compare toggle, the period fields, then group A, then group B.
- **Between groups:** each group heading is reachable, and a "Skip to Period B" link sits at the top of group A.
- **Removing chips:** tag and collection chips are `<button>`s ("Remove tag work").
- No keyboard trap. Escape does nothing special, because this is a page, not a dialog.

**Responsive** (mobile-first):

- below 768px, the fields stack one per row and the groups stack in A then B order, each still labelled "Period A" and "Period B";
- from 768px, the fields sit in two columns;
- from 992px, the groups sit side by side.

**Touch, themes and motion.** Touch targets are at least 44 × 44 px. Only existing CSS variables are used (light and dark), and both themes are verified for contrast. There is no animation beyond the existing 150 ms colour transitions, which are disabled under `prefers-reduced-motion`.

### D13. Copy (exact; in `COPY.explore`)

| Key                      | Text                                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| eyebrow                  | Ask · Evidence across time                                                                                    |
| title                    | [Topic], across time                                                                                          |
| titleEmpty               | Evidence across time                                                                                          |
| subtitle                 | Passages in date order, as recorded. Record dates are not when events happened.                               |
| scopeEyebrow             | Applied scope · Keyword search                                                                                |
| topic / from / to        | Topic / From / To                                                                                             |
| basis                    | Date based on                                                                                                 |
| bases                    | Source created / Source published / Last modified                                                             |
| tags / collections       | Tags / Collections                                                                                            |
| allTags / allCollections | All tags / All collections                                                                                    |
| matchAnyTag              | Match any selected tag                                                                                        |
| matchAnyCollection       | Match any selected collection                                                                                 |
| timeZone                 | Time zone                                                                                                     |
| apply / clear            | Apply filters / Clear filters                                                                                 |
| applied                  | Applied [From] inclusive → [day after To] exclusive · calendar-day precision · [tz]                           |
| appliedOpen              | "From the beginning" / "to now" replace a missing end                                                         |
| appliedNone              | No date range · every matching passage, dated or not                                                          |
| rules                    | Tags: match any selected tag · Collections: match any selected collection · current source revisions          |
| orderDated               | Keyword search · chronological within each group                                                              |
| orderUndated             | Keyword search · most matching first                                                                          |
| compare                  | Compare periods                                                                                               |
| periodLabel              | Period A / Period B                                                                                           |
| groupHeading             | Passages from [period]                                                                                        |
| count                    | [N] matching passage(s) · [interval]                                                                          |
| noOverlap / overlap      | Periods do not overlap / Periods overlap: [dates]                                                             |
| alsoIn                   | Also in Period [A/B]                                                                                          |
| inBoth                   | [N] passage(s) appear in both periods                                                                         |
| periodNeedsDate          | Choose a From or To date for this period.                                                                     |
| context                  | Keep the context in view. These record dates do not establish when events occurred or when an idea began.     |
| missingNotice            | [N] note(s) have no [Basis] date. Undated notes are outside this date range                                   |
| missingLink              | View missing [Basis]                                                                                          |
| missingKeeps             | The missing-date view keeps this topic and these filters. No import or modification date will be substituted. |
| missingHeading           | Missing [Basis]                                                                                               |
| backToDated              | Back to dated results                                                                                         |
| unknown                  | Unknown                                                                                                       |
| empty                    | No matching passages in this scope. Change the dates or remove a filter.                                      |
| invalidRange             | Choose an end date on or after the start date                                                                 |
| noTopic                  | Enter a topic to see passages.                                                                                |
| moreInNote               | Also matches [N] more passage(s) in this note                                                                 |
| aboutDates               | About these dates                                                                                             |
| showMore                 | Show 20 more                                                                                                  |
| backToReading            | Back to reading                                                                                               |
| backToResults            | Back to results                                                                                               |
| stale                    | This passage has changed since these results were shown. The note is open at the top.                         |
| offer                    | See these passages across time                                                                                |
| paneLink                 | Explore across time                                                                                           |
| unknownCollection        | A collection in this link isn't in this notebook.                                                             |

**What the copy never does.**

- No confidence percentages.
- None of the words believed, belief, changed your mind, evolved, trajectory or summary in the UI.
- No generated text.

**The "Keep the context in view" box.** It is shown once per page, above the groups, with the `context` text. The mockup's per-card "Open full source context" is the card's Open source button.

### D14. Eval and the two open items

**Boundary fixtures are the release instrument.** `src/engine/explore.fixtures.ts` holds synthetic notes with typed dates and records. `explore.test.ts` and `interval.test.ts` assert the exact eligible sets for:

- the year boundary (Dec 31 23:30 local and Jan 1 00:00 local);
- the leap day (`2020-02-29` equal-day, and a range ending Feb 28 in a leap year);
- DST: the America/Los_Angeles spring-forward and fall-back days as one-day ranges, and Europe/London;
- equal start and end;
- From-only, To-only, bounded, and clearing the last bound;
- a basis alone (no filter);
- unknown created and missing published;
- a published-only import, which is not Source created;
- a backdated import: an import record with source created 2017 and `importedAt` 2021. It sits in 2017 under Source created, and under Last modified it is in 2021 with the origin "Import time";
- excluded tags (`ai-generated`, `no-ask`) never appear;
- overlapping periods, disclosed and marked;
- the partition invariant.

The release target is "all boundary fixtures pass, no excluded notes appear". These are unit tests, so `npm run check` enforces them.

**The AI 02 harness.** Explore lists eligible passages; it does not answer, so AI 02's answer metrics do not apply to it. The new phrases do change Ask, so the PR runs:

- `npm run eval:retrieval` (dev with `--compare` against the newest dev baseline). It reports the temporal-category and overall deltas in Build notes, and **expects no change**, because no dev query uses a year phrase or a vocabulary tag.
- Any delta is explained per query in Build notes before merging.
- **Never** `eval:retrieval:release`. No new baseline is recorded without the owner.

**A temporal-range category is deferred.** Year-range queries with judgments ("between 2019 and 2021 about …") need new dated notes and new judgments. Adding notes changes the dev corpus checksum and every comparison, so it is the eval owner's call. This contract proposes a `temporal-range` category of 8–12 dev queries for a follow-up and does not add it here.

**q030 is deferred, unchanged.** The fixture labels "the last month" as 30 days, and the router resolves the previous calendar month (AI 01 decision). AI 04 does not change either side, and the Build notes restate the item for the owner.

**The 49 draft judgments are untouched.** The 49 `adjudicated: false` drafts are left exactly as they are. AI 04 adds no judgments.

### D15. Performance and bundle

**Index.**

- Explore calls the same `getIndex()`, passed to `ExplorePage` as a prop, and builds nothing at boot.
- Visiting `/explore` with no topic builds **zero** indexes. The first Apply with a topic builds at most one, and Ask afterwards reuses it.
- `App.indexcost.test.tsx` gains both cases.
- `datesOf` and `exploreOffer` are lazy and memoised.

**Cost.** `runExplore` scores every scoped chunk once: O(chunks in scope × terms) plus a sort. The target is under 100 ms for one topic over the 5,000-note editor corpus after the index exists. It is measured once by a `vitest` timing smoke, reported in Build notes and not gated.

**Benches.** P1–P3 must not regress (`npm run bench:editor:smoke`). Nothing in the rail or the editor render path changes, and `ExploreReturn` mounts only with its state.

**Bundle.** Initial-route growth must be ≤ 3,072 B over 169,325 B, so the ceiling is 172,397 B. The target is under 1,500 B.

- Eager: the route entry, `ExploreLink`, the pane link, the year phrases, `dates.ts`, `interval.ts` (moved, not new), `exploreOffer` and `exploreUrl.ts` (needed for `explorePath`).
- Lazy: `ExplorePage` and its children, `explore.css`, `runExplore`, the time-zone list and `ExploreReturn`.
- Update the baseline with `npm run bench:bundle -- --update "AI 04 (#42): …"` only if needed and justified.

## Validation

**Unit (Vitest):**

- `src/engine/interval.test.ts`: every D1 rule, all D14 boundaries, invalid input that does not run, and serialisation of tz, precision and `capturedNow`.
- `src/engine/dates.test.ts`:
  - import-record typing, the published-only import and the backdated import;
  - Markdown `sourceDates`, Glassbox-native notes and `dateUnknown`;
  - the Last modified origins;
  - day-precision placement in UTC, America/Los_Angeles and Pacific/Kiritimati (the risk case, documented).
- `src/engine/request.test.ts` (extend):
  - each year phrase, and "the 2019 budget" staying a topic;
  - a reversed year range (inverted) and a future year;
  - vocabulary tags, present and absent;
  - "last month" unchanged.
- `src/engine/explore.test.ts`:
  - the D7 pipeline: no pool cut, gate parity with `passesGate`, dedupe, both orders, tie-breaks and paging totals;
  - the partition invariant and the missing view;
  - compare split defaults and overlap;
  - `exploreOffer` cues and non-cues.
- **Eligibility parity:** `inScope` gives the same note set for a direct `StructuredRequest`, for `interpret("… between 2019 and 2021 #work", clock)` and for `toRequest(scope)`. Covered: DST, leap day, missing metadata, open bounds and a backdated import.
- `src/engine/exploreUrl.test.ts`: round-trip, junk parameters dropped, unknown basis dropped, and no throw.
- `src/document/envelope.test.ts`: `sourceDates` recorded, with `createdAt` unchanged from today.
- `src/engine/router.provenance.test.ts`: the disclosed `basisTime` change for a published-only import.

**App-level (`src/App.explore.test.tsx`, new):**

- an Ask answer for the spec example shows the offer link, and following it shows the filled, editable controls (AC2);
- Apply with an inverted range shows the error and leaves results unchanged (AC4);
- the basis option rules (D3);
- the missing view and "Back to dated results" restore the exact URL (AC6);
- Open source reveals the passage offset, and "Back to results" restores the URL and refocuses the card (AC9);
- a stale open;
- a workspace switch leaves `/explore` and does not show the other workspace's notes;
- excluded tags are never shown.
- `App.indexcost.test.tsx`: the D15 cases.

**Storybook.** `explore/*.stories.tsx` covers: no topic, dated results, no date constraint with Unknown dates, empty, invalid range, missing view, compare without overlap, compare with overlap, a disabled basis, and the dark theme. `npm run test:storybook` and `npm run build-storybook`.

**e2e (`e2e/explore.spec.ts`):**

- seed notes; ask the spec example; follow the link;
- edit To and Apply, then Back;
- compare periods, then open a source and return;
- keyboard-only: Tab through the scope, Apply, and jump to Period B;
- viewport checks at 480, 768 and 992 px for stacked and side-by-side groups in A then B order;
- `prefers-reduced-motion` emulation, and both themes.

**Gates:** `npm run check`, `npm run build`, `npm run bench:bundle`, `npm run test:e2e`, `npm run test:storybook`, `npm run eval:retrieval` (dev only) and `npm run bench:editor:smoke`.

## Non-negotiables

- Filters never replace the topic, and every filter kind is conjunctive.
- No per-note date substitution, ever. Import time and modification time are never Source created or Source published.
- One interval resolver and one eligibility function serve Ask, Explore, comparison periods and saved scopes.
- Invalid or ambiguous dates run nothing. Never unbounded, never the previous query.
- With a date constraint, undated notes are never in a dated group. Without one, they are never dropped and never placed in time.
- `ai-generated` and `no-ask` notes and deleted notes never enter a result set.
- No generated text, no belief or change language, and no percentages.
- The index is never built at boot, and the Explore UI is lazy.

## Out of scope

- Inferred event dates, belief timelines, summaries, and contradiction or change detection.
- More than two comparison periods, and named or saved Explore views beyond the URL and `Answer.explore`.
- Non-day precision (time-of-day filters) and fiscal or ISO weeks as phrases.
- Collections in natural language, and boolean tag logic other than any-of.
- Changes to the reading rail's grouping or dates.
- New AI 02 dev or held-out fixtures, a new baseline, the q030 semantics, and adjudicating the 49 drafts (all owner decisions; D14).
- Writing typed dates back into Markdown files.

## Open risks

1. **Day-precision placement far from the importer's zone.** A day-precision date is stored at 12:00 importer-local time, so viewing it in a zone more than 12 hours away can move it to the adjacent day. This is mitigated by reading its calendar date where possible. Fully fixing it needs AI 03 to store `YYYY-MM-DD` for day precision, which is a follow-up.
2. **Ask behaviour change (D2).** A published-only imported or Markdown note leaves Source-created ranges. This is honest, but visible, so the PR description must state it.
3. **Long scopes.** Scoring every chunk in a large scope is linear. If the timing smoke exceeds its target, add a per-topic result memo keyed on (index, scope). Do not reintroduce a pool cut.
4. **Vocabulary tags** can misread prose ("in my work notes" when `work` is also a topic word). The interpretation is always shown as editable chips and is reversible.
5. **False chronology remains.** A 2021 note can describe 2017. The `context` copy and record-date labels disclose this; nothing more can be done without event dates, which are out of scope.
6. **Eval coverage gap.** Until the owner adds `temporal-range` queries, year-range Ask behaviour is covered by unit fixtures only.

## Build notes

### What was built

- **Engine (eager, D15):**
  - `src/engine/interval.ts`: date-only bounds resolved in the scope's IANA zone through `Intl`, with an inclusive start and an exclusive start-of-next-day end. Handles DST, leap day and the year boundary.
  - `src/engine/dates.ts` and `src/provenance/dateKeys.ts`: typed per-note dates (created, published, modified), each with its origin and precision.
  - `src/engine/exploreOffer.ts`: the Ask offer cue.
  - `src/engine/exploreUrl.ts`: the URL writer only.
  - Year phrases and vocabulary tags in `request.ts`.
  - `sourceDates` in the envelope and import.
  - The `basisTime` change for published-only imports in `router.ts`.
- **Engine (lazy, loads with `/explore`):**
  - `explore.ts`: the pipeline, with eligibility, scope, rank, dedupe, chronological groups, the missing view, compare and overlap.
  - `exploreParse.ts`: the URL reader.
  - `exploreCopy.ts`: the page copy.
- **UI (lazy):** `src/components/explore/` contains `ExplorePage`, `ExploreFilters`, `AppliedScope`, `EvidenceGroup`, `PassageCard`, `ComparePeriods`, `MissingDatesNotice`, `ExploreReturn` and `explore.css`.
- **Wiring:**
  - `App.tsx`: the lazy `/explore` route; `ExploreReturn` above the panels when state carries `exploreReturn`; `handleExplore` and `handleOpenExploreNote`.
  - `ChatMessage`: an "See these passages across time" offer link.
  - `ChatPanel` and `ChatInput`: the pane link "Explore across time", which takes the typed text as the topic.

### Deviations

1. **Bundle growth.** The initial route grew by **+2,797 B gzip**, from 169,325 B to 172,122 B. That is under the 3,072 B ceiling but over the 1.5 KB target.
   - Everything still eager is required by D15: interval resolution, typed dates, the offer cue, the URL writer, the request/router changes and the link components.
   - To trim it, URL parsing moved to a lazy `exploreParse.ts`, page copy to a lazy `exploreCopy.ts`, and passage-status checks from App into `ExplorePage`.
   - Only `COPY.explore.offer` and `paneLink` stay eager.
2. **Page structure.** `ExplorePage` is a `<section>` labelled by its own h1, not a `<main>`, because the app shell already owns `<main>`. Group headings are h3 under the "Matching passages" h2.
3. **Cards.** Cards are `CandidateCard` `<li>`s, so Explore shares Ask's evidence states. `data-open-key` is on the Open button, which is the focus target on return.
4. **Offer and URL code.** `exploreOffer` is its own eager module, and the offer is attached in `route`. `runExplore` takes an object input, and the `inScope` options are `{ collections, records }`.
5. **Passage status on open (D11).** It is checked in `ExplorePage` through `ProvenanceContext`; App only navigates.
   - Deleted or excluded: nothing opens.
   - Changed: opens at offset 0 with `stale: true`.
   - In practice a stale open happens only when a note changes between render and click, because results recompute from the current notes.
6. **Copy decisions.**
   - A note with no authorship record shows "Authorship unknown".
   - A To-only label reads "through 2019".
   - "Clear filters" resets the draft, not the applied URL.
   - An unreadable typed date maps to "unsupported".
   - The help copy now lists the year phrases. Ask's filter labels are unchanged.
7. **Filters key.** The filters form is keyed by the scope without `capturedNow`. Otherwise the replace navigation that adds `at=` would remount it and lose typed input, a bug found by the index-cost test.
8. **Basis help.** The "Date based on" help text sits outside the `<label>`, so it is the select's description rather than part of its name. App and Storybook tests caught this.

### Known limitations

- Limitations 1–6 above still apply.
- `runExplore` over 5,000 synthetic notes takes **33.7 ms** in the timing smoke on a heavily loaded laptop (load around 50), so no per-topic memo was added.
- `ExplorePage.stories.tsx` drives the page through `MemoryRouter`. Its interaction stories cover the URL states, not cross-route returns; those are covered in App tests and e2e.

### Results

- **Typecheck:** `tsc -b` is clean.
- **Lint:** oxlint has 23 warnings, unchanged from baseline; no new warnings. Prettier `format:check` is clean.
- **Unit tests:** vitest has 154 files and 2,243 tests, all passing (`--no-file-parallelism --testTimeout=60000` because of machine load). Before this feature it had 149 files and 2,127 tests. New or extended files:
  - `interval.test.ts`: 19 tests.
  - `dates.test.ts`: 13.
  - `explore.test.ts`: 48.
  - `exploreUrl.test.ts`: 7.
  - `request.test.ts`: year phrases and vocabulary tags.
  - `envelope.test.ts`: +2.
  - `router.provenance.test.ts`: +2.
  - `App.indexcost.test.tsx`: the Explore case.
  - `App.explore.test.tsx`: 8.
  - `App.workspaceSwitch.test.tsx`: +1 (the switch leaves `/explore`).
- **Storybook:** `test:storybook` runs 13 files and 79 tests, all passing; `ExplorePage.stories.tsx` adds 12 stories, including two dark ones. `build-storybook` succeeds.
- **e2e:** `e2e/explore.spec.ts` has 8 tests:
  - the Ask link, then correcting To, then Back;
  - compare, then open from Period B, then Back to results with focus on the card;
  - keyboard only;
  - widths of 480, 768 and 992 px;
  - light and dark themes with reduced motion.

  The full Playwright suite passes (80 tests). No darwin snapshots changed.

- **Bundle:** `check-bundle` reports 172,122 B, which is +2,797 B; see deviation 1. The baseline was not updated.
- **Eval:** `eval:retrieval` (dev, 80 cases) is identical to the baseline:

  | Metric             | Value |
  | ------------------ | ----- |
  | Recall@5           | 0.738 |
  | MRR                | 0.682 |
  | False-answer rate  | 0.423 |
  | False-refusal rate | 0.452 |
  | Ambiguous answered | 0.583 |
  | Valid citations    | 1.000 |

  The gate is "Not evaluated" (exit 2), as it was before this change.

- **Bench:** `bench:editor:smoke --compare` against 818f261, measured on the same machine, passes:

  | Metric       | Base     | This branch | Change |
  | ------------ | -------- | ----------- | ------ |
  | P1-small p95 | 31.8 ms  | 32.2 ms     | +1%    |
  | P2 p95       | 152.9 ms | 113.9 ms    | −26%   |
  | P3a p95      | 134.3 ms | 149.2 ms    | +11%   |

  The IME "Escape" and "autosave" failures exist at the base too.

### Review fixes

1. **Maximum-date `at` crashed Explore.**
   - With `at=+275760-09-13T00:00:00.000Z`, `ceilingOf` produced an Invalid Date. The result was still "ok", so `toISOString` threw during render.
   - `parseExploreUrl` now treats an `at` as missing unless `atTime + 1 <= 8.64e15`, so now is captured instead.
   - `resolveInterval` returns `invalid` / `unreadable` when the ceiling or any bound is not finite.
   - Tests: `exploreUrl.test.ts` (rejects the edge value, keeps the value 1 ms below it), `interval.test.ts` (an unrepresentable ceiling is invalid) and `App.explore.test.tsx` (the URL renders results).
2. **From and To shared one bad-input flag.**
   - A valid edit to To cleared the flag set by an unreadable From. A partly typed field may never fire a change event.
   - `ExploreFilters` no longer tracks the flag in state. Apply reads `validity.badInput` from every date input of the range, or of each compare period, through `data-date-field`, and runs nothing if any is bad.
   - Tests: new `src/components/explore/ExploreFilters.test.tsx` (4 tests).
3. **Any "in/since/before NNNN" with NNNN ≥ 1900 was read as a year.**
   - "write it in 5000 words" and "postgres in 2030" became a future-date clarification.
   - A year phrase now matches only when `1900 <= y <=` the clock's current local year; otherwise the number stays in the topic. There is no future-year clarification.
   - The earlier test "hiring in 2030 is future" was intentionally replaced.
   - Tests in `request.test.ts`: both phrases, a future year inside a range, the current year, and the Los Angeles new-year local-year edge.

Every new test fails with its fix reverted (10 failures) and passes with it.

**Results after the fixes:**

- **Typecheck:** clean.
- **Lint:** oxlint has 23 warnings. Prettier is clean.
- **vitest:** 155 files and 2,255 tests pass.
- **e2e:** `e2e/explore.spec.ts` and `e2e/ask.spec.ts` pass (12 tests).
- **Bundle:** 172,193 B, which is +2,868 B and still under the 172,397 B ceiling. It grew 71 B because the year check needs the clock's local date in eager `request.ts`.
- **Eval:** `eval:retrieval` (dev) is identical to the baseline: Recall@5 0.738, MRR 0.682, false-answer 0.423, false-refusal 0.452, ambiguous answered 0.583, valid citations 1.000.
