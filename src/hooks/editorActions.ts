// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D7.2, D13, D14)
/* What the editor does only when asked: copy, download, keep a draft and
   suggest a file name. Loaded on first use (D18.5). */
import { slugify } from "../storage/markdown";
import type { RecoveryDraft, WorkspaceDb } from "../storage/workspaceDb";
import type { Note } from "../types";
import type { UnsavedNote } from "./useNotes";

const baseName = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1);

/* The first heading, else the title, else untitled (D7.2). */
export const suggestedFileName = (note: Note): string => {
  const heading = /^#{1,6}[ \t]+(.+?)[ \t#]*$/m.exec(note.body)?.[1];
  const base = (heading ?? note.title).trim();
  return `${base ? slugify(base) : "untitled"}.md`;
};

/* What Copy Markdown and Download put out: the buffer for a new document,
   the file as it would be saved for a named one, front matter kept (D13.3). */
export const markdownOf = (note: Note): string => {
  const source = note.source;
  if (source?.kind !== "markdown" || !source.rawFrontMatter) return note.body;
  return `${source.rawFrontMatter}${source.gap ?? "\n"}${note.body}`;
};

export const copyMarkdown = async (note: Note): Promise<boolean> => {
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (!clipboard) return false;
  try {
    await clipboard.writeText(markdownOf(note));
    return true;
  } catch {
    return false;
  }
};

export const downloadMarkdown = (note: Note): void => {
  const blob = new Blob([markdownOf(note)], {
    type: "text/markdown;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = note.source
    ? baseName(note.source.path)
    : suggestedFileName(note);
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
};

export interface KeepDraftInput {
  note: Note;
  /** A new document: no file, so no base revision (D14.1). */
  fresh: boolean;
  unsaved: UnsavedNote | undefined;
  workspaceDb?: () => Promise<WorkspaceDb | null>;
  workspaceId: string;
  workspaceName: string;
}

/* The Notes 02 recovery draft, schema 1 (D14). False when it was not kept. */
export const keepDraft = async ({
  note,
  fresh,
  unsaved,
  workspaceDb,
  workspaceId,
  workspaceName,
}: KeepDraftInput): Promise<boolean> => {
  const db = workspaceDb ? await workspaceDb().catch(() => null) : null;
  if (!db) return false;
  const draft: RecoveryDraft = {
    schema: 1,
    workspaceId,
    noteId: note.id,
    workspaceName,
    title: note.title,
    body: note.body,
    format: note.format ?? "prose",
    baseRevision: fresh
      ? null
      : (unsaved?.savedRevision ?? note.source?.revision ?? null),
    baseUpdatedAt: Date.parse(
      (fresh ? null : unsaved?.savedUpdatedAt) ?? note.updatedAt,
    ),
    savedAt: new Date().toISOString(),
  };
  try {
    await db.putDrafts([draft]);
    return true;
  } catch (error) {
    console.error("Failed to keep a draft", error);
    return false;
  }
};
