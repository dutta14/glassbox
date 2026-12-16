# [AI · Crawl 03/10] Import archives without losing source provenance

**AI lane · Crawl · Milestone 03 of 10 · Proposed**

![Proposed Markdown import preview lists six synthetic files with source dates, declared or unknown authorship, duplicate and conflict decisions, exclusions, unchanged originals and an explicit Import selected action.](images/ai-03.png)

*Static UI proposal, synthetic content. Review dates, attribution and import decisions before saving local copies.*

## Roadmap position

Proposed milestone, Crawl, AI step 3 of 10. Prerequisites: none. Reading order: previous [AI Step 2: Measure retrieval quality and failure](ai-02-retrieval-evaluation.md), next [AI Step 4: Explore a topic across time](ai-04-evidence-across-time.md). Import safety is independently useful and establishes evidence identity for later milestones.

## Goal

Let an owner bring ordinary Markdown into Glassbox without losing originals, misrepresenting dates, or trusting evidence that no longer matches its source.

## User stories and example

- As a new owner, I want to preview an import so that I can understand what changes before permitting writes.
- As a returning owner, I want repeat imports and source edits handled predictably so that duplicate or stale passages do not distort answers.

Explicitly synthetic example: import a folder containing a dated essay, an undated journal fragment, a malformed frontmatter file, and a repeated copy. The preview explains all four outcomes without guessing the fragment's publication date.

## Value proposition and investment case

A private intelligence product needs access to a useful archive, not just newly typed notes. Safe import expands utility while provenance makes later citations defensible. The hypothesis is that transparent preview and recoverable failures reduce adoption friction. The risk is irreversible metadata normalization; preserve raw inputs and distinguish imported metadata from Glassbox's own storage dates.

## Scope

In: user-selected ordinary Markdown and Glassbox files, dry-run preview, explicit import confirmation, stable source mapping, duplicate/conflict reporting, exclusion flags, visible persistence failures, and revision-aware evidence references. Out: cloud connectors, generic file crawling, automatic archive rewrites, a version-history product, and assuming the current frontmatter parser accepts every Markdown format. Preserve originals byte-for-byte; any converted copies require consent.

## Content and interaction contract

Entry action: 'Import Markdown'. Preview columns: 'Source', 'Status', 'Source date', and 'Action'. Status vocabulary: 'Ready', 'Already imported', 'Needs review', 'Excluded', and 'Cannot read'. Actions: 'Import selected', 'Skip', and 'Cancel'. Confirmation names the destination and states 'Original files will not be changed.' Failure copy: 'Some notes were not saved. Review failures before retrying.' Completion reports saved, skipped, and failed counts, not a blanket success. Importing never fetches image URLs; warn that HTTP(S) images may contact external hosts when later rendered. Announce progress and results without repeatedly stealing keyboard focus.

Preview and inspect declared 'Source author', 'Authorship', and 'Declaration source', including 'Owner-authored', 'Other author', and 'Unknown'. An explicit owner declaration can resolve a classification; it is recorded as a declaration, not verified identity. Absent or conflicting author metadata is visible for review, never inferred from archive membership. Explicit quotation attribution is preserved without implying endorsement.

## Acceptance criteria

1. Selecting files produces a non-writing preview; cancellation leaves source files, notes, collections, and conversations unchanged.
2. Ordinary Markdown without Glassbox frontmatter can be imported as a new note with a previewed title and stable mapping; ambiguous or malformed metadata is reported, not silently discarded.
3. A source publication or creation date is retained with its type and origin; missing dates remain unknown, separate from import time and Glassbox modification time.
4. The owner sees destination and conversion effects before confirming; originals are never overwritten, renamed, moved, or normalized automatically.
5. Re-importing an unchanged source is idempotent. Exact duplicates and potentially distinct same-title files are reported separately; titles alone never establish identity.
6. Changed sources produce a reviewable update/keep/skip decision. A newer timestamp alone cannot authorize overwriting existing edited notes, including on reconnect.
7. Imported tags and provenance exclusions survive a later body edit; frontmatter-only tags do not disappear through hashtag extraction.
8. Evidence references contain note identity, revision/content fingerprint, passage location, and typed date metadata. Editing or deleting a note invalidates dependent evidence rather than silently retargeting it. Preserve declared source author names and their provenance, plus an explicit owner-authored, other-author, or unknown classification based on source metadata or an explicit owner declaration. Archive membership alone never establishes owner authorship. Source declarations remain declarations, not verified identity. Preserve explicit quotation attribution where available; otherwise retain authorship uncertainty. Authorship metadata survives import retry, edits, and reconnect, and changes invalidate dependent evidence even when passage text is unchanged.
9. Excluded notes are omitted from Ask and future derived indexes; exclusion changes invalidate existing derived material. Manual reading remains available to the owner.
10. Per-file parse, permission, and quota failures remain visible; retry does not duplicate successful imports or label unsaved notes as durable. After partial failure, keep the preview decisions and show a per-file result list with a 'Retry failed files' action. Do not leave successfully persisted notes selected for retry. 'Close import' may dismiss the report without discarding durable successes; failed or pending items remain explicitly unsaved and are not represented as searchable imported evidence.
11. Folder disconnection/reconnection and localStorage fallback preserve the same consent and conflict rules; the UI clearly distinguishes pending, saved, and failed writes.
12. Persist evidence identity and invalidation atomically enough to fail closed after interruption: use note ID, content revision/fingerprint, authorship metadata revision, chunker version, locator convention, exact quoted span, and typed date and authorship provenance. A locator mismatch is stale or unavailable, never permission to highlight a similar passage. Authorship metadata changes invalidate downstream evidence even without text changes. Deletion, exclusion, and metadata invalidation survive restart and reconnect; stale replicas cannot silently resurrect deleted evidence or superseded attribution.

