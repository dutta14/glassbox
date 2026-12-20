// Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (D4)

/**
 * Where an imported note came from, kept apart from the note itself. The note
 * stays ordinary editable prose; this is the record of what the source said
 * and what the owner decided about it, written as one document per workspace.
 */

/** A date as the source declared it. The type and origin are part of it. */
export interface TypedDate {
  /** ISO instant. A day-precision date is stored at 12:00 local time. */
  value: string;
  type: "published" | "created" | "modified";
  /** Where it was read, e.g. "front matter" or "Glassbox file". */
  origin: string;
  precision: "day" | "instant";
}

export type AuthorshipClass = "owner" | "other" | "unknown";

/**
 * Who wrote a note, as declared. A declaration is recorded, never verified:
 * nothing here establishes identity, and archive membership never sets it.
 */
export interface Authorship {
  classification: AuthorshipClass;
  /** As written in the source, never normalised. */
  declaredAuthors: string[];
  origin: "source metadata" | "owner declaration" | "none";
  /** e.g. 'authorship: owner, but tagged ai-generated'. */
  conflicts: string[];
  quotation: string | null;
  /** Starts at 1, +1 on any change to this object. Evidence pins it. */
  metaRevision: number;
}

export type TitleOrigin =
  "glassbox" | "front matter" | "first heading" | "file name";

export interface ImportRecord {
  noteId: string;
  state: "pending" | "saved";
  source: {
    path: string;
    name: string;
    size: number;
    bytesFingerprint: string;
    fileModified: string | null;
  };
  /** Glassbox's own time. Never shown as a source date. */
  importedAt: string;
  /** Content fingerprint of the note as written, or as planned while pending. */
  importedRevision: string;
  sourceDate: TypedDate | null;
  otherDates: TypedDate[];
  titleOrigin: TitleOrigin;
  rawFrontMatter: string | null;
  metadataIssues: string[];
  conversions: string[];
  /** Source revisions the owner already decided on with Keep current. */
  seenSourceFingerprints: string[];
  authorship: Authorship;
  /**
   * Set only while an Update note is pending: the record it replaces. A
   * failed or interrupted update restores it, so the note keeps the
   * provenance it actually has.
   */
  previous?: ImportRecord;
}

export interface Tombstone {
  noteId: string;
  revision: string;
  metaRevision: number;
  deletedAt: string;
}

export interface ProvenanceDoc {
  schema: 1;
  /** Incremented on every commit. Wall-clock time never orders two documents. */
  revision: number;
  workspaceId?: string;
  records: Record<string, ImportRecord>;
  tombstones: Tombstone[];
  /** Unknown keys are kept on rewrite. */
  [unknown: string]: unknown;
}

export type EvidenceStatus =
  "current" | "changed" | "deleted" | "excluded" | "legacy";

/** What indexing needs to know about a note's authorship. */
export interface AuthorshipInfo {
  classification: AuthorshipClass;
  metaRevision: number;
}

export const emptyProvenance = (workspaceId?: string): ProvenanceDoc => ({
  schema: 1,
  revision: 0,
  ...(workspaceId === undefined ? {} : { workspaceId }),
  records: {},
  tombstones: [],
});
