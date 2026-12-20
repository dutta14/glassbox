# AI 05: Evaluate optional on-device semantic retrieval (issue #43). Architecture contract

**Source of truth:** [`specs/roadmap/ai-05-optional-semantic-retrieval.md`](../roadmap/ai-05-optional-semantic-retrieval.md) (12 acceptance criteria) and its mockup [`images/ai-05.png`](../roadmap/images/ai-05.png). Where the mockup and the spec disagree, the spec wins. This contract fixes what the spec leaves open:

- the delivery shape: evaluation first, a recorded go/no-go decision, and a runtime that is built only after a go;
- the four candidates and their predeclared policies;
- the embedding model, runtime and exact pins;
- the eval method, thresholds and the no-go outcome;
- the provider seam, rank fusion and how a result explains itself;
- asset distribution, consent, integrity and storage;
- the network boundary around inference;
- capability checks, the probe and failure states;
- the per-workspace semantic index and its invalidation;
- indexing that is cancellable, throttled and resumable, and an Ask that never waits on it;
- the exact copy, budgets and tests.

It builds on [AI 01](./ai-01-trustworthy-retrieval.md) (structured request, scope before ranking, per-candidate gate, no confidence percentages), [AI 02](./ai-02-retrieval-evaluation.md) (the eval harness, partitions and gate), [AI 03](./ai-03-safe-archive-import.md) (revision-aware evidence, authorship metadata revisions, excluded tags) and [AI 04](./ai-04-evidence-across-time.md) (the one eligibility function, `inScope`). Where this contract and the code disagree after the build, the code wins and this file is fixed in the same change.

Code modules this milestone adds carry `// Contract: specs/roadmap-architecture/ai-05-semantic-retrieval.md`.

**No LLM, no generation.** A semantic model turns text into vectors and nothing else. It never writes a sentence, never summarises and never answers. Every result is a verbatim passage with a human-readable reason it appeared.

**Keyword search is the product.** Semantic search is optional, off by default, runs on this device, and needs explicit consent before anything is downloaded. Keyword search is never replaced, never degraded and never waits on semantic work.

## Delivery shape (read this first)

This is an evaluation milestone. The spec allows "a transparent no-go report with lexical improvements" as a valid outcome, so the build has **two phases and one decision point**:

| Phase               | Ships                                                                                                                                                                                                                                                                     | Network in CI | Condition                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------ |
| **1. Evaluate**     | Provider seam and rank fusion in `src/engine/` (pure, unused by the app unless phase 2 lands). BM25, dense and hybrid eval adapters. A deterministic fake embedder. The candidates runner. A local-only real-model run. The decision record. **No app behaviour change.** | None          | Always                                           |
| **Decision (D6)**   | `bench/retrieval/decisions/ai-05-semantic-<sha>-<date>-dev.{json,md}` plus Build notes: go or no-go, with every number.                                                                                                                                                   | None          | Always                                           |
| **2. Runtime**      | Consented loader, isolated inference host, semantic index store, indexing scheduler, Settings section, Ask integration and explanation. All of it compiled **only** when `VITE_SEMANTIC` is set, and **not** set for production builds in this milestone (D1).            | None          | Only on a dev **go** under D6                    |
| **Release (later)** | Setting `VITE_SEMANTIC=1` for the Pages build, with a production model origin.                                                                                                                                                                                            | n/a           | Owner: held-out confirmation and hosting (below) |

On a **no-go**, phase 2 is not built, no runtime dependency is added to `dependencies`, the decision record ships, and the README row reads "Delivered (no-go)". Later milestones keep provider-independent keyword behaviour. AI 06 needs the provider decision, not a dense model.

## Today (verify before building)

### Engine (`src/engine/`)

- `router.ts`:
  - `answerable(notes)` drops `EXCLUDED_TAGS` (`ai-generated`, `no-ask`, from `src/provenance/evidence.ts`).
  - `inScope(request, notes, { collections, records })` is the one eligibility function (AI 04 D4): answerable, tags any-of, collections any-of, half-open date on the basis.
  - `rankScoped(request, notes, index, depth = POOL_SIZE, options)` scopes **before** the top-k cut.
  - `execute(request, notes, index, authorship?, records?)` returns the answer kinds `passages`, `clarify-meaning`, `clarify-date`, `no-match`, `list`, `command`. `needsMeaning` fires on an explanation question (`EXPLANATION`) or a runner-up within `TIE_SHARE = 0.8` of the leader with the **same matched terms**.
  - `route(raw, notes, index, clock, scope?, authorship?, records?)` interprets and runs.
  - `createIndex(notes, authorship)` builds TF-IDF over `answerable(notes)` with each note's authorship `metaRevision`.
- `select.ts`: `GATE = { minScore: 0.15, minCoverage: 0.5 }`, `POOL_SIZE = 5`, `decide(results)` judges each candidate on its own, `eligibleByNote(decisions, SHOWN = 3)`, `excerptOf`. `Rejection = "score-below-threshold" | "coverage-below-threshold"`.
- `tfidf.ts`: `chunkNote` gives `para-v1` paragraph chunks with `revision` (`contentRevision(note)`), `metaRevision`, `locator { start, end }` and `spanHash` (`fingerprint(text)`). The title is folded into each chunk's scoring text. `searchTerms` sorts by score, then title.
- `copy.ts`: `COPY.engineFooter = "Keyword search · no model enabled"`, `keywordDisclaimer`, `poolLimit = "Keyword pool: top 5 candidates."`, `matchStrong/Partial/Weak`, `sharesWords`, `setAside`.

### Types (`src/types.ts`)

`Chunk`, `ScoredChunk { score, matchedTerms, coverage }`, `CandidateDecision { chunk, rank, scorePass, coveragePass, eligible, rejections, meaningTerms?, authorship? }`, and `Answer { text, sources, trace, kind?, request?, decisions?, limitations?, interval?, explore? }`. Saved conversations persist answers, so **every new field must be optional**.

### App, Ask and Settings

- `App.tsx` `getIndex()` builds lazily on the first question and caches on `(notes, scopeId, provenance.authorship)`; `App.indexcost.test.tsx` counts builds. `handleSubmit(text, askScope)` queues while provenance loads, then calls `route(...)` synchronously.
- `scopeKey(scope) = "<workspaceId>#<generation>"` (`src/workspace/scope.ts`). `workspaceId` is the manifest UUID for a folder workspace and `BROWSER_ONLY_WORKSPACE_ID` for browser storage; `"no-workspace"` is a sentinel.
- `ChatInput` renders `COPY.engineFooter` under the composer. `ChatMessage` renders `CandidateCard`s and `ReasoningDisclosure` ("Why these appeared"), whose `CandidateRow` shows the term-match label and "Shares n of m words".
- `SettingsModal` is a portal dialog with focus trap, `inert` on `#root`, and two sections: "Where notes are kept" and "Appearance".
- IndexedDB: `glassbox` v2 (`src/storage/workspaceDb.ts`, raw IDB, no wrapper). `fake-indexeddb@6.2.9` is already a dev dependency.
- The app makes no network request of its own today, except `RemoteImage` / `RemoteNoteImage` loading images that notes link to.
- No `import.meta.env` flag exists yet. Vite `base` is `/glassbox/` for Pages and `/` otherwise. GitHub Pages cannot set response headers (no CSP, no COOP/COEP, so no `SharedArrayBuffer`).

### Eval (`bench/retrieval/`)

- `npm run eval:retrieval` = `node bench/retrieval/run.ts --compare`: dev partition, 80 cases, comparator auto-picked by **same adapter name and partition**. `comparatorMismatch` makes both regression rows Not evaluated when the adapter name or corpus checksum differs.
- `RetrievalAdapter { name, revision, description, retrieve(query, corpus, now): Retrieval }` is **synchronous**; `evaluateCases` runs it twice (`runner.repeats = 2`) and requires identical results. `runner.rankDepth = 50`.
- Latest dev comparator: `tfidf-503b0c8-20261220-dev` (AI 01): Recall@5 0.738 (31/42), MRR 0.682, false-answer 0.423 (11/26), false-refusal 0.452 (19/42), ambiguous answered 7/12, valid citations 41/41. **Paraphrase: Recall@5 38.5% (5/13), false refusals 10/13.** AI 04 measured identical figures.
- Paraphrase cases: 13 dev, **7 held-out** (one held-out case moves the slice by 14.3 points).
- `judgments/judgments.json`: 49 drafts, `adjudicated: false`. The supported-case gate row is Not evaluated until the owner adjudicates. q030's "last month" label (30 days) differs from the router (previous calendar month).
- `eval:retrieval:release` reads held-out, appends to `exposure-log.json`, and refuses to run in pull-request CI.

### Bundle and benches

- Bundle baseline (`bench/editor/baselines/bundle.json`, commit `818f261`, AI 04): **172,193 B** gzip (js 156,170, css 16,023). Budget +3,072 B, ceiling **175,265 B**. `npm run bench:bundle`.
- Editor benches P1–P3 (`npm run bench:editor:smoke`; P1-small p95, P2, P3a) must not regress.

## Vocabulary

| Term            | Meaning                                                                                                                                                                     | Lives in                      |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| Keyword search  | The user-facing name for lexical retrieval (TF-IDF today). Always on.                                                                                                       | `COPY`                        |
| provider        | One way of ranking passages within a scope: `keyword-tfidf`, `keyword-bm25` (eval only), `semantic`.                                                                        | `src/engine/providers.ts`     |
| policy          | A provider's predeclared candidate pool, eligibility rule and abstention rule, with a version string. Frozen before any held-out read.                                      | `src/engine/providers.ts`     |
| embedder        | A function from text to a unit vector. `minilm-l6-v2-int8` (real) or `fake-hash-v1` (tests and CI). Identified by an `embedderId` that includes model, revision and config. | `src/semantic/embedder/`      |
| semantic index  | Per-workspace vectors for every eligible passage, keyed by note and revision.                                                                                               | IndexedDB `glassbox-semantic` |
| coverage        | `indexed / eligible` passages for the current workspace. Keyword coverage is always all eligible passages.                                                                  | `SemanticCoverage`            |
| hybrid          | Keyword and semantic rankings combined by reciprocal rank fusion, with each candidate's eligibility judged by the provider(s) that ranked it.                               | `src/engine/fusion.ts`        |
| consent version | A hash over everything the disclosure showed. A change in it needs renewed consent.                                                                                         | `src/semantic/manifest.ts`    |
| operation       | One setup, indexing batch or query, carrying `{ opId, scopeKey, corpusGeneration, consentVersion }`. Rechecked before anything is published.                                | `src/semantic/service.ts`     |
| inference host  | A sandboxed, opaque-origin `srcdoc` iframe whose CSP forbids all connections, hosting a blob worker that runs the embedder.                                                 | `src/semantic/host/`          |

## Module plan

