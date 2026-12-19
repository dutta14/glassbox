# Roadmap architecture

Architecture contracts for the [roadmap](../roadmap/README.md). A contract fixes the decisions a milestone spec leaves open (module layout, data formats, ordering, copy) so the build can proceed without guessing. It lives in the repo, next to the specs and the code it governs, and is updated in the same pull request as the code when the design changes.

**The code is the source of truth.** Where a contract and the code disagree, the code wins and the contract is history. Fix the contract in the same change.

## Convention

Every milestone that needs design decisions beyond its spec gets `<lane>-NN-<slug>.md` here, written before the build starts and linked from the pull request. Code modules point back to their contract in a header comment.

| Document | Governs | Status |
| --- | --- | --- |
| [`notes-01-workspace-adoption.md`](./notes-01-workspace-adoption.md) | Notes 01 (issue #29): workspace boundary, discovery, backup, journalled adoption, scoped stores, save status. Code: `src/workspace/`. | Being built. |
| [`editor-lane-contract.md`](./editor-lane-contract.md) | The ten Editor and linking specs: bar, shared budgets, prerequisites, format. | Current. |
| [`creative-lane-contract.md`](./creative-lane-contract.md) | The ten Creative practice specs: design stance, prerequisites, budgets, format. | Current. |
| [`mockup-brief.md`](./mockup-brief.md) | How the Editor and Creative UI proposals were drawn. | Historical. |
