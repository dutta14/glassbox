# Retrieval candidates (AI 05): minilm-l6-v2-int8@751bff3/wp256-mean-l2/v1 at fd9be3d, dev

Generated 2026-12-20T14:30:59.829Z. Decision: **No-go**.

Every candidate is compared with the TF-IDF arm of the same run, over the same notes, cases, fixed now, rank depth and judgments. There is no composite score.

## Corpus and revision

- App commit: `fd9be3d`; engine tree `469a31d95ae83ff0a361c24718e929ee0199c538`; engine working tree **modified**.
- Corpus checksum `sha256:d3e6214404e9b3d3b8fac98e489bf1b8ff6ddde027ba4a6fedc98a46ad2a5be2`; 46 notes; 80 dev cases; fixed now 2026-03-14T12:00:00.000Z.
- Embedder: `minilm-l6-v2-int8@751bff3/wp256-mean-l2/v1` (minilm); 50 passages and 78 query texts embedded twice in 2225 ms and 2126 ms; vector checksum `sha256:9ae4cd955c1217a911a9d6295603d6a0f271bbf9327a4c590a72efba083c347f` (both runs identical).
- Runtime: onnxruntime-web 1.31.1, @huggingface/tokenizers 0.2.0.
- Licences: Model Xenova/all-MiniLM-L6-v2 @ 751bff3 (ONNX export of sentence-transformers/all-MiniLM-L6-v2): Apache-2.0 per its model card; upstream training-data terms need owner review before any release. ONNX Runtime Web: MIT. Tokenizers.js: Apache-2.0.
- Policies: keyword-tfidf@1, keyword-bm25@1, semantic-minilm-l6-v2-int8@1, hybrid-rrf60@1; RRF k 60, depth 50; τ 0.5.

## Ranking quality

| Candidate | Recall@5      | Mean reciprocal rank |
| --------- | ------------- | -------------------- |
| tfidf     | 73.8% (31/42) | 0.682 (28.625/42)    |
| bm25      | 73.8% (31/42) | 0.678 (28.476/42)    |
| dense     | 95.2% (40/42) | 0.944 (39.667/42)    |
| hybrid    | 95.2% (40/42) | 0.878 (36.875/42)    |

Paraphrase slice (answerable paraphrase cases), Recall@5 with Wilson 95% intervals:

| Candidate | TF-IDF              | Candidate            | Gain    | Gained                             | Lost |
| --------- | ------------------- | -------------------- | ------- | ---------------------------------- | ---- |
| bm25      | 5/13 [17.7%, 64.5%] | 5/13 [17.7%, 64.5%]  | 0.0 pp  | none                               | none |
| dense     | 5/13 [17.7%, 64.5%] | 12/13 [66.7%, 98.6%] | 53.8 pp | q002 q006 q028 q046 q058 q062 q104 | none |
| hybrid    | 5/13 [17.7%, 64.5%] | 12/13 [66.7%, 98.6%] | 53.8 pp | q006 q028 q046 q058 q062 q072 q104 | none |

## Answer and refusal errors

| Candidate | False-answer rate | False-refusal rate | Ambiguous questions answered | Valid citations | Supported answers   |
| --------- | ----------------- | ------------------ | ---------------------------- | --------------- | ------------------- |
| tfidf     | 42.3% (11/26)     | 45.2% (19/42)      | 58.3% (7/12)                 | 100.0% (41/41)  | Not evaluated (0/0) |
| bm25      | 42.3% (11/26)     | 45.2% (19/42)      | 50.0% (6/12)                 | 100.0% (40/40)  | Not evaluated (0/0) |
| dense     | 30.8% (8/26)      | 52.4% (22/42)      | 33.3% (4/12)                 | 100.0% (32/32)  | Not evaluated (0/0) |
| hybrid    | 46.2% (12/26)     | 35.7% (15/42)      | 58.3% (7/12)                 | 100.0% (46/46)  | Not evaluated (0/0) |

| Label                     | tfidf | bm25 | dense | hybrid |
| ------------------------- | ----- | ---- | ----- | ------ |
| No supporting passage     | 18    | 18   | 21    | 14     |
| Wrong selected passage    | 14    | 14   | 8     | 15     |
| Needs human judgment      | 32    | 32   | 32    | 36     |
| Missed supporting passage | 1     | 1    | 1     | 1      |

## Candidate: tfidf

