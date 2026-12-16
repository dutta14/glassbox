# [AI · Walk 07/10] Keep Ask responsive as archives grow

**AI lane · Walk · Milestone 07 of 10 · Proposed**

![Proposed writing canvas remains usable beside separate keyword-ready and semantic-preparation states, illustrative coverage counts, current corpus revision, partial results, and a complete keyword-search action.](images/ai-07.png)

*Static UI proposal, synthetic content. Keep writing while search distinguishes saved notes, complete keyword coverage and partial semantic preparation.*

## Roadmap position

Proposed milestone, Walk, AI step 7 of 10. Prerequisites: [AI Step 2: Measure retrieval quality and failure](ai-02-retrieval-evaluation.md) for reproducible measurements, [AI Step 3: Import archives without losing source provenance](ai-03-safe-archive-import.md) for revision/deletion identity, and [AI Step 5: Evaluate optional on-device semantic retrieval](ai-05-optional-semantic-retrieval.md) for provider and model lifecycle contracts. Reading order: previous [AI Step 6: Ask follow-ups with visible context](ai-06-visible-follow-up-context.md), next [AI Step 8: Offer optional synthesis with claim-level citations](ai-08-optional-cited-synthesis.md); conversational retrieval is not a scaling prerequisite.

## Goal

Keep reading, editing, and asking responsive while a large local archive is indexed and searched, with honest coverage and recovery states.

## User stories and example

- As an owner with years of writing, I want search preparation to avoid freezing the editor so that archive intelligence does not disrupt writing.
- As a reader, I want progress, cancellation, and trustworthy coverage so that a partial index does not look complete.

Explicitly synthetic scenario: import a generated corpus of 10,000 notes and 100,000 lexical chunks, edit one note while indexing, then submit and replace a query. Those sizes are proposed validation fixtures, not a claim about current capacity.

## Value proposition and investment case

Scale makes the earlier capabilities usable on a meaningful archive. It also protects the notes-first experience from model and indexing costs. The hypothesis is that predictable responsiveness matters more than a faster isolated query benchmark. The risk is a complex cache that returns stale evidence; correctness, versioning, and recoverability take precedence over avoiding rebuilds.

## Scope

In: worker-based indexing/search, incremental updates, rebuildable persistent indexes, revision/model invalidation, cancellation, progress, quota handling, capability limits, and published performance methodology. Out: cloud compute, unlimited archive claims, background browser execution guarantees, concurrent semantic indexing on unsupported hardware, and storage migrations that rewrite authored Markdown.

## Content and interaction contract

Show 'Preparing search: \[indexed\] of \[eligible\] passages', 'Search ready', or 'Search index needs rebuilding'. Controls: 'Pause indexing', 'Resume indexing', and 'Rebuild search index'. A degraded state says 'Search coverage is incomplete' with counts and a route to complete covered lexical search where possible. Quota copy: 'Not enough local storage for this index. Your notes have not been removed.' If complete retrieval is unavailable, state that explicitly instead of presenting partial results as exhaustive. Keep writing enabled during preparation; source save state remains distinct from derived-index state.

## Acceptance criteria

