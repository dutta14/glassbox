import { createHash } from "node:crypto";
import { systemClock } from "../../../src/engine/clock.ts";
import { COPY } from "../../../src/engine/copy.ts";
import {
  executeWith,
  rankCandidates,
  type RankedCandidates,
} from "../../../src/engine/fusion.ts";
import {
  chunkKeyOf,
  RRF,
  semanticPassageText,
  semanticQueryText,
  type ExecuteOptions,
  type KeywordProvider,
  type RetrievalMode,
  type SemanticHit,
  type SemanticPolicy,
  type SemanticRanking,
} from "../../../src/engine/providers.ts";
import { interpret } from "../../../src/engine/request.ts";
import {
  answerable,
  inScope,
  vocabularyOf,
} from "../../../src/engine/router.ts";
import type { TfIdfIndex } from "../../../src/engine/tfidf.ts";
import type { Embedder } from "../../../src/semantic/embedder/types.ts";
import { cosine } from "../../../src/semantic/embedder/types.ts";
import type { Answer, Note, StructuredRequest } from "../../../src/types.ts";
import {
  chunkIdOf,
  indexFor,
  listedNotes,
  type PrepareReport,
  type RankedItem,
  type Retrieval,
  type RetrievalAdapter,
  type RetrievalCorpus,
} from "../adapter.ts";
import { createBm25 } from "./bm25.ts";

const requestFor = (
  query: string,
  notes: readonly Note[],
  now: Date,
): StructuredRequest =>
  interpret(query, systemClock(now), undefined, vocabularyOf(notes));

/**
 * Reads an answer exactly as the TF-IDF adapter does (by `kind`, never by
 * copy), with the ranking the candidate itself produced.
 */
