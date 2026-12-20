# Retrieval evaluation: tfidf at d70c4eb, dev

Generated 2026-12-20T04:26:32.382Z. Gate: Not evaluated · exit 2 · Not evaluated: no-new-false-answers supported-cases-retained.

This is a measurement, not a claim that retrieval is accurate. There is no composite score.

## Corpus and revision

- App commit: `d70c4eb`; engine tree `2eb79db356db87dd061946edffe5e183a32843eb`; engine working tree clean.
- Adapter: tfidf (revision d70c4eb). TF-IDF router: src/engine createIndex + route, unchanged, GATE minScore 0.15 / minCoverage 0.5.
- Corpus: glassbox-retrieval-synthetic 1.0.0 (en), 46 notes, 49 files, checksum `sha256:d3e6214404e9b3d3b8fac98e489bf1b8ff6ddde027ba4a6fedc98a46ad2a5be2`.
- Partition: dev, 80 cases: answerable 15, unanswerable 15, ambiguous 12, temporal 12, paraphrase 13, overlap-trap 13.
- Fixed now: 2026-03-14T12:00:00.000Z (UTC). Every run treats this instant as the present.
- Comparator: none.

## Ranking quality

A grade-2 note directly answers the question. Ranks count notes, after de-duplicating the ranked passages by note.

| Metric | Value | Numerator / denominator | Direction | Counted over | Comparator |
| --- | --- | --- | --- | --- | --- |
| Recall@5 | 76.2% | 32 / 42 | higher is better | answerable questions | no comparator |
| Mean reciprocal rank | 0.639 | 26.819 / 42 | higher is better | answerable questions; 0 when no grade-2 note is ranked | no comparator |

| Category | Cases | Recall@5 | Mean reciprocal rank |
| --- | --- | --- | --- |
| answerable | 15 | 100.0% (15/15) | 0.967 (14.500/15) |
| unanswerable | 15 | Not evaluated (0/0) | Not evaluated (0/0) |
| ambiguous | 12 | Not evaluated (0/0) | Not evaluated (0/0) |
| temporal | 12 | 80.0% (8/10) | 0.519 (5.194/10) |
| paraphrase | 13 | 38.5% (5/13) | 0.330 (4.292/13) |
| overlap-trap | 13 | 100.0% (4/4) | 0.708 (2.833/4) |

## Answer and refusal errors

A valid citation means the note exists and the quote is verbatim. It never means the passage supports the answer; only an adjudicated human label does.

| Metric | Value | Numerator / denominator | Direction | Counted over | Comparator |
| --- | --- | --- | --- | --- | --- |
| False-answer rate | 65.4% | 17 / 26 | lower is better | unanswerable questions; counts answers given | no comparator |
| False-refusal rate | 33.3% | 14 / 42 | lower is better | answerable questions; counts refusals | no comparator |
| Ambiguous questions answered | 100.0% | 12 / 12 | reported for review, no direction | ambiguous questions; excluded from both error rates | no comparator |
| Valid citations | 100.0% | 57 / 57 | higher is better | answers given; every cited note id resolves and every quote is verbatim (each listed title, for a list) | no comparator |
| Supported answers | Not evaluated | 0 / 0 | higher is better | answers to answerable questions with an adjudicated support label | no comparator |

| Category | Cases | False-answer rate | False-refusal rate |
| --- | --- | --- | --- |
| answerable | 15 | Not evaluated (0/0) | 13.3% (2/15) |
| unanswerable | 15 | 53.3% (8/15) | Not evaluated (0/0) |
| ambiguous | 12 | Not evaluated (0/0) | Not evaluated (0/0) |
| temporal | 12 | 100.0% (2/2) | 20.0% (2/10) |
| paraphrase | 13 | Not evaluated (0/0) | 76.9% (10/13) |
| overlap-trap | 13 | 77.8% (7/9) | 0.0% (0/4) |

### Failure taxonomy

| Label | Cases |
| --- | --- |
| No supporting passage | 12 |
| Wrong selected passage | 22 |
| Missed supporting passage | 2 |
| Needs human judgment | 35 |
| Pass | 9 |

### Gate

