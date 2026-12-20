// Contract: specs/roadmap-architecture/editor-03-document-index.md (D17)
import type { NotIndexedReason } from "../docindex/types";

export const INDEX_COPY = {
  title: "Index",
  intro:
    "Headings, links, tags and aliases, kept in this browser for this workspace only. Never written into your folder. Delete it and lose nothing.",
  starting: "Index starting…",
  building: (done: number, total: number) =>
    `Indexing ${done.toLocaleString()} of ${total.toLocaleString()} documents`,
  ready: "Index ready",
  readyDetail: (total: number, notIndexed: number) =>
    `${total.toLocaleString()} ${total === 1 ? "document" : "documents"}` +
    (notIndexed > 0 ? `, ${notIndexed.toLocaleString()} not indexed` : ""),
  stale: "Index out of date. Updating…",
  memoryOnly:
    "Index could not be saved. Links work, but suggestions may be slower.",
  rebuild: "Rebuild index",
  confirm:
    "Rebuilding replaces the index only. Your documents are not changed.",
  cancel: "Cancel",
  cancelRebuild: "Cancel rebuild",
  notIndexed: "Not indexed",
  excluded: "Excluded path prefixes",
  none: "none",
  editExcluded: "Edit excluded prefixes",
  excludedLabel: "One prefix per line",
  save: "Save",
  reasons: {
    "too-large": "Larger than 5 MiB",
    "not-utf8": "Not UTF-8 text",
    unreadable: "Could not be read",
    "front-matter": "Frontmatter could not be parsed",
    "derive-failed": "Could not be indexed",
  } satisfies Record<NotIndexedReason, string>,
} as const;
