# [Notes · Run 10/10] Prove workspace portability, recovery, and scale

**Notes and writing lane · Run · Milestone 10 of 10 · Proposed**

Prerequisites: [Notes Step 3](notes-03-name-each-workspace.md), [Notes Step 6](notes-06-use-verse-as-a-tag.md), [Notes Step 7](notes-07-find-and-open-documents.md), [Notes Step 8](notes-08-handle-external-changes.md), [Notes Step 9](notes-09-focus-and-resume.md)

![Synthetic portability review separates essential folder data, optional conversations, browser-only state, and rebuildable indexes. A copied identity needs a decision; no backup or restore ran, and a separate partial-recovery example names a missing asset.](images/notes-10.png)

*Static UI proposal, synthetic content. Proposed portability review and illustrative partial-recovery state. Account for history and drafts explicitly; neither a download nor a mockup proves restorability.*

## Roadmap position

Proposed, Run, Notes step 10 of 10. Requires [Notes Step 3: Give each glassbox its own name and identity](notes-03-name-each-workspace.md), [Notes Step 6: Make verse a presentation annotation, not a file type](notes-06-use-verse-as-a-tag.md), [Notes Step 7: Navigate documents without depending on the blog feed](notes-07-find-and-open-documents.md), [Notes Step 8: Coexist safely with external edits, renames, and assets](notes-08-handle-external-changes.md), and [Notes Step 9: Refine focused reading and sustained writing](notes-09-focus-and-resume.md), including their transitive prerequisites. This is the final evidence gate, not a license to postpone earlier safety. Reading order ends here.

## Goal

Demonstrate that an owner can move, reopen, recover, and reasonably grow an independent workspace without relying on a particular browser's hidden state.

## User stories and synthetic example

As an owner, I want a folder to remain understandable in another compatible installation. As a cautious writer, I want an honest recovery report after a partial write. Synthetic example: copy 'Field notebook' to another machine, omit rebuildable indexes, grant access in a fresh browser, and verify notes, verse tags, identity, ordered stories, and selected conversation history without the original recent-location registry.

## Value proposition and investment case

Portability is an observable promise, not merely the presence of .md files. Invest in restore drills and published limitations before calling the lane ready. Metadata, drafts, and conversations have different privacy and durability properties; explicit choices cost attention but avoid both accidental disclosure and false expectations. Scale targets bound this iteration rather than promising unlimited archives.

## Scope

Include a portable-state inventory, verified copy/restore procedure, optional conversation export choices, independently rebuilt indexes, interruption/quota drills, representative library budgets, and an evidence report. No cloud backup service, synchronization, universal native filesystem atomicity, forensic recovery guarantee, unlimited file sizes, or publishing private test archives.

## Content and interaction contract

Use 'Check workspace portability', 'Review what travels', 'Create recovery copy', and 'Restore from recovery copy'. The report separates 'Portable source and metadata', 'Optional private history', 'Browser-only state', and 'Rebuildable indexes'. Explicitly explain: an ordinary filesystem copy includes every file actually in the folder, including stored conversations; Glassbox cannot selectively remove them from external copies. App-assisted export offers 'Include conversation history' with a clear default of off and previews omissions. No notes/provenance/collection metadata is omitted as optional history. Restore results say 'Verified', 'Needs review', or 'Not evaluated', with per-item reasons.

## Acceptance criteria

1. The portability inventory identifies Markdown, workspace UUID/name/tagline/schema, stable document registry, annotations/authorship/exclusions, collection order/numbering/stories, and internal assets as essential portable data. Relative paths remain within the root.
2. Conversation history remains workspace-local and is listed explicitly by physical storage location. App-assisted export defaults to excluding optional histories and reports that omission; copying the actual folder never claims to exclude files already inside it.
3. Browser handles, permissions, recents, local view state, and browser recovery drafts are not represented as folder-portable. Unsaved/browser-only drafts block a 'complete' source-copy claim until saved, explicitly exported, or knowingly omitted.
4. A fresh browser with access to only the copied folder can reopen supported documents, identity, canonical verse, essential provenance, and ordered collections without old browser keys. Missing optional history is disclosed, not reconstructed from another workspace.
5. Exact relocation versus independent copy follows [Notes Step 2: Open, manage, and switch between independent glassboxes](notes-02-switch-independent-workspaces.md). A restore cannot quietly reuse a known UUID at a competing location; document IDs remain meaningful within the chosen workspace boundary.
6. Deleting derived search/AI indexes permits independent workspace-local rebuilds with current revisions and eligibility rules. An unavailable or stale index is never accepted as authoritative source; no content is borrowed from another workspace.
7. Recovery drills interrupt configuration, document, rename, adoption, and export operations. Reports identify known committed/partial/uncertain items, preserve available candidates, and require review rather than asserting crash-atomic saves or guaranteed rollback.
8. Quota exhaustion, full destination, revoked permission, unavailable assets, invalid metadata, unsupported schemas, and browser-only export failures produce actionable incomplete reports. Verification never passes because a category was skipped or had zero eligible fixtures.
9. Backup/export verification compares inventory and content checksums against the captured source revision. If source changes mid-copy, mark it inconsistent and offer retry/review; a successful download alone is not evidence of restorability.
10. Proposed representative targets use synthetic 1,000- and 10,000-document libraries, a declared size distribution within the supported per-file limit, and recorded reference hardware/browser. Target warm quick open p95 under 200 ms and first usable 1,000-document list under 2 seconds; publish actual results, cold-index timing, and memory observations separately.
11. Reproducible tests include two workspaces with colliding IDs, unknown YAML, BOM/CRLF, verse precedence, missing collection members, private history choices, hostile assets, external conflicts, and delayed operations. The report names every unmet gate and limitation without using personal archive content.
12. A keyboard/screen-reader user can inspect inventory, choose optional history, start/cancel a copy, review partial failures, and select restore candidates. Progress and completion describe actual work; cancellation does not delete the source or silently discard the only recovery copy.

## Proposed technical seams

Use a versioned portable manifest and document registry with explicit separation from local handle registry and disposable indexes. Reuse adoption journals, revision-aware stores, and conflict objects rather than introduce another persistence model. A headless inventory/verification boundary can produce machine-readable and accessible human reports from synthetic fixtures. Configuration and annotation schema versions require explicit compatibility decisions; unknown future versions remain intact and cannot be auto-downgraded.

## Validation and success

Proposed final gate: a documented fresh-browser reopen and restore drill passes all essential-state fixtures, no isolation regression occurs, and every performance/privacy result identifies conditions. Failed or unevaluated required slices block readiness; optional-history omission is acceptable only when chosen and reported. Record remaining durability limits and owner review instead of claiming production reliability from mockups.

## Delivery boundary

Run completes only when all ten Notes milestones' gates and the combined portability/recovery/isolation proof pass. This roadmap itself delivers proposed specifications and UI proposals, not those runtime results. The AI swimlane shares identity, revision, authorship/exclusion, and rebuild contracts but remains independently planned; no embeddings, synthesis, accounts, or synchronization become hidden release dependencies.

---

Previous: [Notes and writing milestone 09 — Focus and resume](notes-09-focus-and-resume.md) · [All milestones](README.md#notes-and-writing)