## Proposed technical seams

Introduce an import adapter before the existing required-frontmatter parser, a preview result model, a source-identity manifest, and shared revision-aware evidence types. Extend existing storage boundaries rather than bypassing debounced writes. Persist sufficient deletion/invalidation records across reconnects to prevent stale citations or deleted-note resurrection; this is not full content version history. Store provenance separately from editable prose and reconcile tags deliberately. Collections and conversations remain separate stores.

## Engineering delivery contract

Declare the locator convention (for example normalized text offsets plus an exact-span fingerprint) and test Unicode/line-ending transformations. A content fingerprint identifies a revision; it does not preserve old content or create a history service. If that revision is no longer retained, say so and link only to separately labeled current context. Persist conflict/deletion metadata with explicit revision checks rather than trusting a later wall-clock timestamp. Store declared author names, declaration origin (source metadata or explicit owner declaration), owner-authored/other-author/unknown classification, quotation attribution, and uncertainty as versioned evidence metadata, not identity verification. Surface conflicting declarations for review instead of guessing. Legacy unknown-author records remain eligible for ordinary search; missing metadata must not silently exclude them or imply owner authorship. Self-attribution questions clarify scope or explicitly disclose limitations, without silently converting an ordinary query into an owner-authored-only search. Authorship metadata changes increment evidence metadata revision and invalidate indexes, citations, evidence packets, generated answers, idea pairs, and rediscovery cards even when content fingerprints are unchanged. Import retry, edits, restart, and reconnect preserve declarations and prevent stale metadata from overwriting accepted revisions. Only durable accepted imports enter the searchable corpus. A denied or full backend can stop an import without promising that localStorage can hold a large archive. Source bytes, code, dataset, and model rights remain distinct; import consent grants no redistribution right.

## Validation and success measures

Use synthetic fixtures for Unicode names, duplicate bodies, identical titles, mixed date metadata, malformed YAML, excluded notes, denied folder access, partial writes, and reconnect conflicts. Proposed release target: zero original-file mutations, zero duplicate successful retries, and every failure attributable to a file or storage operation. Verify keyboard preview navigation and responsive status summaries. No private fixtures leave the device.

Exercise a crash between source save and index update, duplicate retry, Unicode passage locations, a stale reconnect replica after deletion, frontmatter-only tags after editing, and an unavailable historical revision. Use owner-authored, declared other-author, unknown-author, and explicitly attributed quotation fixtures through import retry, edits, restart, and reconnect, then retrieval, synthesis, and idea comparison under their later delivery gates. Include a metadata-only revision with unchanged passage text, conflicting declarations, and a stale reconnect replica; no consumer may retain superseded authorship. Legacy unknown-author fixtures remain discoverable in ordinary search, and quotation fixtures never imply endorsement. Neither fallback storage nor retry may report unsaved material as durable evidence.

## Delivery boundary

Deliver safe corpus access plus reusable evidence identity. Later temporal and model features must consume these provenance/exclusion contracts rather than inventing parallel metadata.

---

Previous: [AI milestone 02 — Retrieval evaluation](ai-02-retrieval-evaluation.md) · Next: [AI milestone 04 — Evidence across time](ai-04-evidence-across-time.md) · [All milestones](README.md#ai)
