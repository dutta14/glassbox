# [Creative · Crawl 03/10] Start from a page that is already open

**Creative practice lane · Crawl · Milestone 03 of 10 · Proposed**

![Start writing screen for Field notebook with a Continue card showing the breadcrumb, four starter kits with the Poem kit chosen, and Open today's note, beside the kit Title field, the starter-kit report and the start screen setting.](images/creative-03.png)

*Static UI proposal, synthetic content. Check that only two choices follow the card, with no disabled or placeholder entries for later milestones.*

Prerequisites: [Creative Step 2](creative-02-breadcrumb-and-resume.md), [Editor Step 9](editor-09-templates-and-daily-notes.md)

## Roadmap position

Proposed, Crawl, Creative step 3 of 10. Requires [Creative Step 2](creative-02-breadcrumb-and-resume.md) for the line 'Continue' shows, and [Editor Step 9](editor-09-templates-and-daily-notes.md) for templates and 'Open today's note'. Nothing described here is implemented.

## Goal

Give a writer one calm place to begin a sitting, so that opening a workspace offers a way forward without deciding what to write.

## User stories and synthetic example

As a writer who stares at an empty editor, I want a few plain ways in; mid-book I want my own breadcrumb first. Synthetic example: 'Field notebook' holds 'The Salt Road' with the breadcrumb 'Marta finally reads the letter; start with the stove going cold.' and a Daily folder. On opening, no document is focused.

## Value proposition and investment case

A blank page is the most demanding starting point there is. The remedy is small: the writer's own last intent, or a short skeleton with no prose to overwrite. The investment is one surface composing the breadcrumb, templates and daily notes; it never suggests what to write.

## Scope

In: the start screen, its Continue card and up to four choices, four starter kits, the setting that turns it off, the 'Start writing' control and command, and degraded states. Out: 'Warm up' ([Creative Step 5](creative-05-warm-up-mode.md)); 'Get a seed' ([Creative Step 4](creative-04-seeds-from-your-archive.md)); sitting goals ([Creative Step 6](creative-06-sitting-goals.md)); return cards ([Creative Step 8](creative-08-stall-check-in.md)); recent-files lists ([Notes Step 7](notes-07-find-and-open-documents.md) provides quick open); calendars, streaks and activity views; new template variables; and generated suggestions.

## Content and interaction contract

The start screen is titled 'Start writing' and shows the workspace name as Notes Step 2 shows it.The Continue card comes first. It shows the breadcrumb with the latest saved date across all books and single documents, its title, 'Left in Chapter 3 on 9 March', and a 'Continue' button that opens the chapter with the Creative Step 2 recap; ties break by title. With no breadcrumb, the card offers the document Notes Step 9 last had open, as 'Continue Harbour notes'. If neither exists the card is absent.

Below the card come up to four choices in a fixed order: 'Start from a kit', 'Open today's note', 'Warm up' and 'Get a seed'. The last two are absent, not disabled, until Creative Steps 5 and 4 are delivered. 'Open today's note' runs the Editor Step 9 command unchanged, described as 'Opens or creates the note for today.'

'Start from a kit' lists 'Essay', 'Poem', 'Story' and 'Journal'. Each is a plain Markdown skeleton using the Editor Step 9 variables and containing headings only. Essay holds {{title}} as the heading and the sections 'What this is about', 'What I think' and 'Where it ends'. Poem holds the {{title}} heading and an empty body, with the verse tag as Notes Step 6 defines. Story holds {{title}}, 'Beginning', 'Middle' and 'End'. Journal holds {{date}} as the heading and 'Today', 'Noticed' and 'Tomorrow'. Choosing one asks for the optional 'Title' and opens an unsaved buffer; nothing is on disk until the Notes Step 5 first save.

Kits are built into the app, and the writer can make them their own. 'Add starter kits to Templates' writes four ordinary files named 'Kit - Essay.md', 'Kit - Poem.md', 'Kit - Story.md' and 'Kit - Journal.md' into the templates folder, skipping names that exist; such a file replaces the built-in text.

The screen never appears over an open document, a dirty buffer or an unresolved Notes Step 5 minimum conflict state; it appears when a workspace opens with nothing focused. A visible 'Start writing' control opens it from anywhere after the Notes Step 5 save, keep draft or cancel decision, and 'Back to Harbour notes' returns; the command of the same name registers with the [Editor Step 8](editor-08-command-palette-and-shortcuts.md) registry when present. The setting 'Show the start screen when I open a workspace' is on by default; off, the workspace opens the Documents view of Notes Step 7 and the control still works. The setting lives in the human-readable 'Creative settings file' in the workspace's `.glassbox/` folder, so it travels with the folder. If that file cannot be read it is left unchanged, 'Defaults are in use.' is shown, and it is replaced only by a writer's action.

## Acceptance criteria

1. On opening a workspace with no document focused, the start screen is interactive within the C1 budget (1 s after the workspace is ready), with no model, network or index work.
2. The screen is not shown over an open document, a dirty buffer, a Notes Step 2 permission-loss or reconnect state, or an unresolved Notes Step 5 minimum conflict state; a document restored by Notes Step 9 opens as before.
3. A visible 'Start writing' control opens the screen only after the Notes Step 5 save, keep draft or cancel decision, offers 'Back to' the previous document, and works by keyboard.
4. The 'Start writing' command registers with the Editor Step 8 registry when present and opens the same screen; without the registry the visible control still works.
5. Continue shows the breadcrumb with the latest saved date across books and single documents, breaks ties by title, and opens that chapter with the recap and focus in the editor.
6. With no breadcrumb the card offers 'Continue Harbour notes' for the Notes Step 9 last-open document; with neither, the card is absent.
7. The choices appear in the fixed order 'Start from a kit', 'Open today's note', 'Warm up', 'Get a seed', never more than four, and neither of the last two is present, disabled or announced before its milestone is delivered.
8. Each kit opens an unsaved buffer from its skeleton with {{title}} and {{date}} substituted as in Editor Step 9, the poem kit carries the Notes Step 6 verse tag, no kit contains prose, and cancelling writes nothing.
9. 'Add starter kits to Templates' writes only missing kit files, never overwrites, and reports written and skipped names; a present 'Kit - Essay.md' replaces the built-in Essay text and is not altered by use.
10. 'Open today's note' behaves exactly as Editor Step 9 specifies, including midnight and collision rules; the start screen adds no behaviour of its own.
11. Turning off 'Show the start screen when I open a workspace' writes the setting to the Creative settings file and keeps 'Start writing' working; a missing file means on, and a corrupt file is left unchanged, shows 'Defaults are in use.' and is replaced only by a writer's action.
12. Unreadable breadcrumb storage shows 'Breadcrumbs could not be read. Your documents are not affected.' on the card and leaves the other choices working; an empty workspace shows the choices alone.
13. The screen has heading and landmark structure, a visible focus order from Continue through the choices, screen-reader names for every action, no motion beyond a 150 ms fade that reduced motion removes, both themes, and works at 320 px width.
14. The copy contains no exclamation marks, counts, streaks or comparisons; IME composition in the title field is never interrupted; nothing here is read by retrieval or sent anywhere.

## Proposed technical seams

The screen composes breadcrumbs from [Creative Step 2](creative-02-breadcrumb-and-resume.md), the Notes Step 9 last-open record, and the Editor Step 9 template listing, so C1 needs no extra index. Kit text is data rendered by the Editor Step 9 substitution function. The Creative settings file is versioned and joins the [Notes Step 10](notes-10-verify-portability-and-recovery.md) inventory as 'Creative settings file', essential and portable; later milestones add keys to it, not files.

## Validation and success

Use synthetic workspaces that are empty, hold a book with a breadcrumb, hold only a single-document breadcrumb, hold a customised 'Kit - Poem.md', and hold a corrupt settings file. Proposed gate: every criterion passes in Chrome and Edge and C1 is measured or printed as 'Not measured'.

## Delivery boundary

Deliver the start screen with Continue, kits, today's note and the setting. It offers no seeds, warm-up, goals or check-ins until those milestones are delivered.

---

Previous: [Creative practice milestone 02 — Leave a breadcrumb and resume from it](creative-02-breadcrumb-and-resume.md) · Next: [Creative practice milestone 04 — Begin from a passage you once wrote](creative-04-seeds-from-your-archive.md) · [All milestones](README.md#creative-practice)
