# [AI · Run 09/10] Trace ideas and compare possible changes

**AI lane · Run · Milestone 09 of 10 · Proposed**

![Proposed owner-chosen delegation trail pairs attributed dated passages before a provisional comparison, with source links, private correction controls, missing-period disclosure and a separate unknown-date fragment.](images/ai-09.png)

*Static UI proposal, synthetic content. Compare two contexts without turning a possible tension into a claim about personal beliefs.*

## Roadmap position

Proposed milestone, Run, AI step 9 of 10. Prerequisites: [AI Step 4: Explore a topic across time](ai-04-evidence-across-time.md) for dated evidence, [AI Step 5: Evaluate optional on-device semantic retrieval](ai-05-optional-semantic-retrieval.md) for retrieval-provider capability, and [AI Step 8: Offer optional synthesis with claim-level citations](ai-08-optional-cited-synthesis.md) for the optional interpretation and citation contract. Reading order: previous [AI Step 8: Offer optional synthesis with claim-level citations](ai-08-optional-cited-synthesis.md), next [AI Step 10: Revisit saved questions on your terms](ai-10-controlled-rediscovery.md). Generation remains optional for each owner.

## Goal

Help an owner explore how a chosen idea appears across the archive and inspect possible differences without declaring what the person believes.

## User stories and example

- As an owner, I want an evidence trail for a specific idea so that I can revisit its contexts over time.
- As a reader, I want to challenge a suggested relationship so that the application does not turn a loose similarity into my personal narrative.

Explicitly synthetic scenario: compare passages about delegation from an early team and a later role. A passage favoring close review and another favoring autonomy may reflect different circumstances. Present 'Possible tension' with both contexts, not 'You contradicted yourself' or a definitive belief change.

## Value proposition and investment case

An archive becomes a thinking resource when it supports comparison, not just retrieval. This creates a differentiated use case for long-lived personal writing without pretending standard embeddings or generation are scientific novelty. The hypothesis is that inspectable comparisons help owners recover decision context. Risks include confirmation bias, overinterpreting gaps, and making sensitive personal inferences; constrain exploration to a user-chosen idea and make correction easy.

## Scope

In: user-initiated idea trails, time slices, recurring passages, candidate relationships, optional generated comparison, missing-evidence states, and local dismiss/correction annotations. Out: automatically profiling personality or beliefs, inferred mental-health labels, relationship surveillance, global knowledge graphs, automatic note rewrites, and declaring contradictions from similarity alone.

## Content and interaction contract

Entry: 'Explore an idea'. Inputs: 'Idea or question', 'Periods', and existing scope controls. Sections: 'Evidence trail', 'Related passages', 'Possible differences', and 'Gaps in the archive'. Every comparison is labeled 'Interpretation, review the sources'. For weak evidence use 'These passages may concern different situations'. For sparse periods use 'No matching evidence found in this period'; never 'You stopped thinking about this'. Actions: 'Open context', 'Not the same idea', 'Hide this comparison', and 'Reset my feedback'. Feedback is private curation, not model training or a correction to authored source text.

## Acceptance criteria