TF-IDF router: src/engine createIndex + route, unchanged, GATE minScore 0.15 / minCoverage 0.5. Policies: keyword-tfidf@1. Double run identical.

The comparator arm. Every other candidate is judged against it.

## Candidate: bm25

BM25 (k1 1.2, b 0.75) over the TF-IDF chunks and tokenizer, coverage ≥ 0.5, through src/engine/fusion executeWith. Policies: keyword-bm25@1. Double run identical.

| Gate                                                              | Verdict       | Blocks        | Detail                                                                                                                                                                                                                     | Cases |
| ----------------------------------------------------------------- | ------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| G1 Paraphrase Recall@5 gain ≥ 10 points                           | Fail          | yes           | 5/13 → 5/13 (+0.0 pp); Wilson 95% [17.7%, 64.5%] → [17.7%, 64.5%]; gained 0, lost 0                                                                                                                                        | none  |
| G2 Zero new false answers on unanswerable questions               | Pass          | yes           | 0 new false answers across 26 unanswerable cases against tfidf (in-run)                                                                                                                                                    | none  |
| G3 Zero new grade-0 selected passages                             | Pass          | yes           | no case answered from a grade-0 note that TF-IDF refused or answered better                                                                                                                                                | none  |
| G4 Overall Recall@5 not lower; non-paraphrase refusals at most +1 | Pass          | yes           | Recall@5 31/42 → 31/42; non-paraphrase answerable refusals 9 → 9                                                                                                                                                           | none  |
| G5 Valid citations 100%                                           | Pass          | yes           | 40/40 valid                                                                                                                                                                                                                | none  |
| G6 Determinism (vector checksum and double run)                   | Pass          | yes           | both checks matched                                                                                                                                                                                                        | none  |
| G7 Supported-case gate row (reported only)                        | Not evaluated | no (reported) | 0 supported of 20 candidate cases in tfidf (in-run); 0 lost; 20 comparator candidate cases have no adjudicated support, so what could be lost is unknown. A human must adjudicate judgments.json and record a new baseline | none  |

## Candidate: dense

Dense: semantic-minilm-l6-v2-int8 alone (cosine ≥ 0.5), through src/engine/fusion executeWith. Policies: semantic-minilm-l6-v2-int8@1. Double run identical.

| Gate                                                              | Verdict       | Blocks        | Detail                                                                                                                                                                                                                     | Cases                              |
| ----------------------------------------------------------------- | ------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| G1 Paraphrase Recall@5 gain ≥ 10 points                           | Pass          | yes           | 5/13 → 12/13 (+53.8 pp); Wilson 95% [17.7%, 64.5%] → [66.7%, 98.6%]; gained 7 (q002, q006, q028, q046, q058, q062, q104), lost 0                                                                                           | q002 q006 q028 q046 q058 q062 q104 |
| G2 Zero new false answers on unanswerable questions               | Fail          | yes           | 3 new false answers against tfidf (in-run)                                                                                                                                                                                 | q019 q031 q066                     |
| G3 Zero new grade-0 selected passages                             | Fail          | yes           | 1 new grade-0 answers: q031                                                                                                                                                                                                | q031                               |
| G4 Overall Recall@5 not lower; non-paraphrase refusals at most +1 | Fail          | yes           | Recall@5 31/42 → 40/42; non-paraphrase answerable refusals 9 → 11 (newly refused: q012, q021, q057, q106)                                                                                                                  | q012 q021 q057 q106                |
| G5 Valid citations 100%                                           | Pass          | yes           | 32/32 valid                                                                                                                                                                                                                | none                               |
| G6 Determinism (vector checksum and double run)                   | Pass          | yes           | both checks matched                                                                                                                                                                                                        | none                               |
| G7 Supported-case gate row (reported only)                        | Not evaluated | no (reported) | 0 supported of 20 candidate cases in tfidf (in-run); 0 lost; 20 comparator candidate cases have no adjudicated support, so what could be lost is unknown. A human must adjudicate judgments.json and record a new baseline | none                               |

## Candidate: hybrid

Hybrid: TF-IDF + semantic-minilm-l6-v2-int8 (cosine ≥ 0.5), reciprocal rank fusion k 60, through src/engine/fusion executeWith. Policies: keyword-tfidf@1, semantic-minilm-l6-v2-int8@1, hybrid-rrf60@1. Double run identical.

