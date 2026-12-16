# [AI · Crawl 01/10] Make Ask's retrieval more trustworthy

**AI lane · Crawl · Milestone 01 of 10 · Proposed**

![Proposed Glassbox Ask pane distinguishes Amazon as employer from a pickup location, with attributed candidate excerpts and separate Open source and Search this meaning actions beside the reading canvas.](images/ai-01.png)

*Static UI proposal, synthetic content. Inspect candidate passages before choosing which meaning to search.*

## Roadmap position

Proposed milestone, Crawl, AI step 1 of 10. Prerequisites: none. Reading order: next [AI Step 2: Measure retrieval quality and failure](ai-02-retrieval-evaluation.md); that order is not a dependency. This issue is independently deliverable against the current app.

## Goal

Help a reader distinguish a relevant passage, an uncertain match, and missing evidence instead of treating lexical overlap as an answer.

## User stories and example

- As an archive owner, I want my question searched faithfully so that incidental word overlap does not masquerade as an answer.
- As a reader, I want to inspect a match and its limitations before drawing a conclusion.

Explicitly synthetic example: a note saying 'I left a package at the Amazon pickup counter' must not answer 'Why did I leave Amazon?' A quotation can be authentic while answering the wrong question.

## Value proposition and investment case

Reliable refusal is foundational to an evidence-first AI application. More fluent answers would amplify today's routing and relevance errors. The investment hypothesis is that understandable uncertainty earns repeat use better than confident but irrelevant excerpts. The risk is excessive refusal; evaluate missed useful passages alongside wrong answers, rather than optimizing either alone.

## Scope

In: candidate eligibility, command-versus-question routing, composable topic/date intent, bounded relative dates, uncertainty states, and honest relevance explanations. Out: embeddings, generation, broad temporal browsing, model downloads, editor changes, and claiming that deterministic rules understand every question. Preserve retrieval-only operation without a network or GPU.

## Content and interaction contract

Use 'Matching passages', not 'Your answer', for retrieved excerpts. For keyword search, explain 'Match strength reflects shared terms, not factual correctness.' Replace confidence-like percentages with a qualitative match explanation; never imply a calibrated probability. Empty results say 'No matching passages found in this scope. Try different wording or change the filters.' This reports the retrieval outcome, not proof that supporting evidence is absent from the archive. Ambiguity says 'Which meaning did you intend?' with selectable candidate contexts and 'Search again'. Reserve application help for an explicit Help control or unambiguous command; ordinary questions mentioning help remain searchable. Keep source-open behavior, visible keyboard focus, and announced result/status changes. Controls must work without hover and in both themes.

## Acceptance criteria