```
PHASE 1 — always
src/engine/providers.ts          NEW  pure: ProviderPolicy, KEYWORD_POLICY, SEMANTIC_POLICY, RRF_POLICY, SemanticRanking/SemanticHit types
src/engine/fusion.ts             NEW  pure: fuse(keyword, semantic, chunksByKey) → FusedCandidate[]; decideHybrid(); explanation data
src/engine/sentences.ts          NEW  pure: sentenceSpans(text) → {start,end}[] (verbatim offsets, for the closest sentence)
src/engine/router.ts             EDIT execute(..., options?: ExecuteOptions); keyword-only path byte-identical (D7)
src/engine/select.ts             EDIT Rejection += "similarity-below-threshold"; decide() unchanged
src/types.ts                     EDIT optional: Answer.retrieval?, CandidateDecision.keywordRank?/semantic?/fusedRank?
src/semantic/embedder/types.ts   NEW  Embedder interface, embedderId
src/semantic/embedder/fake.ts    NEW  fake-hash-v1: deterministic, no I/O (D4)
src/semantic/embedder/minilm.ts  NEW  MiniLM via onnxruntime-web + @huggingface/tokenizers; takes bytes, never fetches (D3)
src/semantic/manifest.ts         NEW  the approved asset manifest (compiled in, never fetched) + consentVersion()
bench/retrieval/adapter.ts       EDIT RetrievalAdapter.prepare?(corpus, queries): Promise<PrepareReport>
bench/retrieval/gate.ts          EDIT RunIdentity.crossAdapter?: true skips only the adapter-name check
bench/retrieval/candidates/      NEW
  bm25.ts                            BM25 ranker (eval only, never shipped)
  adapters.ts                        bm25, dense, hybrid adapters over the same engine seam
  run.ts                             CLI: four candidates, dev only, one process, one corpus load
  decision.ts                        thresholds G1–G7 (D6), report rendering
  candidates.test.ts                 unit tests with the fake embedder
bench/retrieval/decisions/       NEW  committed decision records (json + md)
scripts/semantic-fetch.mjs       NEW  local-only: fetch pinned model files, verify sha256, copy ORT wasm; refuses under CI
src/test/setup.ts                EDIT fetch guard: any request to a /semantic/ path throws in unit tests

PHASE 2 — only on a dev go; compiled only when import.meta.env.VITE_SEMANTIC is "1" or "fake"
src/semantic/flag.ts             NEW  SEMANTIC_BUILD: "off" | "real" | "fake" (a compile-time constant)
src/semantic/consent.ts          NEW  localStorage glassbox.semantic.v1 (device-wide consent + enabled)
src/semantic/capability.ts       NEW  detect(): CapabilityReport (D12)
src/semantic/loader.ts           NEW  consented fetch → verify → Cache Storage (D10)
src/semantic/store.ts            NEW  IndexedDB glassbox-semantic: passages, workspaces (D13)
src/semantic/scheduler.ts        NEW  batches, throttle, pause/resume, priority, operation ids (D14)
src/semantic/service.ts          NEW  state machine + public API used by App (D17); lazy chunk
src/semantic/host/               NEW  inference host (D11)
  host.ts                            creates the sandboxed iframe, MessageChannel, request/response
  srcdoc.ts                          the iframe document (CSP meta + hashed bootstrap script)
  worker.ts                          the worker entry: lockdown shim first, then embedder; built as one self-contained file
  lockdown.ts                        replaces fetch/XHR/WebSocket/EventSource/importScripts/sendBeacon with throwing stubs
src/hooks/useSemantic.ts         NEW  thin eager hook: status snapshot + lazy import of service.ts on demand
src/components/semantic/         NEW  lazy chunk:
  SemanticSettings.tsx               the Settings section body: disclosure, progress, actions (D18)
  ResourceTable.tsx                  model / licence / origin / sizes / memory / runtime / support rows
  SemanticProgress.tsx               progressbar + live status
  semantic.css, *.stories.tsx
src/components/SettingsModal.tsx EDIT "Search" section; eager stub button that lazy-loads SemanticSettings
src/components/CandidateRow.tsx  EDIT keyword and semantic contribution lines (D9)
src/components/ReasoningDisclosure.tsx EDIT fusion line, coverage line, fallback line
src/components/ChatInput.tsx     EDIT footer text by mode (D19)
src/App.tsx                      EDIT handleSubmit: semantic ranking with deadline, then route(...) with options (D15)
src/engine/copy.ts               EDIT COPY.semantic.* (eager subset only: footer, limitations, contribution labels)
src/semantic/semanticCopy.ts     NEW  settings copy (lazy)
e2e/semantic.spec.ts             NEW  fake embedder, fixture assets via page.route, network inspection
```

**Dependencies.** Exact versions, no ranges:

| Package                   | Version  | Licence    | Phase 1 placement | Phase 2 placement | Why                                                                                                                                                 |
| ------------------------- | -------- | ---------- | ----------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onnxruntime-web`         | `1.31.1` | MIT        | `devDependencies` | `dependencies`    | WASM execution provider only (`onnxruntime-web/wasm`). Runs in Node for the local eval and in the browser worker, so both measure the same runtime. |
| `@huggingface/tokenizers` | `0.2.0`  | Apache-2.0 | `devDependencies` | `dependencies`    | Pure JS WordPiece from `tokenizer.json`; no dependencies.                                                                                           |

**Not used:** `@huggingface/transformers` (4.3.2 pins a prerelease `onnxruntime-web`, and pulls `sharp` and `onnxruntime-node`, which download native binaries on install; it also defaults to fetching models and WASM from remote hosts). No WebGPU, no WebNN, no CDN, no model hub at runtime.

## Decisions

### D1. Build flag and phases (spec delivery boundary, AC1)

`src/semantic/flag.ts`:

```ts
export const SEMANTIC_BUILD: "off" | "real" | "fake" =
  import.meta.env.VITE_SEMANTIC === "1"
    ? "real"
    : import.meta.env.VITE_SEMANTIC === "fake"
      ? "fake"
      : "off";
```

- `"off"` (the default, and every production build in this milestone): every phase-2 call site is behind `if (SEMANTIC_BUILD !== "off")`, so Rollup removes it. The Settings "Search" section is not rendered, the footer reads as today, and no semantic chunk is emitted. **A fresh profile cannot fetch model assets because the code to do so is not in the bundle** (AC1).
- `"fake"`: e2e, Storybook and `npm run dev` with `VITE_SEMANTIC=fake`. The inference host loads `fake-hash-v1`; the approved manifest is `FAKE_MANIFEST` (tiny fixture files). Never set for a Pages build; `ci.yml`'s build job asserts `VITE_SEMANTIC` is unset.
- `"real"`: local development and the owner's future release. Uses `MINILM_MANIFEST`.

Phase 1 adds nothing the app imports. `src/engine/providers.ts`, `fusion.ts` and `sentences.ts` are imported only by bench code until phase 2, and `execute`'s new optional parameter is unused, so the production bundle is unchanged.

### D2. Four candidates, predeclared policies (AC2, AC10)

Each candidate declares its pool, eligibility and abstention **before** any held-out read. The versions are recorded in every report and in `Answer.retrieval.policies`.

| Candidate | Ranking                                                                                                                       | Pool                | Eligibility (per candidate, absolute)                                                               | Abstention                 | Policy id               |
| --------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------- | -------------------------- | ----------------------- |
| `tfidf`   | Today's `rankScoped` (unchanged)                                                                                              | top 5               | `passesGate`: score ≥ 0.15 **and** coverage ≥ 0.5                                                   | none eligible → `no-match` | `keyword-tfidf@1`       |
| `bm25`    | BM25 over the same `para-v1` chunks and tokens (title folded in), k1 = 1.2, b = 0.75, IDF = ln(1 + (N − df + 0.5)/(df + 0.5)) | top 5               | coverage ≥ 0.5 (BM25 scores are unbounded, so no score floor)                                       | none eligible → `no-match` | `keyword-bm25@1`        |
| `dense`   | Cosine of unit vectors, query vs passage, within `inScope`                                                                    | top 5               | similarity ≥ τ (D6 fixes τ on dev, once)                                                            | none eligible → `no-match` | `semantic-<embedder>@1` |
| `hybrid`  | RRF over keyword top 50 and semantic top 50 (D7)                                                                              | top 5 by fused rank | keyword-eligible **or** semantic-eligible, each under its own policy; reasons recorded per provider | none eligible → `no-match` | `hybrid-rrf60@1`        |

Shared controls apply to all four and are not part of any provider's policy: `answerable`, `inScope` (tags, collections, date), `clarify-date`, commands, list answers, `SHOWN = 3`, one passage per note, authorship labels, the `EXPLANATION` clarify rule, and revision-aware evidence.

**What is not inherited.** The TF-IDF score threshold, the coverage threshold and the top-five pool belong to `keyword-tfidf@1`. A semantic candidate is never rejected for failing keyword coverage (AC10). **The keyword policy itself does not change**: thresholds, pool and runner-up behaviour stay exactly as AI 01 left them.

**The tie rule in hybrid.** `needsMeaning`'s runner-up rule compares TF-IDF scores and matched terms, which mean nothing for a semantic-only candidate (empty `matchedTerms` would compare equal). In hybrid and dense it is evaluated **only over keyword-eligible candidates**, with their keyword scores, exactly as today. The `EXPLANATION` rule applies to every mode.

The app ships only `hybrid` (phase 2). `dense` alone is an eval candidate; keyword search must always be present. `bm25` is an eval candidate; adopting it for Keyword search is a separate, owner-approved change (D6).

### D3. Embedding model and runtime (spec engineering contract, AC4, AC11)

| Item                | Decision                                                                                                                                                                                                                                                                            |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Model               | `Xenova/all-MiniLM-L6-v2` (ONNX export of `sentence-transformers/all-MiniLM-L6-v2`), English, 384 dimensions.                                                                                                                                                                       |
| Revision            | `751bff37182d3f1213fa05d7196b954e230abad9`                                                                                                                                                                                                                                          |
| Weights             | `onnx/model_quantized.onnx` (int8), **22,972,370 B**, sha256 `afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1`                                                                                                                                                     |
| Tokenizer           | `tokenizer.json`, **711,661 B**, sha256 `da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0`                                                                                                                                                                          |
| Config              | `config.json`, 650 B, sha256 `7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7`; `tokenizer_config.json`, 366 B, sha256 `9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3`                                                                          |
| Runtime             | `onnxruntime-web@1.31.1`, WASM EP, `ort-wasm-simd-threaded.wasm` **14,848,852 B**, SRI `sha256-S4hMIDsPpI0Fe+MzLGVRP/hao8W93WlGrMD6t+zaAB0=`. `numThreads = 1`, `proxy = false` (no `SharedArrayBuffer` on Pages). The WASM bytes are passed in as `wasmBinary`; ORT never fetches. |
| Config of embedding | Lower-case WordPiece, max 256 word pieces (truncate, disclosed), attention-masked mean pooling, L2 normalise. Float32 vectors.                                                                                                                                                      |
| Passage input       | `"<noteTitle>\n<chunk.text>"`, the same title folding as TF-IDF, so a title-only match is not lost.                                                                                                                                                                                 |
| Query input         | `searchTermsOf`'s source text: the question's `raw` minus a recognised date phrase and `#tag`, i.e. `request.topic` plus `contextTerms`, verbatim (not stemmed).                                                                                                                    |
| `embedderId`        | `minilm-l6-v2-int8@751bff3/wp256-mean-l2/v1`. Any change to model, revision, pooling, truncation or input format bumps it, which invalidates every stored vector (D13).                                                                                                             |
| Licences            | Model card: Apache-2.0. ONNX Runtime Web: MIT. Tokenizers.js: Apache-2.0. Training-data terms of the upstream model need owner review before release (Owner decisions).                                                                                                             |
| Total download      | **38,533,899 B** (model + tokenizer + configs + WASM), plus the worker script (measured at build, recorded in the manifest). Shown as "About 39 MB".                                                                                                                                |

**Why this model.** It is small, widely used for sentence similarity, licensed for redistribution, has an int8 ONNX export that runs on CPU WASM without a GPU, and its 256-piece window fits paragraph chunks. One dense model is evaluated; trying several on dev would be tuning on dev. Static-embedding models (for example model2vec) are lighter but weaker on paraphrase; they are a follow-up if the resource envelope, not quality, is what fails.

**Why not WebGPU.** AC1 and AC5 forbid requiring a GPU, and WASM gives the same numbers in Node and in the browser, so the local eval measures what users would run.

### D4. The fake embedder (CI, unit, e2e)

`fake-hash-v1` is pure and synchronous-safe:

