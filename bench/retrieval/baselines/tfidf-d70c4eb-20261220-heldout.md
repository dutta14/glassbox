# Retrieval evaluation: tfidf at d70c4eb, heldout

Generated 2026-12-20T04:26:41.509Z. Gate: Not evaluated · exit 2 · Not evaluated: no-new-false-answers supported-cases-retained.

This is a measurement, not a claim that retrieval is accurate. There is no composite score.

## Corpus and revision

- App commit: `d70c4eb`; engine tree `2eb79db356db87dd061946edffe5e183a32843eb`; engine working tree clean.
- Adapter: tfidf (revision d70c4eb). TF-IDF router: src/engine createIndex + route, unchanged, GATE minScore 0.15 / minCoverage 0.5.
- Corpus: glassbox-retrieval-synthetic 1.0.0 (en), 46 notes, 50 files, checksum `sha256:96c7676a063a840857473e79785bd225c20426a361c82cdb42db4e76453cc434`.
- Partition: heldout, 40 cases: answerable 7, unanswerable 7, ambiguous 6, temporal 6, paraphrase 7, overlap-trap 7.
- Fixed now: 2026-03-14T12:00:00.000Z (UTC). Every run treats this instant as the present.
- Comparator: none.

## Ranking quality

A grade-2 note directly answers the question. Ranks count notes, after de-duplicating the ranked passages by note.

| Metric | Value | Numerator / denominator | Direction | Counted over | Comparator |
| --- | --- | --- | --- | --- | --- |
| Recall@5 | 77.3% | 17 / 22 | higher is better | answerable questions | no comparator |
| Mean reciprocal rank | 0.693 | 15.250 / 22 | higher is better | answerable questions; 0 when no grade-2 note is ranked | no comparator |

| Category | Cases | Recall@5 | Mean reciprocal rank |
| --- | --- | --- | --- |
| answerable | 7 | 100.0% (7/7) | 1.000 (7/7) |
| unanswerable | 7 | Not evaluated (0/0) | Not evaluated (0/0) |
| ambiguous | 6 | Not evaluated (0/0) | Not evaluated (0/0) |
| temporal | 6 | 40.0% (2/5) | 0.250 (1.250/5) |
| paraphrase | 7 | 71.4% (5/7) | 0.643 (4.500/7) |
| overlap-trap | 7 | 100.0% (3/3) | 0.833 (2.500/3) |

## Answer and refusal errors

A valid citation means the note exists and the quote is verbatim. It never means the passage supports the answer; only an adjudicated human label does.

| Metric | Value | Numerator / denominator | Direction | Counted over | Comparator |
| --- | --- | --- | --- | --- | --- |
| False-answer rate | 66.7% | 8 / 12 | lower is better | unanswerable questions; counts answers given | no comparator |
| False-refusal rate | 27.3% | 6 / 22 | lower is better | answerable questions; counts refusals | no comparator |
| Ambiguous questions answered | 83.3% | 5 / 6 | reported for review, no direction | ambiguous questions; excluded from both error rates | no comparator |
| Valid citations | 100.0% | 29 / 29 | higher is better | answers given; every cited note id resolves and every quote is verbatim (each listed title, for a list) | no comparator |
| Supported answers | Not evaluated | 0 / 0 | higher is better | answers to answerable questions with an adjudicated support label | no comparator |

| Category | Cases | False-answer rate | False-refusal rate |
| --- | --- | --- | --- |
| answerable | 7 | Not evaluated (0/0) | 0.0% (0/7) |
| unanswerable | 7 | 57.1% (4/7) | Not evaluated (0/0) |
| ambiguous | 6 | Not evaluated (0/0) | Not evaluated (0/0) |
| temporal | 6 | 0.0% (0/1) | 40.0% (2/5) |
| paraphrase | 7 | Not evaluated (0/0) | 57.1% (4/7) |
| overlap-trap | 7 | 100.0% (4/4) | 0.0% (0/3) |

### Failure taxonomy

| Label | Cases |
| --- | --- |
| No supporting passage | 6 |
| Wrong selected passage | 10 |
| Missed supporting passage | 0 |
| Needs human judgment | 20 |
| Pass | 4 |

### Gate

| Row | Verdict | Reason | Cases |
| --- | --- | --- | --- |
| Category answerable has cases | Pass | 7 cases | none |
| Category unanswerable has cases | Pass | 7 cases | none |
| Category ambiguous has cases | Pass | 6 cases | none |
| Category temporal has cases | Pass | 6 cases | none |
| Category paraphrase has cases | Pass | 7 cases | none |
| Category overlap-trap has cases | Pass | 7 cases | none |
| No new false answer to an unanswerable question | Not evaluated | no comparator baseline | none |
| At most 1 previously retrieved supported case lost | Not evaluated | no comparator baseline | none |