const retrievalOf = (
  answer: Answer,
  notes: readonly Note[],
  ranked: () => RankedItem[],
): Retrieval => {
  const kind = answer.kind ?? "passages";
  if (kind === "list") {
    const listed =
      answer.text === COPY.recentEmpty ? [] : listedNotes(answer.text, notes);
    return {
      ranked: listed.map((n) => ({ noteId: n.id, chunkId: null, score: null })),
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
  if (kind === "command" || kind === "clarify-date" || !answer.request)
    return {
      ranked: [],
      selected: null,
      listed: [],
      refused: true,
      route: kind,
    };
  const top = kind === "passages" ? answer.sources[0] : undefined;
  return {
    ranked: ranked(),
    selected: top
      ? { noteId: top.noteId, chunkId: chunkIdOf(top), quote: top.text }
      : null,
    listed: [],
    refused: top === undefined,
    route: kind,
  };
};

const rankedItems = (
  ranked: RankedCandidates,
  mode: RetrievalMode,
  depth: number,
): RankedItem[] => {
  const items: RankedItem[] =
    mode === "keyword"
      ? ranked.keyword.map((c) => ({
          noteId: c.noteId,
          chunkId: chunkIdOf(c),
          score: c.score,
        }))
      : mode === "semantic-only"
        ? ranked.semantic.map((h) => ({
            noteId: h.chunk.noteId,
            chunkId: chunkIdOf(h.chunk),
            score: h.similarity,
          }))
        : ranked.fused.map((f) => ({
            noteId: f.chunk.noteId,
            chunkId: chunkIdOf(f.chunk),
            score: f.fused,
          }));
  return items.slice(0, depth);
};

const runCandidate = (
  query: string,
  corpus: RetrievalCorpus,
  now: Date,
  mode: RetrievalMode,
  options: (request: StructuredRequest, index: TfIdfIndex) => ExecuteOptions,
): Retrieval => {
  const notes = [...corpus.notes];
  const index = indexFor(corpus.notes);
  const request = requestFor(query, corpus.notes, now);
  const opts = { ...options(request, index), mode };
  const answer = executeWith(request, notes, index, undefined, undefined, opts);
  return retrievalOf(answer, corpus.notes, () =>
    rankedItems(
      rankCandidates(request, notes, index, undefined, opts),
      mode,
      corpus.rankDepth,
    ),
  );
};

/** BM25 alone, through the same seam and the same eligibility gate shape. */
export const createBm25Adapter = (revision: string): RetrievalAdapter => {
  const providers = new WeakMap<TfIdfIndex, KeywordProvider>();
  const providerFor = (index: TfIdfIndex): KeywordProvider => {
    const cached = providers.get(index);
    if (cached) return cached;
    const built = createBm25(index);
    providers.set(index, built);
    return built;
  };
  return {
    name: "bm25",
    revision,
    description:
      "BM25 (k1 1.2, b 0.75) over the TF-IDF chunks and tokenizer, coverage ≥ 0.5, through src/engine/fusion executeWith",
    retrieve: (query, corpus, now) =>
      runCandidate(query, corpus, now, "keyword", (_request, index) => ({
        keyword: providerFor(index),
      })),
  };
};

/** Every passage and query vector one embedder produced, in memory. */
export interface SemanticVectors {
  embedderId: string;
  passages: Map<string, Float32Array>;
  queries: Map<string, Float32Array>;
}

/**
 * Embeds every passage (in index order) and every distinct query text (in
 * case order), and hashes the Float32 bytes in that order. Each call starts
 * from nothing, so two calls are two independent runs.
 */
export const embedCorpus = async (
  embedder: Embedder,
  corpus: RetrievalCorpus,
  queries: readonly string[],
  now: Date,
  clock: () => number = () => performance.now(),
): Promise<{ vectors: SemanticVectors; report: PrepareReport }> => {
  const started = clock();
  const index = indexFor(corpus.notes);
  const passageVectors = await embedder.embed(
    index.chunks.map(semanticPassageText),
  );
  const texts = [
    ...new Set(
      queries.map((q) => semanticQueryText(requestFor(q, corpus.notes, now))),
    ),
  ];
  const queryVectors = await embedder.embed(texts);
  const hash = createHash("sha256");
  for (const v of [...passageVectors, ...queryVectors])
    hash.update(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
  const vectors: SemanticVectors = {
    embedderId: embedder.id,
    passages: new Map(
      index.chunks.map((c, i) => [chunkKeyOf(c), passageVectors[i]]),
    ),
    queries: new Map(texts.map((t, i) => [t, queryVectors[i]])),
  };
  return {
    vectors,
    report: {
      embedderId: embedder.id,
      vectorChecksum: `sha256:${hash.digest("hex")}`,
      passages: passageVectors.length,
      queries: queryVectors.length,
      ms: Math.round(clock() - started),
    },
  };
};

/**
 * The semantic ranking for one request: cosine against every in-scope
 * passage, best first, ties in index order, at most RRF.depth.
 */
export const semanticRanking = (
  request: StructuredRequest,
  notes: readonly Note[],
  index: TfIdfIndex,
  vectors: SemanticVectors,
  policy: SemanticPolicy,
): SemanticRanking => {
  const query = vectors.queries.get(semanticQueryText(request));
  if (!query)
    throw new Error(
      `No query vector for "${semanticQueryText(request)}": prepare was not run over this question`,
    );
  const scope = new Set(
    inScope(request, answerable([...notes]), {}).map((n) => n.id),
  );
  const scored: { hit: Omit<SemanticHit, "rank">; at: number }[] = [];
  index.chunks.forEach((chunk, at) => {
    if (!scope.has(chunk.noteId)) return;
    const passage = vectors.passages.get(chunkKeyOf(chunk));
    if (!passage) return;
    scored.push({
      hit: {
        chunkKey: chunkKeyOf(chunk),
        revision: chunk.revision ?? "",
        spanHash: chunk.spanHash ?? "",
        similarity: cosine(query, passage),
      },
      at,
    });
  });
  const hits = scored
    .sort((a, b) => b.hit.similarity - a.hit.similarity || a.at - b.at)
    .slice(0, RRF.depth)
    .map(({ hit }, i) => ({ ...hit, rank: i + 1 }));
  return {
    embedderId: vectors.embedderId,
    policy,
    hits,
    coverage: { indexed: vectors.passages.size, eligible: index.size },
  };
};

export interface SemanticAdapterOptions {
  revision: string;
  mode: "semantic-only" | "hybrid";
  policy: SemanticPolicy;
  /** Shared across a τ grid so each τ reuses one set of vectors. */
  vectors: () => SemanticVectors;
  /** Present on the adapter that embeds; absent on grid adapters. */
  prepare?: RetrievalAdapter["prepare"];
}

/** `dense` (semantic only) or `hybrid` (TF-IDF + semantic, RRF k 60). */
export const createSemanticAdapter = (
  options: SemanticAdapterOptions,
): RetrievalAdapter => ({
  name: options.mode === "hybrid" ? "hybrid" : "dense",
  revision: options.revision,
  description:
    options.mode === "hybrid"
      ? `Hybrid: TF-IDF + ${options.policy.id} (cosine ≥ ${options.policy.minSimilarity}), reciprocal rank fusion k ${RRF.k}, through src/engine/fusion executeWith`
      : `Dense: ${options.policy.id} alone (cosine ≥ ${options.policy.minSimilarity}), through src/engine/fusion executeWith`,
  ...(options.prepare ? { prepare: options.prepare } : {}),
  retrieve: (query, corpus, now) =>
    runCandidate(query, corpus, now, options.mode, (request, index) => ({
      semantic: semanticRanking(
        request,
        corpus.notes,
        index,
        options.vectors(),
        options.policy,
      ),
    })),
});