1. `tokenize(text)` with the app's own tokenizer (stems, stop words removed).
2. Map each stem through a small fixed concept table (`FAKE_CONCEPTS`, about 20 entries, used only by fixtures), for example `delegat → "C:delegate"`, `hand → "C:delegate"`, `colleagu → "C:delegate"`. A stem not in the table maps to itself.
3. Feature-hash each token (FNV-1a 32-bit) into 64 dimensions, sign from the next hash bit, sum, L2 normalise. Empty input gives the zero vector, which has similarity 0 with everything.

`embedderId = "fake-hash-v1"`. It has its own predeclared τ (`0.35`), used only in tests. It exists so that unit, Storybook, e2e and CI eval runs exercise every code path, including a paraphrase that shares no words, **without downloading anything**. Its eval numbers are plumbing checks, never decision evidence, and every report generated with it says so in its first line: "Fake embedder: these numbers test the harness, not semantic retrieval."

### D5. Eval harness changes (AC2, AC3)

**`npm run eval:retrieval` does not change.** Same adapter, same output, same CI job. The `tfidf` arm of the candidates runner must produce case results identical to it (a test asserts this), which proves the provider seam did not move keyword behaviour.

**Adapter preparation.** `RetrievalAdapter` gains an optional async step; `retrieve` stays synchronous, so `evaluateCases` and its double run are unchanged:

```ts
export interface PrepareReport {
  embedderId: string;
  /** sha256 over every passage and query vector's Float32 bytes, in a fixed order. */
  vectorChecksum: string;
  passages: number;
  queries: number;
  ms: number;
}
export interface RetrievalAdapter {
  // existing fields…
  prepare?: (
    corpus: RetrievalCorpus,
    queries: readonly string[],
  ) => Promise<PrepareReport>;
}
```

The dense and hybrid adapters embed every passage and every query text in `prepare` and keep the vectors in memory. **Determinism for a model:** `prepare` runs twice, into separate caches, and the two `vectorChecksum`s must match, or the run exits 2 with "Embeddings differed between two runs."

**The candidates runner.** `npm run eval:retrieval:candidates` = `node bench/retrieval/candidates/run.ts`:

```
--embedder fake|minilm   default fake. minilm reads public/semantic/ (see below); refused when CI is set
--tau <n>                dense/hybrid similarity floor; required with --embedder minilm until D6 freezes it
--out <dir>              default bench/retrieval/results/
--record                 also write bench/retrieval/decisions/ai-05-semantic-<sha>-<YYYYMMDD>-dev.{json,md}; never overwrites
```

- **Dev only.** There is no `--release` flag; passing one exits 2 with "The candidates runner never reads the held-out partition." It never calls `loadHeldout` (tested as in AI 02).
- It loads the corpus once and runs `tfidf`, `bm25`, `dense` and `hybrid` over the same notes, cases, fixed `now`, `rankDepth` and judgments.
- Comparisons are **in-run against the `tfidf` arm**, using `computeGate` with `RunIdentity { adapterName, corpusChecksum, crossAdapter: true }`. `crossAdapter` skips only the adapter-name check; a corpus mismatch still blocks. Nothing is compared against a stored baseline from another adapter.
- The report has AI 02's headings, plus one section per candidate and a final **"Decision"** section (D6). It records: commit, engine tree, corpus checksum, `embedderId`, vector checksum, every policy id, τ, RRF k, the model licence line and the runtime versions (AC2).

**The real-model run is local and explicit.**

1. `npm run semantic:fetch` (`scripts/semantic-fetch.mjs`) downloads the D3 files from `https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/751bff37182d3f1213fa05d7196b954e230abad9/<file>` into `public/semantic/models/all-MiniLM-L6-v2/751bff3/`, verifies each sha256, and copies `node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm` into `public/semantic/runtime/1.31.1/` after checking its SRI. A mismatch deletes the file and exits 1. It exits 2 when `CI` is set. `public/semantic/` is gitignored.
2. `npm run eval:retrieval:candidates -- --embedder minilm --tau <value> --record`.
3. The decision record and its numbers go into Build notes. The record is committed; `results/` stays gitignored.

**Fixtures and judgments are untouched.** No query, note, label or judgment changes. q030 stays as it is. The 49 drafts stay `adjudicated: false`. No new baseline is recorded for `tfidf`. **`eval:retrieval:release` is never run by the builder.**

### D6. Decision method, thresholds and outcomes (AC3)

**Step 1: freeze τ on dev, once.** With `--embedder minilm`, run `dense` and `hybrid` at τ ∈ {0.30, 0.35, 0.40, 0.45, 0.50}. Choose the **highest** τ for which `hybrid` has zero new false answers on dev unanswerable cases against the `tfidf` arm; if none qualifies, τ = 0.50 and G2 will fail. Record the grid and the choice in Build notes, then hard-code it in `SEMANTIC_POLICY` (`semantic-minilm-l6-v2-int8@1`). Never adjusted after a held-out read.

**Step 2: evaluate at the frozen τ.** The selected candidate is `hybrid` (the only one that can ship). The others are reported for comparison.

| Gate | Rule (hybrid vs the in-run `tfidf` arm, dev partition)                                                                                                                                                                                         | Blocks a go   |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| G1   | Paraphrase Recall@5 gain ≥ **10 percentage points** (with 13 cases: from 5/13 to at least 7/13). Report both denominators, the Wilson 95% interval for each, and the paired counts (gained, lost).                                             | Yes           |
| G2   | **Zero** new false answers on unanswerable questions (the AI 02 gate row, cross-adapter).                                                                                                                                                      | Yes           |
| G3   | **Zero** new 'Wrong selected passage' cases: no case that `tfidf` answered with a grade ≥ 1 passage, or refused, is answered by `hybrid` with a grade-0 passage. This is the "no new unsupported answer" proxy while support is unadjudicated. | Yes           |
| G4   | Overall Recall@5 not lower than `tfidf`; false-refusal rate on non-paraphrase answerable questions not higher by more than one case.                                                                                                           | Yes           |
| G5   | Valid citations 100%; every quote verbatim.                                                                                                                                                                                                    | Yes           |
| G6   | Both determinism checks pass (vector checksum, double run).                                                                                                                                                                                    | Yes           |
| G7   | Supported-case gate row: reported. Not evaluated until the owner adjudicates; it never counts as a pass.                                                                                                                                       | No (reported) |

**"A simpler lexical candidate performs as well."** If `bm25` alone meets G1–G5 against `tfidf`, the outcome is **no-go for dense** regardless of `hybrid`, and the record recommends BM25 to the owner as a separate keyword change.

**Outcomes.**

- **Go (dev):** build phase 2, with `VITE_SEMANTIC` unset in production. The setting is labelled "Experimental" whenever it is compiled in. The decision record states "Dev go. Held-out confirmation pending (owner)."
- **No-go:** do not build phase 2. Move nothing to `dependencies`. Ship phase 1, the decision record and Build notes that say which gate failed, by how much, and on which cases. The README row says "Delivered (no-go)".
- **Owner release (not in this PR):** the owner runs `eval:retrieval:release` with the `hybrid` adapter at the frozen τ. The spec's AC3 target applies to the held-out paraphrase slice (7 cases, so a 10-point gain means at least one more case, and one case is 14.3 points), with G2 and G3 on held-out. Passing it still does not turn semantic search on by default; it only allows the Pages build to compile it in.

### D7. Provider seam and fusion (spec technical seams, AC10)

`src/engine/providers.ts` (pure, types and constants):

```ts
export interface ProviderPolicy {
  id: string; // "keyword-tfidf" | "keyword-bm25" | "semantic-<embedder>" | "hybrid-rrf60"
  version: number;
  pool: number;
  /** Human-readable, shown in the disclosure and reports. */
  eligibility: string;
  abstention: string;
}
export const KEYWORD_POLICY: ProviderPolicy; // pool 5, "score ≥ 0.15 and at least half of your words"
export const SEMANTIC_POLICY: ProviderPolicy & { minSimilarity: number }; // τ from D6
export const RRF = { k: 60, depth: 50 } as const;

export interface SemanticHit {
  chunkKey: string; // `${noteId}#${position}`
  revision: string;
  spanHash: string;
  similarity: number; // cosine, never shown as a number
  rank: number; // 1-based within the scope
  closest?: { start: number; end: number }; // verbatim sentence offsets in chunk.text
}
export interface SemanticCoverage {
  indexed: number;
  eligible: number;
}
export interface SemanticRanking {
  embedderId: string;
  policy: typeof SEMANTIC_POLICY;
  hits: SemanticHit[]; // already scoped by inScope, top RRF.depth
  coverage: SemanticCoverage;
}
```

`execute` gains one optional argument:

```ts
export interface ExecuteOptions {
  semantic?: SemanticRanking; // absent: keyword only
  /** Eval only: replaces TF-IDF ranking (BM25). */
  keyword?: {
    policy: ProviderPolicy;
    rank: (
      terms: string[],
      noteIds: ReadonlySet<string> | undefined,
      depth: number,
    ) => ScoredChunk[];
    passes: (c: ScoredChunk) => boolean;
  };
  mode?: "keyword" | "semantic-only" | "hybrid"; // default: hybrid when semantic is given, else keyword
}
```

**Keyword path is byte-identical.** With `options` absent, `execute` runs the exact code it runs today. A test deep-equals `execute(r, n, i, a, rec)` and `execute(r, n, i, a, rec, {})` over every AI 02 dev query and every existing router fixture.

**Joining semantic hits to evidence.** A `SemanticHit` is accepted only if `index.chunks` holds a chunk with the same `chunkKey`, `revision` and `spanHash`. The candidate then **is that chunk**: the same object the keyword path would cite, with its `locator`, `metaRevision` and authorship. A hit that fails the join is dropped and counted as not indexed (it is stale). Semantic retrieval can therefore never cite text the keyword index would not cite.

**Fusion (`fusion.ts`).**

1. Keyword list: `rankScoped(request, corpus, index, RRF.depth, { records })`, scoped before the cut.
2. Semantic list: `ranking.hits` after the join, already scoped by the same `inScope` (D15 computes it with the same note set).
3. For each chunk in either list: `fused = Σ 1 / (RRF.k + rank_p)` over the providers that ranked it. A chunk absent from a list contributes nothing for that provider.
4. Order: fused descending, then `noteId`, then `position`. Never by a raw score sum.
5. The pool is the top `POOL_SIZE` (5) fused candidates. Each is judged by `decideHybrid`:
   - `keywordEligible = passesGate(chunk)` (if the keyword list ranked it; a semantic-only chunk has score 0 and coverage computed from its own terms);
   - `semanticEligible = similarity ≥ SEMANTIC_POLICY.minSimilarity` (if the semantic list ranked it);
   - `eligible = keywordEligible || semanticEligible`;
   - `rejections` lists each provider's own reason, and `"similarity-below-threshold"` is the new one.
6. `eligibleByNote(decisions, SHOWN)` picks the shown passages. The rest of `execute` (clarify-meaning, `passages`, `no-match`, authorship, `undeclared`) is unchanged, with the tie rule from D2.

The `fused` value is recorded on the decision for reports and tests only; the UI shows ranks, never the fused number or a similarity number.

### D8. Answer and refusal contract under hybrid (AC10)

- **Similarity is never support.** A semantic-only lead is presented, but under a different heading and with a stated limit (D19). It is never called the answer.
- **Scope is shared.** Semantic hits come only from `inScope` notes for the same request: excluded tags, deleted notes, tags, collections and dates apply before ranking, exactly as for keyword.
- **Clarify rules hold.** An explanation question ("why…") still gets `clarify-meaning`. A date problem still gets `clarify-date`, and nothing semantic runs. Commands and list answers never call the semantic provider.
- **No new answer kind.** `kind` stays `passages`, `clarify-meaning` or `no-match`. `Answer.retrieval.lead` says which provider made the lead eligible.
- **An irrelevant but similar passage** is rejected by τ, or, if eligible, is shown as "Related passages" with its contribution lines; it is never labelled as matching the question's words. The e2e and unit fixtures include such a passage (Validation).

**Types (all optional, so saved conversations still read):**

```ts
// src/types.ts
export type Rejection =
  | "score-below-threshold"
  | "coverage-below-threshold"
  | "similarity-below-threshold";

