# [Notes · Walk 05/10] Create a dependable Markdown editing experience

**Notes and writing lane · Walk · Milestone 05 of 10 · Proposed**

Prerequisites: [Notes Step 2](notes-02-switch-independent-workspaces.md), [Notes Step 4](notes-04-open-ordinary-markdown.md)

![Synthetic single Markdown editor shows source and an unsaved reading preview for Field notebook, drafts/map.md, with formatting, undo, redo, and a visible Save action.](images/notes-05.png)

*Static UI proposal, synthetic content. Proposed source-first editor. Source and preview show the same unsaved buffer; a preview is not a folder save.*

## Roadmap position

Proposed, Walk, Notes step 5 of 10. Requires [Notes Step 2: Open, manage, and switch between independent glassboxes](notes-02-switch-independent-workspaces.md) and [Notes Step 4: Make ordinary Markdown the single document model](notes-04-open-ordinary-markdown.md). Read next [Notes Step 6: Make verse a presentation annotation, not a file type](notes-06-use-verse-as-a-tag.md). Core keyboard use, dirty recovery, and save visibility are release requirements here, not polish deferred to Run.

## Goal

Provide one source-first editor that makes intentional writing changes dependable across every Markdown document.

## User stories and synthetic example

As a writer, I want one New document action and familiar Markdown tools. As a person interrupted mid-sentence, I want clear save state and a recoverable draft. Synthetic example: editing a CRLF note with custom frontmatter while the folder becomes read-only must preserve both the typed paragraph and the untouched metadata, without pretending a browser draft is a folder save.

## Value proposition and investment case

A single good editor replaces competing prose/verse paths and makes source portability tangible. Invest in the save lifecycle and source fidelity before elaborate formatting. Syntax-aware source plus sanitized preview is deliberately simpler and safer than lossy WYSIWYG conversion. The tradeoff is that users see Markdown syntax; clear controls and an excellent reading view mitigate that cost. This milestone is the foundation: Live Preview, wikilinks and the other writing features that approach a dedicated Markdown editor are proposed separately in the Editor and linking lane (Editor 06 Live Preview, Editor 02 editor engine) and must preserve every guarantee here.

## Scope

Include one New document action, source editor, Read/Write/Preview controls, syntax assistance for the declared baseline, formatting/undo, explicit file naming, scoped draft recovery, save errors, and conflict detection before commit. No authoring AI, collaboration, arbitrary extensions, full rich-text parity, or annotation migration. Existing verse documents use the same editor while compatibility reading remains intact.

## Content and interaction contract

'New document' opens an unsaved Markdown buffer; no prose/verse choice. First save suggests 'untitled.md' and asks for a filename and workspace-relative destination. Reject invalid path segments with an explanation; never overwrite on name collision. Heading changes update a derived display title only. Offer 'Rename file' separately, confirming affected links when that capability arrives in [Notes Step 8: Coexist safely with external edits, renames, and assets](notes-08-handle-external-changes.md). States: 'Unsaved changes', 'Saving…', 'Saved', 'Draft kept in this browser', and 'Save failed'. 'Saved' means a successful folder commit, not a timer firing. Save failure offers 'Try again', 'Copy Markdown', and available recovery/export actions.

## Acceptance criteria

1. All supported documents, including legacy poems, open the same editor and creation flow. No New prose/New verse actions or format-specific file types remain in that flow.
2. New documents remain clearly unsaved until filename/destination selection and successful commit. Collision handling offers a different name or cancel; the default never overwrites an existing file.
3. Ctrl/Cmd+S saves, Ctrl/Cmd+Z and redo preserve coherent edit history, and bold/italic/link/list/code actions change only the selected source span with sensible cursor placement. Shortcuts do not hijack input-method composition or browser accessibility commands.
4. Preview uses the safe declared renderer and never fetches blocked assets. Switching Read/Write/Preview preserves the current buffer, selection, and meaningful scroll context without committing unrelated changes.
5. Editing body text preserves untouched frontmatter bytes, comments, unknown fields, BOM, newline convention, dates, and metadata. No-op save writes nothing; a deliberate body edit does not normalize the entire document or update authored dates implicitly.
6. The save operation captures workspace, document, target path, base revision, and buffer revision. Later typing remains dirty if an older buffer revision commits; switching folders cannot redirect that commit.
7. A precommit external revision mismatch blocks overwrite and retains both versions with 'File changed outside Glassbox'. Minimum review/copy/reload choices ship now; richer conflict workflows in [Notes Step 8: Coexist safely with external edits, renames, and assets](notes-08-handle-external-changes.md) extend, not invent, this protection.
8. Permission denial, full disk, disconnected handles, invalid filenames, and partial write failures retain the buffer, show an actionable error, and avoid a false Saved state. Recovery may require reconnect or explicit export.
9. Draft persistence is workspace/document scoped and acknowledges quota failures. Restoring a draft compares its base revision with the current source, never silently replacing newer external content.
10. Navigating away with dirty edits offers save, safely persisted draft, or cancel. Browser tab-close warnings are best-effort only; the UI and documentation never guarantee unsaved-quit protection or crash-atomic filesystem writes.
11. Frontmatter-only tags, ai-generated, authorship, and exclusion annotations remain intact through text edits; body hashtag extraction cannot replace the stored tag set. Unsupported metadata can be preserved without being editable through controls.
12. Editor labels, toolbar names, focus indicators, tab order, save announcements, and recovery dialogs work with keyboard and screen readers. A visible escape/return control and workspace identity remain available at narrow widths and in both themes.

## Proposed technical seams

Build a single editor on the parsed source envelope from [Notes Step 4: Make ordinary Markdown the single document model](notes-04-open-ordinary-markdown.md), with revision-aware save and draft controllers scoped by the session from [Notes Step 2: Open, manage, and switch between independent glassboxes](notes-02-switch-independent-workspaces.md). Replace destructive useNotes tag re-extraction during this milestone, before annotation controls arrive. Keep text-edit transactions separate from metadata-edit transactions; if a metadata patch cannot be loss-aware, block that patch while allowing safe body edits. Preserve portable stable document IDs independently of filenames.

## Validation and success

Use synthetic notes with CRLF/BOM/YAML comments, poems, input-method composition, name collisions, delayed saves followed by typing, quota failure, and external mutations immediately before save. Proposed gate: every acknowledged save corresponds to the requested buffer and scope, and every failed/conflicted save leaves recoverable typed text. Validate formatting through visible resulting source and undo, not implementation-specific editor internals.

## Delivery boundary

Ship reliable source writing, not a claim of native-editor durability. Replacing the underlying editor engine and adding render-as-you-type belong to the Editor and linking lane (Editor 02 and Editor 06), which may not weaken the save, draft and conflict guarantees defined here. [Notes Step 6: Make verse a presentation annotation, not a file type](notes-06-use-verse-as-a-tag.md) adds metadata-backed verse controls and [Notes Step 8: Coexist safely with external edits, renames, and assets](notes-08-handle-external-changes.md) deepens external coexistence. The AI lane consumes committed revisions and declared draft scope only; previewing or typing does not silently authorize retrieval over unsaved buffers or generated author text.

---

Previous: [Notes and writing milestone 04 — Open ordinary Markdown](notes-04-open-ordinary-markdown.md) · Next: [Notes and writing milestone 06 — Use verse as a tag](notes-06-use-verse-as-a-tag.md) · [All milestones](README.md#notes-and-writing)
