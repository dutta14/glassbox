# [Notes · Run 08/10] Coexist safely with external edits, renames, and assets

**Notes and writing lane · Run · Milestone 08 of 10 · Proposed**

Prerequisites: [Notes Step 2](notes-02-switch-independent-workspaces.md), [Notes Step 4](notes-04-open-ordinary-markdown.md), [Notes Step 5](notes-05-write-in-one-editor.md)

![Synthetic external-change review compares an unsaved draft with a named disk revision, blocks overwrite, and offers a new recovery file, reload, or continued review. An outside-root asset path is blocked.](images/notes-08.png)

*Static UI proposal, synthetic content. Proposed conflict review. Choose what to keep without silent overwrite; creating a recovery file and discarding a draft remain explicit decisions.*

## Roadmap position

Proposed, Run, Notes step 8 of 10. Requires [Notes Step 2: Open, manage, and switch between independent glassboxes](notes-02-switch-independent-workspaces.md), [Notes Step 4: Make ordinary Markdown the single document model](notes-04-open-ordinary-markdown.md), and [Notes Step 5: Create a dependable Markdown editing experience](notes-05-write-in-one-editor.md). Read next [Notes Step 9: Refine focused reading and sustained writing](notes-09-focus-and-resume.md); its prerequisites are different. This extends earlier sanitization and precommit conflict checks; it is not permission to defer them.

## Goal

Let ordinary local files coexist with other editors and nearby assets without silent overwrites, escaped-root access, or surprising network activity.

## User stories and synthetic example

As a writer using a desktop editor, I want Glassbox to notice external changes without destroying an open draft. As a reader, I want an image beside a note to work safely. Synthetic example: another editor renames walks.md and changes its ending while Glassbox has dirty edits; the file also references assets/map.png and a remote tracking image.

## Value proposition and investment case

Markdown interoperability is incomplete if another tool's edits become data loss. Invest in revision comparison, explicit conflict recovery, and constrained asset resolution rather than filesystem-watch promises the browser cannot keep. The tradeoff is occasional manual rescan/review and conservative rename matching. This is local coexistence, never synchronization or concurrent collaboration.

## Scope

Include rescan triggers, clean/dirty external-change handling, explicit file rename, bounded relative assets, broken links, remote-content disclosure, and recoverable conflict copies. No background folder access guarantee, general merge engine, cloud conflict service, arbitrary embeds, automatic cross-workspace moves, or complete backlink rewriting.

## Content and interaction contract

Offer 'Check for external changes'. On a clean changed file: 'File changed outside Glassbox' with 'Reload file'. On a dirty conflict: 'Your draft and this file both changed' with 'Review versions', 'Save draft as a new file', and 'Reload external version'. Reload warns if it would discard the draft and first offers verified recovery. A rename dialog says 'Rename file', identifies the workspace-relative path, and explains that display title may stay unchanged. Remote images show 'Remote image blocked' and 'Load this image once', with host and 'Loading contacts this server and may reveal your IP address.' No global blanket permission is implied.

## Acceptance criteria

1. Rescan on explicit request, return to a visible tab where supported, and immediately before save compares available revisions/hashes. The UI discloses detection may be delayed and cannot promise a continuous native watcher.
2. Clean external changes offer or apply an announced reload according to a documented preference, retaining meaningful location. Dirty buffers never silently reload or overwrite the external version.
3. Conflict review identifies base, current disk version, and local draft with timestamps where known. Saving a recovery copy uses a new collision-safe filename and records its origin without replacing the external source.
4. 'Reload external version' cannot discard the only recoverable draft without explicit confirmation; backup/draft persistence failures keep the conflict open. Permission loss during review preserves both available payloads.
5. Immediately before a commit, recheck the revision; if changed again, return to conflict rather than apply a stale decision. Disclose the remaining check/write race because browser APIs do not guarantee universal atomic compare-and-swap.
6. Explicit rename preserves portable document ID and collection/conversation references. Filename collisions or invalid paths block; partial rename failures report actual old/new file presence and recovery options rather than claiming an atomic move.
7. External renames reconnect identity only with unambiguous supported evidence, such as a persistent source ID or uniquely verified content match. Ambiguous candidates stay unresolved; names, equal titles, or weak fingerprints never auto-merge documents.
8. Before renaming, show known workspace-local inbound links and offer a bounded explicit update plan or 'Rename without updating links'. Failed link updates are listed, recoverable, and never silently reported as complete; arbitrary Markdown syntaxes are not promised rewrite support.
9. Local assets resolve against the document's path inside the granted root. Deny traversal, encoded traversal, absolute paths, unsafe schemes, and detected symlink escapes; only explicitly permitted image formats render, with SVG active content excluded or safely sanitized.
10. No remote image, font, embed, preview unfurl, or CSS resource loads silently from document content. Explicit one-image consent is scoped to the current session/document and host; unsupported remote content remains a link or inert placeholder.
11. Sanitized rendering applies equally to preview, reading, verse, conflict excerpts, and assets. Opening an external HTTP(S) link is explicit and discloses leaving the workspace; new contexts use isolation protections.
12. Conflict, rename, and asset controls support keyboard, visible focus, named versions, and announced errors. Broken/missing assets have useful labels without hiding surrounding text or blocking safe document editing.

## Proposed technical seams

Extend revision-aware stores with external inventory snapshots and an asset resolver rooted in the active directory capability. Separate path identity from document identity and use the portable registry for confirmed moves. Maintain a conflict object containing captured workspace, document, base/current/draft revisions, and permitted resolution actions. Link rewriting is a previewed multi-file operation with recoverable progress, not an all-or-nothing transaction promise.

## Validation and success

Use synthetic simultaneous edits, repeated conflicts, deletion/recreation, ambiguous renames, denied writes, broken relative links, encoded traversal, hostile SVG/HTML, and tracking images. Proposed gate: no dirty fixture is lost without explicit informed discard, and blocked remote resources produce no network request. Include an intentionally interrupted rename to prove accurate recovery reporting, not crash-atomicity.

## Delivery boundary

Deliver local external-tool coexistence and explicit resource access. Earlier milestones already protect minimum edits; this provides deeper review. The AI lane must invalidate changed/deleted revisions and preserve citation identity after confirmed renames, but receives no authorization to fetch remote assets or read outside the workspace.

---

Previous: [Notes and writing milestone 07 — Find and open documents](notes-07-find-and-open-documents.md) · Next: [Notes and writing milestone 09 — Focus and resume](notes-09-focus-and-resume.md) · [All milestones](README.md#notes-and-writing)