export interface CandidateDecision {
  // existing fields…
  keywordRank?: number | null; // null: keyword did not rank it
  semantic?: {
    rank: number | null;
    eligible: boolean;
    closest?: { start: number; end: number };
  };
  fusedRank?: number;
}

export interface Answer {
  // existing fields…
  retrieval?: {
    mode: "keyword" | "hybrid";
    /** Why semantic did not take part, when it was on. */
    fallback?: "timeout" | "starting" | "paused" | "unavailable" | "stale";
    policies: string[]; // e.g. ["keyword-tfidf@1", "semantic-minilm-l6-v2-int8@1", "hybrid-rrf60@1"]
    embedderId?: string;
    coverage?: SemanticCoverage;
    lead?: "keyword" | "semantic" | "both";
  };
}
```

An answer with no `retrieval` field is a keyword answer, as every answer saved before this milestone is.

### D9. How a result explains itself (spec content contract)

Every shown and set-aside candidate in a hybrid answer carries two contribution lines in `CandidateRow`, matching the mockup's "Why this passage?" block. Both are always shown, so neither provider hides the other:

| Line                 | Keyword ranked it, eligible            | Keyword ranked it, set aside             | Keyword did not rank it |
| -------------------- | -------------------------------------- | ---------------------------------------- | ----------------------- |
| Keyword contribution | `Shares 2 of 4 words · keyword rank 1` | `Too few of your words · keyword rank 4` | `No shared words`       |

| Line                  | Semantic ranked it, eligible        | Semantic ranked it, set aside          | Semantic did not rank it         |
| --------------------- | ----------------------------------- | -------------------------------------- | -------------------------------- |
| Semantic contribution | `Similar meaning · semantic rank 2` | `Not similar enough · semantic rank 6` | `Not among the closest passages` |

- **Closest sentence.** For a semantically eligible shown candidate: `Closest sentence to your question: “<verbatim slice>”`, cut from `chunk.text` by the `closest` offsets (`sentences.ts`). It is quoted text from the note, never generated, and it is omitted (not replaced) when it was not computed in time.
- **The limit line**, once per answer in the disclosure: "Similar meaning is a suggested connection, not evidence that a passage answers your question. Neither match is a measure of correctness."
- **The order line:** "Order: keyword and semantic ranks combined (reciprocal rank fusion)."
- **No numbers** for similarity or fused score, and no percentages anywhere (AI 01 rule). Ranks are positions, not probabilities.
- The mockup's "may relate to delegation" sentence would be generated text and is **not** built.

### D10. Asset distribution and the consented loader (AC4, AC8, AC11)

**The approved manifest is code.** `src/semantic/manifest.ts` exports `MINILM_MANIFEST` and `FAKE_MANIFEST`:

```ts
export interface AssetFile {
  path: string; // relative to the asset base, e.g. "models/all-MiniLM-L6-v2/751bff3/onnx/model_quantized.onnx"
  bytes: number;
  sha256: string; // hex
  role: "weights" | "tokenizer" | "config" | "runtime-wasm";
}
export interface AssetManifest {
  id: string; // "minilm-l6-v2-int8@751bff3+ort-1.31.1"
  embedderId: string;
  label: string; // "all-MiniLM-L6-v2 · int8 ONNX · revision 751bff3"
  licence: string;
  base: string; // `${import.meta.env.BASE_URL}semantic/`
  files: AssetFile[];
  workerBytes: number; // the built worker script, filled by a Vite plugin at build
  downloadBytes: number; // Σ files.bytes + workerBytes
  vectorBytesPerPassage: number; // 1,536 + 64 key and record overhead = 1,600
  workingMemory: { mb: number; measuredOn: string } | null; // null until measured (Build notes)
}
export const consentVersion = (m: AssetManifest, origin: string): string; // sha256 of the disclosed fields, 16 hex chars
```

It is compiled into the lazy semantic chunk and **never fetched**, so the set of allowed URLs cannot change without a code change and review.

**Origin.** Same origin as the app: `${location.origin}${BASE_URL}semantic/…`. In development this is `public/semantic/` from `npm run semantic:fetch`. In production nothing is served until the owner chooses hosting (Owner decisions); the flag stays off until then. **No CDN, no model hub, no redirect.** Runtime JavaScript (ORT glue, tokenizer, our worker) is part of the first-party build; only the WASM binary and model files are fetched as data.

**The loader (`loader.ts`)** runs in the page, never in the inference host, and only after consent:

1. For each file not already verified: `fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", cache: "no-store", signal })`. The URL must equal `new URL(manifest.base + file.path, location.href)`; any other URL throws before fetching.
2. Stream the body, counting bytes for progress (from `file.bytes`, not `Content-Length`). More bytes than declared aborts as an integrity failure.
3. `crypto.subtle.digest("SHA-256")` over the bytes; a mismatch discards them and fails with `integrity`.
4. Only a verified file is written to **Cache Storage**, cache `glassbox-semantic-assets-v1`, keyed by its URL.
5. When every file is verified and stored, write the marker `{ manifestId, verifiedAt }` to IndexedDB `glassbox-semantic` / `meta` / `"assets"`. **Without the marker, nothing is ready.**

**Why Cache Storage.** It holds large opaque bodies, is available in every supported browser, needs no wrapper, and `caches.delete(name)` removes it in one call. OPFS is not needed because files are written once and read whole.

**Activation (every time the model starts):** read each file from the cache, re-hash it ("Checking downloaded files"), and only then transfer the bytes to the inference host. A missing or mismatched file clears the marker and returns to "Download needed", with the consent kept (same consent version).

**Failure handling (AC8):**

| Failure                                | Detection                                                                         | Kept                                           | State and next action                                |
| -------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------- |
| Interrupted (network drop, tab closed) | fetch rejects / stream errors / page unload mid-file                              | files already verified; partial file discarded | `failed: interrupted` → Try again, Cancel            |
| Offline, including offline restart     | `navigator.onLine === false` before starting, or a fetch `TypeError`              | verified files                                 | `failed: offline` → Try again (enabled when online)  |
| Integrity                              | hash or size mismatch                                                             | other verified files                           | `failed: integrity` → Try again, Cancel              |
| Quota                                  | `navigator.storage.estimate()` short before start, or `QuotaExceededError` on put | verified files                                 | `failed: quota` → Try again, Remove downloaded files |
| Cancel                                 | user                                                                              | verified files (reused on a later retry)       | `off` with assets partial; nothing claimed ready     |

Retry re-downloads only missing files, **for the same consent version**. Resuming inside a file (HTTP Range) is out of scope. `navigator.storage.persist()` is requested after the first verified file; a refusal is not an error, and the storage row then says "The browser may clear this when space is low."

**Renewed consent (AC4).** At startup the stored consent version is compared with `consentVersion(currentManifest, origin)`. A different model, revision, origin, file set, download size (any change in the rounded MB shown) or memory estimate gives the state `consent-changed`. Nothing is downloaded or run until the new disclosure is accepted. Old assets are labelled inactive and removable.

### D11. The inference boundary (AC11)

The consented loader and the inference environment are separate. The inference environment has **no network, no storage and no access to notes beyond the text it is sent**.

**Structure.**

```
page (origin A)
 └─ <iframe sandbox="allow-scripts" srcdoc="…" hidden aria-hidden="true" tabindex="-1" title="Semantic search engine">
      opaque origin; CSP (meta, first element of <head>):
        default-src 'none'; script-src 'sha256-<bootstrap>' blob: 'wasm-unsafe-eval';
        worker-src blob:; connect-src 'none'; img-src 'none'; style-src 'none'; base-uri 'none'; form-action 'none'
      bootstrap (inline, hash-pinned): receives a Blob of the worker script over postMessage,
        creates a blob: URL, starts the Worker, and hands it the MessagePort
       └─ Worker (blob:, inherits the iframe's CSP)
            1. lockdown.ts runs first
            2. receives wasm bytes + model bytes + tokenizer JSON (transferred ArrayBuffers)
            3. embeds text, holds the workspace's vector matrix, answers queries
```

