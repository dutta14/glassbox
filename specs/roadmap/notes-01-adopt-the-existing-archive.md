# [Notes · Crawl 01/10] Establish the workspace boundary and adopt the existing archive safely

**Notes and writing lane · Crawl · Milestone 01 of 10 · Proposed**

Prerequisites: None

![Synthetic adoption proposal for Field notebook: folder and browser sources are separate, draft ownership is unresolved, no backup is selected, and Create backup and adopt is disabled.](images/notes-01.png)

*Static UI proposal, synthetic content. Proposed adoption review. Resolve ownership and create a checked recovery copy before adoption; no backup or migration has run.*

## Roadmap position

Proposed, Crawl, Notes step 1 of 10. Prerequisites: none. Read next [Notes Step 2: Open, manage, and switch between independent glassboxes](notes-02-switch-independent-workspaces.md); reading order is not a dependency. This foundation must protect current reading, writing, collections, conversations, and Ask before additional folders are exposed.

## Goal

Turn the existing archive into one explicitly owned workspace without losing or silently combining data.

## User stories and synthetic example

As an existing owner, I want to inspect where every note and conversation will go before adoption. As a returning writer, I want an interrupted adoption to resume without duplicates. Synthetic example: a folder has 24 notes while browser storage contains three different drafts, a numbered collection, and a conversation. These are separate discovered sources, not evidence that all items belong together.

## Value proposition and investment case

A second folder is dangerous if global stores still determine ownership. Invest in boundaries before workspace UI: a wrong-folder save or leaked Ask result undermines the entire product. The tradeoff is deliberate adoption friction and extra backup space. Preserve uncertainty rather than guessing that matching IDs or titles identify the same writing.

## Scope

Include a versioned workspace manifest, scoped storage contracts, discovery and preview of existing folder and browser-held data, verified source backups, resumable adoption, and existing AI isolation. No automatic multi-source merge, source deletion, bulk Markdown normalization, new AI capability, or synchronization. Folder adoption establishes membership without rewriting every note.

## Content and interaction contract

Show 'Set up this workspace', source location, item counts, conflicts, destination, and 'Review adoption'. List browser notes, collections, and conversations separately; their global glassbox.\*.v1 keys do not establish folder ownership. Each discovered unscoped source must be assigned explicitly to a new or selected workspace, exported for later, or left untouched. Ambiguous source membership blocks only that adoption plan. Confirmation says 'Create backup and adopt'; do not call it syncing. Success says 'Workspace ready. Original sources were kept.' Errors say 'Adoption paused. Your original sources have not been removed.' Provide 'Resume adoption' and 'Review backup'. Save, progress, and errors are keyboard reachable and announced from this first milestone.

## Acceptance criteria

1. Preview enumerates notes, collections including chapterIds/unnumberedIds/stories, conversations, IDs, provenance, annotations, and unresolved relationships by source; corrupt records are named, never silently skipped.
2. No source is assigned by matching title, folder name, last-used handle, or ID alone; same note IDs from different unscoped sources require an explicit conflict decision before any combined destination.
3. Before mutation, create and verify a restorable backup of original source files and browser records in an owner-approved distinct backup location/export; failure, denial, or insufficient space stops adoption without deleting originals.
4. A journal identifies source inventory, checksums, destination workspace, completed writes, and remaining work. Resuming verifies both sides, reports changed sources, and does not duplicate already committed items.
5. Every store, search, collection lookup, conversation, Ask request, and background result carries workspace identity and operation generation; tests demonstrate that identical note IDs cannot cross boundaries.
6. Existing browser-held data is never implicitly owned by whichever folder opens first. A retained browser-only workspace is explicitly labeled 'Browser-only workspace', isolated, and never a disconnected-folder fallback.
7. Opening or previewing writes no note bytes. Confirmed adoption preserves names, bodies, dates, unknown metadata, tags, ai-generated markers, authorship, exclusions, collection order, and conversation references or reports a blocking incompatibility.
8. Failed writes leave the destination marked incomplete, with inspectable remaining operations; retry checks recorded revisions. Original data is not deleted on success, failure, cancellation, or quota exhaustion.
9. Permission denial, malformed manifests, unsupported schema versions, unavailable backup destinations, and unreadable files produce specific recovery actions; none initializes an apparently empty replacement archive.
10. Dirty edits and queued saves retain their originating workspace/document/revision; adoption or navigation cannot redirect a pending commit. Visible 'Unsaved changes', 'Saving…', 'Saved', and 'Save failed' reflect acknowledged outcomes.
11. Existing offline retrieval, collection numbering/stories, reading, and conversations work only against the adopted workspace; invalid references remain visible rather than being rebound to another source's matching ID.
12. A keyboard-only user can inspect sources, choose ownership, review conflicts, cancel, resume, and reach errors; initial focus and progress announcements do not obscure a failed save.

## Proposed technical seams

Extend NotesStore, BookStore, and ConversationStore around a workspace-scoped storage context, replacing implicit global ownership. Proposed .glassbox/workspace.json holds portable identity/schema; an operation journal records adoption state. Keep recent handles outside the portable manifest. A portable document registry maps stable IDs to relative paths without mandatory note frontmatter. Existing format and unknown records remain losslessly retained until a specific later migration.

## Validation and success

Use synthetic overlapping IDs, browser-only drafts, interrupted writes, corrupt JSON, provenance exclusions, collection stories, and denied permissions. Proposed release gate: every source item is accounted for as adopted, deferred, or blocked; restoration from the verified backup reproduces source payloads. Validate this future gate when implemented, not as a claim about today's app. Record browser backup limitations explicitly.

## Delivery boundary

Deliver safe single-workspace ownership and existing-feature isolation, not the switcher. [Notes Step 2: Open, manage, and switch between independent glassboxes](notes-02-switch-independent-workspaces.md) depends on this boundary; [Notes Step 4: Make ordinary Markdown the single document model](notes-04-open-ordinary-markdown.md) can proceed independently afterward. AI-lane consumers receive workspace/document/revision and preserved eligibility metadata; no embeddings or consent changes are required.

---

Next: [Notes and writing milestone 02 — Switch independent workspaces](notes-02-switch-independent-workspaces.md) · [All milestones](README.md#notes-and-writing)
