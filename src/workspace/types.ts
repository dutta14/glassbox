// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md

export const WORKSPACE_SCHEMA = 1;

export interface WorkspaceManifest {
  schema: 1;
  workspaceId: string;
  /** May be "" (Notes 03 D3); shown through displayName. */
  name: string;
  createdAt: string;
  /** Optional and never validated on read: a hand edit must not make a workspace unopenable (Notes 03 D3). */
  tagline?: unknown;
  /** Unknown keys are kept on rewrite. */
  [unknown: string]: unknown;
}

export type ManifestStatus =
  | { kind: "ok"; manifest: WorkspaceManifest }
  | { kind: "missing" }
  /** `empty` marks a file with no content at all, which is what a write that failed after creating it leaves. */
  | { kind: "malformed"; detail: string; empty?: boolean }
  | { kind: "unsupported"; schema: unknown }
  | { kind: "unreadable"; detail: string };

export type SourceId =
  "folder" | "browser-notes" | "browser-collections" | "browser-conversations";

export type BrowserSourceId = Exclude<SourceId, "folder">;

export const BROWSER_SOURCES: readonly BrowserSourceId[] = [
  "browser-notes",
  "browser-collections",
  "browser-conversations",
];

export type ItemKind = "note" | "collection" | "conversation";

/** The structure of a collection, shown in the preview and kept verbatim. */
export interface CollectionDetail {
  chapterIds: string[];
  unnumberedIds: string[];
  stories: { startsAt: string; title: string }[];
}

export interface ItemRef {
  sourceId: SourceId;
  kind: ItemKind;
  id: string;
  title: string;
  /** Where it was found: a relative file path, or a localStorage key with an index. */
  path: string;
  checksum: string;
  bytes: number;
  /** e.g. "notes/walks-footbridge.md" or "localStorage glassbox.notes.v1[2]". */
  provenance: string;
  /** Markers the preview shows and adoption preserves, e.g. "tag: ai-generated". */
  annotations: string[];
  collection?: CollectionDetail;
  /** A conversation already stamped for a workspace. */
  claimedWorkspaceId?: string;
}

export interface CorruptRecord {
  sourceId: SourceId;
  path: string;
  reason: string;
}

export interface UnresolvedRelationship {
  sourceId: SourceId;
  fromKind: "collection" | "conversation";
  fromId: string;
  missingNoteId: string;
  /** e.g. "chapterIds[3]", "stories[1].startsAt", "messages[4].answer.sources[0]". */
  where: string;
}

/** Every note id a collection or conversation points at, resolved or not. */
export interface NoteReference {
  sourceId: SourceId;
  fromKind: "collection" | "conversation";
  fromId: string;
  noteId: string;
  where: string;
}

export interface RawPayload {
  /** A folder file's relative path, or a localStorage key. */
  path: string;
  contents: string;
  /** `base64` when the file was not valid UTF-8 and `contents` is its bytes. */
  encoding?: "utf8" | "base64";
}

export interface SourceInventory {
  sourceId: SourceId;
  label: string;
  /** False only when the source could not be read at all (disabled storage). */
  available: boolean;
  items: ItemRef[];
  corrupt: CorruptRecord[];
  unresolved: UnresolvedRelationship[];
  /** Every reference, so a plan can tell which ones adoption would rebind. */
  references: NoteReference[];
  /** Over every raw payload, so an edit to a corrupt file is noticed too. */
  checksum: string;
  rawPayloads: RawPayload[];
}

export interface Conflict {
  id: string;
  /** The colliding record id. For collections and conversations it is their own id. */
  noteId: string;
  kind: ItemKind;
  between: SourceId[];
}

export type Decision = "adopt" | "export" | "leave";
export type ConflictResolution = "keep-existing" | "keep-both";

export interface AdoptionPlan {
  destinationWorkspaceId: string;
  decisions: Partial<Record<BrowserSourceId, Decision>>;
  conflictResolutions: Record<string, ConflictResolution>;
}

export interface PlanBlock {
  code:
    | "undecided-source"
    | "unresolved-conflict"
    | "corrupt-in-adopted-source"
    | "ambiguous-relationship"
    | "no-backup"
    | "backup-unverified";
  sourceId?: SourceId;
  message: string;
}

export type FsErrorKind = "denied" | "quota" | "other";

/** Reads and writes that were refused by the browser, not by this code. */
export class WorkspaceAccessError extends Error {
  readonly code: "denied" | "unreadable";
  constructor(code: "denied" | "unreadable", message: string) {
    super(message);
    this.name = "WorkspaceAccessError";
    this.code = code;
  }
}

export const errorName = (error: unknown): string =>
  typeof error === "object" && error !== null && "name" in error
    ? String((error as { name: unknown }).name)
    : "";

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export const isNotFound = (error: unknown): boolean =>
  errorName(error) === "NotFoundError";

export const classifyFsError = (error: unknown): FsErrorKind => {
  const name = errorName(error);
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (
    name === "QuotaExceededError" ||
    /quota|no space|disk full/i.test(errorMessage(error))
  ) {
    return "quota";
  }
  return "other";
};
