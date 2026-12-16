# [AI · Walk 05/10] Evaluate optional on-device semantic retrieval

**AI lane · Walk · Milestone 05 of 10 · Proposed**

![Proposed semantic-search setup remains off with unknown model costs and a disabled download action; a separately labeled future-result preview shows a delegation paraphrase and distinct semantic and keyword contributions.](images/ai-05.png)

*Static UI proposal, synthetic content. Preview semantic discovery while keyword search remains available and model setup awaits informed consent.*

## Roadmap position

Proposed milestone, Walk, AI step 5 of 10. Prerequisites: [AI Step 1: Make Ask's retrieval more trustworthy](ai-01-trustworthy-retrieval.md) for uncertainty, [AI Step 2: Measure retrieval quality and failure](ai-02-retrieval-evaluation.md) for evaluation, and [AI Step 3: Import archives without losing source provenance](ai-03-safe-archive-import.md) for provenance and invalidation. Reading order: previous [AI Step 4: Explore a topic across time](ai-04-evidence-across-time.md), next [AI Step 6: Ask follow-ups with visible context](ai-06-visible-follow-up-context.md); AI step 4 is useful context, not a prerequisite.

## Goal

Find relevant ideas expressed with different words while preserving a complete, dependable lexical search experience.

## User stories and example

- As an owner, I want conceptually related passages so that I do not have to remember my original phrasing.
- As a privacy-conscious reader, I want to choose whether a local model is downloaded and used.

Explicitly synthetic example: 'When did I struggle to delegate?' may retrieve a passage about repeatedly checking a colleague's work, while still showing why that passage may or may not answer the question.

## Value proposition and investment case

Paraphrase retrieval extends the archive beyond keyword recall and enables later conversational exploration. It is an investment only if measured relevance gains outweigh new false matches, download cost, and device constraints. No embedding technique is claimed as novel. A valid outcome is a documented no-go for dense retrieval if a simpler lexical candidate performs as well.

## Scope

In: compare current TF-IDF, a BM25 candidate, local dense retrieval, and hybrid fusion; select a measured candidate; consented local model lifecycle; explicit capability and coverage states. Out: remote inference, API keys, generated answers, automatic downloads, model training on personal writing, and enabling semantic search by default.

## Content and interaction contract

Default mode: 'Keyword search'. Optional control: 'Enable on-device semantic search'. Before consent, show the selected model/version, license, download origin, actual estimated download/storage size, supported runtime, and 'Your notes stay on this device for search. Downloading model files requires a network connection.' Actions: 'Download and enable' and 'Keep keyword search'. Retrieval/storage being local must not become an absolute no-network claim for note images. During setup show 'Downloading', 'Building semantic index', and cancel actions. Failure: 'Semantic search is unavailable. Keyword search is still available.' Result disclosure distinguishes keyword evidence from semantic similarity; neither is a correctness probability.

Use 'Keyword search' as the user-facing name for lexical retrieval throughout this roadmap. A fallback to keyword search is explicit and labeled; it never sends the question or notes to a remote provider.

## Acceptance criteria

1. A fresh profile performs keyword retrieval without fetching model assets, requiring GPU support, or requesting an API key.
2. An evaluation report compares all four candidates on the same versioned development and held-out partitions, with settings and model licenses recorded.
3. Proposed release targets are at least a 10 percentage-point Recall@5 gain on the held-out paraphrase slice and no new unsupported-answer cases against the accepted baseline; report denominators and uncertainty. Missing either target blocks release of that candidate as an optional retrieval capability, not keyword search. Passing the targets does not enable semantic search by default or replace keyword search.
4. Model download and execution require an explicit opt-in after resource disclosure; declining or cancelling leaves the prior lexical experience usable. Before starting, distinguish network download size, persistent local storage, and estimated working memory; label estimates and unknown values honestly. Show lexical availability throughout setup. After consent, downloading, checking assets, indexing, ready, paused/cancelled, and failed states each expose the next available action. A retry of the same consented artifact is explicit; a changed model, download origin, or materially changed resource requirement requires renewed disclosure and consent, never a silent substitution.
5. Capability detection and a small local probe happen before full indexing; unsupported browsers, unavailable accelerators, and out-of-memory failures offer lexical fallback without a remote provider.
6. Model assets and derived vectors are versioned by model/configuration and note revision; edits, deletions, exclusions, or model changes invalidate incompatible entries. Authorship metadata revisions invalidate affected evidence/index records even when passage text and vectors are unchanged; refreshed retrieval and citation context carry authorship provenance and uncertainty without dropping legacy unknown-author records from ordinary search.
7. Partial semantic coverage is labeled with indexed/eligible counts. The app never presents a partial index as an exhaustive search; lexical retrieval continues over all eligible notes.
8. Download interruption, integrity failure, quota exhaustion, and offline restart have explicit retry/cancel behavior; incomplete assets are not treated as ready.
9. 'Disable semantic search' stops future semantic work. 'Remove downloaded model and semantic index' removes its local assets without changing notes or the lexical index. Disabling cancels or stops dispatching current semantic work at a documented boundary and labels retained assets as inactive. Removing assets first stops that work and confirms deletion or reports the specific cleanup failure; it must not claim storage was freed before removal succeeds.
10. Retrieved results retain passage-level source navigation and limitations. Strong vector similarity alone cannot bypass the answer/refusal contract or establish factual support. Before held-out evaluation, each provider declares its candidate pool and eligibility/abstention policy. The existing TF-IDF score threshold, distinct-term-coverage threshold, and top-five candidate pool are not automatically inherited by other providers. A semantic candidate must not be rejected solely because it fails the keyword provider's term-coverage threshold. Shared scope, provenance, uncertainty, and answer-support requirements still apply; semantic similarity is not factual support. Hybrid results disclose provider contributions and eligibility separately.
11. Serve the pinned inference runtime, worker code, and approved model assets through first-party, app-controlled distribution; do not execute runtime code from a CDN or model repository. A consented asset loader may fetch only the approved origin/manifest and verify the declared hashes before activation. Inference itself has no network access, telemetry, tools, or source-write path; enforce the boundary with a worker-specific network policy and test it, not only a prompt instruction.
12. Before optional release, record an initial measured envelope for eligible notes/chunks, text volume, model memory, and supported browser/device classes. Large imports may exceed that envelope, but keyword coverage must remain explicit and complete where supported. AI Step 7 expands throughput/persistence later and is not a hidden prerequisite for this bounded first release; exceeding a limit prompts a scoped choice or disables semantic work instead of silently sampling the corpus.

## Proposed technical seams

Introduce a retrieval-provider interface around the pure lexical engine, versioned embedding records keyed by revision-aware chunk IDs, a model capability/consent service, and an isolated local inference adapter. Rank fusion should be inspectable and testable, not an undocumented score sum. Use bounded batches, cancellation, and progress now; [AI Step 7: Keep Ask responsive as archives grow](ai-07-responsive-archive-search.md) owns large-archive worker/persistence performance. Define the initially supported archive envelope honestly rather than assuming later scaling is already implemented.

The provider interface records predeclared candidate-pool, eligibility, abstention, and contribution policies separately from shared scope/evidence/support controls. Record policy versions before held-out evaluation; keyword thresholds and pool remain unchanged unless separately approved evaluation evidence justifies a change.

## Engineering delivery contract

The consented loader and the inference worker are distinct boundaries. Transfer verified local assets into a restricted inference environment; prohibit arbitrary fetch, XHR, WebSocket, beacon, remote imports, automatic model repository fallback, and runtime telemetry there. Asset acquisition is the only consented model-network operation. Externally hosted note images remain a separate reading-surface caveat, not an exemption for inference egress. Pin model/tokenizer/runtime/chunker/configuration versions and licenses; allow only reviewed artifacts and renew consent when origin, model, or resource terms change. Each setup, indexing, and query operation carries an operation ID, corpus revision, and consent version; recheck these before publishing cache state or results. Cancelled, superseded, or revoked operations cannot mark a model ready, restore removed assets, or publish stale matches. This bounded lifecycle safety ships here rather than waiting for AI step 7. Model-weight terms, dependency code licenses, benchmark data rights, and the project's own code license each need their applicable owner/release approval. If any boundary or quality gate fails, retain keyword retrieval and the evaluated no-go outcome. AI Step 6 needs the provider/capability decision, not a mandatory dense model.

## Validation and success measures

Run offline and blocked-network inference tests after a consented download, fresh-profile no-download checks, interrupted lifecycle tests, and source invalidation tests. Measure cold/warm query time, indexing time, and memory on named hardware with corpus/model checksums; set a supported envelope from measurements instead of inventing universal latency. Use only synthetic or licensed evaluation content. No telemetry is added.

After an approved download, deny network access and exercise cold/warm inference, restart, model removal, cancellation, and quota failure. Attempt network access from the inference worker and verify denial. Inspect all outgoing requests during setup/search to ensure no query, note, vector, or transcript is transmitted. Use synthetic fixtures only. Verify a fresh profile never starts acquisition. Under the predeclared semantic policy a relevant low-overlap paraphrase remains eligible despite failing the keyword term-coverage threshold; an irrelevant high-similarity passage does not become a supported answer. Verify keyword runner-up behavior is unchanged and hybrid results disclose each provider's contributions and eligibility separately. Pass the existing false-answer/false-refusal regression gates and paraphrase target without retuning on held-out labels. Repeat owner-authored, declared other-author, unknown-author, and attributed quotation fixtures after a metadata-only revision and reconnect; all providers preserve authorship provenance and uncertainty.

## Delivery boundary

Ship an optional, evaluated retrieval capability or a transparent no-go report with lexical improvements. Later milestones cannot assume dense retrieval shipped if its quality or capability gates fail; they retain provider-independent lexical behavior.

---

Previous: [AI milestone 04 — Evidence across time](ai-04-evidence-across-time.md) · Next: [AI milestone 06 — Visible follow-up context](ai-06-visible-follow-up-context.md) · [All milestones](README.md#ai)
