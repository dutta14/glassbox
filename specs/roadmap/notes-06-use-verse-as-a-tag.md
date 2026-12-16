# [Notes · Walk 06/10] Make verse a presentation annotation, not a file type

**Notes and writing lane · Walk · Milestone 06 of 10 · Proposed**

Prerequisites: [Notes Step 4](notes-04-open-ordinary-markdown.md), [Notes Step 5](notes-05-write-in-one-editor.md)

![Synthetic verse proposal shows rain and verse tags in the same Markdown editor. Explicit verse currently overrides legacy format: prose; a conversion review offers either presentation or cancellation without saved changes.](images/notes-06.png)

*Static UI proposal, synthetic content. Proposed verse annotation and legacy review. Keep body lines intact while choosing explicit metadata; literal body hashtags do not control presentation or AI eligibility.*

## Roadmap position

Proposed, Walk, Notes step 6 of 10. Requires [Notes Step 4: Make ordinary Markdown the single document model](notes-04-open-ordinary-markdown.md) and [Notes Step 5: Create a dependable Markdown editing experience](notes-05-write-in-one-editor.md). Read next [Notes Step 7: Navigate documents without depending on the blog feed](notes-07-find-and-open-documents.md); navigation is independently deliverable after its own prerequisites. This resolves metadata authority, not merely a renamed toggle.

## Goal

Let verse presentation be applied and removed through a reserved tag while preserving source text, ordinary tags, provenance, and AI exclusions.

## User stories and synthetic example

As a writer, I want to tag a document verse without choosing another editor. As an archive owner, I want an old poem to retain its line breaks during migration. Synthetic example: one file has format:verse and frontmatter tags \[rain, ai-generated\]; another quotes '#verse' in a code example. Only an explicit annotation decision should change presentation or eligibility.

## Value proposition and investment case

One Markdown model simplifies writing, but careless metadata migration could flatten poems or erase provenance. Invest in an authoritative tag contract before adding UI convenience. The tradeoff is a small compatibility marker and a migration preview; it is preferable to guessing whether the absence of a hashtag means the owner removed a presentation choice.

## Scope

Include the reserved verse tag, loss-aware metadata controls, legacy compatibility/preview, deterministic precedence, and annotation-aware invalidation. No text reflow, automatic classification, poetry-specific editor, authorship inference, or AI generation. Ordinary tags and provenance exclusions remain independently meaningful.

## Content and interaction contract

'Verse' is an ordinary-looking tag chip with helper 'Preserves line breaks in reading view. Your document text stays unchanged.' 'Add verse tag' and 'Remove verse tag' are explicit actions. Proposed canonical contract: top-level YAML tags stores explicit tags including reserved lowercase verse; glassbox.annotationVersion: 1 declares that tags, including absence of verse, are authoritative for presentation. Unknown glassbox keys remain preserved. A tags value that is an existing supported string/list is decoded without deleting other entries; ambiguous structures block metadata edits. Body hashtag suggestions are derived separately and never replace explicit tags. Reserved #verse or #ai-generated in body text, code, quotes, or headings is literal/searchable content, not authority to change layout or AI eligibility.

## Acceptance criteria

1. Every document remains Markdown in the same editor. Adding/removing verse changes only the reserved annotation metadata and reading presentation; source body bytes, filename, document ID, collection position, and authored/source-created/source-published date values are preserved. Track annotation metadata revision separately and report actual write/modification outcomes: filesystem modification time may change when a real write occurs. Never fabricate or backdate timestamps to imply otherwise.
2. With annotationVersion 1, an explicit verse tag enables verse reading and its absence disables it regardless of retained legacy format. Removing verse writes/retains that version marker so legacy format:verse cannot silently reactivate it.
3. Without the version marker, an explicit verse tag takes precedence over legacy format:prose; otherwise format:verse supplies compatibility presentation. With neither, standard reading applies. Unknown future annotation versions show a warning and disable metadata mutation rather than inventing precedence.
4. Legacy migration previews effective presentation, conflicting format/tags, and exact metadata changes. Confirming adds version 1 and the tag matching the chosen effective presentation; retained legacy format bytes are not silently deleted or rewritten.
5. A conflict says 'Legacy format and tags disagree' and explains which presentation is currently active. The owner chooses 'Keep verse presentation' or 'Use standard presentation'; cancellation preserves both source and compatibility behavior.
6. Body literal #verse, blockquotes, inline/fenced code, escaped hashtags, headings, and links cannot activate verse. Ordinary unquoted text hashtags may supply separate suggested/filterable tags, but never silently add/delete canonical tags.
7. Editing body hashtags cannot drop frontmatter-only tags, ai-generated, authorship, exclusions, or unknown metadata. A body #ai-generated does not create an exclusion; a stored ai-generated marker remains effective until an explicit eligible metadata action changes it.
8. Unsupported tags mappings, duplicate YAML keys, unknown annotation schemas, or unpatchable metadata show 'This metadata needs review before tags can be changed'. Safe body editing remains available; no whole-file normalization is used as a fallback.
9. New plain files need no frontmatter until an explicit metadata action. Adding verse creates the smallest supported metadata patch, preserving BOM/line endings/body; removing the final tag does not strip unrelated frontmatter or unknown keys.
10. Verse reading preserves intentional lines and blank stanzas with responsive overflow/wrapping that does not insert stored breaks. Standard reading and verse share sanitized Markdown and the same remote-asset policy.
11. Annotation saves have the same dirty/error/revision safeguards as text saves. Search filters, reading caches, and existing AI metadata indexes invalidate on committed annotation revision; quotations and document citations keep stable identity.
12. Tag controls are named, keyboard-operable, and expose selected state; success announces 'Verse tag added' or 'Verse tag removed' only after commit. A failed or conflicted save retains the prior committed presentation and an inspectable pending change.

## Proposed technical seams

Introduce one annotation resolver shared by parser, reader, tag UI, indexing, and AI eligibility. Preserve explicit metadata separately from derived body hashtag observations. Namespace the version marker without treating unsupported YAML as a generic editable object. Existing Note.format becomes compatibility input only, not a second file model. Reserved presentation and provenance tags must have different semantics even when displayed in the same tag system.

## Validation and success

Use a precedence matrix across version absent/1/future, format prose/verse/unknown, explicit verse present/absent, and body hashtag contexts. Include CRLF/BOM and ai-generated exclusions. Proposed gate: body bytes stay identical for annotation-only operations; migration cancellation changes no bytes; exclusion fixtures retain eligibility behavior. These are future verification requirements, not current test results.

## Delivery boundary

Deliver reversible presentation metadata, not silent archive conversion. AI-lane authorship and exclusion contracts remain authoritative and cannot be weakened by verse migration. [Notes Step 9: Refine focused reading and sustained writing](notes-09-focus-and-resume.md) may refine verse reading only after this stable contract; [Notes Step 10: Prove workspace portability, recovery, and scale](notes-10-verify-portability-and-recovery.md) must carry essential annotations portably.

---

Previous: [Notes and writing milestone 05 — Write in one editor](notes-05-write-in-one-editor.md) · Next: [Notes and writing milestone 07 — Find and open documents](notes-07-find-and-open-documents.md) · [All milestones](README.md#notes-and-writing)
