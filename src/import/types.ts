// Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (D3, D6, D8)
import type { Note } from "../types";
import type {
  Authorship,
  AuthorshipClass,
  ImportRecord,
  TitleOrigin,
  TypedDate,
} from "../provenance/types";

export type CannotRead =
  "not-utf8" | "too-large" | "unreadable" | "not-markdown";

export interface SourceRecord {
  /** webkitRelativePath, or the name for a file picked on its own. */
  path: string;
  name: string;
  size: number;
  /** File.lastModified as ISO. Never used as a source date. */
  fileModified: string | null;
  /** SHA-256 of the raw bytes. */
  bytesFingerprint: string;
  readable: { ok: true; text: string } | { ok: false; reason: CannotRead };
  kind: "glassbox" | "markdown";
  glassboxNote?: Note;
  title: string;
  titleOrigin: TitleOrigin;
  /** Text after the front matter block, line endings converted to \n. */
  body: string;
  /** The block verbatim, delimiters excluded. */
  rawFrontMatter: string | null;
  frontMatterState: "none" | "parsed" | "partial" | "unclosed";
  metadataIssues: string[];
  tags: string[];
  sourceDate: TypedDate | null;
  otherDates: TypedDate[];
  declaredAuthors: string[];
  /** Only from an explicit `authorship:` key or the ai-generated tag. */
  sourceClassification: "owner" | "other" | null;
  /**
   * Declarations that contradict each other, e.g. `authorship: owner` on a
   * note tagged ai-generated. Not in the contract's SourceRecord: the
   * classification alone cannot say why it is null.
   */
  authorshipConflicts: string[];
  quotation: string | null;
  excluded: boolean;
  conversions: string[];
  /** Counted, never fetched. */
  remoteImages: number;
}

export type PreviewStatus =
  "Ready" | "Needs review" | "Excluded" | "Already imported" | "Cannot read";

export type ChangeAction = "update" | "keep" | "skip";

export interface PreviewRow {
  /** Stable key: the source's position in the selection. */
  key: string;
  source: SourceRecord;
  status: PreviewStatus;
  /** One line under the name: why the row has this status. */
  reason: string;
  /** Every reason that applies, for the detail panel. */
  reviewReasons: string[];
  selectable: boolean;
  selectedByDefault: boolean;
  /**
   * The id the note will be written under. Null for a new note, which gets
   * one when the plan is made, so the preview itself is deterministic.
   */
  noteId: string | null;
  /** The library note this row is about: already imported, or changed. */
  existingNote: { id: string; title: string } | null;
  /** Set when the source changed since it was imported (rule 6). */
  changed: {
    editedSinceImport: boolean;
    /** The note's tags or format differ from what the file would give it. */
    tagsOrFormatDiffer: boolean;
    /** The note is kept out of Ask now, whatever the file says. */
    keptOutOfAsk: boolean;
    /**
     * Why Update is not offered, or null when it is. An ordinary Markdown
     * file in the folder is changed only by editing its text (notes-04 D3).
     */
    updateLocked: string | null;
  } | null;
  /** A pending record for this path from an earlier run (rule 7). */
  pending: ImportRecord | null;
  /** Authorship as the source declares it, before any owner choice. */
  authorship: Authorship;
}

/** What the owner decided for one row in the preview. */
export interface RowChoice {
  selected: boolean;
  /** Null keeps what the source declared. */
  authorship: AuthorshipClass | null;
  keepOutOfAsk: boolean;
  /** Only for changed sources. */
  changeAction: ChangeAction;
}

export interface PlannedNote {
  row: PreviewRow;
  note: Note;
  record: ImportRecord;
  kind: "new" | "update";
}

export interface ImportPlan {
  importedAt: string;
  notes: PlannedNote[];
  /** Changed sources the owner chose Keep current for. */
  keepCurrent: { noteId: string; bytesFingerprint: string; path: string }[];
  skipped: { path: string; reason: string }[];
}

export type RowOutcome = "saved" | "skipped" | "failed" | "pending";

export interface ReportRow {
  path: string;
  outcome: RowOutcome;
  reason?: string;
  noteId?: string;
}

export interface ImportReport {
  rows: ReportRow[];
  counts: Record<RowOutcome, number>;
  /** The provenance commit before any write failed: nothing was saved. */
  aborted: boolean;
  /** Kept so Retry failed files can re-run exactly those rows. */
  plan: ImportPlan;
}
