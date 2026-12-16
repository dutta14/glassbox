# [Editor · Run 08/10] Drive writing from the keyboard

**Editor and linking lane · Run · Milestone 08 of 10 · Proposed**

![Command palette over a dimmed editor with a greater-than query, grouped command results with shortcuts and a results count, beside a Keyboard shortcuts panel with a recording row, a conflict notice offering Replace, Choose another and Cancel, and reserved-key guidance.](images/editor-08.png)

*Static UI proposal, synthetic content. Check that conflicts never silently overwrite a binding and that every action has a visible text label.*

Prerequisites: [Editor Step 2](editor-02-editor-engine-foundation.md), [Notes Step 7](notes-07-find-and-open-documents.md)

## Roadmap position

Proposed, Run, Editor step 8 of 10. Requires [Editor Step 2](editor-02-editor-engine-foundation.md) and [Notes Step 7](notes-07-find-and-open-documents.md), including transitive prerequisites. Read next [Editor Step 9](editor-09-templates-and-daily-notes.md). Nothing described here is implemented; today's keyboard handling is a few independent window listeners.

## Goal

Make every editor action reachable and discoverable from the keyboard through one surface that also opens documents, without adding a second switcher or a scripting system.

## User stories and synthetic example

As a keyboard-first writer, I want to type a few letters and run 'Toggle outline' or open 'Field notes/morning.md' without leaving the page. As a screen-reader user, I want every command named and operable without a pointer. As someone with habits from another editor, I want to rebind a shortcut and be told when it collides. Synthetic example: a writer in 'Field notebook' opens the palette with an unsaved buffer, types '>bol', runs 'Bold', and gets exactly what a toolbar click would produce, including 'Unsaved changes'.

## Value proposition and investment case

Obsidian-grade writing depends on reaching actions without hunting through toolbars. The investment is one command registry that every later feature registers into, so shortcuts, the cheat sheet, and the palette cannot drift apart. Extending quick open keeps one place to learn. The cost is a settings surface and conflict logic; users who never remap see only sensible defaults.

## Scope

In: a command registry; one palette surface for documents and commands; fuzzy ranking and recents; remappable shortcuts with conflict detection and reset; browser-reserved handling; Cmd/Ctrl platform differences; IME safety; announcements; a shortcut cheat sheet. Out: vim or any modal keybinding mode (explicit non-goal), user-authored commands, macros, scripting, plugins, cross-workspace commands, chord sequences, and shortcut import/export. Command behavior belongs to the milestone that owns the feature; this milestone owns discovery and invocation only.

## Content and interaction contract

One surface, labeled 'Open document or run command'. With no prefix it searches documents in the active workspace and keeps Notes 07's 'Open document' row semantics, scope label, and relative-path disambiguation. A leading '>' switches to commands; the input shows '>' as typed text, Backspace on an empty command query returns to documents, and the status line says 'Commands' or 'Documents'. Proposed defaults: 'Ctrl/Cmd+P' opens in document mode, 'Ctrl/Cmd+Shift+P' opens with '>' prefilled, and a visible 'Commands' button always works. Ctrl/Cmd+K keeps its current behavior of focusing Ask; [Notes Step 7](notes-07-find-and-open-documents.md) proposed it for quick open only 'when it does not conflict', and it does. Empty document query shows up to 10 recent documents from this workspace; empty command query shows up to 5 recently used commands, then groups alphabetically.

Each registry entry has a stable id (for example 'editor.toggleOutline'), a display name, an optional default shortcut stored as 'Mod+Shift+O' and rendered 'Cmd' or 'Ctrl', a group, and an availability rule. Features that do not exist or are flagged off register nothing. A registered command whose context is unmet (no open document, Read mode, read-only workspace) is listed dimmed after available ones with the reason, such as 'Needs an open document', and does nothing when chosen. Commands for later features register themselves; this milestone ships the registry with whichever editor commands exist.

Default shortcut registry. Conflict detection covers every default claimed anywhere in the lane, so each is listed here and none is claimed elsewhere. 'Ctrl/Cmd+P' opens the palette in document mode and 'Ctrl/Cmd+Shift+P' opens it in command mode (this milestone). 'Ctrl/Cmd+E' ('editor.cycleMode') cycles 'Source', 'Live' and 'Read' ([Editor Step 6](editor-06-live-preview.md)). 'Ctrl/Cmd+Enter' ('editor.followLink') follows the link at the cursor in 'Source' ([Editor Step 4](editor-04-wikilinks.md)). 'Ctrl/Cmd+Shift+O' ('editor.toggleOutline') toggles the outline ([Editor Step 7](editor-07-outline-and-headings.md)); it is not in the browser-reserved list above, and if a tested Chrome or Edge build keeps it, the visible 'Outline' button and a user-chosen alternate still work and the cheat sheet records it. 'Ctrl/Cmd+K' stays assigned to Ask and 'Ctrl/Cmd+N' to the existing 'New document' handler; both are listed as occupied so no command can claim them silently. A command registered by a later milestone with a default not in this paragraph is a registry error caught by a unit test.

