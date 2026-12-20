import type { Note } from "../../src/types.ts";
import type { Selection } from "./adapter.ts";

/**
 * Criterion 11: machine-checkable citation validity, kept apart from support.
 * A citation is valid when its note id resolves in the corpus and its quote
 * occurs verbatim in that note's title or body. Runs of spaces and tabs are
 * collapsed on both sides first, because the engine collapses them when it
 * cuts a note into passages. A valid citation says nothing about whether the
 * passage supports an answer; only an adjudicated human label does.
 */
export type CitationProblem =
  "unknown note id" | "quote not in note" | "empty quote";

export interface CitationCheck {
  valid: boolean;
  problem: CitationProblem | null;
}

const collapse = (text: string): string => text.replace(/[ \t]+/g, " ").trim();

export const checkCitation = (
  selection: Selection,
  notesById: ReadonlyMap<string, Note>,
): CitationCheck => {
  const note = notesById.get(selection.noteId);
  if (!note) return { valid: false, problem: "unknown note id" };
  const quote = collapse(selection.quote);
  if (quote === "") return { valid: false, problem: "empty quote" };
  const found =
    collapse(note.body).includes(quote) || collapse(note.title).includes(quote);
  return found
    ? { valid: true, problem: null }
    : { valid: false, problem: "quote not in note" };
};
