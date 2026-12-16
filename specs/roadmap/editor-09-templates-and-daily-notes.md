# [Editor · Run 09/10] Start from templates and daily notes

**Editor and linking lane · Run · Milestone 09 of 10 · Proposed**

![Templates and daily notes settings with folder and format fields, a time-format error, today's path preview, a template picker with an unavailable entry, unrecognized-variable warning, template-to-note preview, and empty and frontmatter states.](images/editor-09.png)

*Static UI proposal, synthetic content. Check that format errors are explained in text and that nothing is written until the user confirms.*

Prerequisites: [Editor Step 2](editor-02-editor-engine-foundation.md), [Notes Step 5](notes-05-write-in-one-editor.md)

## Roadmap position

Proposed, Run, Editor step 9 of 10. Requires [Editor Step 2](editor-02-editor-engine-foundation.md) and [Notes Step 5](notes-05-write-in-one-editor.md). Read next [Editor Step 10](editor-10-writing-quality-gate.md). Nothing here is implemented; today 'New' creates a blank note with a prose or verse choice that Notes Step 5 removes.

## Goal

Let a writer start recurring documents from plain Markdown templates and open one note per local calendar day, without scripting and without ever overwriting an existing file.

## User stories and synthetic example

As a researcher, I want 'New from template' to give me a meeting-notes skeleton. As a journal writer, I want 'Open today's note' to create or open exactly one note for today. As an owner, I want templates kept out of my Documents list and command palette. Synthetic example: 'Templates/Daily.md' contains '# {{date}}' and 'Opened at {{time}}'. At 23:58 the writer opens today's note and keeps typing past midnight; running the command again creates a note for the new date while the first stays open and untouched.

## Value proposition and investment case

Recurring documents reduce to creating a file from a file, so repeated setup becomes one command. The investment is in the edges: dates, collisions, escaping. Three fixed variables cannot run code or read other notes; the tradeoff is less power, and scripting is a non-goal.

## Scope

In: a templates folder of ordinary Markdown files; the fixed variables {{title}}, {{date}}, {{time}}; format settings; 'New from template'; 'Open today's note'; daily folder and filename settings; collision, midnight, time zone, and DST rules; default editor-lane visibility of templates. Out: any other variable, conditionals, prompts, template-in-template, includes, weekly/monthly notes, 'yesterday'/'tomorrow' navigation, a calendar view, migrating old daily notes when settings change, template sharing, and any template editor beyond the normal editor.

## Content and interaction contract

Templates live in a workspace-relative folder, default 'Templates', set under 'Templates and daily notes'. Every '.md' file directly inside it is a template; nested folders are not scanned. An empty or missing folder shows 'No templates yet' with 'Open Templates folder' (created only on the owner's choice). 'New from template' lists templates by filename stem, then asks for an optional 'Title'. The result is an unsaved buffer; the first save follows [Notes Step 5](notes-05-write-in-one-editor.md): suggested filename from the title, otherwise 'untitled.md', explicit destination, never overwrite. A blank title substitutes 'Untitled document', matching [Notes Step 4](notes-04-open-ordinary-markdown.md).

Variables are exact, case-sensitive, and spaceless. {{title}} is the title entered (for a daily note, the filename stem). {{date}} and {{time}} use the instant of creation in the system's local zone, formatted by 'Date format' (default 'YYYY-MM-DD') and 'Time format' (default 'HH:mm', 24-hour). Allowed format tokens are YYYY, MM, DD, HH, and mm plus literal separators; other input is rejected with 'Use only YYYY, MM, DD, HH, mm and separators.' Substitution is a single pass, so a title of '{{date}}' stays literal. A backslash before the braces ('\{{title}}') writes '{{title}}'. Anything else shaped like a variable, such as '{{Title}}', '{{ title }}', '{{unknown}}', or an unclosed '{{title', is written as typed, and before creating the owner sees 'This template has 2 unrecognized variables. They will be written as typed.' with 'Create anyway' and 'Edit template'. Other template bytes, including frontmatter, newlines, and BOM, are copied verbatim.

Daily notes use 'Daily folder' (default 'Daily') and 'Daily filename format' (default 'YYYY-MM-DD'), which must contain YYYY, MM, and DD so each date maps to one file, plus an optional 'Daily template' chosen from the templates folder. 'Open today's note' resolves the local calendar date when invoked, opens the file if it exists, and otherwise creates it. Missing folders are created with that action and announced.

By default the templates folder is hidden from editor-lane surfaces only: its files are omitted from the Documents list, from the command palette ([Editor Step 8](editor-08-command-palette-and-shortcuts.md)) and, through the excluded path prefix list that [Editor Step 3](editor-03-derived-document-index.md) accepts and this milestone sets to the templates folder, from the derived index and therefore from backlinks and unlinked mentions ([Editor Step 5](editor-05-backlinks-and-mentions.md)). Template files are ordinary documents to [Notes Step 7](notes-07-find-and-open-documents.md) search and to AI retrieval, and this milestone changes neither. Whether a templates folder should be excluded from retrieval is an open question owned by the AI lane, a candidate for an exclusion rule in [AI Step 1](ai-01-trustworthy-retrieval.md) or [AI Step 3](ai-03-safe-archive-import.md); this milestone neither decides it nor waits for it. The setting 'Show templates as documents' (off by default) clears the prefix and restores them to those editor-lane surfaces, and affects nothing else.

## Acceptance criteria

1. 'New from template' offers exactly the '.md' files directly in the configured folder; an unreadable file is listed as 'Unavailable' with its reason and cannot be chosen. Changing the folder setting never moves or deletes files.
2. Creating from a template yields an unsaved buffer that is not written until the Notes 05 filename and destination step succeeds; cancelling writes nothing. Template files are never modified by using them.
3. Filename collisions on save follow Notes 05: offer a different name or cancel, never overwrite, compare names case-insensitively, and treat an existing folder of that name as a collision.
4. {{title}}, {{date}}, and {{time}} substitute in body and frontmatter. In frontmatter the value is escaped; if substitution would turn parseable frontmatter into unparseable frontmatter, creation stops with 'This title can't be used in the template's frontmatter' and offers to continue with the variable left literal.
5. Substituted values are never rescanned; '\{{title}}' yields a literal; malformed or unknown variables are written as typed with the warning above, and 'Create anyway' proceeds.
6. Date and time use the system local zone at invocation, never a cached value; a palette left open across midnight uses the date at activation. Dates come from calendar fields, so 23-hour and 25-hour DST days still yield exactly one note per date. After a time zone change, 'today' follows the new zone and earlier notes are untouched.
7. 'Open today's note' never creates a second file for a date under current settings. An existing file opens unmodified; a folder at that path produces a clear error. Rapid repeats resolve to one file (single-flight per path) with a re-check immediately before writing; this is best effort, not an atomic exclusive create, and the Notes 05 revision check still guards concurrent writers.
8. Changing daily folder or filename format affects only future lookups; old notes are neither renamed nor flagged. Settings preview today's path ('Daily/2026-12-15.md') and reject invalid formats.
9. The daily note is committed as part of the command and shows 'Saved' only after a successful commit. A write failure leaves an unsaved buffer targeted at that path with 'Save failed' and the Notes 05 recovery actions; the command is retryable.
10. By default no template file appears in the Documents list or, when [Editor Step 8](editor-08-command-palette-and-shortcuts.md) is delivered, the command palette. When [Editor Step 3](editor-03-derived-document-index.md) and [Editor Step 5](editor-05-backlinks-and-mentions.md) are delivered, no template file appears in the derived index, backlinks or unlinked mentions either. With 'Show templates as documents' on they appear on all of those surfaces. In both states template files remain ordinary documents to Notes 07 search and AI retrieval, unchanged, and excluding or including them never edits template files or their frontmatter.
11. Daily and templated notes pass through ordinary save, draft, conflict, and byte-fidelity rules: no-op save writes nothing, and created files contain only template bytes plus substitutions.
12. Settings, chooser, and warning dialog are keyboard operable, announce create/open/warning results politely without reading note bodies, keep visible focus, work in both themes and at 320 px, and never intercept IME composition in 'Title'.
13. Commands register with the registry in [Editor Step 8](editor-08-command-palette-and-shortcuts.md) when present and stay reachable through visible controls otherwise.

## Proposed technical seams

Pure functions for substitution, format validation, and local-date resolution take an injected clock and zone, so midnight, DST, and zone-change tests are deterministic. Reuse the Notes 05 new-document and collision path rather than add a writer. Template hiding is a path rule over the document projection feeding the Documents list and the palette, plus the Editor 03 excluded path prefix for the derived index; it does not touch Notes 07 search or the retrieval candidate set, and is not a frontmatter edit.

## Validation and success

Test fixed clocks around midnight, spring-forward, fall-back, and a zone switch; templates with CRLF, BOM, hostile titles (colons, quotes, '{{date}}', path separators), unknown variables, empty and missing folders; and a read-only workspace. Verify a seeded template phrase is absent from the Documents list, the palette and the derived index by default, present on them with 'Show templates as documents' on, and returned by Notes 07 search and the retrieval candidate set identically in both states. Proposed success: every fixture produces exactly the expected bytes and no collision case overwrites.

## Delivery boundary

Ship file creation from files. Variables, scripting, calendars, and recurrence beyond daily notes belong to no milestone in this lane. Retrieval eligibility stays with the AI lane, which owns the open question of excluding a templates folder; [Editor Step 10](editor-10-writing-quality-gate.md) verifies that this milestone leaves it unchanged.

---

Previous: [Editor and linking milestone 08 — Drive writing from the keyboard](editor-08-command-palette-and-shortcuts.md) · Next: [Editor and linking milestone 10 — Certify writing quality at scale](editor-10-writing-quality-gate.md) · [All milestones](README.md#editor-and-linking)
