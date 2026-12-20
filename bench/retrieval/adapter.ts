import { createIndex, rankScoped, route } from "../../src/engine/router.ts";
import type { TfIdfIndex } from "../../src/engine/tfidf.ts";
import { COPY } from "../../src/engine/copy.ts";
import type { Note, ScoredChunk } from "../../src/types.ts";

/**
 * The seam every retrieval approach plugs into. Later adapters (BM25, dense,
 * synthesis) implement the same interface, so historical metrics are never
 * redefined to fit a new approach.
 */
export interface RankedItem {
  noteId: string;
  /** `<noteId>#<paragraph position>`, or null when the adapter lists notes. */
  chunkId: string | null;
  /** Null when the adapter ranks without a score (a dated list). */
  score: number | null;
}

export interface Selection {
  noteId: string;
  chunkId: string | null;
  /** The exact text the adapter presents as the answer. */
  quote: string;
}

export interface Retrieval {
  ranked: RankedItem[];
  /** A passage answer: the one passage presented. Null for a list or a refusal. */
  selected: Selection | null;
  /**
   * A list answer: every note presented, in order, each cited by the text
   * shown for it (its title). Empty for a passage answer or a refusal. A list
   * is evaluated as a list; no single item stands in for the answer.
   */
  listed: Selection[];
  /** True when the adapter presented nothing from the notes. */
  refused: boolean;
  /** The adapter's own route name, for diagnosis only. */
  route: string;
}

export interface RetrievalCorpus {
  notes: readonly Note[];
  /** How many ranked chunks to return. */
  rankDepth: number;
}

/** What an adapter's preparation computed, so a model run is reproducible. */
export interface PrepareReport {
  embedderId: string;
  /** sha256 over every passage and query vector's Float32 bytes, in a fixed order. */
  vectorChecksum: string;
  passages: number;
  queries: number;
  ms: number;
}

export interface RetrievalAdapter {
  name: string;
  revision: string;
  description: string;
  retrieve: (query: string, corpus: RetrievalCorpus, now: Date) => Retrieval;
  /**
   * Optional async work before any retrieve (AI 05): a dense adapter embeds
   * every passage and query here, so `retrieve` stays synchronous. `now`
   * fixes how each question is interpreted, which decides the text embedded.
   */
  prepare?: (
    corpus: RetrievalCorpus,
    queries: readonly string[],
    now: Date,
  ) => Promise<PrepareReport>;
}

export const chunkIdOf = (chunk: Pick<ScoredChunk, "noteId" | "position">) =>
  `${chunk.noteId}#${chunk.position}`;

const indexes = new WeakMap<readonly Note[], TfIdfIndex>();

/** One index per corpus. createIndex is pure, so caching changes nothing. */
export const indexFor = (notes: readonly Note[]): TfIdfIndex => {
  const cached = indexes.get(notes);
  if (cached) return cached;
  const built = createIndex([...notes]);
  indexes.set(notes, built);
  return built;
};

/**
 * A recent or tag answer is a list of `Title (date)` lines. Map each line
 * back to its note by title, in the order shown.
 */
export const listedNotes = (text: string, notes: readonly Note[]): Note[] => {
  const byLength = [...notes].sort((a, b) => b.title.length - a.title.length);
  return text
    .split("\n")
    .map((line) => byLength.find((n) => line.startsWith(`${n.title} (`)))
    .filter((n): n is Note => n !== undefined);
};

/**
 * The current engine, unchanged: `createIndex` then `route`, with a fixed
 * `now`. The answer's `kind` decides how it is read, never its copy:
 *
 * - `passages`: the selected passage is `answer.sources[0]`.
 * - `clarify-meaning`, `no-match`: nothing is presented as the answer, so
 *   both are refusals. A clarification shows candidates for the reader to
 *   choose between; it does not claim any of them answers the question.
 * - `clarify-date`, `command`: nothing was searched. A refusal with no
 *   ranking.
 * - `list` ("what did I write yesterday", tag questions): the ranking is the
 *   listed notes in order, and the answer is the whole list, each item cited
 *   by its title.
 *
 * For the searched kinds, the ranking is the engine's own `rankScoped` over
 * the same index and the same scope (date, tag, meaning terms) to
 * `rankDepth` chunks, so a supporting passage ranked below the five that
 * `route` judges is still visible as missed.
 */
export const createTfidfRouterAdapter = (
  revision: string,
): RetrievalAdapter => ({
  name: "tfidf",
  revision,
  description:
    "TF-IDF router: src/engine createIndex + route, unchanged, GATE minScore 0.15 / minCoverage 0.5",
  retrieve: (query, corpus, now) => {
    const index = indexFor(corpus.notes);
    const answer = route(query, [...corpus.notes], index, now);
    const kind = answer.kind ?? "passages";
    const request = answer.request;

    if (kind === "list") {
      const listed =
        answer.text === COPY.recentEmpty
          ? []
          : listedNotes(answer.text, corpus.notes);
      return {
        ranked: listed.map((n) => ({
          noteId: n.id,
          chunkId: null,
          score: null,
        })),
        selected: null,
        listed: listed.map((n) => ({
          noteId: n.id,
          chunkId: null,
          quote: n.title,
        })),
        refused: listed.length === 0,
        route: kind,
      };
    }

    if (kind === "command" || kind === "clarify-date" || !request) {
      return {
        ranked: [],
        selected: null,
        listed: [],
        refused: true,
        route: kind,
      };
    }

    const ranked = rankScoped(
      request,
      corpus.notes,
      index,
      corpus.rankDepth,
    ).map((c) => ({
      noteId: c.noteId,
      chunkId: chunkIdOf(c),
      score: c.score,
    }));
    const top = kind === "passages" ? answer.sources[0] : undefined;
    return {
      ranked,
      selected: top
        ? { noteId: top.noteId, chunkId: chunkIdOf(top), quote: top.text }
        : null,
      listed: [],
      refused: top === undefined,
      route: kind,
    };
  },
});
