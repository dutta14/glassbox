# Editor and linking lane: shared contract (architect output)

Third swimlane for the Glassbox roadmap. Lane key `editor`, display name "Editor and linking". Ten milestones. All PROPOSED, none implemented.

## Bar (decided by Anindya)

"Obsidian-grade for writing and linking": Live Preview, wikilinks, backlinks, outline, command palette/keyboard, templates and daily notes. EXPLICITLY OUT: plugin/extension API, sync, mobile apps, graph view, canvas, transclusion/embeds of note content, block references, publishing. Glassbox stays Chrome/Edge only (File System Access API) per specs/storage-architecture.md. The differentiator vs Obsidian is unchanged: write here, then ask your archive and see why it answered (AI lane). No AI behavior changes in this lane.

## Current codebase facts (read-only grounding; do not contradict)

- React 19 + TypeScript + Vite. Editor today is a plain `<textarea>` in src/components/NoteEditor.tsx (547 lines) with a CSS drop cap trick, no editor library.
- Notes are one Markdown file each with YAML frontmatter in a user-chosen folder (File System Access API). Plain files, Obsidian-compatible. src/storage/markdown.ts parses them. Search is TF-IDF in src/engine/tfidf.ts, src/utils/searchNotes.ts.
- Tests: Vitest + Testing Library, Playwright e2e, Storybook a11y. Existing test culture is strict.

## Existing 20 milestones this lane builds on (do not duplicate or contradict)

