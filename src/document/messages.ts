// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D2, D7)
import type { DiagnosticCode, DocumentSource } from "./types";

export const METADATA_UNREADABLE =
  "Metadata could not be read. Source was kept unchanged.";
export const METADATA_NEEDS_REVIEW =
  "This metadata needs review before it can be changed here.";

/** A malformed, partial, duplicate-key or oversized front matter block (D2). */
export const isBlockProblem = (code: DiagnosticCode): boolean =>
  code.startsWith("front-matter-");

export const hasMetadataProblem = (source: DocumentSource): boolean =>
  source.diagnostics.some((d) => isBlockProblem(d.code));

/**
 * Whether a Markdown document's title and tags can be changed as metadata
 * transactions (Notes 05 D9.2): a parsed block, or none, and no block problem.
 */
export const metadataPatchable = (source: DocumentSource): boolean => {
  if (hasMetadataProblem(source)) return false;
  const state =
    source.frontMatterState ?? (source.rawFrontMatter ? "parsed" : null);
  return state === null || state === "parsed";
};

/**
 * Why a document's title and tags cannot be edited here, or null. A legacy
 * note and a patchable Markdown document have none (Notes 05 D9.9).
 */
export const lockedReason = (
  source: DocumentSource | undefined,
): string | null =>
  !source?.metadataLocked || metadataPatchable(source)
    ? null
    : METADATA_NEEDS_REVIEW;

/** "Title from first heading", or null when the title is the front matter's own. */
export const titleSourceLabel = (source: DocumentSource): string | null =>
  source.titleSource === "first heading"
    ? "Title from first heading"
    : source.titleSource === "file name"
      ? "Title from file name"
      : null;

/** The editor's description of a read-only title. */
export const titleDescription = (source: DocumentSource): string =>
  source.titleSource === "first heading"
    ? "Title from first heading — edit the heading in the text."
    : source.titleSource === "file name"
      ? "Title from file name — rename the file outside Glassbox to change it."
      : source.titleSource === "front matter"
        ? "Title from front matter — edit the file's front matter outside Glassbox."
        : "Untitled — add a heading in the text to give it a title.";