- **Browser-enforced.** `connect-src 'none'` blocks `fetch`, XHR, WebSocket, EventSource and `sendBeacon` from the iframe and its blob worker. The sandbox without `allow-same-origin` gives an opaque origin, so IndexedDB, Cache Storage, cookies and `localStorage` are unavailable inside. `script-src` allows only the pinned bootstrap and blob scripts the bootstrap created, so no remote import can run.
- **Defence in depth.** `lockdown.ts` replaces `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `importScripts` and `navigator.sendBeacon` with stubs that throw `Error("Network access is disabled for semantic search.")`, and freezes them, before any runtime code loads.
- **Messages.** One `MessageChannel`; the page keeps port 1 and verifies `event.source === iframe.contentWindow` for the single init message. Requests: `init`, `probe`, `embed { opId, texts }`, `load-matrix { opId, scopeKey, keys, vectors }`, `append`, `remove`, `query { opId, scopeKey, text, allowedKeys, k, sentences? }`, `dispose`. Responses echo `opId`. No message carries a URL.
- **Worker script.** Built by Vite as one self-contained IIFE (`worker.format: "iife"`, no code splitting) including `onnxruntime-web/wasm`'s bundled glue and the tokenizer. The page fetches it from its own hashed asset URL as a Blob and posts it into the iframe.
- **Where vector search runs.** In the worker: a flat `Float32Array` matrix, dot products against the query vector, filtered by `allowedKeys` (the `inScope` chunk keys), top `RRF.depth`. At the 20,000-passage envelope this is about 7.7 M multiply-adds.

**Self-test, every start (part of the probe, D12).** The worker attempts `fetch("data:text/plain,probe")` and `new XMLHttpRequest().open("GET", "data:,x")` + `send()`. Both must fail. These URLs never touch the network, so the test leaks nothing even in a browser that ignores the policy. If either succeeds, the host is torn down and the state is `failed: isolation`.

### D12. Capability detection and the probe (AC5)

`detect()` runs when the Settings section opens (and again before setup), touches no network and downloads nothing:

| Check                                                                                                        | Failure reason (copy key)          |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
| `isSecureContext`                                                                                            | `insecure`                         |
| `WebAssembly` and `WebAssembly.validate(<SIMD test module>)`                                                 | `noWasmSimd`                       |
| `Worker`, `Blob`, `URL.createObjectURL`, iframe `sandbox` and `srcdoc` support                               | `noWorker`                         |
| `caches` and `indexedDB` available, and an IDB open succeeds                                                 | `noStorage`                        |
| `navigator.storage.estimate()`: quota − usage ≥ `downloadBytes` + `vectorBytesPerPassage × eligible` + 50 MB | `quota` (shown with the shortfall) |
| `navigator.deviceMemory`, when present, ≥ 4                                                                  | `lowMemory`                        |

When `deviceMemory` is absent (Firefox, Safari), the check passes and the probe decides.

**The probe** runs after download and asset checking, **before any full indexing**:

1. Start the inference host. Timeout 30 s → `failed: unresponsive`.
2. The isolation self-test (D11).
3. Load the model and embed three fixed probe sentences (in `manifest.ts`). Each vector must be 384-dimensional, finite and unit length within 1e-3, and the cosine of each with its recorded golden vector (computed by the local Node run, stored as 8 leading components plus a checksum) must be ≥ 0.999. A mismatch → `failed: probe`.
4. Time the three embeddings; if the warm per-passage time projects indexing this workspace past 60 minutes, show the envelope prompt (D16) before indexing.

**Out of memory.** A `RangeError` or `WebAssembly.Memory` failure, an ORT allocation error, a worker `error` event, or the host not answering for 30 s during any operation → `failed: memory` (or `unresponsive`), the host is disposed, and keyword search carries on. There is no automatic retry; "Try again" is explicit.

Every failure offers keyword search and never a remote provider (AC5).

### D13. The semantic index (AC6, AC7)

**IndexedDB database `glassbox-semantic`, version 1.** Separate from `glassbox` (v2), so this milestone does not migrate the workspace database, and removal can delete one database.

| Store        | Key                     | Value                                                                                                                                                                    |
| ------------ | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `passages`   | `[workspaceId, noteId]` | `{ schema: 1, workspaceId, noteId, revision, metaRevision, chunker: "para-v1", embedderId, chunks: [{ position, spanHash, locator?, vector: ArrayBuffer }], indexedAt }` |
| `workspaces` | `workspaceId`           | `{ schema: 1, workspaceId, embedderId, eligibleAtLastRun, indexedAtLastRun, envelopeChoice: "all" \| "newest" \| null, lastCompletedAt }`                                |
| `meta`       | string                  | `"assets"` marker (D10)                                                                                                                                                  |

`workspaceId` is `scope.workspaceId` (the manifest UUID, or `BROWSER_ONLY_WORKSPACE_ID`); `"no-workspace"` is never indexed. **Vectors are derived data, not note text**: no passage text is stored. A record per note makes invalidation a single comparison and a single write.

**Reconcile** (on enable, on workspace open, and after each notes change, debounced 2 s):

| Situation                                                             | Action                                                                                                                           |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Record's `embedderId` ≠ current                                       | delete it (model or config changed)                                                                                              |
| Note gone, or no longer `answerable` (`ai-generated`, `no-ask` added) | delete the record and remove its keys from the worker matrix **before** the next query is answered                               |
| `revision` differs                                                    | re-chunk; reuse a stored vector where a new chunk's `spanHash` matches an old one; embed only the rest; write one new record     |
| Only `metaRevision` differs (authorship changed, text unchanged)      | rewrite the record with the new `metaRevision`, vectors reused, so refreshed citations carry the new authorship provenance (AC6) |
| No record                                                             | queue for embedding                                                                                                              |

**Defence in depth at query time.** Even with a stale record, a hit is used only through the D7 join (same `chunkKey`, `revision`, `spanHash` in the current TF-IDF index, which is built from `answerable` notes). An excluded or edited note can never be cited from an old vector.

**Legacy unknown authorship.** Notes without an authorship record are indexed like any other, carry `authorship: "unknown"` through the join, and are never dropped (AC6).

**Write safety.** Each write re-reads the live note's `revision` through the scheduler's snapshot; if the note changed after it was embedded, the write is skipped and the note re-queued. A write for a scope that is no longer current is discarded (`WorkspaceGuard.isCurrent`).

### D14. Indexing: cancellable, throttled, resumable (performance and battery)

`scheduler.ts`, in the page; the worker does the embedding.

- **Batches** of 8 passages. One `embed` message per batch. Queries jump the queue: the worker's message handler checks for a pending `query` between batches, so a query waits for at most one batch.
- **Throttle.** After each batch, wait at least as long as the batch took (a duty cycle of 50% or less), then yield with `requestIdleCallback` (timeout 500 ms) or `setTimeout` where it is absent.
- **Pauses.**
  - `document.visibilityState === "hidden"` pauses after the current batch; visible resumes.
  - Battery: where `navigator.getBattery` exists, `!charging && level < 0.2` pauses with the reason `battery`; "Resume now" overrides until the next reload.
  - The user's "Pause" pauses after the current batch.
- **Cancel** aborts at the batch boundary: the batch in flight finishes in the worker, its result is discarded by operation-id check, and nothing more is dispatched.
- **Resumable.** Progress is the set of `passages` records. After a reload, reconcile finds what is missing and continues where it left off; no other progress state is needed.
- **Order.** Most recently modified notes first, so a partial index covers recent writing.
- **Operations.** Every batch carries `{ opId, scopeKey, corpusGeneration, consentVersion }`. `corpusGeneration` increments whenever `getIndex()` rebuilds. Before a write or a publish, all four are rechecked; a cancelled, superseded, disabled or removed operation is discarded. A late result can never mark the model ready, restore removed assets or publish stale matches.
- **AI 07 boundary.** No background sync, no Service Worker, no cross-tab coordination. Two open tabs may both index; IDB writes are idempotent per `[workspaceId, noteId, revision]`, so the second write is wasted work, not corruption. AI 07 owns large-archive throughput.

### D15. The query path: Ask never waits on indexing

`App.handleSubmit` stays synchronous for keyword-only. When the semantic service reports `ready` or `indexing` (with at least one indexed passage) for the current scope:

1. `interpret` the question as today. Commands, lists and date problems take the keyword path and never call the worker.
2. Compute the scoped note set with `inScope` (the same function and options `execute` will use) and the allowed chunk keys from the current TF-IDF index.
3. Send `query { text, allowedKeys, k: 50, sentences }` with a **1,000 ms deadline**. `sentences` holds the `sentenceSpans` of the top-3 candidates the worker will return, computed in the worker from the texts the page sends with those three keys after the first pass; the closest sentence is the span with the highest cosine.
4. On time: `route(..., { semantic: ranking })`. The answer records `retrieval.mode = "hybrid"` and the coverage.
5. Late, failed, or the model not yet loaded: `route(...)` keyword only, with `retrieval = { mode: "keyword", fallback }` and the fallback line (D19). A late result is discarded by `opId`. The model starts warming if it was cold.
6. A workspace switch or a notes change between send and receive (`scopeKey` or `corpusGeneration` mismatch) discards the result and falls back with `fallback: "stale"`.

The composer is never disabled while semantic work runs. Typing, scrolling and the editor never wait on the worker. With the flag off, or semantic off, `handleSubmit` is unchanged.

### D16. Coverage and the supported envelope (AC7, AC12)

**Coverage is always labelled.** Whenever a hybrid answer is shown, or semantic is on:

- Ask footer: "Keyword + on-device semantic search · semantic index 340 of 1,300 passages".
- Each hybrid answer's disclosure: "Semantic search covered 340 of 1,300 eligible passages. Keyword search covered all 1,300." When complete: "Semantic search covered all 1,300 eligible passages."

A partial index is never presented as exhaustive, and keyword retrieval always runs over every eligible note.

**Initial envelope (caps, to be confirmed by measurement):**

| Dimension                  | Cap                                                                                                                  |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Eligible notes             | 5,000                                                                                                                |
| Eligible passages          | 20,000                                                                                                               |
| Eligible text              | 10 MB (UTF-16 length of the chunk texts)                                                                             |
| Words embedded per passage | the first 256 word pieces (about 190 words); the rest is not embedded, and the disclosure says so                    |
| Device memory              | `deviceMemory` ≥ 4 GB when reported                                                                                  |
| Browsers                   | current Chrome, Edge, Firefox and Safari on desktop; mobile browsers unverified, so allowed only if the probe passes |

The builder measures on named hardware (Build notes): indexing time per 1,000 passages, cold model load, warm query p50/p95, peak JS heap and WASM memory, and IDB size per 1,000 passages, each with the corpus checksum (the editor bench corpus at 1,000 and 5,000 notes) and model checksum. If 20,000 passages would take more than 60 minutes to index on the reference machine, the passage cap is lowered to the measured 60-minute figure.

**Over the envelope.** Indexing does not start. The section shows the scoped choice: **"Index the 20,000 most recently edited passages"** or **"Keep keyword search"**. The choice is saved per workspace (`envelopeChoice`) and the coverage line then reads "Semantic index: newest 20,000 of 31,200 passages." Never a silent sample.

### D17. Lifecycle, disable and remove (AC4, AC8, AC9)

```
off ──Enable──▶ disclosing ──Keep keyword search──▶ off
                   │ Download and enable (consent recorded)
                   ▼
             downloading ──Cancel──▶ off (verified files kept, inactive)
                   ▼                          ╲
             checking-assets                   failed(reason) ──Try again──▶ downloading | checking-assets | probing
                   ▼                          ╱       └──Keep keyword search──▶ disabled
               probing ───────────────────────
                   ▼
              indexing ◀──Resume── paused(reason)
               │   └──Pause──▶ paused
               ▼
               ready ──(notes change)──▶ indexing
