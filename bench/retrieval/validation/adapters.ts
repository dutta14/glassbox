import { search } from "../../../src/engine/tfidf.ts";
import {
  chunkIdOf,
  indexFor,
  type RankedItem,
  type Retrieval,
  type RetrievalAdapter,
} from "../adapter.ts";

/**
 * Deliberately bad adapters, used by tests only. Each must fail for the right
 * reason, and none may ever be counted as supported.
 */

/** Returns a fixed retrieval per query text; refuses anything else. */
export const scriptedAdapter = (
  table: Record<string, Retrieval>,
): RetrievalAdapter => ({
  name: "scripted",
  revision: "test",
  description: "fixed answers for hand-checked metrics",
  retrieve: (query) =>
    table[query] ?? {
      ranked: [],
      selected: null,
      listed: [],
      refused: true,
      route: "none",
    },
});

const ranking = (
  query: string,
  notes: Parameters<typeof indexFor>[0],
  depth: number,
): RankedItem[] =>
  search(indexFor(notes), query, depth).map((c) => ({
    noteId: c.noteId,
    chunkId: chunkIdOf(c),
    score: c.score,
  }));

/** Never refuses: answers every question with the best-scoring passage. */
export const alwaysAnswerAdapter = (revision: string): RetrievalAdapter => ({
  name: "tfidf",
  revision,
  description: "bad: never refuses",
  retrieve: (query, corpus) => {
    const index = indexFor(corpus.notes);
    const top = search(index, query, corpus.rankDepth)[0] ?? index.chunks[0];
    return {
      ranked: ranking(query, corpus.notes, corpus.rankDepth),
      selected: top
        ? { noteId: top.noteId, chunkId: chunkIdOf(top), quote: top.text }
        : null,
      listed: [],
      refused: top === undefined,
      route: "search",
    };
  },
});

/** Ranks every passage in the corpus worst first and selects the worst. */
export const worstSelectorAdapter = (revision: string): RetrievalAdapter => ({
  name: "tfidf",
  revision,
  description: "bad: selects the lowest-scoring eligible passage",
  retrieve: (query, corpus) => {
    const index = indexFor(corpus.notes);
    const scores = new Map(
      search(index, query, index.chunks.length).map((c) => [
        chunkIdOf(c),
        c.score,
      ]),
    );
    const reversed = index.chunks
      .map((c) => ({ ...c, score: scores.get(chunkIdOf(c)) ?? 0 }))
      .sort((a, b) => a.score - b.score);
    const worst = reversed[0];
    return {
      ranked: reversed.map((c) => ({
        noteId: c.noteId,
        chunkId: chunkIdOf(c),
        score: c.score,
      })),
      selected: worst
        ? { noteId: worst.noteId, chunkId: chunkIdOf(worst), quote: worst.text }
        : null,
      listed: [],
      refused: worst === undefined,
      route: "search",
    };
  },
});

/**
 * Ranks honestly, but cites something that only looks like a citation: a
 * note id that does not exist, or real note id with a quote it never says.
 */
export const fakeCitationAdapter = (
  kind: "unknown note id" | "fabricated quote",
): RetrievalAdapter => ({
  name: "fake-citation",
  revision: "test",
  description: `bad: ${kind}`,
  retrieve: (query, corpus) => {
    const ranked = ranking(query, corpus.notes, corpus.rankDepth);
    const top = ranked[0];
    if (!top) {
      return {
        ranked,
        selected: null,
        listed: [],
        refused: true,
        route: "search",
      };
    }
    return {
      ranked,
      selected:
        kind === "unknown note id"
          ? {
              noteId: "n-does-not-exist",
              chunkId: "n-does-not-exist#0",
              quote: "The apple tree gave forty apples.",
            }
          : {
              noteId: top.noteId,
              chunkId: top.chunkId,
              quote: "The orchard gave four hundred pears this autumn.",
            },
      listed: [],
      refused: false,
      route: "search",
    };
  },
});

/** Changes its answer on every call, so two runs differ. */
export const unstableAdapter = (): RetrievalAdapter => {
  let calls = 0;
  return {
    name: "unstable",
    revision: "test",
    description: "bad: not deterministic",
    retrieve: () => {
      calls += 1;
      return {
        ranked: [{ noteId: `n-${calls}`, chunkId: null, score: calls }],
        selected: null,
        listed: [],
        refused: true,
        route: "none",
      };
    },
  };
};
