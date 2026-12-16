# [AI · Walk 04/10] Explore a topic across time

**AI lane · Walk · Milestone 04 of 10 · Proposed**

![Proposed topic comparison shows applied work and source-created date filters, timezone and interval boundaries, attributed passages grouped by period, and a separate missing-date option.](images/ai-04.png)

*Static UI proposal, synthetic content. Compare dated passages while keeping the topic, timezone and missing dates in view.*

## Roadmap position

Proposed milestone, Walk, AI step 4 of 10. Prerequisites: [AI Step 1: Make Ask's retrieval more trustworthy](ai-01-trustworthy-retrieval.md) for faithful routing and [AI Step 3: Import archives without losing source provenance](ai-03-safe-archive-import.md) for source identity and dates. Reading order: previous [AI Step 3: Import archives without losing source provenance](ai-03-safe-archive-import.md), next [AI Step 5: Evaluate optional on-device semantic retrieval](ai-05-optional-semantic-retrieval.md). Neither embeddings nor generation is required.

## Goal

Let an owner find and compare dated writing about a topic without confusing record dates with when events happened or beliefs changed.

## User stories and example

- As a reader, I want topic and time filters applied together so that I can revisit the relevant period instead of all recent writing.
- As an owner, I want date provenance visible so that I do not mistake an import timestamp for the age of an idea.

Explicitly synthetic question: 'What did I write about asking for help between 2019 and 2021, only in work notes?' The result is a chronological set of attributed passages, not a generated account of personal development.

## Value proposition and investment case

Time turns isolated note search into longitudinal exploration. It makes a growing archive useful for preparing decisions and recovering context. The hypothesis is that visible topic-plus-time scope helps owners discover overlooked evidence. The risk is false chronology: a note written in 2021 may describe 2017, and unknown dates cannot be honestly placed in either period.

## Scope

In: explicit topic, start/end dates, date-field selection, tags/collections, chronological browsing, unknown-date treatment, and side-by-side period evidence. Out: inferred event dates, automatic belief timelines, generated summaries, semantic contradiction detection, and global changes to the reading rail. Preserve existing source-open navigation.

## Content and interaction contract

Expose editable 'Topic', 'From', 'To', 'Date based on', 'Tags', and 'Collections' controls plus 'Apply filters' and 'Clear filters'. Date options are 'Source created', 'Source published', and 'Last modified'. 'Source created' is the initial selection even when no eligible notes have that date; report the missing-date count and offer the separate missing-date view. Enable another date basis only when eligible notes have a usable value for it. Never substitute another date per note or silently change the selected basis. Display active scope, actual boundaries, and timezone near results. Only while a one-sided or bounded date constraint is active, use 'Undated notes are outside this date range' with an explicit option to inspect them separately. With no date constraint, include otherwise eligible unknown-date notes and label their date 'Unknown'; selecting a date basis alone does not filter them. Period comparison headings say 'Passages from \[period\]', never 'What you believed'. Empty state: 'No matching passages in this scope. Change the dates or remove a filter.'

## Acceptance criteria

1. Topic, date, tag, and collection filters combine conjunctively; filters never replace the topic. Multiple selected tags use a visibly labeled 'Match any selected tag' rule, and multiple collections follow the same rule.
2. Natural-language date interpretation becomes editable structured filters before or with results; the user can correct it without retyping the question.
3. Date-only inputs use the selected local timezone, inclusive start, and exclusive start of the day after the end date; equal start/end means one calendar day.
4. Invalid dates or an end before the start produce 'Choose an end date on or after the start date' and do not execute a different query.
5. Each result identifies the date field and its provenance; modification and import timestamps never masquerade as source publication dates.
6. Missing selected dates are excluded from one-sided or bounded date-filtered results and counted as unknown; with no date constraint, otherwise eligible unknown-date records remain included; a separate undated view cannot imply chronological placement. The separate view is labeled 'Missing \[selected date field\]' and keeps topic, tags, and collections unchanged; it includes only notes lacking a usable value for that field, not all notes outside the range. Show the selected date as 'Unknown', do not sort by an invented date, and provide 'Back to dated results' restoring the exact prior range. A missing publication date is not silently replaced by creation, modification, or import time.
7. When a date constraint is active, results sort chronologically with a stable identity-based tie break. Without a date constraint, preserve the declared result ordering and include unknown-date records without invented chronological placement; excluded or deleted notes never enter the result set.
8. Two chosen periods display separate evidence groups with their own filters, counts, and sources; overlaps are disclosed and not counted as independent evidence of change.
9. Opening a source reveals the cited passage or an explicit stale-source state, preserving the user's query and comparison context on return.
10. Keyboard users can change scope, inspect date descriptions, and move between comparison groups. At narrow widths groups stack in labeled order; both themes and reduced-motion preferences are respected.
11. Use the same structured query and interval resolver introduced in AI step 1 for typed filters, natural-language dates, comparisons, and saved scopes. Build local calendar boundaries in the declared timezone, not by adding fixed 24-hour milliseconds; serialize timezone, date precision, and captured clock with the executed scope. An invalid or ambiguous interpretation never falls back to an unbounded query.

## Proposed technical seams

Add a structured query/filter type shared between router and UI, a pure date-interval resolver with injected clock/timezone, and a filter stage before ranking. Consume typed dates and revision-aware references from [AI Step 3: Import archives without losing source provenance](ai-03-safe-archive-import.md). Extend existing result and source-open components rather than replacing the editor or rail. Persist the applied scope in saved conversations as data, not only prose.

## Engineering delivery contract

Use AI step 1's optional date constraint unchanged. For date-only inputs, From-only means \[start of From, unbounded), To-only means (unbounded, start of the day after To), and a bounded range means \[start of From, start of the day after To). An omitted endpoint is visibly unbounded; if both boundaries are absent, there is no date constraint and all otherwise eligible records, including unknown-date records, remain searchable. A selected date basis alone creates no filter. Clearing the last date bound restores that no-date-filter state. Supported bounded relative ranges resolve to finite endpoints; ambiguous or unsupported date words require clarification rather than becoming absent constraints. Creation, publication, modification, and import time remain separate fields. With an active one-sided or bounded constraint, missing selected-date notes are excluded and may be inspected separately with all non-date filters intact, but are never included in a dated group. Without a date constraint, show unknown dates honestly without inventing chronological placement or dropping records. This extends AI step 1 and consumes AI step 3 metadata; it introduces no model prerequisite.

## Validation and success measures

Use synthetic year-boundary, leap-day, daylight-saving, equal-day, unknown-date, backdated-import, and overlapping-period fixtures. Verify the same query produces identical eligibility through UI and engine paths. Proposed release targets: all boundary fixtures pass and no excluded notes appear; these are not measured current results. Add keyboard and responsive tests at 480/768/992px boundaries. Evaluate temporal queries separately in [AI Step 2: Measure retrieval quality and failure](ai-02-retrieval-evaluation.md), and collect any optional owner task judgments locally without telemetry.

Assert identical eligibility for direct structured requests and UI-interpreted requests across DST, leap day, missing selected metadata, open bounds, and a backdated import. Cover no-date queries including unknown-date records, From-only, To-only, bounded ranges, and clearing the last bound via controls or carried filters; ambiguous date words still clarify. Test that period overlap is disclosed instead of counted as independent evidence.

## Delivery boundary

A user can inspect dated evidence and compare two periods, but the app does not infer a personal belief trajectory. That distinction is a prerequisite for later idea interpretation.

---

Previous: [AI milestone 03 — Safe archive import](ai-03-safe-archive-import.md) · Next: [AI milestone 05 — Optional semantic retrieval](ai-05-optional-semantic-retrieval.md) · [All milestones](README.md#ai)
