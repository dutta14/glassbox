# Retrieval evaluation

The headless harness for Ask's retrieval (AI 02, issue #40). It runs the app's own engine, unchanged, over a versioned synthetic corpus. It measures how often the right note is found, how often Ask answers a question it should refuse or refuses one it should answer, and why each failure happened. Every number is printed with its numerator, denominator and direction, and anything that cannot be computed prints **Not evaluated**, never 0 and never a pass. There is no composite score.

It is a decision instrument and a pinned baseline. It is not a claim that today's retrieval is accurate.

The binding contract is `specs/roadmap-architecture/ai-02-retrieval-evaluation.md`. Its `## Build notes` record the first baselines.

## Run it

```bash
npm run eval:retrieval          # development partition, compared with the newest dev baseline
npm run eval:retrieval:release  # held-out partition: logged, local only, never in PR CI
```

A run takes about a second. It needs no build and no browser: `node bench/retrieval/run.ts` imports `src/engine/` directly under Node type stripping (`resolve-hooks.ts` resolves the engine's extensionless imports) and pins `TZ=UTC`.

| Flag               | Meaning                                                                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| `--release`        | Evaluate the held-out partition. Appends an entry to `exposure-log.json` first. Refused when `GITHUB_EVENT_NAME` is `pull_request` |
| `--gate`           | Exit 1 when a gate row fails, 2 when one is Not evaluated                                                                          |
| `--compare [path]` | Compare with a baseline report. Without a path, the newest baseline in `baselines/` for the same partition and adapter             |
| `--record [path]`  | Also write the report as a baseline (default `baselines/<adapter>-<sha>-<YYYYMMDD>-<partition>.json` and `.md`). Never overwrites  |
| `--out <dir>`      | Report directory (default `bench/retrieval/results/`, gitignored)                                                                  |
| `--help`           | Print the flags                                                                                                                    |

Exit codes. Without `--gate`: **0** reported; **1** a fixture failed validation (licence, leakage, membership, labels); **2** the harness could not run (bad flag, missing comparator, two in-process runs differed, a baseline already exists). With `--gate`: **1** a gate row failed, otherwise **2** a gate row was Not evaluated, otherwise **0**.

CI's informational `eval` job runs `npm run eval:retrieval` on every pull request. It is not a required check, and it never reads the held-out set.

## The corpus

`manifest.json` (schemaVersion 1) lists every fixture with its licence, author, date, provenance and permitted uses, the fixed `now` (`dateSemantics`), the runner settings, the distribution status, and the membership index of every query (id, category, partition, family, answerability, date semantics). Question text and relevance labels live in the partition files, so a development run never parses held-out labels.

- `fixtures/notes/` holds 46 short English notes about invented people, places, companies and events, with front matter (`id`, `title`, `tags`, dates, `licence`, `author`, `date`).
- `fixtures/dev.json` holds 80 development queries and `fixtures/heldout.json` 40 held-out queries. Each has a `category` (`answerable`, `unanswerable`, `ambiguous`, `temporal`, `paraphrase`, `overlap-trap`), a `family`, an `answerability` (`answerable`, `unanswerable`, `ambiguous`) and graded relevance labels: 2 directly answers, 1 related, absent means 0.
- Overlap traps put the question's words in an irrelevant note. "Kestrel" is a freight company and also a neighbour; that is the authentic-irrelevant-quote pattern.
- Temporal queries are labelled with calendar meanings at the fixed `now` (Saturday 2026-03-14 12:00 UTC). The router's rolling windows differ from calendar meanings in places, and the evaluation measures that difference rather than hiding it.

The 120 queries are a release target, not a coverage claim. Each report prints the actual counts.

## Reading a report

Each run writes JSON and Markdown to `--out`. The Markdown has exactly these sections, in order: **Corpus and revision**, **Ranking quality**, **Answer and refusal errors**, **Known limitations**, **Reproduce this run**. The gate line at the top gives the verdict and the exit code.

| Metric                       | Counted over                                    | Direction           |
| ---------------------------- | ----------------------------------------------- | ------------------- |
| Recall@5                     | answerable questions                            | higher is better    |
| Mean reciprocal rank         | answerable questions; 0 when no grade-2 note    | higher is better    |
| False-answer rate            | unanswerable questions that were answered       | lower is better     |
| False-refusal rate           | answerable questions that were refused          | lower is better     |
| Ambiguous questions answered | ambiguous questions, kept out of both rates     | reported for review |
| Valid citations              | answers given                                   | higher is better    |
| Supported answers            | answers with an adjudicated human support label | higher is better    |

Ranks count notes: the ranked passages are de-duplicated by note before the top five are taken. The adapter asks the engine for 50 ranked passages, so a supporting note ranked below the five Ask shows is still visible. Every metric is also broken down by category, and a category with no eligible case prints Not evaluated.

Every case gets one failure label, with a reason and the case id and category. Note text never goes to stdout; the Markdown report may quote the synthetic fixtures.

| Label                     | When                                                                                                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| No supporting passage     | an answerable question was refused, or answered from a grade-1 note (for a list, no listed note graded 2), and no grade-2 note was ranked in the top five                                              |
| Wrong selected passage    | an unanswerable question was answered (a list counts), the selected passage is graded 0, no listed note is graded 1 or more, a citation is invalid, or a human ruled the answer unsupported or partial |
| Missed supporting passage | a grade-2 note was ranked, but below the top five, and was not selected                                                                                                                                |
| Needs human judgment      | an ambiguous question, or an answer whose support has not been adjudicated; a list answer's reason says "list answer: support needs a human"                                                           |

### Result kinds

The engine labels every answer with a `kind` (AI 01, issue #39), and the adapter reads that, never the copy:

| `kind`            | Read as                                                                              | Ranking                               |
| ----------------- | ------------------------------------------------------------------------------------ | ------------------------------------- |
| `passages`        | an answer; the selected passage is `sources[0]`                                      | `rankScoped` over the request's scope |
| `clarify-meaning` | a refusal: candidates are shown for the reader to choose between, none is the answer | `rankScoped` over the request's scope |
| `no-match`        | a refusal                                                                            | `rankScoped` over the request's scope |
| `clarify-date`    | a refusal; the date phrase could not be read, so nothing was searched                | none                                  |
| `command`         | a refusal (help, greeting, count)                                                    | none                                  |
| `list`            | a list answer, below                                                                 | the listed notes in order             |

The ranking uses the same scope the engine searched (date window, tag, meaning terms), filtered before the top-k cut, so a date word narrows the ranking instead of being searched for as a word. The route name in a report is the `kind`.

### List answers

The router answers "what did I write yesterday" and tag questions with a list of note titles, not a passage. The adapter returns the whole list (`listed`), and the evaluation treats it as one answer:

- every listed title gets its own citation check, and the answer's citation is valid only when all of them are;
- its grade is the best grade among listed notes, so a list that includes a grade-2 note is never a wrong selected passage by grade, wherever that note appears;
- its support is never inferred from one title. It needs a human judgment of the whole list, keyed `list:<noteId>,<noteId>,…`;
- the ranking is the list's order, without scores.

**Citation validity is not support.** `citations.ts` checks only that each cited note id exists and its quote occurs verbatim in that note. Whether the passage supports the answer is a human label from `judgments/judgments.json`, and only an adjudicated label counts.

## The gate

A comparator baseline is required. The gate has one row per required category (Not evaluated when the category has no cases), plus:

- **No new false answer to an unanswerable question.** Fails on any unanswerable case answered now that the comparator refused.
- **At most one previously retrieved supported case lost.** A _candidate_ is an answerable case that was answered, with a grade-2 note in the top five, valid citations and an answer graded above 0. A retrieved supported case is a candidate adjudicated "supported". A comparator's supported case counts as **lost** only for a measured reason: this run refused it, its grade-2 note left the top five, a citation is invalid, it answered from a grade-0 note, or its current answer is adjudicated partial or unsupported. The row is **Not evaluated**, listing the case ids, when any comparator candidate has no adjudicated support, when a supported case now answers soundly but its new answer is not adjudicated, or when the comparator has no supported case at all. More than one measured loss fails the row regardless.

Both regression rows are **Not evaluated** when the comparator is not like-for-like: its corpus checksum differs from this run's ("comparator corpus differs", with both checksums), or it was produced by another adapter. That holds for an explicit `--compare <path>` too. Editing judgments changes the checksum, so record a new baseline after adjudicating.

A small sample moves fast: over 80 development cases one case moves a rate by 1.25 points, and over 40 held-out cases by 2.5 points. Every report says so.

## Adjudicating judgments

`judgments/judgments.json` holds draft labels for the baseline's selected passages on the development set (passage answers only; list answers are not yet judged), each marked `rater: "ai-assisted draft, needs owner review"` and `adjudicated: false`. Until a human adjudicates them, support and the supported-case gate row are Not evaluated. That is deliberate.

To adjudicate a judgment, read its case in `fixtures/dev.json` and its passage in `fixtures/notes/`, apply [RUBRIC.md](RUBRIC.md), and set:

```json
"adjudicated": true,
"adjudication": { "by": "<your name>", "date": "<YYYY-MM-DD>", "support": "supported", "note": "<why>" }
```

Set `"disputed": true` when two raters disagree; disputed ids are listed under Known limitations. A judgment applies only to the exact `caseId` and `chunkId` it names, so a changed selection needs a new judgment. For a list answer, `chunkId` is `list:<noteId>,<noteId>,…` in the listed order, `noteId` is the first listed note, and the judgment rates the whole list. Then record a new baseline.

## Partitions and the held-out procedure

The split is 80 development and 40 held-out queries, assigned by `family`, so a family of related questions never straddles the partitions. Both partitions query the same notes. `partition.ts` fails a run when a family appears in both partitions, or when a development and a held-out question have a normalised token Jaccard of 0.8 or more. Normalisation is Unicode NFKD with diacritics and apostrophes removed, lowercased, and split on anything that is not a letter or digit, with no stemming and no stopword removal.

Held-out labels are public in this repository. The held-out set is protected by **procedure, not secrecy**:

- Only `--release` reads `fixtures/heldout.json`. A development run never opens it, and a unit test asserts the loader is never called.
- Every `--release` run first appends who, when, the command and the commit to `exposure-log.json`. Commit the log with the baseline.
- `--release` is refused in pull-request CI.
- Tune only against the development set. Once the held-out set has been read for a decision, replace it before another tuning round.

A development run checks families from the manifest index and checks the development file against the index. A release run, and the unit tests, also run the near-duplicate check over both files.

## Baselines

`baselines/` is append-only. `--record` refuses to overwrite either file. The first baselines are `tfidf-d70c4eb-20261220-dev` and `tfidf-d70c4eb-20261220-heldout`, recorded at a commit whose `src/` is identical to `main` at `419b5e6`. To replace a baseline, delete it in its own reviewed commit and record a new one. Each report pins the commit, the `src/engine` tree hash, whether the engine had uncommitted changes, the corpus checksum (sha256 over the manifest, notes, the partition files read and the judgments), the runner settings, the Node version, the platform and the time zone.

## Adding an adapter

`adapter.ts` defines `RetrievalAdapter { name, revision, description, retrieve(query, corpus, now) }`, returning `{ ranked, selected, listed, refused, route }` (a passage in `selected`, or a list in `listed`). `createTfidfRouterAdapter` wraps `createIndex` and `route` from `src/engine/router.ts` with the fixed `now`. A later approach (BM25, dense, synthesis) adds an adapter and reuses these metrics unchanged. A stochastic adapter records its seeds in `manifest.json` (`runner.seeds`); the harness already runs `runner.repeats` times and exits 2 if the runs differ.

## Semantic candidates (AI 05)

`npm run eval:retrieval:candidates` compares four arms on the development partition with the same metrics: `tfidf` (the shipped engine, the comparator), `bm25`, `dense` (embedding cosine only) and `hybrid` (reciprocal rank fusion, k = 60, of the keyword and semantic rankings, via `executeWith` in `src/engine/fusion.ts`). It sweeps τ over {0.3, 0.35, 0.4, 0.45, 0.5}, applies gates G1–G7 from `specs/roadmap-architecture/ai-05-semantic-retrieval.md`, and writes `results/candidates-<embedder>-<stamp>.{json,md}`.

- The default embedder is the deterministic fake (`fake-hash-v1`). It tests plumbing only; its numbers are not evidence, and the report says so first. CI runs this.
- `npm run eval:retrieval:semantic-local -- [--record]` is the real-model run. It installs `onnxruntime-web` and `@huggingface/tokenizers` at pinned versions into `.cache/semantic-runtime/` (outside the lockfile), downloads `Xenova/all-MiniLM-L6-v2` int8 at a pinned revision into `.cache/semantic/` with sha256 checks, then runs the candidates with `--embedder minilm`. `.cache/` is gitignored. It needs the network the first time; CI never runs it, and `--embedder minilm` is refused when `CI` is set.
- `--record` writes `decisions/ai-05-semantic-<sha>-<YYYYMMDD>-dev.{json,md}` and refuses to overwrite. `--release` is refused: the held-out run is an owner decision.
- Each arm is prepared twice and the vector checksums must match, or the run exits 2.

## Licensing

Every fixture declares `licence: Synthetic` with an author and a date. A fixture that does not fails the run, naming the file; a licence is never assumed. The repository's code licence does not cover the fixtures.

Public dataset release: **Blocked**. The dataset redistribution licence is not yet approved by the owner (criterion 10). This blocks only a packaged dataset release. CI and local runs use the fixtures under their declared licences.

## Limits

- The corpus is synthetic, short and English. Its numbers describe this corpus, not a real library.
- The engine's tokenizer splits words on non-ASCII letters, so a name like "Inés" is never matched as a word. One fixture's comment records this.
- Draft judgments are AI-assisted and unadjudicated, so no support figure exists yet.
- A list answer is cited by titles only, and its support needs a human judgment of the whole list. No list judgment exists yet.
- Ranks for a list answer have no score; the ranking is the list's order.

## Files

| File                        | Role                                                                  |
| --------------------------- | --------------------------------------------------------------------- |
| `schema.ts`                 | Types and runtime validation of the manifest, queries, judgments, log |
| `corpus.ts`                 | Reads fixtures (only under `bench/retrieval/`), corpus checksum       |
| `licence.ts`                | Per-fixture licence check and distribution status                     |
| `partition.ts`              | Leakage and membership checks                                         |
| `adapter.ts`                | `RetrievalAdapter` and the TF-IDF router adapter                      |
| `citations.ts`              | Machine-checkable citation validity                                   |
| `taxonomy.ts`               | The four failure labels                                               |
| `evaluate.ts`, `metrics.ts` | Per-case results and the metrics                                      |
| `gate.ts`, `report.ts`      | The regression gate and the JSON and Markdown reports                 |
| `cli.ts`, `run.ts`          | The CLI with injectable side effects, and its Node entry point        |
| `validation/`               | Adversarial adapters and test support, used by tests only             |
| `candidates/`               | AI 05: BM25, dense and hybrid arms, τ grid, gates and decision        |
| `decisions/`                | Recorded AI 05 decision reports (append-only)                         |
