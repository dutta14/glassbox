# AI 02: measure retrieval quality and failure (issue #40). Architecture contract

This contract governs `specs/roadmap/ai-02-retrieval-evaluation.md`, which has 11 acceptance criteria. The mockup is `specs/roadmap/images/ai-02.png`.

The milestone delivers a decision instrument and a pinned baseline. It is not a claim that today's retrieval is accurate. **Do not change retrieval, the router, its thresholds or any app behaviour.**

## Today (verify before building)

- Ask runs through pure functions in `src/engine/`.
  - `router.ts` provides `route()`, `createIndex()`, `answerable()`, `classify()`, `passesGate()`, `tierFor()`, and `GATE = { minScore: 0.15, minCoverage: 0.5 }`.
  - `tfidf.ts` provides `buildIndex()` and `search()`.
  - `tokenize.ts` and `copy.ts` hold the tokenizer and the UI copy.
- The engine modules import only `../types` and each other. There is no DOM and no storage, so a headless Node evaluation can import them directly. Check whether any of them reaches `localStorage`, `window` or `Date.now()`. If one does, inject `now` and keep the evaluation deterministic.
- A refusal is the router declining when the best passage fails `GATE`. AI 01 (#39), which changes retrieval, has **not** landed. The baseline therefore has one revision: the current `main`, with its commit recorded. Later milestones compare against it.
- The Editor 01 harness set the conventions for this kind of work: `bench/tsconfig.json`, Node type stripping, `vitest.bench.config.ts`, append-only baselines, versioned JSON plus Markdown reports, a `Not measured` discipline, and an informational CI job. Reuse those conventions. Do not invent a second set.
- The repository has a `LICENSE` file for code. Criterion 10 says that license does **not** cover fixtures or datasets.

## Layout

```
bench/retrieval/
  README.md            how to run, how to read a report, rubric pointer, partition procedure, licensing status, limits
  RUBRIC.md            human-judgment rubric: relevance, provenance fidelity, answer support (separate axes)
  manifest.json        versioned corpus manifest (schemaVersion 1): fixtures, provenance, permitted uses, licence,
                       queries (id, category, partition, family, answerability, date semantics), relevance labels
  fixtures/notes/      synthetic notes (Markdown with frontmatter), authored for this repo, English
  fixtures/dev.json    80 dev queries   } split by family so near-duplicates and source-note
  fixtures/heldout.json 40 held-out queries } families never straddle partitions
  judgments/           human labels: judgments.json (rater, date, axis labels, disputed, adjudication)
  exposure-log.json    append-only log of every held-out read (who/when/command/commit)
  schema.ts            types + runtime validation of manifest, queries, judgments (no `any`)
  adapter.ts           RetrievalAdapter interface; `tfidfRouterAdapter` wraps the current engine unchanged
  metrics.ts           Recall@5, reciprocal rank (MRR), false-answer rate, false-refusal rate; each a {numerator,
                       denominator, value | "Not evaluated", direction}; per-category breakdown
  taxonomy.ts          classify each failure: 'No supporting passage' | 'Wrong selected passage' |
                       'Missed supporting passage' | 'Needs human judgment'
  citations.ts         machine-checkable citation validity (source id resolves, quotation exact) kept SEPARATE from support
  partition.ts         leakage checks (family / near-duplicate across partitions), held-out guard
  licence.ts           per-fixture licence check; distribution status (owner approval)
  gate.ts              regression gate vs comparator baseline; Not evaluated propagation; exit codes
  report.ts            JSON + Markdown with fixed headings
  run.ts               CLI
  baselines/           append-only (refuse to overwrite), e.g. tfidf-<shortsha>-<YYYYMMDD>-dev.json/.md
  validation/          adversarial fixtures used by tests only (see "Validation")
```

npm scripts: `eval:retrieval` runs the development partition and `eval:retrieval:release` runs the held-out partition. The release script requires `--release`, appends to `exposure-log.json`, and never runs in PR CI. Unit tests run through the existing `vitest.bench.config.ts` (or the main config if that is where `bench/**` tests already run; follow Editor 01).

## Decisions the spec leaves open

1. **Fixtures (criterion 2).** At least 120 queries over a synthetic corpus of short English notes with invented people, places and events. Never use real personal data. Each fixture is written in a deliberate, varied voice and carries a `family` id.
   - **Categories:** `answerable`, `unanswerable`, `ambiguous`, `temporal`, `paraphrase`, `overlap-trap`. Each category needs at least 15 queries, with at least 10 in development and 5 held out.
   - **Overlap traps:** queries whose words appear in an irrelevant note. Include the spec's "authentic irrelevant quote" pattern, for example a word that is a person's name in one note and a company in another, as in the mockup's Amazon example.
   - **Temporal queries:** these use the router's existing recent-window parsing. `dateSemantics` states the fixed `now` used in the evaluation.
   - **Labels:** every query records the relevant note ids (graded 2 for directly answers, 1 for related, 0 otherwise) and `answerability` (`answerable` | `unanswerable` | `ambiguous`).
   - The 120 is a release target, not a coverage claim. The report prints the actual counts.
2. **Licensing (criteria 9 and 10).** Every fixture declares `licence: "Synthetic"` with an author and date. The spec allows `Synthetic` as a declaration, so CI may use these fixtures.
   - The manifest's `distribution.publicRelease` stays `{ status: "Blocked", reason: "Dataset redistribution licence not yet approved by the owner (criterion 10)" }`. The report prints that status. It blocks only a future packaged dataset release; it does not block CI or local runs.
   - A fixture that lacks a licence or attribution fails the run, with an actionable message naming the file. Never assume a licence.
3. **Partitions (criterion 3).** The split is 80 development and 40 held-out, assigned by `family`. `partition.ts` fails when any family or near-duplicate pair crosses the partitions.
   - Near-duplicate: normalised token Jaccard of at least 0.8 between two query texts. Document that definition.
   - `run.ts` without `--release` never opens `heldout.json`. Test this by asserting the loader is never called.
   - Held-out labels are public in a public repository. The README says plainly that this is a procedure, not secrecy. It also says that any held-out read is logged, and that an exposed set is replaced before another tuning round.
4. **Adapter.** `interface RetrievalAdapter { name; revision; retrieve(query, corpus, now): { ranked: {noteId, chunkId?, score}[]; selected: {noteId, quote}|null; refused: boolean } }`.
   - `tfidfRouterAdapter` calls the real `createIndex` and `route` and maps the result. Read the `Answer` type to find the selected passage and the refusal.
   - "Retrieved within 5" is measured on the **note** id of the top 5 ranked chunks, after deduplicating by note.
5. **Metrics (criterion 5).**
   - Recall@5 on answerable queries: the share of queries with any grade-2 note in the top 5.
   - MRR on answerable queries: 1 over the rank of the first grade-2 note, or 0 when there is none.
   - False-answer rate: on unanswerable queries, the share where the adapter did not refuse.
   - False-refusal rate: on answerable queries, the share where it refused.
   - Every metric prints its numerator, denominator, direction ("higher is better" or "lower is better") and comparison revision.
   - A category with no eligible cases prints `Not evaluated`, never 0 or a pass. There is no composite score.
   - Ambiguous queries are excluded from the false-answer and false-refusal rates and reported separately.
6. **Support versus citation (criterion 11).**
   - `citations.ts` checks machine validity only: the selected note id resolves in the corpus, and the quote occurs verbatim in that note.
   - Support is a separate human label. It counts only where `judgments.json` holds an adjudicated label. Without one, the case is 'Needs human judgment'.
   - A valid citation is never counted as supported.
   - Ship `judgments.json` with labels for the baseline's selected passages on the development set. Mark them `rater: "ai-assisted draft, needs owner review"` and `adjudicated: false`. The gate that needs adjudicated support therefore reports `Not evaluated` until a human adjudicates. That is honest, and the README explains how to adjudicate.
7. **Failure taxonomy.** Classify each case as follows:
   - **'No supporting passage':** the query is answerable, but the adapter refused, or no grade-2 note is in the top 5.
   - **'Wrong selected passage':** the adapter answered with a note graded 0 for that query, or it answered an unanswerable query.
   - **'Missed supporting passage':** a grade-2 note is in the ranking, but not in the top 5 and not selected.
   - **'Needs human judgment':** an ambiguous query, or support that has not been adjudicated.
     Failures print case ids and category. Note text never goes to stdout; the Markdown report may quote synthetic fixtures only.
8. **Gate (criterion 7).** A comparator baseline is required.
   - The gate fails on any **new** false answer to an unanswerable query, and when more than one previously retrieved supported case is lost.
   - Without a comparator, an unevaluable category, or unadjudicated support, the affected gate rows are `Not evaluated`, and the run exits 2 in `--gate` mode.
   - Without `--gate`, the run reports results and exits 0, unless the harness itself failed (exit 2) or validation failed (exit 1).
   - The report states the small-sample limitation, for example "40 held-out cases: one case moves a rate by 2.5 points".
9. **Determinism (criterion 8).** TF-IDF is deterministic, so the run executes twice in-process and asserts identical results. The report pins the app commit, corpus checksum (sha256 over manifest plus fixtures, as Editor 01 does), runner settings, Node version and runtime. Seeds and repeat fields exist in the schema for future stochastic adapters.
10. **Report headings, exactly and in this order:** 'Corpus and revision', 'Ranking quality', 'Answer and refusal errors', 'Known limitations', 'Reproduce this run'. Distribution status and the human-judgment status go under 'Known limitations'.
11. **CI.** Add an informational `eval` job to `ci.yml` (or a step in the existing `bench` job). It runs only the development partition, with the committed baseline as comparator, and is not required. It never reads anything outside `bench/retrieval/`.
12. **Baseline.** Record the development baseline at the current `main` commit with `--record`. Baselines are append-only. Do not record a held-out baseline in PR CI. Record one locally once with `--release`, append its exposure entry, and commit both, because criterion 4 needs a baseline before tuning.

## Validation (spec)

Write unit tests for:

- the metrics on tiny hand-checked corpora;
- partition leakage detection (both the family check and the near-duplicate check);
- the missing-licence failure;
- reproducibility (two runs are identical);
- a deliberately bad adapter that must fail the gate.

These adversarial fixtures must each fail for the **correct reason** and never count as supported:

- a fake-but-parseable citation, whose note id does not resolve or whose quote is not in the note;
- an authentic irrelevant quote, whose citation is valid but whose support is unsupported, giving 'Wrong selected passage';
- an absent required category, which must report `Not evaluated` and leave its gate unevaluated;
- an intentionally bad eligible-candidate selector.

## Non-negotiables

- No changes under `src/`. The harness imports engine functions read-only.
- No `any`. Use erasable TypeScript only. `npm run check` and `npm run build` must pass, and existing tests must stay green.
- Use synthetic data only. Never read a user folder, localStorage or the network.
- Never invent a licence, a human judgment or a number. Every figure comes from a real run.
- Append `## Build notes` to this file, covering deviations, the decisions taken, the fixture counts per category and partition, and a summary of the baseline headline metrics.

## Build notes

Built on branch `feat/ai-02-retrieval-evaluation`. Nothing under `src/` changed. The harness lives in `bench/retrieval/`; see its `README.md` and `RUBRIC.md`.

### Fixture counts

46 synthetic English notes (`licence: Synthetic`, author "Glassbox maintainers (drafted with GitHub Copilot for this repository)", date 2026-12-19) and 120 queries, split by family.

| Category     | Development | Held-out | Total   |
| ------------ | ----------- | -------- | ------- |
| answerable   | 15          | 7        | 22      |
| unanswerable | 15          | 7        | 22      |
| ambiguous    | 12          | 6        | 18      |
| temporal     | 12          | 6        | 18      |
| paraphrase   | 13          | 7        | 20      |
| overlap-trap | 13          | 7        | 20      |
| **Total**    | **80**      | **40**   | **120** |

Answerability cuts across categories: the development set has 42 answerable, 26 unanswerable and 12 ambiguous questions; the held-out set 22, 12 and 6.

### Baseline headline metrics

Adapter `tfidf` (the unchanged `createIndex` + `route` from `src/engine/router.ts`), fixed `now` 2026-03-14T12:00:00Z, TZ UTC, commit `d70c4eb`, `src/engine` tree `2eb79db3`, engine clean. Two in-process runs were identical.

| Metric                       | Development (`tfidf-d70c4eb-20261220-dev`) | Held-out (`tfidf-d70c4eb-20261220-heldout`) |
| ---------------------------- | ------------------------------------------ | ------------------------------------------- |
| Recall@5                     | 0.762 (32/42)                              | 0.773 (17/22)                               |
| MRR                          | 0.639 (26.819/42)                          | 0.693 (15.250/22)                           |
| False-answer rate            | 0.654 (17/26)                              | 0.667 (8/12)                                |
| False-refusal rate           | 0.333 (14/42)                              | 0.273 (6/22)                                |
| Ambiguous questions answered | 12/12                                      | 5/6                                         |
| Valid citations              | 57/57                                      | 29/29                                       |
| Supported answers            | Not evaluated (no adjudicated judgments)   | Not evaluated                               |

Failure labels, development: No supporting passage 12, Wrong selected passage 22, Missed supporting passage 2, Needs human judgment 35, passes 9. Held-out: 6, 10, 0, 20, passes 4. Development corpus checksum `sha256:d3e6214404e9b3d3b8fac98e489bf1b8ff6ddde027ba4a6fedc98a46ad2a5be2`; held-out run (which also covers `heldout.json`) `sha256:96c7676a063a840857473e79785bd225c20426a361c82cdb42db4e76453cc434`.

Against its own dev baseline, `npm run eval:retrieval` gives: no new false answers, Pass (0 across 26 unanswerable cases); supported cases retained, Not evaluated (0 supported of 23 candidate cases, all 23 unadjudicated, ids listed). `--gate` would exit 2.

The weakest category is paraphrase (development Recall@5 5/13, false refusals 10/13): the lexical engine misses reworded questions, as expected. Overlap traps are answered falsely 7 times in 9 unanswerable cases. These are measurements of the synthetic corpus, not of any real library.

### Decisions and deviations

- **Baseline commit.** The baselines are pinned to `d70c4eb` (the branch head, which adds only the contract and spec documents) rather than `main`. Its `src/` tree is identical to `main` at `419b5e6`, so the engine measured is `main`'s.
- **Labels live in the partition files.** The manifest's membership index holds id, category, partition, family, answerability and date semantics; question text and relevance labels live in `fixtures/dev.json` and `fixtures/heldout.json`. A development run therefore never parses held-out labels, and a test asserts the held-out loader is never called without `--release`.
- **Leakage checks by mode.** Every run checks families from the index and checks that the development file matches the index. The near-duplicate check (normalised token Jaccard ≥ 0.8) needs both question texts, so it runs on `--release` and in the unit tests over the committed fixtures, not on development runs.
- **Separate tsconfig and a resolve hook.** `src/engine` uses extensionless imports, which `bench/tsconfig.json` (`nodenext`) rejects and Node cannot resolve. `bench/retrieval/tsconfig.json` uses `moduleResolution: bundler` (referenced from the root `tsconfig.json`, excluded from `bench/tsconfig.json`), and `run.ts` registers `resolve-hooks.ts` (`module.registerHooks`) to retry extensionless relative imports with `.ts`.
- **Tests run in the main Vitest config,** as Editor 01's do (`vite.config.ts` already includes `bench/**/*.test.ts`). `vitest.bench.config.ts` is unchanged.
- **Taxonomy precedence.** A refusal where a grade-2 note was ranked below the top five is 'Missed supporting passage'; otherwise a refusal of an answerable question is 'No supporting passage'. An answered unanswerable question is 'Wrong selected passage'. Ambiguous questions are always 'Needs human judgment'.
- **List answers.** The router's recent and tag routes answer with a list of titles. The adapter returns the whole list (`listed`) and the listed notes as the ranking (no scores). The list is one answer: a citation check per title (valid only if all are), grade = best listed grade, support only from a human judgment keyed `list:<ids>`. Every other non-search route counts as a refusal.
- **Ranks count notes.** The adapter asks for 50 ranked passages; Recall@5 and MRR de-duplicate by note, first occurrence wins.
- **Additional metrics.** Citation validity, supported answers and ambiguous-answered are reported beside the four required metrics. Ambiguous questions are excluded from both error rates.
- **Draft judgments.** 49 judgments cover the development baseline's selected passages (15 supported, 9 partial, 25 unsupported in draft). List answers (q023, q081 to q087) have none. All are `rater: "ai-assisted draft, needs owner review"`, `adjudicated: false`, so supported answers and the supported-case gate row are Not evaluated until the owner adjudicates. No held-out judgments were written.
- **Comparator.** `--compare` without a path picks the newest baseline for the same partition and adapter. Any comparator, auto or explicit, whose corpus checksum or adapter name differs from this run's leaves both regression rows Not evaluated. `npm run eval:retrieval` and the CI `eval` job compare against `tfidf-d70c4eb-20261220-dev`.
- **Exposure log.** `exposure-log.json` has two entries, both genuine reads at commit `d70c4eb`: 2026-12-20T04:11:51Z, for the first held-out baseline, discarded after code review; and 2026-12-20T04:26:41Z, for the held-out baseline recorded after the review fixes. Both reads were for baselines only. The fixes came from code review of the harness, not from held-out results, and no fixture or engine change was made between them. The held-out metrics were identical on both reads.
- **Distribution.** Public dataset release is Blocked pending the owner's licence decision (criterion 10).

### Review fixes (iteration pass)

Code review found three valid issues. All three are fixed, and the baselines were deleted and re-recorded (both uncommitted at the time).

1. **Supported-case gate.** A comparator's supported case is now lost only for a measured reason (refused, grade-2 note left the top five, invalid citation, grade-0 answer, adjudicated partial or unsupported). A sound current answer whose support is unadjudicated is pending, and the row is Not evaluated with its ids. If any comparator candidate is unadjudicated, or the comparator has no supported case, the row is Not evaluated, so it can never pass on draft evidence. The bad-selector test now uses a 7-note corpus: the worst-first selector puts both grade-2 notes at rank 7, and the test asserts the reason "grade-2 note no longer in the top 5". A second test checks the adjudicated-unsupported and grade-0 reasons.
2. **List answers** are evaluated as lists (above). The 8 draft judgments that rated a bare first title (q023, q081 to q087) were removed. Dev metrics are unchanged. Four lists whose first title was grade 0 but which list a grade-2 note (q023, q082, q083, q086) moved from 'Wrong selected passage' to 'Needs human judgment'.
3. **Comparator identity.** The comparator's `corpus.checksum`, `corpus.version` and `adapter.name` are parsed (missing fields exit 2). A mismatch makes both regression rows Not evaluated with the reason "comparator corpus differs: comparator …, this run …" or "comparator adapter differs: …", and adds a Known-limitations line. CLI tests cover an edited checksum, an edited adapter name (explicit path) and a missing checksum.