any active ──Disable semantic search──▶ disabled (assets kept, inactive)
disabled ──Turn on again──▶ checking-assets (same consent version) | disclosing (consent changed)
any ──Remove downloaded model and semantic index──▶ removing ──▶ off | remove-failed(detail)
startup with stored consent and a changed manifest ──▶ consent-changed ──Review──▶ disclosing
```

- **Enable** is device-wide (`localStorage` `glassbox.semantic.v1`: `{ schema: 1, enabled, consentVersion, consentedAt }`); the index is per workspace.
- **Disable semantic search** sets `enabled: false` and stops dispatching at the **next batch boundary**; the batch in flight finishes and is discarded. A query in flight is discarded and the next answer is keyword. The host is disposed. The section says: "Semantic search is off. The model and index are kept on this device but not used." with the stored size.
- **Remove downloaded model and semantic index:**
  1. Disable as above and await the host's disposal.
  2. `caches.delete("glassbox-semantic-assets-v1")`, then `indexedDB.deleteDatabase("glassbox-semantic")`. A `blocked` event (another tab) waits up to 5 s, then reports.
  3. Clear `glassbox.semantic.v1`.
  4. Only after both deletions resolve, re-measure with `navigator.storage.estimate()` and show "Removed. About 41 MB freed." (the measured difference, or "Removed." if the estimate is unavailable).
  5. Any failure shows the specific step: "Couldn't delete the downloaded model files." or "Couldn't delete the semantic index because another Glassbox tab is using it. Close other tabs and try again." Nothing claims space was freed.

  Notes, the TF-IDF index, conversations and provenance are never touched.

- **Saved answers** that were hybrid keep their recorded contributions after removal; they are history, like any saved answer.

### D18. Settings UI and exact copy (spec content contract, AC4)

Only when `SEMANTIC_BUILD !== "off"`. `SettingsModal` gains a third section, **"Search"**, between "Where notes are kept" and "Appearance". The section header and its first row are eager (a few hundred bytes); everything else is the lazy `SemanticSettings` chunk, loaded when the section's button is pressed or when semantic is already on.

**Layout.** The section is a `<section aria-labelledby>` with an `<h3>`. Inside it: the Keyword row, then the semantic card (`<div role="group" aria-labelledby>`), with a status chip, the resource table as a `<dl>`, the privacy text, a live status line, a progress bar when relevant, and the actions as `<button>`s. There is no nested dialog: the card expands in place.

| Key (`semanticCopy.ts` unless marked eager)                          | Text                                                                                                                                                                            |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| sectionTitle (eager)                                                 | Search                                                                                                                                                                          |
| keywordRow (eager)                                                   | Keyword search · On · Always available                                                                                                                                          |
| enable (eager)                                                       | Enable on-device semantic search                                                                                                                                                |
| cardTitle                                                            | On-device semantic search                                                                                                                                                       |
| experimental                                                         | Experimental                                                                                                                                                                    |
| intro                                                                | Finds passages that use different words from your question. Keyword search stays on and always runs. Results say which search found them.                                       |
| rowModel / valueModel                                                | Model / version · all-MiniLM-L6-v2 · int8 ONNX · revision 751bff3                                                                                                               |
| rowLicence / valueLicence                                            | Licences · Model Apache-2.0 · ONNX Runtime Web 1.31.1 MIT · Tokenizers.js Apache-2.0                                                                                            |
| rowOrigin / valueOrigin                                              | Download origin · [origin][base]semantic/ (this site)                                                                                                                           |
| rowDownload / valueDownload                                          | Network download · About [39] MB, once                                                                                                                                          |
| rowStorage / valueStorage                                            | Storage on this device · About [39] MB for the model, plus about [X] MB for this notebook's index ([N] passages). Estimate.                                                     |
| rowMemory / valueMemory                                              | Working memory · About [M] MB while indexing, measured on [hardware]. Estimate; not measured on this device. — or — Not measured yet                                            |
| rowRuntime / valueRuntime                                            | Runs on · WebAssembly in this browser tab. No GPU, account or API key.                                                                                                          |
| rowSupport                                                           | This browser · Supported / Checking… / Not supported: [reason]                                                                                                                  |
| privacy (spec, exact)                                                | Your notes stay on this device for search. Downloading model files requires a network connection.                                                                               |
| privacyMore                                                          | The model runs with no network access. Images linked from your notes still load from their own sites, as they do today.                                                         |
| truncation                                                           | Long passages are compared by their first 190 words or so.                                                                                                                      |
| downloadAndEnable (spec)                                             | Download and enable                                                                                                                                                             |
| keepKeyword (spec)                                                   | Keep keyword search                                                                                                                                                             |
| downloading (spec)                                                   | Downloading · [12.4] of [38.5] MB                                                                                                                                               |
| checking                                                             | Checking downloaded files                                                                                                                                                       |
| probing                                                              | Testing the model on this device                                                                                                                                                |
| indexing (spec)                                                      | Building semantic index · [340] of [1,300] passages                                                                                                                             |
| keywordDuring                                                        | Keyword search is still available.                                                                                                                                              |
| cancel                                                               | Cancel                                                                                                                                                                          |
| pause / resume                                                       | Pause / Resume                                                                                                                                                                  |
| paused                                                               | Paused · [340] of [1,300] passages indexed                                                                                                                                      |
| pausedHidden                                                         | Paused while this tab is in the background                                                                                                                                      |
| pausedBattery                                                        | Paused to save battery. Indexing continues when the device is charging.                                                                                                         |
| resumeNow                                                            | Resume now                                                                                                                                                                      |
| ready                                                                | Ready · [1,300] of [1,300] passages                                                                                                                                             |
| readyPartial                                                         | Ready · newest [20,000] of [31,200] passages                                                                                                                                    |
| disable (spec)                                                       | Disable semantic search                                                                                                                                                         |
| remove (spec)                                                        | Remove downloaded model and semantic index                                                                                                                                      |
| disabled                                                             | Semantic search is off. The model and index are kept on this device but not used. ([41] MB)                                                                                     |
| turnOnAgain                                                          | Turn on again                                                                                                                                                                   |
| removing                                                             | Removing…                                                                                                                                                                       |
| removed                                                              | Removed. About [41] MB freed. / Removed.                                                                                                                                        |
| removeFailedAssets                                                   | Couldn't delete the downloaded model files. Try again.                                                                                                                          |
| removeFailedIndex                                                    | Couldn't delete the semantic index because another Glassbox tab is using it. Close other tabs and try again.                                                                    |
| failed (spec, exact)                                                 | Semantic search is unavailable. Keyword search is still available.                                                                                                              |
| reasonInterrupted                                                    | The download was interrupted. Files already checked are kept.                                                                                                                   |
| reasonOffline                                                        | You're offline. Files already checked are kept. Try again when you're connected.                                                                                                |
| reasonIntegrity                                                      | A downloaded file didn't match its expected checksum, so it was discarded.                                                                                                      |
| reasonQuota                                                          | Not enough storage space on this device. About [X] MB more is needed.                                                                                                           |
| reasonMemory                                                         | This device ran out of memory while running the model.                                                                                                                          |
| reasonUnresponsive                                                   | The model stopped responding.                                                                                                                                                   |
| reasonProbe                                                          | The model gave unexpected results in a test on this device, so it wasn't used.                                                                                                  |
| reasonIsolation                                                      | This browser couldn't run the model without network access, so it wasn't started.                                                                                               |
| unsupported.insecure / noWasmSimd / noWorker / noStorage / lowMemory | Needs a secure (https) page. / Needs WebAssembly with SIMD. / Needs web workers. / Needs browser storage (IndexedDB and Cache Storage). / Needs at least 4 GB of device memory. |
| tryAgain                                                             | Try again                                                                                                                                                                       |
| consentChanged                                                       | The approved model has changed. Review the details before anything is downloaded.                                                                                               |
| review                                                               | Review details                                                                                                                                                                  |
| envelope                                                             | This notebook has [31,200] passages. Semantic search supports up to [20,000] on this device.                                                                                    |
| envelopeNewest                                                       | Index the [20,000] most recently edited passages                                                                                                                                |
| persistDenied                                                        | The browser may clear these files when space is low.                                                                                                                            |

Rules for the values:

- Every size comes from the manifest or a live estimate; an estimate says "Estimate" and an unknown says "Not measured yet" or "Unknown". Never a made-up number.
- MB are decimal (1,000,000 B), rounded up, so the shown download is never smaller than the real one.
- **Download and enable** is disabled, with the reason as its description (`aria-describedby`), while support is "Checking…" or "Not supported", or the quota check fails.
- Neither button is pre-selected. On opening the card, focus goes to the card heading. "Keep keyword search" collapses the card and records nothing.
- The status chip shows: Off · Downloading · Checking · Testing · Building index · Paused · Ready · Unavailable · Inactive.

### D19. Ask UI changes and copy (spec content contract)

Eager in `COPY.semantic` (small strings only):

| Key                               | Text                                                                                                                                     |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| footerHybrid                      | Keyword + on-device semantic search · semantic index [340] of [1,300] passages                                                           |
| footerHybridComplete              | Keyword + on-device semantic search                                                                                                      |
| relatedHeading                    | Related passages                                                                                                                         |
| relatedBody                       | These passages use different words from your question. Similar meaning isn't evidence that they answer it.                               |
| keywordContribution               | Keyword contribution                                                                                                                     |
| semanticContribution              | Semantic contribution                                                                                                                    |
| similar / notSimilar / notClosest | Similar meaning / Not similar enough / Not among the closest passages                                                                    |
| noSharedWords                     | No shared words                                                                                                                          |
| keywordRank / semanticRank        | keyword rank [n] / semantic rank [n]                                                                                                     |
| closest                           | Closest sentence to your question:                                                                                                       |
| similarityLimit                   | Similar meaning is a suggested connection, not evidence that a passage answers your question. Neither match is a measure of correctness. |
| orderLine                         | Order: keyword and semantic ranks combined (reciprocal rank fusion).                                                                     |
| semanticPool                      | Semantic pool: the 50 closest passages in this scope; up to 5 judged after combining.                                                    |
| coverage                          | Semantic search covered [340] of [1,300] eligible passages. Keyword search covered all [1,300].                                          |
| coverageComplete                  | Semantic search covered all [1,300] eligible passages.                                                                                   |
| fallbackTimeout                   | Semantic search didn't respond in time. This answer uses keyword search only.                                                            |
| fallbackStarting                  | Semantic search is starting. This answer uses keyword search only.                                                                       |
| fallbackPaused                    | Semantic indexing is paused and nothing is indexed yet. This answer uses keyword search only.                                            |
| fallbackUnavailable               | Semantic search is unavailable. This answer uses keyword search only.                                                                    |
| fallbackStale                     | Your notes changed while searching. This answer uses keyword search only.                                                                |

- `COPY.engineFooter` ("Keyword search · no model enabled") is unchanged when semantic is off, or when it is compiled out.
- **Heading.** When `retrieval.lead === "semantic"`, the passages heading is "Related passages" with `relatedBody`; otherwise "Matching passages" as today.
- **Limitations** for a hybrid answer: `keywordDisclaimer`, `similarityLimit`, `poolLimit`, `semanticPool`, the coverage line, `authorshipLimit`, and the date line when present. A fallback answer adds its fallback line to the usual keyword limitations.
- **Cards** keep Open source, Open current version and evidence notices unchanged (passage-level navigation, AC10).
- **Ask scope controls** are unchanged. There is no per-question mode switch in this milestone; the mode is the setting.

### D20. Accessibility

**Settings.**

- The progress bar is `<progress>` with a visible text value and an `aria-labelledby` pointing at the status line; the status line is a polite live region that announces state changes (Downloading, Checking, Testing, Building index, Paused, Ready, Unavailable, Removed) and **at most every 10%** during download and indexing, never per batch.
- Failures use `role="alert"` once, with the reason line following in the same region.
- After an action, focus moves to the next action's button (Cancel after Download and enable; Try again after a failure; the Enable button after removal). If the next action is a disabled button, focus goes to the status line (`tabindex="-1"`).
- Disabled buttons expose their reason with `aria-describedby`. Destructive "Remove…" is not styled as primary, and is a `<button>` with text, not an icon.
- The resource table is a `<dl>` so each label and value are read together. "Experimental" is text, not colour alone.
- The modal's existing focus trap, Escape and `inert` behaviour are unchanged.

**Ask.**

- The contribution lines are text inside the existing disclosure, in reading order: Keyword contribution, then Semantic contribution, then Closest sentence.
- The closest sentence is a `<q>` or `<blockquote>` with the note title as its accessible source.
- The fallback line is part of the answer's limitations, so it is read with the answer; nothing new is announced separately.
- The footer change is static text (not live) so it does not interrupt typing.

**Everywhere.** Touch targets ≥ 44 × 44 px; only existing CSS variables, verified in light and dark themes for 4.5:1 text contrast; no animation beyond existing 150 ms colour transitions, disabled under `prefers-reduced-motion`; the progress bar's motion is the value change only. The hidden iframe has `aria-hidden="true"`, `tabindex="-1"` and `hidden`, so it is never in the tab order or the accessibility tree. Breakpoints: below 480 px the resource rows stack label over value; actions wrap to full width below 480 px.

### D21. Performance and bundle budgets

**Initial route.**

| Build                                       | Budget                                                                      | Target                                         |
| ------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------- |
| Production (`VITE_SEMANTIC` unset)          | ≤ 175,265 B gzip (baseline 172,193 B + 3,072 B), enforced by `bench:bundle` | **+0 B** (phase 1 and phase 2 are tree-shaken) |
| `VITE_SEMANTIC=1` (measured, informational) | ≤ 175,265 B                                                                 | ≤ +1,500 B                                     |

- Eager (flag on only): `flag.ts`, `useSemantic` (status snapshot and a dynamic import), the Settings stub, `COPY.semantic`, the contribution lines in `CandidateRow`, and the `retrieval` handling in `handleSubmit`.
- Lazy: `service.ts` and everything it imports (loader, store, scheduler, host, `semanticCopy.ts`), `SemanticSettings` and its CSS. The worker script is a separate asset fetched only after consent.
- `fusion.ts`, `providers.ts` and `sentences.ts` are imported by `router.ts` **only** through `ExecuteOptions` handling; with the flag off, the code path is dead and must be removed (verify by searching the production bundle for `"hybrid-rrf60"`).
- Update the bundle baseline only if needed and justified, as in AI 04.

**Runtime.**

- Nothing semantic happens at boot. `useSemantic` reads `glassbox.semantic.v1` lazily; with `enabled: false` (or absent) it imports nothing.
- With semantic enabled, the service is imported after first paint (`requestIdleCallback`), and the model starts only when the workspace has eligible passages to index or a question is asked.
- **Measured and recorded in Build notes, not CI-gated:** cold model load, warm query p50/p95, indexing passages per minute, peak memory, and IDB bytes per 1,000 passages, on named hardware. Targets: warm query p95 ≤ 150 ms; matrix search over 20,000 passages ≤ 30 ms.
- **Editor benches P1–P3 must not regress** (`npm run bench:editor:smoke --compare` against `4b1f1be`). Nothing in the editor or rail render path changes, and indexing runs off the main thread, with the page doing only scheduling and IDB writes between idle callbacks.
- `App.indexcost.test.tsx`: enabling semantic search, and indexing, build **zero** extra TF-IDF indexes; one question still builds at most one.

### D22. Privacy and no telemetry

- No telemetry, analytics, crash reporting or usage pings, from the page or the worker.
- The only model-related network requests are the D10 GETs to the files in the approved manifest, after consent, with no cookies, no referrer and no query string. No question, note text, vector, transcript, workspace id or device detail is ever sent.
- Model training on personal writing, remote inference and API keys are out of scope and nothing in the code path supports them.
- The existing caveat stays honest: images linked from notes load from their own hosts. That is a reading-surface behaviour, never an exemption for inference.

## Validation

**AC traceability.**

| AC  | Where            | Tests                                                                                                                |
| --- | ---------------- | -------------------------------------------------------------------------------------------------------------------- |
| 1   | D1, D21          | e2e fresh profile: zero `/semantic/` requests, footer unchanged; production bundle contains no semantic code         |
| 2   | D2, D5           | `candidates.test.ts`: four candidates, same corpus checksum, policies and licences in the report                     |
| 3   | D6               | `decision.test.ts`: G1–G7 on hand-built case results, Wilson intervals, the BM25 no-go rule                          |
| 4   | D10, D17, D18    | `consent.test.ts`, `SemanticSettings.test.tsx`, e2e setup; renewed consent on manifest change                        |
| 5   | D12              | `capability.test.ts` per failure; e2e with `deviceMemory` = 2 and with no SIMD (stubbed)                             |
| 6   | D13              | `store.test.ts` (fake-indexeddb): edit, delete, exclude, model change, metadata-only revision, legacy unknown author |
| 7   | D16              | `fusion.test.ts` coverage; App test: footer and disclosure counts during indexing                                    |
| 8   | D10              | `loader.test.ts`: interrupt, offline, integrity, quota, cancel; nothing ready without the marker                     |
| 9   | D17              | `service.test.ts`: disable boundary, remove order, blocked delete, no "freed" before success                         |
| 10  | D7, D8, D9       | `router.hybrid.test.ts`, `fusion.test.ts`, `CandidateRow.test.tsx`                                                   |
| 11  | D3, D10, D11     | `lockdown.test.ts`; e2e isolation self-test and request inspection; `loader.test.ts` URL allowlist                   |
| 12  | D16, Build notes | envelope prompt tests; measurements recorded                                                                         |

**Unit (Vitest, no network; `src/test/setup.ts` makes any `fetch` to a `/semantic/` path throw "Tests must not download model assets"):**

- `src/engine/fusion.test.ts`:
  - RRF arithmetic on hand-checked lists, k = 60, ties by `noteId` then `position`;
  - a chunk in one list only; both lists empty; the pool cut at 5;
  - eligibility by either provider, each rejection reason recorded;
  - a relevant low-overlap paraphrase (keyword coverage 0) stays eligible under `SEMANTIC_POLICY`;
  - an irrelevant high-similarity passage below τ is set aside; above τ it leads only as "semantic", and the answer heading is Related passages;
  - a stale hit (revision or `spanHash` differs) is dropped and counted as not indexed;
  - the tie rule ignores semantic-only candidates.
- `src/engine/router.hybrid.test.ts`:
  - **keyword path byte-identical**: `execute` with no options deep-equals today's output for every existing router fixture and every AI 02 dev query;
  - **keyword runner-up behaviour unchanged** (`needsMeaning`) when semantic is present but ranks nothing new;
  - scope parity: semantic `allowedKeys` equal the keyword scope for tags, collections, dates, excluded tags;
  - `clarify-date`, commands and lists never read the semantic ranking;
  - authorship: owner, declared other, unknown, and attributed quotation fixtures, before and after a metadata-only revision, carry the same labels through both providers.
- `src/engine/sentences.test.ts`: spans are verbatim slices; abbreviations, no terminal punctuation, a single sentence, CRLF bodies.
- `src/semantic/embedder/fake.test.ts`: deterministic, unit length, concept table, empty input.
- `src/semantic/manifest.test.ts`: `consentVersion` changes with model, revision, origin, files, rounded size or memory; not with unrelated fields; the D3 hashes and sizes match the manifest.
- `src/semantic/loader.test.ts` (mocked `fetch` with fixture bytes, mocked `caches`):
  - only manifest URLs are fetched; a redirect or another URL throws before any request;
  - progress from declared bytes; oversize body fails as integrity;
  - interrupt mid-file, offline, integrity mismatch and quota error each give their state, keep verified files and never write the marker;
  - retry downloads only the missing files; cancel leaves nothing ready.
- `src/semantic/store.test.ts` (fake-indexeddb): every D13 reconcile row; vector reuse by `spanHash`; a write skipped when the note changed after embedding; a write discarded for a stale scope; workspaces never share records.
- `src/semantic/scheduler.test.ts` (fake timers): batch size, duty cycle, pause on hidden and battery, resume, cancel at the batch boundary, query priority, operation-id rechecks, newest-first order.
- `src/semantic/capability.test.ts`: each check's failure reason; `deviceMemory` absent passes.
- `src/semantic/host/lockdown.test.ts`: every replaced global throws the documented error and cannot be reassigned.
- `src/semantic/service.test.ts`: the D17 state machine, including disable during indexing (batch discarded), remove ordering, a blocked `deleteDatabase`, consent changed at startup, and that a cancelled operation cannot mark ready or restore removed assets.
- `bench/retrieval/candidates/candidates.test.ts`:
  - the `tfidf` arm equals `npm run eval:retrieval`'s case results;
  - `--release` is refused and `loadHeldout` is never called;
  - `--embedder minilm` is refused when `CI` is set;
  - `prepare` twice with different vectors exits 2;
  - cross-adapter gate compares against the in-run `tfidf` arm; a corpus mismatch still blocks;
  - the fake-embedder banner is the report's first line.
- `bench/retrieval/candidates/decision.test.ts`: G1–G7 with hand-built results, including the 13-case arithmetic (7/13 passes, 6/13 fails), Wilson intervals, and the BM25 rule.

**App-level (`src/App.semantic.test.tsx`, flag `fake`, fake host in-process):**

- semantic off: Ask unchanged, footer "Keyword search · no model enabled", zero semantic imports;
- semantic ready: the spec's synthetic delegation example retrieves the low-overlap "checking the draft after handing it over" passage, with both contribution lines and the closest sentence;
- a host that never answers: the answer appears at the 1,000 ms deadline (fake timers) with the fallback line, and typing is never blocked;
- indexing in progress: answers show partial coverage counts;
- a workspace switch mid-query discards the result (`stale`) and never shows the other workspace's passages;
- adding `no-ask` to a note removes it from semantic results before the next answer;
- `App.indexcost.test.tsx`: the D21 case.

**Components.** `SemanticSettings.test.tsx`: every D18 state renders its exact copy and next action; disabled reasons; focus moves; live region throttling. `CandidateRow.test.tsx`: every cell of the D9 tables; no numbers or percentages rendered.

**Storybook.** `semantic/*.stories.tsx`: disclosure (supported, checking, unsupported with each reason), downloading, checking, probing, indexing, paused (user, hidden, battery), ready, ready partial, envelope prompt, each failure reason, disabled with assets, removing, removed, remove failed, consent changed; and `ChatMessage` stories for a hybrid answer, a semantic-led answer and a fallback answer; each in light and dark. `npm run test:storybook` (with the a11y addon) and `npm run build-storybook`.

**e2e (`e2e/semantic.spec.ts`, `VITE_SEMANTIC=fake`, fixture assets served by `page.route` with matching hashes; the real model is never fetched):**

- **Fresh profile:** load, ask a question, open Settings; assert zero requests to `/semantic/` and no worker or iframe created (AC1).
- **Consent flow:** Enable → disclosure shows every row → Keep keyword search → zero requests. Enable → Download and enable → Downloading → Checking → Testing → Building index → Ready; requests are exactly the manifest URLs, GET, no cookies, no query string.
- **Request inspection during search:** after ready, ask three questions; assert **zero** network requests of any kind from the page, iframe or worker, and that no request body or URL ever contained the question or note text.
- **Isolation:** the self-test passes; a debug hook (fake build only) asks the worker to `fetch` an external URL and gets the lockdown error; Playwright sees no request.
- **Offline after download:** `context.setOffline(true)`, reload, Turn on again → Checking → Ready from Cache Storage; ask a question; hybrid answer.
- **Interrupt and integrity:** abort one route mid-body → Try again downloads only the missing file; serve wrong bytes → integrity failure, never ready.
- **Quota:** stub `navigator.storage.estimate` low → Download and enable disabled with the reason.
- **Disable and remove:** disable during indexing → inactive label, keyword footer; remove → Removed, then Cache Storage and `glassbox-semantic` are gone; notes unchanged.
- **Keyboard only:** reach Search, enable, consent, cancel and remove with Tab, Enter and Space; focus lands as D20 says.
- **Viewports** 480, 768 and 992 px; both themes; `prefers-reduced-motion`.
- The existing e2e suite runs unchanged with `VITE_SEMANTIC=fake` (semantic off by default) and passes.

**Eval.** `npm run eval:retrieval` (unchanged, dev, compare) reports identical figures to `tfidf-503b0c8-20261220-dev`. `npm run eval:retrieval:candidates` (fake) runs in CI as an informational step in the existing `eval` job and uploads its report. The `minilm` run is local, recorded in `bench/retrieval/decisions/` and in Build notes.

**Gates:** `npm run check`, `npm run build`, `npm run bench:bundle` (production, flag unset), `VITE_SEMANTIC=1 npm run build && npm run bench:bundle` (reported), `npm run test:e2e`, `npm run test:storybook`, `npm run build-storybook`, `npm run eval:retrieval`, `npm run eval:retrieval:candidates`, `npm run bench:editor:smoke`.

## Non-negotiables

- Keyword search is always on, always complete over eligible notes, and never waits for semantic work.
- Semantic search is off by default, needs explicit consent after full disclosure, and is compiled out of production builds in this milestone.
- No LLM, no generated text, no similarity or confidence numbers or percentages in the UI.
- No network from the inference environment; no telemetry anywhere; no CDN, model hub or remote fallback; only manifest URLs, after consent.
- No asset is used before its hash is verified, at download and again at every activation.
- Semantic results come only from the same `inScope` notes as keyword, are cited through the same revision-aware chunk, and never include `ai-generated`, `no-ask` or deleted notes.
- The keyword policy (thresholds, pool, tie rule) is unchanged. `execute` without options is byte-identical.
- Tests and CI never download a model. No eval judgment, fixture or q030 changes. `eval:retrieval:release` is never run by the builder.
- Removal never claims space was freed before it was.

## Out of scope

- Enabling semantic search by default, or in the production build (owner, after held-out confirmation and hosting).
- Remote inference, API keys, model training or fine-tuning on personal writing, generated answers or explanations.
- WebGPU or WebNN acceleration; multi-threaded WASM (needs cross-origin isolation, which Pages cannot provide).
- More than one dense model; model choice in the UI; non-English models.
- Replacing TF-IDF with BM25 for Keyword search (recommended separately if D6 says so).
- HTTP Range resume within a file; Service Worker caching; cross-tab coordination; large-archive throughput beyond the envelope (AI 07).
- A per-question mode toggle in Ask; semantic search in Explore (AI 04) or in the rail's search.
- New eval fixtures, a `paraphrase` slice expansion, new judgments, adjudication, a new `tfidf` baseline, and q030 (owner).
- Semantic contributions for saved conversations re-run against a later index.

## Open risks

1. **The eval is small.** 13 dev and 7 held-out paraphrase cases: one case is 7.7 or 14.3 points. A dev go can be luck. Mitigation: paired counts and Wilson intervals in the record; release needs the owner's held-out run; consider a larger paraphrase slice first (owner).
2. **Unadjudicated support.** G3 is a proxy (grade-0 answers), not support. A semantic answer with a grade-1 or grade-2 note can still be unsupported. Until the 49 drafts and new hybrid answers are adjudicated, "no new unsupported answers" is not proven.
3. **False answers to unanswerable questions.** Embeddings always find something. τ is the only guard and is chosen on dev; held-out may disagree.
4. **Sandboxed-iframe isolation support.** Blob workers in an opaque-origin `srcdoc` iframe with a meta CSP behave slightly differently across engines (especially Safari). The self-test makes failure safe (no start), but some browsers may be unsupported.
5. **Download size.** About 39 MB is a lot on a metered connection. Disclosed up front; nothing happens without consent.
6. **CPU and battery.** Single-thread WASM indexing of 20,000 passages may take tens of minutes. Throttled, pausable and resumable, but still real work.
7. **Truncation.** Passages longer than about 190 words are compared by their opening only. Disclosed.
8. **English-only model.** Non-English notes get weak or misleading similarity. Not disclosed per note in this milestone; a follow-up could detect language.
9. **Upstream model terms.** `all-MiniLM-L6-v2` is Apache-2.0, but it was trained on datasets with their own terms. Owner review is required before release.
10. **`node_modules` growth.** `onnxruntime-web` unpacks to about 150 MB, which slows `npm ci` in every CI job. Accepted for phase 1 (eval reproducibility); revisit if CI time suffers.
11. **Two tabs.** Both may index; writes are idempotent but the work is duplicated (AI 07).

## Owner decisions needed

1. **Held-out confirmation.** Run `npm run eval:retrieval:release` with the `hybrid` adapter at the frozen τ (logged in `exposure-log.json`), and decide release against AC3.
2. **Production hosting** of the model and WASM files: committed under `public/semantic/` (about 39 MB in git history), a GitHub Release asset proxied to the same origin, or another first-party host. Until decided, `VITE_SEMANTIC` stays unset in the Pages build.
3. **Model-weight and training-data terms** for `all-MiniLM-L6-v2`, and the dependency licences (MIT, Apache-2.0), for release.
4. **Adjudicate** the 49 draft judgments (and the new hybrid answers) so the supported-case gate can be evaluated.
5. **BM25.** If the record shows BM25 meeting G1–G5, whether to adopt it for Keyword search in a separate change.
6. **Paraphrase slice size** before any release decision; and q030, as before.

## Build notes

**Scope built: phase 1 only (evaluation).** Phase 2 (the runtime feature: D9–D22) is **deferred by owner scoping**, not by the decision record. The app's behaviour and initial route are unchanged. See "Phase 2: what is needed to start" below.

### Verdict

**No-go (dev), real model.** Record: `bench/retrieval/decisions/ai-05-semantic-fd9be3d-20261220-dev.{json,md}` (`--embedder minilm`, `Xenova/all-MiniLM-L6-v2` int8 at `751bff3`, onnxruntime-web 1.31.1, embedder id `minilm-l6-v2-int8@751bff3/wp256-mean-l2/v1`, corpus `sha256:d3e6214404e9`, vectors `sha256:9ae4cd955c12`). τ = 0.5 by D6 step 1 (no τ in the grid qualified, so the fallback applies).

Hybrid (RRF k = 60) against TF-IDF on dev, 80 cases:

| Gate                                 | Verdict       | Numbers                                                                                                    |
| ------------------------------------ | ------------- | ---------------------------------------------------------------------------------------------------------- |
| G1 paraphrase Recall@5 gain ≥ 10 pp  | Pass          | 5/13 [17.7%, 64.5%] → 12/13 [66.7%, 98.6%], +53.8 pp; gained q006 q028 q046 q058 q062 q072 q104, lost none |
| G2 zero new false answers            | **Fail**      | 1 new: q019 (false answers 11/26 → 12/26)                                                                  |
| G3 zero new grade-0 passages         | **Fail**      | 1 new: q011 ("When is Odile's birthday?" answered from a grade-0 passage)                                  |
| G4 Recall@5 not lower, refusals ≤ +1 | Pass          | Recall@5 31/42 → 40/42; non-paraphrase answerable refusals 9 → 7                                           |
| G5 citations                         | Pass          | 46/46 valid                                                                                                |
| G6 determinism                       | Pass          | vector checksum and double run matched                                                                     |
| G7 supported cases                   | Not evaluated | 49 drafts unadjudicated (reported, never passed)                                                           |

Per-candidate dev metrics (τ 0.5):

| Arm                | Recall@5 | False answers | False refusals | Paraphrase Recall@5 | Blocking gates                                                                        |
| ------------------ | -------- | ------------- | -------------- | ------------------- | ------------------------------------------------------------------------------------- |
| tfidf (comparator) | 31/42    | 11/26         | 19/42          | 5/13                | —                                                                                     |
| bm25               | 31/42    | 11/26         | 19/42          | 5/13                | G1 Fail; G2–G6 Pass                                                                   |
| dense              | 40/42    | 8/26          | 22/42          | 12/13               | G2 Fail (q019 q031 q066), G3 Fail (q031), G4 Fail (q012 q021 q057 q106 newly refused) |
| hybrid             | 40/42    | 12/26         | 15/42          | 12/13               | G2 Fail (q019), G3 Fail (q011)                                                        |

τ grid, hybrid new false answers / new grade-0: 0.3 → 8 / 8, 0.35 → 8 / 7, 0.4 → 7 / 5, 0.45 → 2 / 1, 0.5 → 1 / 1. Recall@5 40/42 and paraphrase 12/13 at every τ. The semantic signal is strong for recall; the blocker is two refusal-safety cases that τ alone does not remove within the grid. BM25 differs from TF-IDF on 2 of 80 cases (q004 selects a different passage of the same note; q112 refuses) with identical aggregates, so the BM25 rule (D6) does not trigger and BM25 alone is not worth adopting on this evidence.

Fake embedder (CI plumbing check, `npm run eval:retrieval:candidates`, about 1.2 s): hybrid 34/42, false answers 12/26, paraphrase 7/13; dense 28/42; no-go. These numbers are not evidence; the report says so first.

Envelope: the full real-model run (download verification, two embedding passes over the corpus and 80 queries per arm, five-τ grid) takes about 6 s wall clock on an Apple M1, Node 22.21.0, WASM single thread. Model and runtime downloaded once into `.cache/` (model about 23 MB; runtime install about 154 MB, outside `node_modules`).

### What was built

- `src/engine/providers.ts`: provider policies and ids (`keyword-tfidf@1`, `semantic(name, τ)`, `hybrid-rrf60@1`), `RRF { k: 60, depth: 50 }`, `SemanticRanking` and helpers.
- `src/engine/fusion.ts`: `joinHits`, `fuse`, `rankCandidates`, `decideCandidates`, `executeWith`. With no options `executeWith` returns `execute` unchanged; hybrid without a semantic ranking falls back to keyword with `fallback: "unavailable"`.
- `src/semantic/embedder/{types,fake}.ts`: `Embedder`, `cosine`, the deterministic fake (`fake-hash-v1`, FNV-1a, 64 dims, concept groups).
- `src/types.ts`: optional `CandidateDecision.keywordRank/semantic/fusedRank` and `Answer.retrieval` (unused by the app).
- `src/engine/router.ts`: `export` added to existing helpers; no logic change.
- `bench/retrieval/candidates/`: BM25 (k1 1.2, b 0.75), dense and hybrid adapters, MiniLM embedder (bench-only, dynamic import from `.cache`), gates G1–G7 with Wilson intervals, τ grid, decision, CLI, Markdown report, Node entry.
- `bench/retrieval/gate.ts` (`crossAdapter` identity) and `adapter.ts` (optional `prepare`).
- `scripts/eval-semantic-local.mjs`, npm scripts `eval:retrieval:candidates` and `eval:retrieval:semantic-local`; a CI eval step runs the fake candidates.
- `src/test/setup.ts`: fetch guard ("Tests must not download model assets").
- Tests: `fusion.test.ts`, `fake.test.ts`, `candidates.test.ts`, `decision.test.ts`.

### Checks

- Initial route bundle 172,193 B, unchanged (`check-bundle`, not updated).
- `npm run eval:retrieval` output identical to before except the report path.
- Typecheck, prettier and oxlint (23 warnings, unchanged) pass; full Vitest suite 2,313 tests pass.
- `package.json` dependencies and `package-lock.json` unchanged.

### Deviations, with reasons

1. **No model runtime in `package.json`** (owner scoping, supersedes Open risk 10 and D4's devDependency). The local script installs `onnxruntime-web@1.31.1` and `@huggingface/tokenizers` at pinned versions into `.cache/semantic-runtime/` and downloads the model into `.cache/semantic/` with sha256 checks. `.cache/` is gitignored. CI never loads it; `--embedder minilm` is refused under `CI`.
2. **MiniLM embedder lives in `bench/retrieval/candidates/minilm.ts`**, not `src/semantic/`, so the app never references the runtime. `sentences.ts`, `manifest.ts`, `consentVersion` and the `closest` sentence are phase 2.
3. **`executeWith` lives in `fusion.ts`** instead of extending `execute`'s signature, so the shipped keyword path stays byte-identical and the seam is tree-shaken from the app. `SHOWN` is duplicated as a local constant in `fusion.ts` because exporting it from `router.ts` cost one byte.
4. **`similarity-below-threshold`** is carried on `CandidateDecision.semantic.rejection`, not added to `Rejection`, to keep `answerView.ts` and the bundle unchanged.
5. **`prepare(corpus, queries, now)`** takes `now` so the adapters interpret queries with the fixed clock; `--tau` is optional (the grid rule is used without it).
6. **The D6 step 1 τ rule** is applied literally (highest qualifying τ, else 0.5). Because answering is monotone in τ the highest qualifying τ is usually the top of the grid; the report also lists the lowest qualifying τ. Owner to confirm the wording.

### Known limitations

- Dev only: 80 cases, 13 paraphrase cases (one case moves paraphrase Recall@5 by 7.7 pp). No held-out run.
- G7 cannot pass until the 49 draft judgments are adjudicated; G3 is the proxy.
- Synthetic, short, English corpus.

### Phase 2: what is needed to start

1. A dev **go**: a hybrid that clears G2 and G3 (for example a semantic-only answer requiring keyword coverage, a higher τ grid, or a better model), re-run with `npm run eval:retrieval:semantic-local -- --record`, then the held-out confirmation (owner).
2. Owner decisions 2 and 3 (hosting; model-weight, training-data and dependency terms).
3. Then D9–D22: `public/semantic/` manifest with `consentVersion` and the hash-verified loader, the worker and sandboxed iframe host, the per-workspace semantic index, the settings UI and Ask copy, `VITE_SEMANTIC` flag-on bundle budgets, and bench P1–P3.

### Review fixes

1. **Runtime install pruning.** `scripts/eval-semantic-local.mjs` installed only the missing pin into a `package.json` with no dependencies, so npm pruned the other pin as extraneous and the runs alternated. The install plan now lives in `bench/retrieval/candidates/runtime.ts` (`planRuntimeInstall`): when any pin is missing or differs, every pin is written as a dependency and installed together (`npm install --ignore-scripts --no-package-lock`). Tested in `runtime.test.ts`, and checked end to end by deleting one package and running twice.
2. **`--record` with the fake embedder.** It wrote a fake decision into the append-only `decisions/` and would block a real record that day. `--record` is now a usage error unless `--embedder minilm` ("a fake run is not decision evidence"); tested in `candidates.test.ts`.

### Owner decisions still needed

Held-out run; model hosting; model-weight and training-data terms; BM25 adoption (not recommended on this evidence); paraphrase slice size; the τ-rule wording; adjudicating the 49 drafts (and q030, as before).
