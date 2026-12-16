# [AI · Crawl 02/10] Measure retrieval quality and failure

**AI lane · Crawl · Milestone 02 of 10 · Proposed**

![Proposed contributor-local evaluation report shows illustrative revisions, metric denominators, answer and refusal errors, an irrelevant Amazon quotation, release limitations and reproduction details.](images/ai-02.png)

*Static UI proposal, synthetic content. A proposed local contributor report makes illustrative ranking gains and answer failures inspectable.*

## Roadmap position

Proposed milestone, Crawl, AI step 2 of 10. Prerequisites: none. Reading order: previous [AI Step 1: Make Ask's retrieval more trustworthy](ai-01-trustworthy-retrieval.md), next [AI Step 3: Import archives without losing source provenance](ai-03-safe-archive-import.md). Capture the existing revision before tuning; the numbered order does not require waiting for AI step 1 to ship.

## Goal

Make retrieval investment decisions from reproducible evidence about useful matches, wrong answers, and missed answers rather than impressive demos.

## User stories and example

- As an archive owner, I want relevance claims backed by inspectable tests so that I understand what Ask is likely to miss.
- As a contributor, I want a repeatable comparison so that a ranking change cannot quietly trade away safety.

Explicitly synthetic example: pair an archive entry about leaving an employer with an entry about leaving a parcel, then label which passages support a reason-for-departure question. Include intentionally unanswerable questions, not just questions written to match the corpus.

## Value proposition and investment case

This creates the decision system for a powerful AI app. It allows lexical, semantic, conversational, and generated approaches to compete on user outcomes. The hypothesis is that a modest trustworthy benchmark prevents more waste than premature model optimization. The risk is benchmark overfitting or evaluator agreement being mistaken for universal correctness; publish scope and disagreement rather than a single quality score.

## Scope

In: privacy-safe fixtures, relevance/answerability labels, development and sealed held-out partitions, versioned baseline reports, failure taxonomy, and a release gate. In: owner approval for a repository code license and separately documented dataset redistribution rights. Out: uploading personal archives, telemetry, crowdsourcing private notes, scientific novelty claims, or selecting the winning retrieval algorithm here.

## Content and operating contract

Use report headings 'Corpus and revision', 'Ranking quality', 'Answer and refusal errors', 'Known limitations', and 'Reproduce this run'. Every fixture declares 'Synthetic' or its specific license and attribution. Reports distinguish 'No supporting passage', 'Wrong selected passage', 'Missed supporting passage', and 'Needs human judgment'. A local evaluation failure must print the affected case IDs and a nonzero exit status, without dumping private note content. Optional owner judgments stay local unless separately authorized for release.

## Acceptance criteria

1. A versioned corpus manifest records fixture provenance, permitted uses, query IDs, relevance labels, answerability, date semantics, and partition membership.
2. The initial proposed fixture target is at least 120 questions across answerable, unanswerable, ambiguous, temporal, paraphrase, and overlap-trap categories; these are release targets, not existing coverage claims.
3. A proposed 80/40 development/held-out split keeps near-duplicate questions and source-note families together; tuning never reads held-out labels as development feedback.
4. A baseline report pins the app commit, corpus checksum, runner settings, and runtime before retrieval tuning; if fixes already landed, reproduce the parent revision and report both.
5. Reports include Recall@5, reciprocal rank, false-answer rate on unsupported questions, false-refusal rate on answerable questions, and category denominators; unsupported metric definitions cannot be hidden behind a composite score. Each reported metric shows its numerator, denominator, direction of improvement, and comparison revision. A category with no eligible cases displays 'Not evaluated', never zero errors or a passing quality claim; a gate that needs that category remains unevaluated.
6. Human judgments use a written rubric separating relevance, provenance fidelity, and answer support; disputed labels remain visible and are adjudicated before gating a release.
7. The proposed initial regression gate permits no new unsupported-answer cases and no loss of more than one previously retrieved supported case without explicit review; small-sample limitations are stated.
8. A clean documented command reproduces deterministic baseline results; stochastic evaluations record seeds, repeat counts, and variation rather than asserting exact determinism.
9. CI uses only redistributable fixtures, never discovers or reads a contributor's archive, and reports missing fixture licenses as an actionable failure.
10. Code and dataset licensing decisions require owner approval; absent approval, public fixture distribution is blocked explicitly, not assigned an assumed license.
11. Keep machine-checkable source/citation validity separate from human-reviewed claim support in the schema and report. A resolvable source ID or exact quotation is not a support label. A release slice without adjudicated examples, required rights, or baseline inputs is 'Not evaluated' and cannot pass through an empty denominator.

## Proposed technical seams

Add a headless evaluation entry point around pure engine functions with a retrieval-adapter interface, fixture manifests, machine-readable results, and a readable failure report. Keep benchmark code independent of UI state and storage backends. Future adapters can supply BM25, dense retrieval, and synthesis evaluations without redefining historical metrics. Protect held-out access through release procedure and dataset versioning, acknowledging that a public repository cannot technically conceal public labels.

## Engineering delivery contract

The baseline must remain pinned to its original revision even when independently delivered AI step 1 fixes land. Each subsequent quality decision names the accepted comparator and reports both improvement and new failures. The held-out split is a procedural release boundary in a public repository, not a secrecy guarantee; log label exposure and replace a compromised release set before another tuning round. Owner approval of a code license does not license imported writing, fixtures, model weights, or inference dependencies. Record each applicable license/attribution separately and block only the affected distribution until approved.

## Validation and success measures

Test metric calculations on tiny hand-checkable corpora, partition leakage detection, missing licenses, reproducibility, and a deliberately bad ranker that must fail the gate. Proposed success target: another contributor can reproduce the baseline from documented inputs without archive access. Record limitations for English-only fixtures and short synthetic notes; do not generalize to every language or archive size.

Include a fake-but-parseable citation, an authentic irrelevant quote, an absent required category, and an intentionally bad eligible-candidate selector. Each must fail its applicable gate for the correct reason; none can be counted as supported because parsing succeeded.

## Delivery boundary

Deliver a decision instrument and baseline, not a claim that current retrieval is accurate. Unapproved licensing is a publication gate with an owner decision, not a reason to invent rights. [AI Step 5: Evaluate optional on-device semantic retrieval](ai-05-optional-semantic-retrieval.md) and [AI Step 8: Offer optional synthesis with claim-level citations](ai-08-optional-cited-synthesis.md) require this evaluation contract before capability claims.

---

Previous: [AI milestone 01 — Trustworthy retrieval](ai-01-trustworthy-retrieval.md) · Next: [AI milestone 03 — Safe archive import](ai-03-safe-archive-import.md) · [All milestones](README.md#ai)
