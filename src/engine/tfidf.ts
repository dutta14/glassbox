import type { Chunk, Note, ScoredChunk } from "../types";
import {
  contentRevision,
  fingerprint,
  normaliseLineEndings,
} from "../provenance/evidence";
import { tokenize } from "./tokenize";

interface Paragraph {
  text: string;
  locator: { start: number; end: number } | undefined;
}

/* The locator convention, "para-v1": UTF-16 offsets into the body after
   CRLF and CR became LF, covering the paragraph's own characters before
   whitespace was collapsed. Line endings are normalised before splitting, so
   a CRLF body chunks exactly like its LF copy. */
const paragraphsOf = (note: Note): Paragraph[] => {
  const body = normaliseLineEndings(note.body);
  const found: Paragraph[] = [];
  const separator = /\n{2,}/g;
  let start = 0;
  const take = (end: number) => {
    const raw = body.slice(start, end);
    const text = raw.replace(/[ \t]+/g, " ").trim();
    if (!text) return;
    const lead = raw.length - raw.trimStart().length;
    found.push({
      text,
      locator: { start: start + lead, end: start + raw.trimEnd().length },
    });
  };
  for (const match of body.matchAll(separator)) {
    take(match.index);
    start = match.index + match[0].length;
  }
  take(body.length);
  return found.length > 0 ? found : [{ text: note.title, locator: undefined }];
};

/**
 * Splits a note into paragraph-sized chunks so retrieval points at a passage,
 * not a whole note. Each chunk carries the identity a citation needs to be
 * checked later: the note's content revision, its authorship metadata
 * revision, the chunker version, where the passage sits and a hash of it.
 */
export const chunkNote = (note: Note, metaRevision = 0): Chunk[] => {
  const revision = contentRevision(note);
  return paragraphsOf(note).map(({ text, locator }, position) => ({
    noteId: note.id,
    noteTitle: note.title,
    position,
    text,
    revision,
    metaRevision,
    chunker: "para-v1",
    ...(locator ? { locator } : {}),
    spanHash: fingerprint(text),
  }));
};

export interface TfIdfIndex {
  chunks: Chunk[];
  vectors: Map<string, number>[];
  idf: Map<string, number>;
  size: number;
}

const termFrequencies = (terms: readonly string[]): Map<string, number> => {
  const tf = new Map<string, number>();
  for (const term of terms) tf.set(term, (tf.get(term) ?? 0) + 1);
  return tf;
};

export const buildIndex = (
  notes: Note[],
  metaRevisionOf: (noteId: string) => number = () => 0,
): TfIdfIndex => {
  const chunks = notes.flatMap((note) =>
    chunkNote(note, metaRevisionOf(note.id)),
  );
  // The note title is folded into each chunk's scoring text so a note titled
  // "Postgres indexing" still matches a postgres query when the body never
  // repeats the word. chunk.text stays clean for display.
  const chunkTerms = chunks.map((chunk) =>
    tokenize(`${chunk.noteTitle} ${chunk.text}`),
  );

  const documentFrequency = new Map<string, number>();
  for (const terms of chunkTerms) {
    for (const term of new Set(terms)) {
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    }
  }

  const total = chunks.length;
  const idf = new Map<string, number>();
  for (const [term, df] of documentFrequency) {
    // Smoothed IDF keeps the value positive even for a term present in every chunk.
    idf.set(term, Math.log((total + 1) / (df + 1)) + 1);
  }

  const vectors = chunkTerms.map((terms) => {
    const tf = termFrequencies(terms);
    const vector = new Map<string, number>();
    let norm = 0;
    for (const [term, count] of tf) {
      const weight = (1 + Math.log(count)) * (idf.get(term) ?? 0);
      vector.set(term, weight);
      norm += weight * weight;
    }
    norm = Math.sqrt(norm);
    if (norm > 0)
      for (const [term, weight] of vector) vector.set(term, weight / norm);
    return vector;
  });

  return { chunks, vectors, idf, size: total };
};

const queryVector = (
  terms: readonly string[],
  idf: Map<string, number>,
): Map<string, number> => {
  const tf = termFrequencies(terms);
  const vector = new Map<string, number>();
  let norm = 0;
  for (const [term, count] of tf) {
    const weight = (1 + Math.log(count)) * (idf.get(term) ?? 0);
    if (weight === 0) continue;
    vector.set(term, weight);
    norm += weight * weight;
  }
  norm = Math.sqrt(norm);
  if (norm > 0)
    for (const [term, weight] of vector) vector.set(term, weight / norm);
  return vector;
};

export interface SearchFilter {
  /**
   * Only chunks from these notes are scored. Applied before the top-k cut, so
   * a note outside the scope can never take a slot from one inside it.
   */
  noteIds?: ReadonlySet<string>;
}

export const search = (
  index: TfIdfIndex,
  query: string,
  topK = 5,
  filter: SearchFilter = {},
): ScoredChunk[] => searchTerms(index, tokenize(query), topK, filter);

/** search() over terms that are already tokenized. */
export const searchTerms = (
  index: TfIdfIndex,
  terms: readonly string[],
  topK = 5,
  filter: SearchFilter = {},
): ScoredChunk[] => {
  if (terms.length === 0 || index.size === 0) return [];
  const uniqueQueryTerms = new Set(terms);

  const qv = queryVector(terms, index.idf);
  if (qv.size === 0) return [];

  const scored: ScoredChunk[] = [];
  const allowed = filter.noteIds;
  index.vectors.forEach((vector, i) => {
    if (allowed && !allowed.has(index.chunks[i].noteId)) return;
    let score = 0;
    const matched: string[] = [];
    // Iterate the query vector, not the document: queries are short, so this
    // is O(query terms) per chunk instead of O(chunk terms).
    for (const [term, weight] of qv) {
      const docWeight = vector.get(term);
      if (docWeight === undefined) continue;
      score += weight * docWeight;
      matched.push(term);
    }
    if (score > 0) {
      scored.push({
        ...index.chunks[i],
        score,
        matchedTerms: matched,
        // Cosine similarity alone cannot tell "1 of 5 query words matched
        // strongly" from "5 of 5 matched". Coverage exposes that difference so
        // the router can reject a confident-looking but mostly irrelevant hit.
        coverage: matched.length / uniqueQueryTerms.size,
      });
    }
  });

  return scored
    .sort((a, b) => b.score - a.score || a.noteTitle.localeCompare(b.noteTitle))
    .slice(0, topK);
};
