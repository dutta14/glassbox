// Contract: specs/roadmap-architecture/editor-03-document-index.md (Validation)
import { noteFromEnvelope, readEnvelope } from "../document/envelope";
import type { Note } from "../types";

/** A folder document as the folder store would load it from `text`. */
export const folderNote = (path: string, text: string, id = path): Note =>
  noteFromEnvelope(readEnvelope(path, text, false, "print"), id, "source", 0);