1. The synthetic Amazon package fixture is not presented as an explanation for leaving an employer; refusal or a clearly labeled candidate-selection state is acceptable.
2. 'What did I write about asking for help?' performs archive retrieval, while the explicit Help action still opens application help.
3. 'Postgres recently' retains the Postgres topic and displays the actual applied recent-date interval; unrelated recent notes are excluded.
4. With an injected local clock and timezone, 'yesterday' includes only the previous calendar day, using an inclusive start and exclusive end; today's and future records are excluded.
5. For the keyword provider, every candidate is evaluated against the established TF-IDF score and distinct-term coverage eligibility rules before choosing an eligible result; a failing first-ranked candidate does not hide an eligible second candidate.
6. Multiple plausible meanings produce inspectable alternatives or a clarifying question, never a statement that the app knows the intended meaning. Label each candidate context with its source title and a short unmodified excerpt. Opening a candidate only opens its source; a separate 'Search this meaning' action applies the selected context as visible, editable scope and reruns retrieval. 'Search again' restores the preserved question for editing. Neither action converts an uncertain match into a supported answer automatically.
7. A no-match result preserves the submitted query, offers revision, and does not display the nearest failed candidate as an answer.
8. Relevance disclosure separates matched terms, source provenance, and known limitations; quoted source text remains unchanged. When AI step 3's metadata is available, retrieval and citation context carry authorship provenance and uncertainty. Legacy unknown-author records remain eligible for ordinary search; archive membership never establishes owner authorship. Self-attribution questions clarify scope or explicitly disclose other-author/unknown-author limitations, without silently filtering ordinary search. This consumes later metadata when available, not a new prerequisite for AI step 1.
9. Keyboard and screen reader users can submit, inspect uncertainty, open a source, and retry without focus being lost; narrow layouts remain usable.
10. Existing reading, writing, collections, saved conversations, and offline lexical retrieval continue to work without enabling new capabilities.
11. Execute a structured request containing the preserved raw question, topic, explicit command kind, filters, and an optional date constraint. A date constraint records its typed date basis, timezone, precision, captured clock, and half-open interval with explicit optional endpoints. Require finite endpoints for supported language that denotes a bounded range. An absent date constraint searches all otherwise eligible records, including records with unknown dates; one-sided ranges apply only their declared bound and exclude records lacking the selected date. Clearing the last date bound restores the no-date-filter state. Unsupported or ambiguous date language requests clarification and must not be treated as an absent constraint or silently broadened search. This minimal contract belongs to this step; AI step 4 extends its controls and temporal browsing rather than becoming a prerequisite.
12. For the keyword provider, apply scope before ranking and evaluate TF-IDF score and distinct-term coverage independently for every candidate in the declared candidate pool before selection. Record each rejection reason; never gate the entire pool on the top candidate. Keep the existing top-five pool and threshold values initially, state that pool's recall limit, and test a rejected first candidate alongside an eligible second candidate. Scope-before-ranking applies to every provider; other providers declare their own candidate and eligibility policies in AI step 5.

## Proposed technical seams

Change pure engine routing and candidate selection around src/engine/router.ts, tfidf.ts, tokenize.ts, and copy.ts; represent result kind and refusal reason explicitly rather than inferring them from display copy. Inject a clock for date tests. Keep query interpretation separate from ranking and presentation. For the keyword provider, retain the current TF-IDF 0.15 score and 0.5 distinct-term coverage thresholds initially; changing thresholds requires separate evaluation evidence, not an unexplained tuning patch.

## Engineering delivery contract

Use a captured local clock for each request. Proposed default: 'recently' means the past 30 local calendar dates including today; display the actual interval and apply a captured-now ceiling to timestamped records so future-dated sources do not leak in. Date-only records use calendar-day precision and disclose that precision. 'Yesterday' remains exactly the previous local calendar date, not the previous 24 hours. An exact application command such as '/help' is separate from prose containing 'help'. Keep candidate eligibility, retrieval rank, and human answer-support judgment separate; term thresholds cannot prove that a passage answers a why-question. An overlap trap may safely refuse or request a meaning rather than pretending a general intent classifier can resolve every case.

## Validation and success measures

Add deterministic synthetic fixtures for all five confirmed failures, ambiguous employer/place meanings, empty archives, and boundary dates including daylight-saving changes. Proposed release target: every named regression passes and no existing retrieval-contract fixture regresses without an explained intentional change. Measure false answers and false refusals separately through [AI Step 2: Measure retrieval quality and failure](ai-02-retrieval-evaluation.md) when available. Coordinate a baseline snapshot before tuning without making that harness a prerequisite for fixing verified defects. No telemetry or personal archive publication.

Test the structured request as well as result text for the five named failures, DST boundaries, an ambiguous relative date, and a passing keyword runner-up. Include no-date queries retaining unknown-date records, From-only and To-only filters, bounded intervals, and clearing the last date bound through the same engine/UI contract. Unsupported or ambiguous date words must clarify, never become a no-date query. Verify that every independent candidate decision is inspectable and that clarification never silently broadens scope.

## Delivery boundary

Ship the corrected retrieval contract and its limitations, not a promise of semantic understanding. Crawl exits only after known failures are reproducible and fixed; later model work must preserve these uncertainty and fallback guarantees.

---

Next: [AI milestone 02 — Retrieval evaluation](ai-02-retrieval-evaluation.md) · [All milestones](README.md#ai)