1. Index construction and retrieval computation run outside the UI thread through a worker contract on supported browsers; the editor remains usable during indexing and model work.
2. Revision-keyed updates reprocess changed chunks and remove deleted/excluded chunks; unchanged notes do not trigger a full archive rebuild.
3. Persistent indexes include schema, corpus revision, provider, tokenizer/chunker, and model/configuration versions; incompatible records rebuild rather than being silently reused.
4. Interrupted persistence or a corrupt index can be discarded and rebuilt without changing notes, collections, conversations, or source metadata.
5. Query IDs and corpus revision checks prevent cancelled, superseded, or stale worker replies from replacing newer results; note deletion is honored even during an in-flight query.
6. Pause stops dispatching new indexing batches; cancellation interrupts at documented bounded work boundaries and does not mark unprocessed content as indexed.
7. Quota failure or worker failure produces a visible recoverable state and a declared lexical fallback/coverage limit; no remote fallback or silent content dropping occurs. Keep source-save status, lexical-index status, and semantic-index status distinct. For each active result set show the provider, covered/eligible count, and corpus revision or update state. If results are incomplete, label them 'Partial results' adjacent to the results heading and offer a named complete lexical search only when it is actually available; otherwise offer wait/resume/rebuild without claiming completeness. Never retain edited, deleted, or excluded passages merely to fill the previous result list.
8. The proposed lexical release envelope is 10,000 notes/100,000 chunks. Any smaller supported embedding envelope is independently measured, stated in the UI, and never conflated with full lexical coverage.
9. Proposed reference-device targets are p95 warm lexical query time at or below 500 ms and p95 input-to-visible-editor-update at or below 100 ms during indexing; publish raw runs, hardware, browser, corpus, and failed targets rather than claiming universal performance.
10. Cold build time, warm/cold search time, incremental update time, cancellation latency, and peak memory are reported across at least two declared device classes. Embedding metrics remain separate from lexical metrics.
11. Expose status changes in a polite live region without moving focus. Announce start, pause, completion, cancellation, and failure once; expose numerical progress accessibly but throttle intermediate announcements to meaningful milestones rather than every chunk. Use an indeterminate indicator with a textual reason when the total is unknown. A pending query can be cancelled independently of indexing, and cancellation leaves a clearly labeled previous result set rather than a false new success.
12. Enforce a declared per-provider resource envelope using note/chunk counts and input volume, not count alone; include memory/working-set observations and storage needs. On reference devices, cancellation acknowledges within a proposed one-second UI target while any uninterruptible backend batch finishes or its isolated worker is terminated. Never publish an unmeasured cancellation or memory guarantee; a failed target requires smaller bounded batches, a smaller declared envelope, or deferral.

## Proposed technical seams

Replace App.tsx's synchronous full-index build/route path with a typed worker client, revision-aware index coordinator, and persistent derived-cache adapter, preferably using browser storage suited to rebuildable binary/index data. Source persistence remains behind existing storage backends. Define worker restart and cache migration boundaries. Avoid transferring the whole archive on every keystroke or notes-array identity change; use explicit note deltas. Revalidate returned evidence against current revisions before display.

## Engineering delivery contract

Treat the 10,000-note/100,000-chunk corpus as a lexical target with a documented length distribution, not support for arbitrarily large individual notes. Before sign-off publish exact hardware/browser, corpus checksums, chunk/text limits, peak-memory measurement method or proxy limitation, and pass/fail results. Define lexical and model envelopes separately. Worker requests carry request ID, query version, corpus/index generation, provider, and consent version; revalidate note revision/exclusion at commit. A retry or cache rebuild never changes source storage and never revives a cancelled generation. Where workers or required storage are unsupported, keep the declared retrieval-only envelope and report limits honestly rather than promising complete large-corpus support.

Treat authorship metadata revision as part of evidence generation even when text/vector fingerprints are unchanged. Metadata-only changes invalidate downstream evidence and stale worker replies; refreshed context retains the declared author, classification, provenance, quotation attribution, and uncertainty.

## Validation and success measures

Use licensed/synthetic corpus generators with reproducible seeds and realistic length variation, not repeated identical paragraphs alone. Test crash/restart, forced quota failure, reconnect deletion, model swap, edits during build, stale responses, and offline rebuild. Run browser performance traces with scripting/interaction measures and report memory limitations honestly. Proposed correctness target: zero stale/deleted citations in race fixtures. Performance targets require a named release reference device before sign-off, not an assumed user hardware minimum.

Run two device classes with realistic variable-length synthetic corpora, oversized single-note input, forced worker termination, concurrent source deletion, and quota pressure. Separate editor interaction p95 from search p95 and indexing duration. Verify each stale completion is discarded even when it arrives after a successful retry.

## Delivery boundary

Deliver a measured supported envelope and safe degradation. Run-phase synthesis depends on this work because a usable local model feature cannot monopolize the reading and writing interface.

---

Previous: [AI milestone 06 — Visible follow-up context](ai-06-visible-follow-up-context.md) · Next: [AI milestone 08 — Optional cited synthesis](ai-08-optional-cited-synthesis.md) · [All milestones](README.md#ai)
