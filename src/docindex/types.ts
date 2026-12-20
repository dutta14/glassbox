// Contract: specs/roadmap-architecture/editor-03-document-index.md (D5, D8, D13, D15)
import type { FileDiagnostic } from "../document/types";
import type { OutgoingLink } from "../document/linkExtract";
import type { Note } from "../types";

export type { OutgoingLink };

/** Bumped whenever the extraction rules change; older rows are stale. */
export const EXTRACTOR_VERSION = 1;

export interface IndexedHeading {
  text: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  /** 1-based line in the full document, front matter included. */
  line: number;
  /** UTF-16 offset of the heading line in the LF-normalised full document. */
  offset: number;
  slug: string | null;
}

/** Everything one committed document contributes. Never any body text. */
export interface Row {
  key: string;
  noteId: string;
  /** Null for a browser record. */
  path: string | null;
  /** The committed revision this row was derived from. */
  revision: string;
  extractor: number;
  title: string;
  aliases: string[];
  frontMatterTags: string[];
  bodyTags: string[];
  headings: IndexedHeading[];
  links: OutgoingLink[];
  truncated?: true;
}

export type NotIndexedReason =
  "too-large" | "not-utf8" | "unreadable" | "front-matter" | "derive-failed";

export interface NotIndexed {
  key: string;
  path: string | null;
  reason: NotIndexedReason;
  /** Set for derive failures, so an unchanged document is not retried. */
  revision?: string;
  extractor?: number;
}

export type IndexState =
  "idle" | "building" | "ready" | "stale" | "memory-only";

export interface IndexStatus {
  state: IndexState;
  done: number;
  total: number;
  notIndexed: number;
  /** A user-started rebuild is running and can be cancelled. */
  rebuilding: boolean;
  /** Writes go to IndexedDB; false once the session fell back to memory. */
  durable: boolean;
}

export interface Pending {
  state: "pending";
}

/**
 * What the store decorator emits after a store promise resolves (D8). `at`
 * is when it resolved. `seq` orders events from one counter: a snapshot takes
 * it when `list()` starts, a write when it resolves. A listing can only
 * reflect writes that resolved before it started, so a higher `seq` always
 * wins, and a write that lands mid-listing beats that listing's older bytes
 * whichever arrives first ("dirty wins", as in `useNotes` reconcile).
 */
export type CommitEvent =
  | {
      type: "snapshot";
      scope: string;
      seq: number;
      at: number;
      notes: readonly Note[];
      diagnostics: readonly FileDiagnostic[];
    }
  | {
      type: "upsert";
      scope: string;
      seq: number;
      at: number;
      note: Note;
      /** The revision the store reported writing, when it did. */
      revision?: string;
    }
  | {
      type: "remove";
      scope: string;
      seq: number;
      at: number;
      noteId?: string;
      /** Remove this key exactly (a rename that took the old file away). */
      key?: string;
    };