- Notes 04 (notes-04-open-ordinary-markdown.md): single Markdown document model; title precedence frontmatter title > first H1 > filename stem > "Untitled document"; loss-aware source envelope; no-op round trips preserve bytes; portable IDs in workspace registry.
- Notes 05 (notes-05-write-in-one-editor.md): dependable source-first editor; save lifecycle (Unsaved changes / Saving… / Saved / Draft kept in this browser / Save failed), conflict detection, scoped draft recovery, Read/Write/Preview, "no full rich-text parity" (that parity is what THIS lane's Live Preview adds on top). The editor lane must keep every Notes 05 save/draft/conflict guarantee.
- Notes 06: verse is a reserved tag, not a file type. Notes 07: Documents/Reading/Collections views and workspace-local quick open ('Open document', 'Search this workspace'); the editor lane's command palette EXTENDS quick open and must not build a second switcher. Notes 08: external edits, renames, assets; link rewriting on rename uses its confirmation flow. Notes 02: independent workspaces ("glassboxes"); everything is workspace-scoped, never cross-workspace.
- AI 01-10: retrieval consumes COMMITTED revisions only, never unsaved buffers. Editor lane never changes retrieval eligibility, provenance, ai-generated or exclusion annotations.

## Terms (use exactly)

- "workspace" = a chosen folder (called a glassbox in UI). "document" = one .md file. "buffer" = the unsaved in-editor text. "committed revision" = what is on disk.
- "derived index" = rebuildable data computed from sources (headings, links, tags, aliases, mentions). Stored in browser storage (IndexedDB) keyed by workspace id + source revision, NOT in the user's folder by default. Deleting it loses nothing; it must be fully rebuildable and never required to read or save a note. Source Markdown remains the only authority.
- "wikilink" = `[[target]]`, `[[target|alias]]`, `[[target#Heading]]`. Standard Markdown links `[text](relative/path.md)` and `[text](relative/path.md#heading)` resolve in the same index and are first-class. No block refs (`#^id`), no `![[embed]]`.
- Link target resolution order: exact relative path (when target contains `/`), then filename stem (case-insensitive), then document title, then frontmatter `aliases`. Ambiguity is never silently resolved: the link shows 'Multiple matches' and the picker lists them with relative paths. Autocomplete writes the shortest unambiguous form. Unresolved link renders as 'Unresolved link' with action 'Create document' (never auto-creates on typing; creating on follow is explicit).
- Link style setting: 'Wikilinks' (default) or 'Markdown links'; applies only to newly inserted links; existing links are never rewritten by the setting.

## Proposed performance budgets (Editor 01 owns and validates them; other specs cite them by number)

Reference machine: 2020-class laptop, 8 GB RAM, current stable Chrome. Corpus: synthetic 5,000 notes, mean 1,200 words, plus one 20,000-word document, plus a 500-link hub note.

- P1 keystroke-to-paint p95 <= 50 ms, p99 <= 100 ms in the 20,000-word document (any editing mode).
- P2 open a 5,000-word note p95 <= 300 ms from selection to editable.
- P3 workspace with 5,000 notes: Documents list usable <= 3 s; derived index complete in background <= 15 s with visible progress, without blocking typing (P1 still holds while indexing).
- P4 incremental reindex after saving one note <= 200 ms.
- P5 command palette / quick switcher keystroke-to-results p95 <= 100 ms over 5,000 notes.
- P6 backlinks panel for a note with 200 backlinks renders <= 150 ms after index ready.
- P7 editor chunk (lazy-loaded) <= 300 KB gzip; initial route unchanged.
  Budgets are proposals; Editor 01 may revise with measured evidence but must keep them numeric and CI-checkable.

## Accessibility and input bar (applies to every milestone)

WCAG 2.1 AA, keyboard-only operable, visible focus, screen-reader names and live-region announcements for save state and link counts, IME composition never hijacked (Japanese, Chinese, Korean at minimum), prefers-reduced-motion respected, works in light and dark themes and at 320 px width, undo/redo coherent across mode switches.

## Milestones (fixed file names and titles)

Phase Crawl 01-03, Walk 04-07, Run 08-10. Files live flat in specs/roadmap/.

| #   | File                                       | Title                                           | Prerequisites                                     |
| --- | ------------------------------------------ | ----------------------------------------------- | ------------------------------------------------- |
| 01  | editor-01-quality-bar-and-benchmarks.md    | Set a measurable writing-quality bar            | none (measures the current textarea baseline)     |
| 02  | editor-02-editor-engine-foundation.md      | Move the editor onto a production engine        | Editor 01, Notes 05                               |
| 03  | editor-03-derived-document-index.md        | Build a rebuildable index of links and headings | Editor 01, Notes 04, Notes 02                     |
| 04  | editor-04-wikilinks.md                     | Link notes with wikilinks                       | Editor 02, Editor 03                              |
| 05  | editor-05-backlinks-and-mentions.md        | See backlinks and unlinked mentions             | Editor 03, Editor 04                              |
| 06  | editor-06-live-preview.md                  | Write in Live Preview                           | Editor 02 (Editor 04 optional for link rendering) |
| 07  | editor-07-outline-and-headings.md          | Navigate by outline and headings                | Editor 02, Editor 03                              |
| 08  | editor-08-command-palette-and-shortcuts.md | Drive writing from the keyboard                 | Editor 02, Notes 07                               |
| 09  | editor-09-templates-and-daily-notes.md     | Start from templates and daily notes            | Editor 02, Notes 05                               |
| 10  | editor-10-writing-quality-gate.md          | Certify writing quality at scale                | Editor 01-09                                      |

Milestone summaries:
01 Benchmark harness, synthetic corpus generator, numeric budgets P1-P7, IME/a11y test matrix, CI perf check; baseline numbers for the current textarea. Defines the words 'Obsidian-grade for writing' as a checklist, not a slogan.
02 Replace textarea with a production editor engine behind an ADR (candidates: CodeMirror 6, ProseMirror, keep textarea) chosen by measured P1/P2/P7, IME and a11y results. Zero change to Notes 05 save/draft/conflict semantics; same source bytes in and out. Includes selection/undo/clipboard fidelity, find-in-document, large-document handling.
03 Derived index of headings, links (wiki and standard), tags, aliases per document; incremental updates on commit; rebuild-from-scratch; resilience to corrupt/stale index; progress UI; storage quota behavior; workspace scoped. Foundation for 04, 05, 07, 08.
04 Wikilink syntax, autocomplete (trigger `[[`), heading targets, aliases, resolution order, ambiguity, unresolved links, create-on-follow, link style setting, rename-safety hook into Notes 08 confirmation flow, keyboard/click/Ctrl-click behavior, preview and Read rendering.
05 Backlinks panel (linked references with context snippet and open/jump), unlinked mentions with 'Link it' action, counts, ordering, sidebar vs bottom placement responsive, empty/loading states, performance P6, never leaks across workspaces.
06 Live Preview: render baseline syntax as you type (headings, emphasis, strong, strikethrough, inline code, fenced code with syntax-neutral styling, blockquote, lists, task checkboxes toggled in place, links, wikilinks, tables, horizontal rule, images only when allowed by Notes 04 remote-image rule), reveal raw source on the line/token under the cursor, one-key toggle Source/Live/Read, source bytes unchanged, undo coherent, IME safe, reduced-motion, P1.
07 Outline panel from headings, jump, fold/unfold sections, heading links via `[[note#Heading]]`, keep-in-sync while typing, current-section highlight, keyboard operation, long-document performance.
08 Command palette (extends Notes 07 quick open, not a second switcher): all editor commands, fuzzy search, recent, shortcut display, user-remappable shortcuts with conflict detection, browser-reserved shortcut handling, no vim mode (explicit non-goal), P5.
09 Templates (folder of plain Markdown templates, a minimal fixed variable set: {{title}}, {{date}}, {{time}}, no scripting), 'New from template', daily note (one per local date, path/format settings, create-or-open, timezone/midnight rules), safe on name collision, never overwrites.
10 Release gate: re-run Editor 01 matrix against the full feature set at 5,000 notes; accessibility audit; IME matrix; Chrome/Edge verification; regression of every Notes 05 guarantee; defect-severity exit criteria; what 'Obsidian-grade for writing' claims may be made publicly and which may not (honest-claims rule).

## Spec format (mirror existing specs exactly)

H1: `# [Editor · Crawl 01/10] <Title>` (use Crawl, Walk or Run; two-digit NN/10; literal square brackets; middle dot).
Then a bold line: `**Editor and linking lane · Crawl · Milestone 01 of 10 · Proposed**`
Then `Prerequisites: [Editor Step 1](editor-01-...md), [Notes Step 5](notes-05-write-in-one-editor.md)` (link text pattern: `Editor Step N` / `Notes Step N` / `AI Step N`; relative `.md` links).
Sections in order: `## Roadmap position`, `## Goal`, `## User stories and synthetic example`, `## Value proposition and investment case`, `## Scope`, `## Content and interaction contract`, `## Acceptance criteria` (numbered list, 10-14 items, each specific and testable, cite budgets P1-P7 by number where relevant, include a11y/IME/keyboard/dark-theme/320px criteria and failure/empty states), `## Proposed technical seams`, `## Validation and success`, `## Delivery boundary`. No images (no mockups yet). Use exact UI strings in single quotes as the existing specs do. Paragraph style: dense prose paragraphs, no bullet lists except acceptance criteria. Every spec states what is NOT included and which other milestone owns it.
Footer: a line `---` then `Previous: [Editor and linking milestone NN — Title](editor-NN-slug.md) · Next: [Editor and linking milestone NN — Title](editor-NN-slug.md) · [All milestones](README.md#editor-and-linking)` (omit Previous for 01, omit Next for 10). Use an em dash in the footer link text as above.
Length target: 900-1400 words each. Plain, precise, honest. No marketing language. No claims anything exists.
