# [Notes · Crawl 02/10] Open, manage, and switch between independent glassboxes

**Notes and writing lane · Crawl · Milestone 02 of 10 · Proposed**

Prerequisites: [Notes Step 1](notes-01-adopt-the-existing-archive.md)

![Synthetic workspace picker distinguishes same-name folders by location. An unsaved draft blocks switching to Reading room until a save or scoped recovery copy succeeds; Ask still belongs to Field notebook.](images/notes-02.png)

*Static UI proposal, synthetic content. Proposed workspace switch. Save and switch, keep a confirmed browser draft and switch, or cancel. The original workspace remains active while the decision is unresolved.*

## Roadmap position

Proposed, Crawl, Notes step 2 of 10. Requires [Notes Step 1: Establish the workspace boundary and adopt the existing archive safely](notes-01-adopt-the-existing-archive.md). Read next [Notes Step 3: Give each glassbox its own name and identity](notes-03-name-each-workspace.md); Markdown work in [Notes Step 4: Make ordinary Markdown the single document model](notes-04-open-ordinary-markdown.md) does not require the identity editor. Switching is an operation boundary, not just changing a sidebar label.

## Goal

Let a person move deliberately between independent folder workspaces without misplaced writes, concealed permission failures, or mixed results.

## User stories and synthetic example

As a writer with personal and research notebooks, I want to open either folder without joining their contents. As a returning user, I want reconnect instructions when my browser loses access. Synthetic example: 'Field notebook' and 'Reading room' each contain document ID 17; an Ask request and a delayed save begin in the first before the second is opened.

## Value proposition and investment case

Multiple folders supply the requested organizational freedom without inventing account or sync infrastructure. Permission and async-race design is the investment, because a visually plausible switcher can hide cross-workspace leakage. Explicit reconnect and copy handling cost a few interactions but prevent false assurances about folder identity.

## Scope

Include opening granted folders, creating workspace metadata in an explicitly selected destination, recent locations, reconnect, removal from recents, read-only states, dirty-switch decisions, and duplicate identity handling. No automatic filesystem discovery, background access to ungranted folders, cross-workspace query, content moves, or synchronization.

## Content and interaction contract

The masthead opens 'Workspaces'. Actions: 'Open folder', 'Create workspace', 'Reconnect folder', and 'Forget location'. Explain 'Forgetting removes this location from this browser. Files are not deleted.' Creating in a nonempty directory offers 'Review existing folder' instead of treating its files as a blank archive. Dirty navigation offers 'Save and switch', 'Keep draft and switch', and 'Cancel'; the draft action is available only after scoped recovery persistence succeeds. A failed draft save leaves the editor open. Permission loss says 'Folder access is unavailable. Reconnect to continue.' Never say changes are safely saved merely because a picker closed.

## Acceptance criteria

1. Opening a granted directory loads only its workspace's notes, collections, search state, conversations, and Ask; switching clears the previous visible corpus before loading the next, with an announced loading state.
2. Opening the exact same directory, verified through available directory-handle identity rather than its name, reuses its registry entry; two folders with equal names remain distinct entries with disambiguating location hints.
3. A known workspace UUID at a different directory requires 'Relocate this workspace' or 'Open as independent copy'. Relocation requires confirmation, preserves the UUID, and retires the prior location; an independent copy receives a new workspace UUID with internal document relationships preserved.
4. Identity collision never auto-merges folders. If handle identity or prior locations cannot be verified, explain the uncertainty and require a decision; a fresh browser cannot promise to detect every historical copy.
5. Save-and-switch waits for the captured originating store's successful commit. Failure keeps the first workspace active; any late completion cannot write through a newly selected store or relabel itself as belonging to the second.
6. Keep-draft-and-switch records workspace ID, document ID, base revision, and buffer in isolated recovery storage before switching; quota failure blocks that action. Reopening offers 'Restore draft' and identifies its workspace and base revision.
7. Cancellation, repeated rapid selections, and stale loads leave the last confirmed workspace selected; result handlers reject obsolete request/generation IDs. A late Ask result remains only in its originating conversation, if that operation was authorized to persist.
8. Revoked or absent permissions show reconnect/read-only status and preserve buffers; no notes, collections, conversations, or queued writes fall back to global browser keys.
9. Read-only folders permit available reading/search but disable mutations with an explanation. Missing or removed folders remain unavailable, not empty; failure to enumerate is distinguished from a successfully read empty directory.
10. Forgetting a location removes local handles/recents only after warning about any local recovery drafts. It does not erase portable configuration, source files, other workspaces, or backups; drafts can be retained or explicitly discarded separately.
11. Unsupported folder APIs show a capability explanation and an explicitly separate browser-only workspace if supported; there is no claim of native-folder persistence or guaranteed background permission retention.
12. The picker supports tab, arrow navigation where a menu pattern is used, Enter, Escape, visible focus, and focus return to the masthead. Workspace/status announcements identify the destination without reading private document bodies.

## Proposed technical seams

Evolve useStorageBackend/handleStore into a local workspace registry plus scoped session lifecycle. Treat portable workspace UUID, local directory locator/handle, display name, and transient operation generation as different fields. Pin writes to immutable scope objects; cancel or quarantine obsolete reads. Registry updates for relocation/copy must be recoverable and must not edit source Markdown. A copied workspace's portable collections and conversations remain local to the new workspace identity.

## Validation and success

Exercise delayed saves and Ask responses, denied reconnection, deleted folders, two same-name directories, copied UUIDs, restored drafts, and rapid A→B→A selection. Proposed gate: no fixture displays or commits one workspace's payload as another's, including conversation history and collection numbering. Include a capability-limited browser and a fresh registry, documenting identity-detection limits rather than fabricating filesystem certainty.

## Delivery boundary

Deliver honest independent-folder management. [Notes Step 3: Give each glassbox its own name and identity](notes-03-name-each-workspace.md) supplies configurable masthead names; before then use stored legacy identity or a clear folder-derived fallback. [Notes Step 5: Create a dependable Markdown editing experience](notes-05-write-in-one-editor.md) and [Notes Step 8: Coexist safely with external edits, renames, and assets](notes-08-handle-external-changes.md) deepen editing/recovery without postponing minimum save safety. Existing and future AI adapters consume the same captured workspace scope, never a global current-folder variable.

---

Previous: [Notes and writing milestone 01 — Adopt the existing archive](notes-01-adopt-the-existing-archive.md) · Next: [Notes and writing milestone 03 — Name each workspace](notes-03-name-each-workspace.md) · [All milestones](README.md#notes-and-writing)
