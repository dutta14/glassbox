// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D6, D7)
//
// Everything the "Some files need attention" panel lists, grouped by file.
// Pure, so the rail can count it without loading the panel.

import type { Note } from "../types";
import type { LoadReport } from "../storage/types";
import type { Diagnostic, FileDiagnostic } from "./types";

export interface Problem {
  message: string;
  /** "line 3, column 1" or "byte 120", when the problem has a place. */
  location: string | null;
}

export interface ProblemFile {
  path: string;
  /** The note this file loaded as, or null for a file that did not load. */
  noteId: string | null;
  problems: Problem[];
}

export interface DocumentProblemsReport {
  files: ProblemFile[];
  otherIgnored: number;
  notice: string | null;
}

const locate = (d: Diagnostic | FileDiagnostic): string | null => {
  if ("line" in d && d.line !== undefined) {
    return d.column !== undefined
      ? `line ${d.line}, column ${d.column}`
      : `line ${d.line}`;
  }
  if (d.byteOffset !== undefined) return `byte ${d.byteOffset}`;
  return null;
};

const byPath = (a: ProblemFile, b: ProblemFile): number =>
  a.path < b.path ? -1 : a.path > b.path ? 1 : 0;

export const collectProblems = (
  notes: readonly Note[],
  report: LoadReport | null,
): DocumentProblemsReport => {
  const files: ProblemFile[] = [];
  for (const diagnostic of report?.files ?? []) {
    files.push({
      path: diagnostic.path,
      noteId: null,
      problems: [{ message: diagnostic.message, location: locate(diagnostic) }],
    });
  }
  for (const note of notes) {
    const source = note.source;
    if (!source || source.diagnostics.length === 0) continue;
    files.push({
      path: source.path,
      noteId: note.id,
      problems: source.diagnostics.map((d) => ({
        message: d.message,
        location: locate(d),
      })),
    });
  }
  files.sort(byPath);
  return {
    files,
    otherIgnored: report?.otherIgnored ?? 0,
    notice: report?.notice ?? null,
  };
};

/** The rail line's number: files, not individual problems. */
export const problemCount = (report: DocumentProblemsReport): number =>
  report.files.length;

export const attentionLabel = (count: number): string =>
  `Some files need attention (${count})`;

export const attentionAnnouncement = (count: number): string =>
  count === 1 ? "1 file needs attention" : `${count} files need attention`;