Shortcuts must include Ctrl or Cmd (or be a function key); bare letters, bare Alt/Option, and Ctrl+Alt without Cmd are rejected because AltGr and Option produce text. Mod+C/V/X/A/Z/Y and Escape cannot be reassigned. The settings page 'Keyboard shortcuts' offers 'Change', 'Remove', and 'Reset' per command and 'Reset all'. Some combinations, such as Ctrl/Cmd+T, W, N, and Shift+T/N, are reserved by the browser in ordinary Chrome and Edge tabs and never reach the page, so help text says 'Some combinations are reserved by the browser and cannot be recorded.' Defaults avoid them; 'New document' keeps the existing Ctrl/Cmd+N handler only where the browser delivers it and is otherwise reached through the palette, the 'New' button, or a user-chosen alternate. A conflict says 'Already used by Bold' with 'Replace', 'Choose another', and 'Cancel'.

## Acceptance criteria

1. One palette surface opens documents and commands; no second switcher, route, or list of documents exists. Without '>' it returns the same workspace-scoped, path-disambiguated results as [Notes Step 7](notes-07-find-and-open-documents.md) apart from template files hidden by [Editor Step 9](editor-09-templates-and-daily-notes.md); with '>' it returns only commands. Documents from another workspace never appear, including as recents.
2. The default shortcuts open the palette from the editor, the rail, and an empty workspace, and a visible 'Commands' button does the same. Ctrl/Cmd+K continues to focus Ask unchanged. If a default cannot be captured in a tested Chrome or Edge build, the button and the alternate shortcut still work and the limitation is listed in the cheat sheet.
3. Keystroke-to-results p95 is at most 100 ms (P5) over the 5,000-note corpus in document mode and over the full command set. When [Editor Step 3](editor-03-derived-document-index.md) is delivered, P1 holds in the 20,000-word document while background indexing runs, and P5 is measured keystroke-to-results inside the palette input while the index builds (P3).
4. Ranking is deterministic: case-insensitive, diacritic-folded, Unicode-normalized subsequence matching; word-boundary and prefix matches outrank scattered ones; recents break ties; remaining ties sort by name then path or id. Results render at most 50 rows with 'Showing 50 of N. Keep typing to narrow.' An empty result says 'No matching documents' or 'No matching commands'.
5. Choosing a command runs it against the editor context captured when the palette opened; opening the palette never changes the buffer, selection, or save state. If the context vanished, nothing runs and the palette says 'That command is no longer available.'
6. Choosing a document follows the Notes 05 and Notes 07 dirty-buffer contract (save, keep draft, or cancel); cancelling returns focus to the editor with the buffer and selection intact.
7. Escape closes the palette first and restores focus to the prior element; it never also closes the editor. The palette does not open over a dialog or menu, matching existing dismissal behavior, and focus is trapped while open.
8. Shortcut remapping persists per browser profile, not in the workspace folder, and survives reload. Changing a shortcut applies immediately to the palette hints, tooltips, and cheat sheet. Rejected chords (bare keys, AltGr-prone, non-reassignable) explain why. A conflict in an overlapping context, including with any default in the registry paragraph, offers the three choices above; 'Replace' unassigns the other command visibly and can be undone with 'Reset'.
9. 'Show keyboard shortcuts' opens a searchable cheat sheet grouped by command group, reflecting remaps and platform symbols, listing unbound commands and known browser-reserved combinations. It is keyboard and screen-reader operable and closes with Escape.
10. IME composition is never hijacked: while composing in the palette or editor, Enter, arrows, Escape, and shortcut chords do not run commands; results update after composition ends. Verified for Japanese, Chinese, and Korean input.
11. The palette exposes a combobox with a listbox, active-descendant focus, and a polite live region announcing mode and counts ('Commands, 12 results') without reading document bodies. Shortcuts are exposed through aria-keyshortcuts and spoken as 'Command' or 'Control'. Shortcuts match the typed key and fall back to the physical key when the layout is non-Latin.
12. The palette and cheat sheet meet WCAG 2.1 AA in both themes, work at 320 px, show visible focus, and honor prefers-reduced-motion.
13. No vim mode, command authoring, or scripting entry point appears anywhere.

## Proposed technical seams

Introduce a typed command registry with pure matching and ranking functions, and a single keydown dispatcher replacing scattered window listeners such as those in the Ask input and App shell. Shortcut settings and recents live in local browser storage, recents keyed by workspace id; neither is written to the folder.

## Validation and success

Unit-test ranking, conflict and rejection rules, and context-capture races. Playwright covers keyboard-only flows, dirty-buffer navigation, and IME composition; Storybook a11y covers both themes. Measure P5 on the Editor 01 harness. Run a manual Chrome and Edge matrix on macOS and Windows listing which defaults reached the page. Proposed success: every default command is operable without a pointer, and no tested chord silently fails undocumented.

## Delivery boundary

Ship discovery, invocation, and remapping, not new editing features. Individual commands belong to their milestones; [Editor Step 10](editor-10-writing-quality-gate.md) verifies the whole. Retrieval, annotations, and AI behavior are unchanged.

---

Previous: [Editor and linking milestone 07 — Navigate by outline and headings](editor-07-outline-and-headings.md) · Next: [Editor and linking milestone 09 — Start from templates and daily notes](editor-09-templates-and-daily-notes.md) · [All milestones](README.md#editor-and-linking)
