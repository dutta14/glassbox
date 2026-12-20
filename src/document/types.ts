// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D1, D2, D6)
import type { TypedDate } from "../provenance/types";

export type DiagnosticCode =
  | "front-matter-unclosed"
  | "front-matter-partial"
  | "front-matter-duplicate-key"
  | "front-matter-too-large"
  | "title-not-text"
  | "date-unreadable"
  | "authorship-invalid"
  | "duplicate-id";

export interface Diagnostic {
  code: DiagnosticCode;
  message: string;
  line?: number;
  column?: number;
  byteOffset?: number;
}

export type TitleSource =
  "front matter" | "first heading" | "file name" | "untitled";

export type NewlineStyle = "lf" | "crlf" | "mixed";

/** What the app knows about a document read from a folder. Never serialised. */
export interface DocumentSource {
  path: string;
  kind: "glassbox" | "markdown";
  titleSource: TitleSource;
  diagnostics: Diagnostic[];
  metadataLocked: boolean;
  rawFrontMatter: string | null;
  revision: string;
  idOrigin: "source" | "registry";
  /** How a changed body is written back (D3). */
  newline: NewlineStyle;
  /** `authorship` in the front matter. Only `owner` makes a document owner-authored. */
  declaredAuthorship: "owner" | "other" | null;
  /** The complete decoded original, front matter included, for "Show source". */
  text: string;
  /**
   * Every readable typed date the front matter declared (AI 04 D2), whatever
   * became createdAt. Absent for a Glassbox file. Never written back.
   */
  sourceDates?: TypedDate[];
  /** Notes 05: the file began with a BOM (D10, the footer). */
  bom?: boolean;
  /** Notes 05: the front matter block's state, null when there is none (D9.2). */
  frontMatterState?:
    "parsed" | "partial" | "unclosed" | "duplicate-keys" | null;
  /** Notes 05: the line endings between the front matter and the body. */
  gap?: string;
  /**
   * Notes 05 D11: the tags the front matter declares, provenance tags included,
   * without the body's hashtags. Changed only by a metadata transaction.
   */
  storedTags?: string[];
}

/** A file that could not be loaded at all (D6). */
export interface FileDiagnostic {
  path: string;
  code: "not-utf8" | "too-large" | "unreadable";
  message: string;
  byteOffset?: number;
}