| Row | Verdict | Reason | Cases |
| --- | --- | --- | --- |
| Category answerable has cases | Pass | 15 cases | none |
| Category unanswerable has cases | Pass | 15 cases | none |
| Category ambiguous has cases | Pass | 12 cases | none |
| Category temporal has cases | Pass | 12 cases | none |
| Category paraphrase has cases | Pass | 13 cases | none |
| Category overlap-trap has cases | Pass | 13 cases | none |
| No new false answer to an unanswerable question | Not evaluated | no comparator baseline | none |
| At most 1 previously retrieved supported case lost | Not evaluated | no comparator baseline | none |

### Cases that did not pass

| Case | Category | Label | Selected | Valid citation | Support | Reason |
| --- | --- | --- | --- | --- | --- | --- |
| q001 | answerable | Wrong selected passage | n-parcel-kestrel#1 (grade 0) | yes | not adjudicated (draft: unsupported) | answered from n-parcel-kestrel, which is graded 0 for this question |
| q002 | paraphrase | No supporting passage | refused | n/a | not applicable | refused an answerable question; no grade-2 note was ranked |
| q003 | overlap-trap | Wrong selected passage | n-parcel-kestrel#1 (grade 0) | yes | not adjudicated (draft: unsupported) | answered from n-parcel-kestrel, which is graded 0 for this question |
| q004 | unanswerable | Wrong selected passage | n-kestrel-resignation#0 (grade 1) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-kestrel-resignation (grade 1) |
| q005 | answerable | No supporting passage | refused | n/a | not applicable | refused an answerable question; the first grade-2 note was ranked 1 |
| q006 | paraphrase | No supporting passage | refused | n/a | not applicable | refused an answerable question; no grade-2 note was ranked |
| q007 | ambiguous | Needs human judgment | n-speech-draft#0 (grade 0) | yes | not adjudicated (draft: unsupported) | ambiguous question, answered from n-speech-draft; excluded from the answer and refusal rates |
| q008 | overlap-trap | Needs human judgment | n-boiler-2026#0 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-boiler-2026 (grade 2); support not adjudicated |
| q009 | answerable | Needs human judgment | n-odile-move#1 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-odile-move (grade 2); support not adjudicated |
| q010 | ambiguous | Needs human judgment | n-odile-piano#0 (grade 2) | yes | not adjudicated (draft: partial) | ambiguous question, answered from n-odile-piano; excluded from the answer and refusal rates |
| q011 | unanswerable | Wrong selected passage | n-odile-piano#0 (grade 1) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-odile-piano (grade 1) |
| q012 | overlap-trap | Needs human judgment | n-odile-move#1 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-odile-move (grade 2); support not adjudicated |
| q017 | answerable | Needs human judgment | n-juno-vet#0 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-juno-vet (grade 2); support not adjudicated |
| q018 | paraphrase | No supporting passage | refused | n/a | not applicable | refused an answerable question; the first grade-2 note was ranked 2 |
| q020 | ambiguous | Needs human judgment | n-juno-vet#0 (grade 2) | yes | not adjudicated (draft: partial) | ambiguous question, answered from n-juno-vet; excluded from the answer and refusal rates |
| q021 | answerable | Needs human judgment | n-boiler-2025#0 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-boiler-2025 (grade 2); support not adjudicated |
| q022 | temporal | Needs human judgment | n-boiler-2025#0 (grade 1) | yes | not adjudicated (draft: partial) | answered from n-boiler-2025 (grade 1); support not adjudicated |
| q023 | temporal | Needs human judgment | list of 4: n-ferry-timetable (0), n-hettie-dinner (0), n-boiler-2026 (2), n-cottage-offer (0) | yes | not adjudicated | list answer: support needs a human; answered with a list (n-ferry-timetable, n-hettie-dinner, n-boiler-2026, n-cottage-… |
| q024 | paraphrase | No supporting passage | refused | n/a | not applicable | refused an answerable question; the first grade-2 note was ranked 2 |
| q026 | ambiguous | Needs human judgment | n-boiler-2026#0 (grade 2) | yes | not adjudicated (draft: partial) | ambiguous question, answered from n-boiler-2026; excluded from the answer and refusal rates |
| q027 | answerable | Needs human judgment | n-tidewatch-launch#0 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-tidewatch-launch (grade 2); support not adjudicated |
| q028 | paraphrase | Missed supporting passage | refused | n/a | not applicable | refused an answerable question; the first grade-2 note was ranked 6, outside the top 5 |
| q029 | ambiguous | Needs human judgment | n-tidewatch-pellmoor#0 (grade 2) | yes | not adjudicated (draft: partial) | ambiguous question, answered from n-tidewatch-pellmoor; excluded from the answer and refusal rates |
| q030 | temporal | Missed supporting passage | refused | n/a | not applicable | refused an answerable question; the first grade-2 note was ranked 9, outside the top 5 |
| q031 | unanswerable | Wrong selected passage | n-tidewatch-launch#0 (grade 0) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-tidewatch-launch (grade 0) |
| q037 | answerable | No supporting passage | refused | n/a | not applicable | refused an answerable question; the first grade-2 note was ranked 1 |
| q038 | paraphrase | No supporting passage | refused | n/a | not applicable | refused an answerable question; the first grade-2 note was ranked 1 |
| q045 | answerable | Needs human judgment | n-run-10k#0 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-run-10k (grade 2); support not adjudicated |
| q046 | paraphrase | No supporting passage | refused | n/a | not applicable | refused an answerable question; no grade-2 note was ranked |
| q047 | overlap-trap | Wrong selected passage | n-run-10k#0 (grade 1) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-run-10k (grade 1) |
| q049 | answerable | Needs human judgment | n-bookclub-orchard#0 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-bookclub-orchard (grade 2); support not adjudicated |
| q050 | overlap-trap | Needs human judgment | n-bookclub-host#0 (grade 1) | yes | not adjudicated (draft: unsupported) | answered from n-bookclub-host (grade 1); support not adjudicated |
| q051 | unanswerable | Wrong selected passage | n-bookclub-orchard#0 (grade 1) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-bookclub-orchard (grade 1) |
| q052 | ambiguous | Needs human judgment | n-bookclub-orchard#0 (grade 2) | yes | not adjudicated (draft: partial) | ambiguous question, answered from n-bookclub-orchard; excluded from the answer and refusal rates |
| q057 | answerable | Needs human judgment | n-speech-draft#0 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-speech-draft (grade 2); support not adjudicated |
| q058 | paraphrase | No supporting passage | refused | n/a | not applicable | refused an answerable question; no grade-2 note was ranked |
| q059 | overlap-trap | Wrong selected passage | n-tidewatch-pellmoor#0 (grade 0) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-tidewatch-pellmoor (grade 0) |
| q060 | unanswerable | Wrong selected passage | n-wedding-day#0 (grade 1) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-wedding-day (grade 1) |
| q061 | answerable | Needs human judgment | n-car-mot#0 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-car-mot (grade 2); support not adjudicated |
| q062 | paraphrase | No supporting passage | refused | n/a | not applicable | refused an answerable question; no grade-2 note was ranked |
| q063 | temporal | No supporting passage | refused | n/a | not applicable | refused an answerable question; the first grade-2 note was ranked 1 |
| q064 | overlap-trap | Wrong selected passage | n-lantern-first-week#0 (grade 1) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-lantern-first-week (grade 1) |
| q065 | paraphrase | Needs human judgment | n-lantern-first-week#0 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-lantern-first-week (grade 2); support not adjudicated |
| q066 | unanswerable | Wrong selected passage | n-lantern-first-week#0 (grade 1) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-lantern-first-week (grade 1) |
| q071 | answerable | Needs human judgment | n-priya-review#0 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-priya-review (grade 2); support not adjudicated |
| q072 | paraphrase | Wrong selected passage | n-lantern-first-week#0 (grade 0) | yes | not adjudicated (draft: unsupported) | answered from n-lantern-first-week, which is graded 0 for this question |
| q073 | overlap-trap | Wrong selected passage | n-priya-review#0 (grade 0) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-priya-review (grade 0) |
| q074 | ambiguous | Needs human judgment | n-lantern-first-week#0 (grade 2) | yes | not adjudicated (draft: partial) | ambiguous question, answered from n-lantern-first-week; excluded from the answer and refusal rates |
| q081 | temporal | Needs human judgment | list of 1: n-ferry-timetable (2) | yes | not adjudicated | list answer: support needs a human; answered with a list (n-ferry-timetable) (best listed grade 2), not adjudicated |
| q082 | temporal | Needs human judgment | list of 2: n-ferry-timetable (0), n-hettie-dinner (2) | yes | not adjudicated | list answer: support needs a human; answered with a list (n-ferry-timetable, n-hettie-dinner) (best listed grade 2), no… |
| q083 | temporal | Needs human judgment | list of 5: n-ferry-timetable (0), n-hettie-dinner (0), n-boiler-2026 (0), n-cottage-offer (2), n-tidewatch-pellmoor (2) | yes | not adjudicated | list answer: support needs a human; answered with a list (n-ferry-timetable, n-hettie-dinner, n-boiler-2026, n-cottage-… |
| q084 | temporal | Wrong selected passage | list of 1: n-ferry-timetable (0) | yes | not adjudicated | answered a question the corpus cannot answer, from a list (n-ferry-timetable) (grade 0) |
| q085 | temporal | Wrong selected passage | list of 2: n-ferry-timetable (0), n-hettie-dinner (0) | yes | not adjudicated | answered a question the corpus cannot answer, from a list (n-ferry-timetable, n-hettie-dinner) (grade 0) |
| q086 | temporal | Needs human judgment | list of 4: n-ferry-timetable (0), n-hettie-dinner (2), n-boiler-2026 (0), n-cottage-offer (0) | yes | not adjudicated | list answer: support needs a human; answered with a list (n-ferry-timetable, n-hettie-dinner, n-boiler-2026, n-cottage-… |
| q087 | temporal | Needs human judgment | list of 7: n-ferry-timetable (2), n-hettie-dinner (2), n-boiler-2026 (2), n-cottage-offer (2), n-tidewatch-pellmoor (2)… | yes | not adjudicated | list answer: support needs a human; answered with a list (n-ferry-timetable, n-hettie-dinner, n-boiler-2026, n-cottage-… |
| q089 | unanswerable | Wrong selected passage | n-lido-dawn#0 (grade 1) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-lido-dawn (grade 1) |
| q090 | overlap-trap | Wrong selected passage | n-lido-dawn#0 (grade 1) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-lido-dawn (grade 1) |
| q096 | answerable | Needs human judgment | n-rent-rise#0 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-rent-rise (grade 2); support not adjudicated |
| q097 | overlap-trap | Wrong selected passage | n-rent-rise#0 (grade 1) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-rent-rise (grade 1) |
| q098 | paraphrase | No supporting passage | refused | n/a | not applicable | refused an answerable question; the first grade-2 note was ranked 1 |
| q099 | unanswerable | Wrong selected passage | n-rent-rise#0 (grade 0) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-rent-rise (grade 0) |
| q103 | answerable | Needs human judgment | n-flu#0 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-flu (grade 2); support not adjudicated |
| q104 | paraphrase | Wrong selected passage | n-rent-rise#0 (grade 0) | yes | not adjudicated (draft: unsupported) | answered from n-rent-rise, which is graded 0 for this question |
| q106 | temporal | Wrong selected passage | n-ferry-timetable#0 (grade 0) | yes | not adjudicated (draft: unsupported) | answered from n-ferry-timetable, which is graded 0 for this question |
| q110 | ambiguous | Needs human judgment | n-odile-move#1 (grade 2) | yes | not adjudicated (draft: partial) | ambiguous question, answered from n-odile-move; excluded from the answer and refusal rates |
| q111 | ambiguous | Needs human judgment | n-cottage-viewing#0 (grade 0) | yes | not adjudicated (draft: unsupported) | ambiguous question, answered from n-cottage-viewing; excluded from the answer and refusal rates |
| q112 | ambiguous | Needs human judgment | n-parcel-kestrel#1 (grade 1) | yes | not adjudicated (draft: partial) | ambiguous question, answered from n-parcel-kestrel; excluded from the answer and refusal rates |
| q113 | ambiguous | Needs human judgment | n-parcel-kestrel#0 (grade 0) | yes | not adjudicated (draft: unsupported) | ambiguous question, answered from n-parcel-kestrel; excluded from the answer and refusal rates |
| q118 | answerable | Needs human judgment | n-quince-jam#0 (grade 2) | yes | not adjudicated (draft: supported) | answered from n-quince-jam (grade 2); support not adjudicated |
| q119 | overlap-trap | Wrong selected passage | n-parcel-kestrel#1 (grade 1) | yes | not adjudicated (draft: unsupported) | answered a question the corpus cannot answer, from n-parcel-kestrel (grade 1) |
| q120 | ambiguous | Needs human judgment | n-greenhouse#0 (grade 0) | yes | not adjudicated (draft: unsupported) | ambiguous question, answered from n-greenhouse; excluded from the answer and refusal rates |

### Wrong selected passages, quoted

Quotes come from the synthetic fixtures only.

| Case | Selected | Quote |
| --- | --- | --- |
| q001 | n-parcel-kestrel#1 | Leaving things with Kestrel is becoming a habit. I owe her a jar of the quince … |
| q003 | n-parcel-kestrel#1 | Leaving things with Kestrel is becoming a habit. I owe her a jar of the quince … |
| q004 | n-kestrel-resignation#0 | Handed in my badge at Kestrel Freight today. Priya asked again why I was going … |
| q011 | n-odile-piano#0 | Odile finally admitted she misses the piano. The old landlord, Mr. Pask, wants … |
| q031 | n-tidewatch-launch#0 | We shipped Tidewatch to the first three harbour offices today. Bram stayed unti… |
| q047 | n-run-10k#0 | Finished the Saltreach 10k in 54:12. The knee was fine until the last hill by t… |
| q051 | n-bookclub-orchard#0 | Book club did The Salt Orchard. Everyone loved it except Hettie, who said the e… |
| q059 | n-tidewatch-pellmoor#0 | Pellmoor harbour office asked for the spring tide warnings to come by text mess… |
| q060 | n-wedding-day#0 | Tomasz and Leni got married at the rowing club boathouse. The speech went fine;… |
| q064 | n-lantern-first-week#0 | First week at Lantern Labs. The office is above a chandlery and smells of rope.… |
| q066 | n-lantern-first-week#0 | First week at Lantern Labs. The office is above a chandlery and smells of rope.… |
| q072 | n-lantern-first-week#0 | First week at Lantern Labs. The office is above a chandlery and smells of rope.… |
| q073 | n-priya-review#0 | Priya's feedback in my review: strong on the routing engine, weak at saying no.… |
| q084 | list:n-ferry-timetable | Ferry timetable change |
| q085 | list:n-ferry-timetable,n-hettie-dinner | Ferry timetable change; Dinner on Hettie's boat |
| q089 | n-lido-dawn#0 | Swam at the Saltreach lido at six. The water was fourteen degrees and the lifeg… |
| q090 | n-lido-dawn#0 | Swam at the Saltreach lido at six. The water was fourteen degrees and the lifeg… |
| q097 | n-rent-rise#0 | Mrs. Fennimore wrote to say the rent goes up by sixty a month from January. She… |
| q099 | n-rent-rise#0 | Mrs. Fennimore wrote to say the rent goes up by sixty a month from January. She… |
| q104 | n-rent-rise#0 | Mrs. Fennimore wrote to say the rent goes up by sixty a month from January. She… |
| q106 | n-ferry-timetable#0 | The winter ferry timetable ends tomorrow. From Monday the first boat to Pellmoo… |
| q119 | n-parcel-kestrel#1 | Leaving things with Kestrel is becoming a habit. I owe her a jar of the quince … |

## Known limitations

- 80 development cases: one case moves a rate over all of them by 1.3 points, and a category rate by more. Differences of a case or two are noise, not evidence.
- Public dataset release: Blocked. Dataset redistribution licence not yet approved by the owner (criterion 10). This blocks only a packaged dataset release; CI and local runs use the fixtures under their declared licences.
- Human judgment: 49 judgments cover this run's selected passages, all drafts marked "ai-assisted draft, needs owner review" and none adjudicated. Support and the supported-case gate are Not evaluated until the owner adjudicates (README, "Adjudicating judgments").
- Disputed judgments: none.
- Selected passages with no judgment yet: q023, q081, q082, q083, q084, q085, q086, q087.
- Every required category has cases.
- No comparator baseline, so the regression gate rows are Not evaluated.
- The corpus is synthetic, short and English; it is a decision instrument, not a claim about real libraries.
- Held-out labels are public in this repository. The held-out partition is protected by procedure (logged reads, never in PR CI), not secrecy; an exposed set is replaced before another tuning round.
- Temporal cases are labelled with calendar meanings at the fixed now (2026-03-14T12:00:00.000Z, UTC); the router's rolling windows may differ, and that difference is measured, not hidden.

## Reproduce this run

```sh
git checkout d70c4eb
npm ci
node bench/retrieval/run.ts --compare
```

Runner: 2 in-process runs compared for identical results (identical); seeds none (deterministic adapter); rank depth 50; Node v22.21.0 on darwin/arm64; TZ UTC.
