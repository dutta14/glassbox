# [Notes · Walk 04/10] Make ordinary Markdown the single document model

**Notes and writing lane · Walk · Milestone 04 of 10 · Proposed**

Prerequisites: [Notes Step 1](notes-01-adopt-the-existing-archive.md)

![Synthetic reading proposal opens walks/footbridge.md without frontmatter, derives its display title from the first H1, and blocks a remote image pending one-image consent with host and IP disclosure.](images/notes-04.png)

*Static UI proposal, synthetic content. Proposed ordinary-Markdown reading. Opening leaves source unchanged; remote image loading requires an explicit choice.*

## Roadmap position

Proposed, Walk, Notes step 4 of 10. Requires [Notes Step 1: Establish the workspace boundary and adopt the existing archive safely](notes-01-adopt-the-existing-archive.md) only. Read next [Notes Step 5: Create a dependable Markdown editing experience](notes-05-write-in-one-editor.md). Ordinary-file support can be developed before workspace naming; navigation order is not a dependency graph.

## Goal

Read ordinary Markdown as real documents without requiring Glassbox frontmatter or modifying source simply by opening it.

## User stories and synthetic example

As a writer using other editors, I want my existing .md files to open unchanged. As a reader, I want a useful title even if a file has no metadata. Synthetic example: drafts/river.md begins with a UTF-8 BOM, uses CRLF, has an H1 and a custom YAML mapping; a second file contains only a paragraph. Both should be readable without conversion.

## Value proposition and investment case

Markdown portability reduces lock-in and removes the false prose-versus-verse file split. The investment is a loss-aware source/document boundary, not a new serializer that rewrites everything. Unsupported syntax must remain inspectable rather than being quietly discarded. This enables the editor, annotations, and external-tool compatibility without making them prerequisites.

## Scope

Include UTF-8 .md files with case-insensitive extension, optional initial BOM and YAML frontmatter, stable sidecar identity, title resolution, safe rendering, source diagnostics, and legacy compatibility. Supported reading baseline: CommonMark plus GFM tables, task lists, strikethrough, and autolinks. Task checkboxes are read-only in rendered mode. No arbitrary plugins, MDX, executable HTML, automatic diagram/math engines, .markdown extension promise, or automatic charset conversion.

## Content and interaction contract

Resolve display title from a nonblank string frontmatter title, then the first top-level H1 outside code, then filename stem, then 'Untitled document'. Flatten supported inline markup for the title; never insert it into the body or repeat a generated heading. Keep filename available as secondary identity. Unsupported frontmatter says 'Metadata could not be read. Source was kept unchanged.' Invalid encoding says 'This file is not supported UTF-8 Markdown' with file/location details; no replacement-character save is offered. Links and images respect workspace roots immediately, before richer asset handling in [Notes Step 8: Coexist safely with external edits, renames, and assets](notes-08-handle-external-changes.md).

## Acceptance criteria

1. A normal UTF-8 Markdown file with no frontmatter opens, participates in the current workspace, and survives open/close without any source-byte change; discovery may update only explicitly permitted derived/sidecar state.
2. BOM, CRLF/LF, trailing newline presence, blank lines, unknown YAML fields, dates, comments, and original filename are preserved on no-op round trips; merely viewing never serializes a note.
3. The declared title precedence is deterministic for empty/null/nonstring title values, multiple H1s, fenced heading-like text, and missing headings. Editing an H1 never implicitly renames the file or adds title metadata.
4. Portable document IDs live in the workspace document registry when absent from source. Existing IDs are preserved; duplicate IDs within a workspace are flagged for explicit resolution, not used to merge files. Equal IDs across workspaces remain valid.
5. CommonMark and the declared GFM subset render consistently; unsupported constructs remain literal or show a limitation without executing code or deleting the underlying text.
6. Malformed or ambiguous YAML, including duplicate keys and unsupported complex tags, remains visible in source with diagnostics. The body remains readable where safely identifiable; metadata mutation is disabled until ambiguity is explicitly resolved.
7. Existing Glassbox JSON-encoded title/tags and format metadata remain readable. Legacy format:verse retains line-preserving presentation until [Notes Step 6: Make verse a presentation annotation, not a file type](notes-06-use-verse-as-a-tag.md) explicitly establishes annotation precedence; removing a type picker cannot flatten poems.
8. Rendered HTML is sanitized with no executable scripts, event handlers, unsafe protocols, or active embeds. Raw HTML is shown inert or reduced by an allowlist; it cannot bypass link/image access policy.
9. Relative links resolve only inside the granted workspace root; traversal, encoded traversal, absolute filesystem paths, symlink escapes where detectable, and unavailable targets never gain ungranted access. Remote images do not load automatically.
10. Frontmatter-only tags, ai-generated, authorship, exclusion flags, unknown metadata, and source dates survive import/read and become available to downstream consumers without interpreting workspace membership as owner authorship.
11. Unreadable/oversized files produce per-file diagnostics rather than an empty archive. Proposed initial parsing guardrail: 5 MiB per file; larger files remain untouched with 'File exceeds the current editor limit'. The guardrail is a future target, not a measured capability.
12. Source/reading navigation, file diagnostics, and title disclosure work by keyboard with visible focus and announcements. One failed document does not hide other successfully loaded documents or collection missing-member states.

## Proposed technical seams

Replace the mandatory-frontmatter assumptions in src/storage/markdown.ts with a loss-aware parsed envelope: original bytes/text, encoding/BOM, newline convention, frontmatter spans, parsed known fields, diagnostics, body, document ID, and revision. Separate original source from derived searchable text and sanitized rendering. Bound YAML parsing and disable object construction. Do not equate the app Note shape with a normalized on-disk serializer; existing format remains compatibility input, not a new file model.

## Validation and success

Use synthetic plain files, custom YAML/comments, mixed headings, CRLF/BOM, hostile links/HTML, invalid UTF-8, legacy JSON-style metadata, unknown provenance, and malformed mappings. Proposed gate: byte equality for all untouched supported files, stable IDs on reopen, correct title resolution, and no unauthorized render network requests. Document unsupported constructs rather than claiming universal Markdown compatibility.

## Delivery boundary

Deliver one interoperable document model, not the full editor. [Notes Step 5: Create a dependable Markdown editing experience](notes-05-write-in-one-editor.md) owns explicit source edits; [Notes Step 6: Make verse a presentation annotation, not a file type](notes-06-use-verse-as-a-tag.md) owns reserved annotation migration. AI adapters receive derived text with workspace/document/revision and preserved provenance, never sanitized presentation text as a replacement for canonical source.

---

Previous: [Notes and writing milestone 03 — Name each workspace](notes-03-name-each-workspace.md) · Next: [Notes and writing milestone 05 — Write in one editor](notes-05-write-in-one-editor.md) · [All milestones](README.md#notes-and-writing)
