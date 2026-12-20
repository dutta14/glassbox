// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D2, D7)
import type { DiagnosticCode, DocumentSource } from "./types";

export const METADATA_UNREADABLE =
  "Metadata could not be read. Source was kept unchanged.";
export const METADATA_LATER =
  "Editing this document's metadata arrives in a later milestone.";

/** A malformed, partial, duplicate-key or oversized front matter block (D2). */
export const isBlockProblem = (code: DiagnosticCode): boolean =>
  code.startsWith("front-matter-");

export const hasMetadataProblem = (source: DocumentSource): boolean =>
  source.diagnostics.some((d) => isBlockProblem(d.code));

/** Why a document's title, tags and format cannot be edited here, or null. */
export const lockedReason = (
  source: DocumentSource | undefined,
): string | null =>
  !source?.metadataLocked
    ? null
    : hasMetadataProblem(source)
      ? METADATA_UNREADABLE
      : METADATA_LATER;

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
