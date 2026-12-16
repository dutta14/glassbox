# [Notes · Run 09/10] Refine focused reading and sustained writing

**Notes and writing lane · Run · Milestone 09 of 10 · Proposed**

Prerequisites: [Notes Step 2](notes-02-switch-independent-workspaces.md), [Notes Step 5](notes-05-write-in-one-editor.md), [Notes Step 6](notes-06-use-verse-as-a-tag.md), [Notes Step 7](notes-07-find-and-open-documents.md)

![Synthetic focused Markdown writing keeps workspace, document, outline, exit, and Save failed visible. Folder access is unavailable, no browser draft is confirmed, and reconnect and copy actions remain reachable.](images/notes-09.png)

*Static UI proposal, synthetic content. Proposed focus view with a save failure. Hide peripheral panes while keeping unsaved-writing risk and recovery actions visible.*

## Roadmap position

Proposed, Run, Notes step 9 of 10. Requires [Notes Step 2: Open, manage, and switch between independent glassboxes](notes-02-switch-independent-workspaces.md), [Notes Step 5: Create a dependable Markdown editing experience](notes-05-write-in-one-editor.md), [Notes Step 6: Make verse a presentation annotation, not a file type](notes-06-use-verse-as-a-tag.md), and [Notes Step 7: Navigate documents without depending on the blog feed](notes-07-find-and-open-documents.md). Read next [Notes Step 10: Prove workspace portability, recovery, and scale](notes-10-verify-portability-and-recovery.md). External-coexistence refinement in [Notes Step 8: Coexist safely with external edits, renames, and assets](notes-08-handle-external-changes.md) is a separate prerequisite of the final proof, not of focus mode.

## Goal

Make long reading and writing sessions quieter and easier to resume without concealing workspace identity, save risks, or exits.

## User stories and synthetic example

As a writer, I want to hide peripheral panes while keeping my document and save state visible. As a reader, I want to return near where I stopped without sharing that private position with another notebook. Synthetic example: a writer moves between a long essay and a verse notebook, using quick open and focus mode; an external conflict arrives while the rail and Ask pane are hidden.

## Value proposition and investment case

Once source, navigation, and metadata are dependable, reducing interface noise can improve the experience without adding another authoring system. The investment hypothesis is easier resumption and fewer accidental context changes; validate through tasks rather than fabricated productivity metrics. Keep focus modest: hiding risk to achieve visual purity is an unacceptable tradeoff.

## Scope

Include reversible focus mode, per-workspace/document view restoration, keyboard document switching, long-document outline/navigation, responsive reading measure, verse treatment, and performance evaluation. No new Markdown dialect, authoring AI, full-screen permission dependency, forced zen interface, custom theme builder, or opaque automatic reorganization.

## Content and interaction contract

Use 'Focus view' and 'Exit focus view'. A slim persistent bar shows workspace name, document identity, current mode, and save status. Hiding Ask never cancels or transfers its ownership; conversation results stay in their originating workspace. 'Document outline' lists actual supported headings and explains 'No headings in this document' when empty. 'Return to your place' is an optional resume action if content changed substantially. A locally restored draft is labeled as a draft, not silently shown as committed source. Provide visible controls for every keyboard shortcut.

## Acceptance criteria

1. Entering focus hides secondary rail/panes without changing Markdown, collection membership, filters, or workspace scope. Exiting restores the prior layout rather than a hard-coded default.
2. Workspace identity, save/dirty/error state, and an operable exit remain visible in reading, writing, preview, and verse. Focus cannot hide a permission loss, unresolved conflict, or pending unsaved-switch decision.
3. Escape exits focus when no higher-priority editor completion/menu/dialog owns the key; closing such a control takes priority. Focus returns to the initiating control or editor selection without losing text.
4. Quick open and previous/next document navigation remain workspace-local and follow the existing save/draft/cancel rule. Moving through search results does not silently switch to collection order or another workspace.
5. Read/write mode, cursor/selection, scroll anchor, outline state, and focus preference are saved locally under workspace/document identity. They are private convenience state, not required portable folder metadata.
6. Restoration validates document existence and revision. If content changed, use a best-effort surviving heading/anchor or offer 'Return to your place'; never claim exact cursor fidelity or jump to another same-ID document.
7. A supported-heading outline works for long Markdown, ignores fenced heading-like text, indicates the active region without trapping focus, and provides an empty state for documents without headings.
8. Standard reading uses the existing typographic character with a proposed 45–75-character measure where practical; verse preserves deliberate breaks. Narrow layouts may wrap visually but never rewrite stored lines or force horizontal page scrolling for ordinary prose.
9. Keyboard users can move among editor, outline, workspace control, mode controls, and exit. Focus indicators, reduced-motion preferences, and screen-reader landmarks remain intact in both themes and at increased zoom.
10. Restoring a workspace never reopens another workspace's Ask context, document position, query, or draft. If a conversation completes while hidden, only its own scoped state updates; an unobtrusive indication cannot steal editor focus.
11. Long-document editing and outline updates do not reset undo, cursor, or dirty status. Proposed target: no perceptible input blocking above 100 ms in scripted typing on a declared 100,000-character fixture and reference device; actual measurements and exceptions must be reported.
12. Save failure or conflict enters an announced persistent state with a reachable recovery action while retaining focus-mode text. Recovery dialogs are usable without first exiting focus; closing a dialog does not dismiss the underlying unresolved error.

## Proposed technical seams

Compose focus as a layout state over the one editor/reader, not a second mounted editor with a separate buffer. Use revision-aware text anchors and workspace/document-keyed private view state. Derive outlines from the same supported Markdown parser rather than another regex grammar. Keep preference persistence separate from acknowledged source commits. Avoid rendering optimizations that remove accessible reading content or make browser find unusable without a documented alternative.

## Validation and success

Use synthetic long prose, heading-free notes, nested headings, long verse lines, missing resume targets, async Ask completion, permission loss, and conflicts while focused. Verify keyboard-only entry/exit, zoom, reduced motion, narrow viewport, and both themes. Proposed success gate: users can enter focus, switch documents safely, recover an error, and return to their prior layout without any lost buffer or mixed workspace state. Performance targets are proposed budgets, not observed results.

## Delivery boundary

Deliver sustained-session refinements after baseline accessibility and safety already exist. [Notes Step 10: Prove workspace portability, recovery, and scale](notes-10-verify-portability-and-recovery.md) validates private versus portable state and representative scale. The AI lane may remain accessible but gains no new generation, retrieval scope, or background consent from focus mode; this milestone remains about reading and writing.

---

Previous: [Notes and writing milestone 08 — Handle external changes](notes-08-handle-external-changes.md) · Next: [Notes and writing milestone 10 — Verify portability and recovery](notes-10-verify-portability-and-recovery.md) · [All milestones](README.md#notes-and-writing)
