// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D5, link policy)
import { createContext } from "react";
import type { Note } from "../types";

/** The id of the loaded document at a path inside notes/, or null. */
export type ResolveDocument = (path: string) => string | null;

export const noDocuments: ResolveDocument = () => null;

/**
 * Lets a rendered link reach the note it names without every reading surface
 * being handed the library. Paths match exactly as the directory lists them.
 */
export const DocumentLinksContext = createContext<ResolveDocument>(noDocuments);

export const documentResolver = (notes: readonly Note[]): ResolveDocument => {
  const byPath = new Map<string, string>();
  for (const note of notes)
    if (note.source && !byPath.has(note.source.path))
      byPath.set(note.source.path, note.id);
  return byPath.size === 0 ? noDocuments : (path) => byPath.get(path) ?? null;
};