### Cases that did not pass

| Case | Category | Label | Selected | Valid citation | Support | Reason |
| --- | --- | --- | --- | --- | --- | --- |
| q013 | answerable | Needs human judgment | n-dentist-crown#0 (grade 2) | yes | not adjudicated | answered from n-dentist-crown (grade 2); support not adjudicated |
| q014 | paraphrase | No supporting passage | refused | n/a | not applicable | refused an answerable question; the first grade-2 note was ranked 1 |
| q016 | ambiguous | Needs human judgment | n-dentist-bill#0 (grade 2) | yes | not adjudicated | ambiguous question, answered from n-dentist-bill; excluded from the answer and refusal rates |
| q032 | overlap-trap | Needs human judgment | n-marlow-birthday#0 (grade 2) | yes | not adjudicated | answered from n-marlow-birthday (grade 2); support not adjudicated |
| q033 | overlap-trap | Wrong selected passage | n-flat-loaf#0 (grade 0) | yes | not adjudicated | answered a question the corpus cannot answer, from n-flat-loaf (grade 0) |
| q034 | answerable | Needs human judgment | n-marlow-finch#0 (grade 2) | yes | not adjudicated | answered from n-marlow-finch (grade 2); support not adjudicated |
| q035 | paraphrase | No supporting passage | refused | n/a | not applicable | refused an answerable question; the first grade-2 note was ranked 2 |
| q036 | unanswerable | Wrong selected passage | n-marlow-birthday#0 (grade 0) | yes | not adjudicated | answered a question the corpus cannot answer, from n-marlow-birthday (grade 0) |
| q040 | answerable | Needs human judgment | n-lisbon-tram#0 (grade 2) | yes | not adjudicated | answered from n-lisbon-tram (grade 2); support not adjudicated |
| q041 | paraphrase | No supporting passage | refused | n/a | not applicable | refused an answerable question; no grade-2 note was ranked |
| q043 | ambiguous | Needs human judgment | n-lisbon-tram#0 (grade 2) | yes | not adjudicated | ambiguous question, answered from n-lisbon-tram; excluded from the answer and refusal rates |
| q044 | overlap-trap | Wrong selected passage | n-lisbon-flight#0 (grade 1) | yes | not adjudicated | answered a question the corpus cannot answer, from n-lisbon-flight (grade 1) |
| q053 | answerable | Needs human judgment | n-tax-return#0 (grade 2) | yes | not adjudicated | answered from n-tax-return (grade 2); support not adjudicated |
| q055 | paraphrase | Needs human judgment | n-tax-return#0 (grade 2) | yes | not adjudicated | answered from n-tax-return (grade 2); support not adjudicated |
| q056 | temporal | Wrong selected passage | n-rent-rise#0 (grade 0) | yes | not adjudicated | answered from n-rent-rise, which is graded 0 for this question |
| q067 | answerable | Needs human judgment | n-nan-stew#0 (grade 2) | yes | not adjudicated | answered from n-nan-stew (grade 2); support not adjudicated |
| q068 | paraphrase | No supporting passage | refused | n/a | not applicable | refused an answerable question; no grade-2 note was ranked |
| q069 | overlap-trap | Wrong selected passage | n-mum-call#0 (grade 1) | yes | not adjudicated | answered a question the corpus cannot answer, from n-mum-call (grade 1) |
| q070 | ambiguous | Needs human judgment | n-mum-call#0 (grade 2) | yes | not adjudicated | ambiguous question, answered from n-mum-call; excluded from the answer and refusal rates |
| q076 | answerable | Needs human judgment | n-cottage-offer#0 (grade 2) | yes | not adjudicated | answered from n-cottage-offer (grade 2); support not adjudicated |
| q077 | temporal | Needs human judgment | list of 4: n-ferry-timetable (0), n-hettie-dinner (0), n-boiler-2026 (0), n-cottage-offer (2) | yes | not adjudicated | list answer: support needs a human; answered with a list (n-ferry-timetable, n-hettie-dinner, n-boiler-2026, n-cottage-… |
| q078 | unanswerable | Wrong selected passage | n-cottage-offer#0 (grade 1) | yes | not adjudicated | answered a question the corpus cannot answer, from n-cottage-offer (grade 1) |
| q079 | ambiguous | Needs human judgment | refused | n/a | not applicable | ambiguous question, refused; excluded from the answer and refusal rates |
| q080 | overlap-trap | Needs human judgment | n-cottage-offer#0 (grade 2) | yes | not adjudicated | answered from n-cottage-offer (grade 2); support not adjudicated |
| q093 | paraphrase | Needs human judgment | n-heron#0 (grade 2) | yes | not adjudicated | answered from n-heron (grade 2); support not adjudicated |
| q094 | overlap-trap | Wrong selected passage | n-heron#0 (grade 1) | yes | not adjudicated | answered a question the corpus cannot answer, from n-heron (grade 1) |
| q095 | unanswerable | Wrong selected passage | n-heron#0 (grade 0) | yes | not adjudicated | answered a question the corpus cannot answer, from n-heron (grade 0) |
| q100 | paraphrase | Needs human judgment | n-gannets#0 (grade 2) | yes | not adjudicated | answered from n-gannets (grade 2); support not adjudicated |
| q101 | unanswerable | Wrong selected passage | n-gannets#0 (grade 1) | yes | not adjudicated | answered a question the corpus cannot answer, from n-gannets (grade 1) |
| q102 | ambiguous | Needs human judgment | n-quince-jam#0 (grade 0) | yes | not adjudicated | ambiguous question, answered from n-quince-jam; excluded from the answer and refusal rates |
| q107 | temporal | No supporting passage | refused | n/a | not applicable | refused an answerable question; no grade-2 note was ranked |
| q108 | temporal | No supporting passage | refused | n/a | not applicable | refused an answerable question; no grade-2 note was ranked |
| q114 | answerable | Needs human judgment | n-greenhouse#0 (grade 2) | yes | not adjudicated | answered from n-greenhouse (grade 2); support not adjudicated |
| q115 | temporal | Needs human judgment | n-greenhouse#0 (grade 2) | yes | not adjudicated | answered from n-greenhouse (grade 2); support not adjudicated |
| q116 | overlap-trap | Wrong selected passage | n-allotment-beans#0 (grade 0) | yes | not adjudicated | answered from n-allotment-beans, which is graded 0 for this question |
| q117 | ambiguous | Needs human judgment | n-odile-move#0 (grade 0) | yes | not adjudicated | ambiguous question, answered from n-odile-move; excluded from the answer and refusal rates |

### Wrong selected passages, quoted

Quotes come from the synthetic fixtures only.

| Case | Selected | Quote |
| --- | --- | --- |
| q033 | n-flat-loaf#0 | Third loaf in a row came out flat as a doorstop. Mags thinks I am over-proofing… |
| q036 | n-marlow-birthday#0 | Marlow turned forty and refused a party, so six of us took him for oysters at t… |
| q044 | n-lisbon-flight#0 | The flight home from Lisbon was delayed by four hours. Wrote half a letter to O… |
| q056 | n-rent-rise#0 | Mrs. Fennimore wrote to say the rent goes up by sixty a month from January. She… |
| q069 | n-mum-call#0 | Mum rang to say the doctor wants her to cut down on salt. She is furious about … |
| q078 | n-cottage-offer#0 | Made an offer on the Harbour Steps cottage, ten thousand under the asking price… |
| q094 | n-heron#0 | A grey heron stood on the lock gate for the whole of my lunch break and did not… |
| q095 | n-heron#0 | A grey heron stood on the lock gate for the whole of my lunch break and did not… |
| q101 | n-gannets#0 | Saw The Gannets at the Corn Exchange with Inés. They played the old album start… |
| q116 | n-allotment-beans#0 | The runner beans are taller than me. The slugs took every lettuce, though. Trie… |

## Known limitations

- 40 held-out cases: one case moves a rate over all of them by 2.5 points, and a category rate by more. Differences of a case or two are noise, not evidence.
- Public dataset release: Blocked. Dataset redistribution licence not yet approved by the owner (criterion 10). This blocks only a packaged dataset release; CI and local runs use the fixtures under their declared licences.
- Human judgment: no judgments cover this run's cases, so support is Not evaluated.
- Disputed judgments: none.
- Selected passages with no judgment yet: q013, q016, q032, q033, q034, q036, q040, q043, q044, q053, q055, q056, q067, q069, q070, q076, q077, q078, q080, q093, q094, q095, q100, q101, q102, q114, q115, q116, q117.
- Every required category has cases.
- No comparator baseline, so the regression gate rows are Not evaluated.
- The corpus is synthetic, short and English; it is a decision instrument, not a claim about real libraries.
- Held-out labels are public in this repository. The held-out partition is protected by procedure (logged reads, never in PR CI), not secrecy; an exposed set is replaced before another tuning round.
- Temporal cases are labelled with calendar meanings at the fixed now (2026-03-14T12:00:00.000Z, UTC); the router's rolling windows may differ, and that difference is measured, not hidden.

## Reproduce this run

```sh
git checkout d70c4eb
npm ci
node bench/retrieval/run.ts --release --compare
```

Runner: 2 in-process runs compared for identical results (identical); seeds none (deterministic adapter); rank depth 50; Node v22.21.0 on darwin/arm64; TZ UTC.