1. Exploration begins only with an owner-entered idea and explicit scope; the app does not proactively generate a personal profile or scan for sensitive inferred traits.
2. Each trail item retains a revision-aware source reference, typed date, and explanation of retrieval linkage; unknown dates appear separately rather than on a fabricated timeline.
3. Chronological order reflects selected source-record dates, not inferred dates of events or belief adoption; the date basis is visible throughout.
4. Retrieval-only mode shows grouped passages and editable periods without invoking generation. Generated relationship labels require synthesis consent and an explicit comparison action.
5. Every generated comparison claim cites the relevant passages on both sides where applicable; citations expose surrounding context and inherit the support/limitations contract from [AI Step 8: Offer optional synthesis with claim-level citations](ai-08-optional-cited-synthesis.md).
6. Different authorship, quotations within notes, negation, hypothetical statements, and changed circumstances are represented in evaluation fixtures; ambiguous evidence cannot be promoted to a definitive contradiction. For a possible tension, present two labeled passage panels with source title, selected date basis or 'Unknown', and surrounding-context access before any optional interpretation. Label embedded quotations 'Quoted within this note' when supported by explicit source markup; otherwise say 'Authorship unclear' rather than guessing who held the view. Provide 'Not the same idea' beside the pairing and explain that no conclusion about contradiction or personal belief is established. Both passage panels, retrieval-only trails, and optional comparison evidence carry authorship provenance and uncertainty from AI step 3. Questions about the owner's writing must not silently attribute other-author or unknown-author material to the owner; clarify scope or explicitly disclose the attribution limitation. Embedded quotations do not establish that the note's author held the quoted view. Preserve explicit quotation attribution and otherwise retain uncertainty; declarations are not verified identity.
7. Empty periods and uneven source counts remain visible. Missing retrieval results are never described as proof that an idea was absent or abandoned.
8. The owner can mark 'Not the same idea' or hide a comparison, inspect that feedback, and reset it. These actions change only derived views, not original notes, tags, or quotations. After hiding or rejecting a relationship, offer an immediate 'Undo' and a persistent 'Review hidden comparisons' entry within that trail. Show 'No visible comparisons' separately from 'No matching evidence' when curation hides all pairs, and retain access to underlying evidence.
9. Source edits, deletions, exclusions, and authorship metadata revisions invalidate affected trail items and comparisons; stale relationships cannot remain silently authoritative in saved trails.
10. Keyboard and screen reader users can navigate chronological groups, compare paired sources, and record feedback. Narrow layouts preserve labeled pairing rather than relying on spatial position or color alone.
11. If AI step 8 records a synthesis no-go, deliver retrieval-only trails under the same evidence/interpretation contract rather than inventing a model dependency. Optional comparisons are unavailable until their own gates pass; no generated relationship may be substituted by an unlabeled heuristic personal-belief claim. Persisted pairs include both source revisions and invalidate on either source change.

## Proposed technical seams

Introduce an idea-trail query model over structured filters and provider results, plus derived relationship records containing evidence IDs, revision dependencies, date basis, and interpretation status. Reuse claim/citation validation for optional prose. Store user curation separately from notes and generated text, scoped to the trail with explicit reset behavior. Do not make a new global semantic graph a prerequisite; grouped evidence and pairwise candidates suffice for this milestone.

## Engineering delivery contract

A chronology is a view over typed source dates, not a timeline of beliefs or events. Similarity proposes candidate passages only; visible source context and local owner curation determine which relationships remain useful. A saved trail records scope, retrieval/provider versions, evidence revisions, and feedback separately from authored notes. Show incomplete coverage, uncertain authorship, and removed evidence without filling gaps with a biography.

## Validation and success measures

Use synthetic recurring-idea, quotation-versus-authorship, sarcasm/negation, different-context, long-gap, and truly conflicting-passage fixtures. Proposed release targets: zero definitive belief-change claims in ambiguity fixtures and no comparison surviving invalidated evidence without a stale warning. Extend human evaluation to relationship appropriateness and missing counterevidence; report disagreement, not just citation counts. Optional owner judgments remain local. Measure usability through completion of an evidence-inspection task, with no tracking added.

Run the full trail inspection and feedback task with all models disabled, then repeat applicable interpretation tests only on a gate-approved local model. Carry AI step 3's owner-authored, declared other-author, unknown-author, and explicitly attributed quotation fixtures through pairing and optional interpretation. Edit one side of a saved pair, change only its authorship in a metadata-only revision, reconnect a stale replica, remove the other side, and clear feedback; no stale attribution or interpretation may return as current.

## Delivery boundary

Deliver an owner-controlled exploration aid, not a biography or authority on personal consistency. [AI Step 10: Revisit saved questions on your terms](ai-10-controlled-rediscovery.md) may reuse these trails for rediscovery only within the owner's explicit scope and consent.

---

Previous: [AI milestone 08 — Optional cited synthesis](ai-08-optional-cited-synthesis.md) · Next: [AI milestone 10 — Controlled rediscovery](ai-10-controlled-rediscovery.md) · [All milestones](README.md#ai)
