# Roadmap architecture

Architecture contracts for the [roadmap](../roadmap/README.md). A contract fixes the decisions a milestone spec leaves open (module layout, data formats, ordering, copy) so the build can proceed without guessing. It lives in the repo, next to the specs and the code it governs, and is updated in the same pull request as the code when the design changes.

**The code is the source of truth.** Where a contract and the code disagree, the code wins and the contract is history. Fix the contract in the same change.

## Convention

Every milestone that needs design decisions beyond its spec gets `<lane>-NN-<slug>.md` here, written before the build starts and linked from the pull request. Code modules point back to their contract in a header comment.

| Document                                                             | Governs                                                                                                                                                                                                                            | Status                   |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| [`notes-01-workspace-adoption.md`](./notes-01-workspace-adoption.md) | Notes 01 (issue #29): workspace boundary, discovery, backup, journalled adoption, scoped stores, save status. Code: `src/workspace/`.                                                                                              | Being built.             |
| [`editor-01-quality-bar.md`](./editor-01-quality-bar.md)             | Editor 01 (issue #51): benchmark harness, seeded corpus, budgets P1-P7, IME and accessibility matrices, baselines, claims rule. Code: `bench/editor/`.                                                                             | Delivered (PR #80, #81). |
| [`ai-02-retrieval-evaluation.md`](./ai-02-retrieval-evaluation.md)   | AI 02 (issue #40): retrieval evaluation, synthetic fixtures, dev/held-out partitions, metrics, failure taxonomy, gate. Code: `bench/retrieval/`.                                                                                   | Delivered (PR #83).      |
| [`ai-01-trustworthy-retrieval.md`](./ai-01-trustworthy-retrieval.md) | AI 01 (issue #39): structured request, command vs question routing, bounded local dates, per-candidate eligibility, scope before ranking, clarify/no-match states, no confidence percentages. Code: `src/engine/`, Ask components. | Being built.             |
| [`editor-lane-contract.md`](./editor-lane-contract.md)               | The ten Editor and linking specs: bar, shared budgets, prerequisites, format.                                                                                                                                                      | Current.                 |
| [`creative-lane-contract.md`](./creative-lane-contract.md)           | The ten Creative practice specs: design stance, prerequisites, budgets, format.                                                                                                                                                    | Current.                 |
| [`mockup-brief.md`](./mockup-brief.md)                               | How the Editor and Creative UI proposals were drawn.                                                                                                                                                                               | Historical.              |