| Gate                                                              | Verdict       | Blocks        | Detail                                                                                                                                                                                                                     | Cases                              |
| ----------------------------------------------------------------- | ------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| G1 Paraphrase Recall@5 gain ≥ 10 points                           | Pass          | yes           | 5/13 → 12/13 (+53.8 pp); Wilson 95% [17.7%, 64.5%] → [66.7%, 98.6%]; gained 7 (q006, q028, q046, q058, q062, q072, q104), lost 0                                                                                           | q006 q028 q046 q058 q062 q072 q104 |
| G2 Zero new false answers on unanswerable questions               | Fail          | yes           | 1 new false answers against tfidf (in-run)                                                                                                                                                                                 | q019                               |
| G3 Zero new grade-0 selected passages                             | Fail          | yes           | 1 new grade-0 answers: q011                                                                                                                                                                                                | q011                               |
| G4 Overall Recall@5 not lower; non-paraphrase refusals at most +1 | Pass          | yes           | Recall@5 31/42 → 40/42; non-paraphrase answerable refusals 9 → 7                                                                                                                                                           | none                               |
| G5 Valid citations 100%                                           | Pass          | yes           | 46/46 valid                                                                                                                                                                                                                | none                               |
| G6 Determinism (vector checksum and double run)                   | Pass          | yes           | both checks matched                                                                                                                                                                                                        | none                               |
| G7 Supported-case gate row (reported only)                        | Not evaluated | no (reported) | 0 supported of 20 candidate cases in tfidf (in-run); 0 lost; 20 comparator candidate cases have no adjudicated support, so what could be lost is unknown. A human must adjudicate judgments.json and record a new baseline | none                               |

## τ grid

D6 step 1, as written: the highest τ in {0.3, 0.35, 0.4, 0.45, 0.5} at which hybrid has zero new false answers on dev. None qualified, so τ = 0.5 and G2 fails; lowest qualifying: none. Used: **0.5** (grid rule).

| τ    | Dense Recall@5 | Dense paraphrase | Dense new false answers | Hybrid Recall@5 | Hybrid paraphrase | Hybrid new false answers | Hybrid new grade-0 | Hybrid G1–G6                                         |
| ---- | -------------- | ---------------- | ----------------------- | --------------- | ----------------- | ------------------------ | ------------------ | ---------------------------------------------------- |
| 0.3  | 40/42          | 12/13            | 11                      | 40/42           | 12/13             | 8                        | 8                  | G1 Pass, G2 Fail, G3 Fail, G4 Pass, G5 Pass, G6 Pass |
| 0.35 | 40/42          | 12/13            | 11                      | 40/42           | 12/13             | 8                        | 7                  | G1 Pass, G2 Fail, G3 Fail, G4 Pass, G5 Pass, G6 Pass |
| 0.4  | 40/42          | 12/13            | 10                      | 40/42           | 12/13             | 7                        | 5                  | G1 Pass, G2 Fail, G3 Fail, G4 Pass, G5 Pass, G6 Pass |
| 0.45 | 40/42          | 12/13            | 5                       | 40/42           | 12/13             | 2                        | 1                  | G1 Pass, G2 Fail, G3 Fail, G4 Pass, G5 Pass, G6 Pass |
| 0.5  | 40/42          | 12/13            | 3                       | 40/42           | 12/13             | 1                        | 1                  | G1 Pass, G2 Fail, G3 Fail, G4 Pass, G5 Pass, G6 Pass |

## Decision

**No-go.** Hybrid is the selected candidate (the only one that could ship); it needs G1–G6 to pass, with G1 a paraphrase Recall@5 gain of at least 10 points. If BM25 alone meets G1–G5, the outcome is no-go for dense.

- Hybrid G2 Fail: 1 new false answers against tfidf (in-run)
- Hybrid G3 Fail: 1 new grade-0 answers: q011

## Known limitations

- 80 development cases; the paraphrase slice is 13 cases, so one case moves its Recall@5 by 7.7 points. A dev result is not a held-out result.
- Support is not adjudicated (49 drafts), so G7 is reported, never passed; G3 (no new grade-0 answer) is the proxy.
- τ was chosen on dev by D6 step 1; every row of the grid is reported so the choice can be checked.
- The corpus is synthetic, short and English; it is a decision instrument, not a claim about real libraries.

## Reproduce this run

```sh
git checkout fd9be3d
npm ci
node scripts/eval-semantic-local.mjs --
```

Runner: 2 in-process runs per candidate; rank depth 50; Node v22.21.0 on darwin/arm64; TZ UTC.
