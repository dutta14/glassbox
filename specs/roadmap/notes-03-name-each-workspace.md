# [Notes · Crawl 03/10] Give each glassbox its own name and identity

**Notes and writing lane · Crawl · Milestone 03 of 10 · Proposed**

Prerequisites: [Notes Step 1](notes-01-adopt-the-existing-archive.md), [Notes Step 2](notes-02-switch-independent-workspaces.md)

![Synthetic identity settings preview Small observations and its tagline. The active masthead remains Field notebook, the folder location is unchanged, and the identity edits are unsaved.](images/notes-03.png)

*Static UI proposal, synthetic content. Proposed name and tagline preview. Display labels can change without renaming the folder or changing persistent workspace identity.*

## Roadmap position

Proposed, Crawl, Notes step 3 of 10. Requires [Notes Step 1: Establish the workspace boundary and adopt the existing archive safely](notes-01-adopt-the-existing-archive.md) and [Notes Step 2: Open, manage, and switch between independent glassboxes](notes-02-switch-independent-workspaces.md). Read next [Notes Step 4: Make ordinary Markdown the single document model](notes-04-open-ordinary-markdown.md); its prerequisite is the workspace boundary, not completion of this settings screen. Crawl exits when adoption, switching, and recognizable ownership all work together.

## Goal

Make the selected notebook's name and tagline the primary identity while keeping Glassbox recognizable as the application.

## User stories and synthetic example

As a person maintaining unrelated notebooks, I want the app header to tell me where I am writing. As a collaborator receiving a folder, I want its chosen name to travel without renaming my filesystem directory. Synthetic example: a folder named archive-2027 is displayed as 'Small observations', with tagline 'Walks, weather, and unfinished thoughts'; another folder may legitimately use the same name.

## Value proposition and investment case

A personal workspace should feel owned rather than like a copy of the app author's archive. Persistent identity also prevents wrong-notebook actions. The investment is modest portable configuration with careful defaults and long-text behavior. Avoid a theme builder: cosmetic scope would distract from the functional workspace boundary.

## Scope

Include editable name/tagline, preview/apply/cancel, portable persistence, masthead and picker consistency, empty and duplicate names, and accessible truncation. No automatic folder renaming, unique-name requirement, logos, custom CSS, public publishing, account profiles, or synchronization. Identity is workspace data, not a document tag and not an AI prompt instruction.

## Content and interaction contract

Settings heading: 'Workspace identity'. Labels: 'Workspace name' and 'Tagline (optional)'. Helper: 'Changes the name shown in Glassbox. Your folder name stays the same.' Actions: 'Preview', 'Save identity', and 'Cancel'. A blank or whitespace-only name uses 'Untitled workspace'; a blank tagline renders no empty placeholder line. Preserve entered Unicode and internal spacing. Proposed input limits are 120 Unicode grapheme clusters for name and 240 for tagline; existing longer values remain readable and are not truncated in storage until the owner explicitly edits them. Report limit errors inline, never silently clip. The app masthead uses the resolved workspace name; 'About Glassbox' remains in application settings and the workspace menu identifies the containing application.

## Acceptance criteria

1. The current workspace name appears as the primary masthead and selected picker identity in reading, editing, search, collections, Ask, and recovery states; Glassbox is not the fixed archive title.
2. The tagline appears in the workspace overview/header treatment where space allows, without replacing save status or the workspace control. It does not become a note title, folder path, or retrieval query.
3. Editing identity changes only the captured workspace's portable configuration. Folder names, document paths/IDs, collection membership, conversation ownership, and source bodies remain unchanged.
4. Preview is clearly labeled 'Preview only' and affects only the settings preview. Cancel restores the loaded values; switching with unsaved identity changes follows an explicit save/discard/cancel decision rather than applying them to the destination.
5. Save reports success only after configuration commit. Permission loss, schema conflicts, quota failure, and interrupted writes retain edited values and show 'Could not save workspace identity. Reconnect or try again.'
6. Blank names resolve to 'Untitled workspace', duplicate names remain valid, and picker entries add a location hint. Neither display fallback nor renaming changes persistent workspace UUID or identity-collision behavior.
7. Long names wrap or truncate visually with the complete accessible name and a keyboard-operable way to inspect it. Narrow layouts preserve the switcher and save indicator before showing a tagline.
8. Names and taglines are rendered as text, never HTML or executable Markdown. Unicode, bidirectional text, quotes, and emoji cannot create injected controls or corrupt the manifest.
9. Proposed length limits count grapheme clusters, show the permitted length on error, and retain the user's input. Legacy over-limit values remain openable and portable, with an explicit request to shorten only when editing that field.
10. Reopening the folder in another compatible browser after granting access restores portable identity without importing the old browser's recent locations, permissions, recovery drafts, or private view settings.
11. External identity changes or copied-workspace conflicts cannot overwrite an open form silently. Show 'Workspace identity changed elsewhere' with reload/review options and preserve the local proposed values.
12. Keyboard and screen-reader users can edit, preview, save, cancel, discover the actual folder location, and reach About Glassbox. Success is announced once; focus stays on a meaningful control and validation references the invalid field.

## Proposed technical seams

Store identity in the versioned .glassbox/workspace.json proposed in [Notes Step 1: Establish the workspace boundary and adopt the existing archive safely](notes-01-adopt-the-existing-archive.md), with revision-aware updates preserving unknown supported configuration fields. Use one workspace-display resolver across header, picker, settings, and recovery labels. Keep folder handle labels as location hints, not identity keys. Existing warm reading typography and utility text remain; this is information architecture and ownership, not a new theme system. A configured empty name can remain empty in source while the UI resolves its fallback consistently.

## Validation and success

Use synthetic same-name folders, empty/whitespace values, grapheme sequences, very long migrated strings, text resembling HTML, permission revocation, and externally changed config. Proposed success gate: every key app surface identifies the same active workspace and identity edits cause zero document-byte or path changes. Verify both themes, narrow viewport, and keyboard focus; do not claim user preference or conversion results without research.

## Delivery boundary

Crawl is ready for review only when all three Crawl milestones pass their own gates and an end-to-end adopted archive can be named, reopened, and switched safely. [Notes Step 10: Prove workspace portability, recovery, and scale](notes-10-verify-portability-and-recovery.md) later demonstrates portability at scale. The AI swimlane may display workspace identity but must not treat a tagline as evidence, consent, authorship, or a request to search other folders.

---

Previous: [Notes and writing milestone 02 — Switch independent workspaces](notes-02-switch-independent-workspaces.md) · Next: [Notes and writing milestone 04 — Open ordinary Markdown](notes-04-open-ordinary-markdown.md) · [All milestones](README.md#notes-and-writing)
