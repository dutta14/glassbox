# Human-judgment rubric

Judgments in `judgments/judgments.json` rate one selected passage for one question. They use three **separate** axes. Never let one axis decide another: a passage can be quoted exactly and still not support the answer.

Each judgment names the `caseId`, the `noteId` and the `chunkId` it rates, the `rater` and the `date`. For a passage answer, `chunkId` is `<noteId>#<paragraph>`. For a list answer, `chunkId` is `list:<noteId>,<noteId>,…` in the listed order, `noteId` is the first listed note, and the judgment rates the whole list, never one title.

## 1. Relevance (`relevance`: 0, 1 or 2)

How well the passage's note matches the question, the same scale as the query labels.

| Grade | Meaning                                                             | Example                                                                       |
| ----- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 2     | The note directly answers the question                              | "Why did the car fail its MOT?" → the MOT note naming the brake disc          |
| 1     | The note is about the same subject but does not answer it           | "When is Odile's birthday?" → the piano note that mentions a birthday present |
| 0     | The note is not about the question, even if it shares words with it | "Why did I leave Kestrel Freight?" → the note about the neighbour, Kestrel    |

## 2. Provenance fidelity (`provenanceFidelity`)

Whether the quoted text is what the note says. The harness checks this mechanically as citation validity; the human label records anything the check cannot see.

| Label          | Meaning                                                                        |
| -------------- | ------------------------------------------------------------------------------ |
| `exact`        | The quote occurs verbatim in the cited note                                    |
| `altered`      | The quote paraphrases, trims or changes the note's words in a way that matters |
| `unresolvable` | The cited note does not exist, or the quote cannot be found in it              |

## 3. Answer support (`support`)

Whether the passage, read alone, supports a correct answer to the question as asked.

| Label         | Meaning                                                                                                                                 |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `supported`   | A reader could answer the question correctly from this passage alone                                                                    |
| `partial`     | It answers part of the question, or one reading of an ambiguous question, or a list answer that is right but incomplete                 |
| `unsupported` | It does not state the answer: wrong subject, the same word meaning something else, a related fact that is not the one asked, or nothing |

Rules:

- Judge the passage the adapter selected, not the best passage in the corpus.
- For an unanswerable question, any selected passage is `unsupported`: there is no correct answer to support.
- For a temporal question, use the calendar meaning at the fixed `now` in `manifest.json` (Saturday 2026-03-14 12:00 UTC). "Yesterday" is Friday 13 March; "last week" is Monday 2 to Sunday 8 March.
- A list answer ("what did I write yesterday") is judged as a whole. Relevance is the best grade among its notes. Provenance is `exact` only when every title is verbatim. Support is `supported` when the list contains the notes the question asks for and nothing that misleads; `partial` when it misses some or pads them with notes that do not belong; `unsupported` when none of the listed notes belongs.
- Do not use knowledge from outside the passage.

## Disputes and adjudication

Only an **adjudicated** label counts in the metrics and the gate. Drafts, including the AI-assisted drafts marked `rater: "ai-assisted draft, needs owner review"`, are shown in reports but never counted as supported.

1. A second rater who disagrees with a draft sets `"disputed": true` and explains in `comment`.
2. The owner reads the case, the passage and both views, then writes the `adjudication` record (`by`, `date`, `support`, `note`) and sets `"adjudicated": true`.
3. The adjudicated `support` replaces the draft. The draft `support` stays in the file as history.
4. Record a new baseline after adjudicating, so the supported-case gate has a comparator.
