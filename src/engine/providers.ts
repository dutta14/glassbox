// Contract: specs/roadmap-architecture/ai-05-semantic-retrieval.md
import type {
  Chunk,
  Rejection,
  ScoredChunk,
  StructuredRequest,
} from "../types";
import { GATE, POOL_SIZE } from "./select";

/**
 * One way of ranking passages within a scope, with its predeclared pool,
 * eligibility rule and abstention rule (AI 05 D2). Frozen before any
 * held-out read; a change is a new version.
 */
export interface ProviderPolicy {
  id: string;
  version: number;
  pool: number;
  /** Human-readable, shown in reports. */
  eligibility: string;
  abstention: string;
}

export interface SemanticPolicy extends ProviderPolicy {
  /** Cosine floor τ for a semantic candidate to be eligible on its own. */
  minSimilarity: number;
}

/** `<id>@<version>`, as recorded in reports and on answers. */
export const policyId = (policy: ProviderPolicy): string =>
  `${policy.id}@${policy.version}`;

const NONE_ELIGIBLE = "none eligible → no-match";

/** Today's keyword policy, unchanged (AI 01). */
export const KEYWORD_POLICY: ProviderPolicy = {
  id: "keyword-tfidf",
  version: 1,
  pool: POOL_SIZE,
  eligibility: `score ≥ ${GATE.minScore} and coverage ≥ ${GATE.minCoverage}`,
  abstention: NONE_ELIGIBLE,
};

/** A dense provider's policy: `semantic-<embedder name>@1` at floor τ. */
export const semanticPolicy = (
  embedderName: string,
  minSimilarity: number,
): SemanticPolicy => ({
  id: `semantic-${embedderName}`,
  version: 1,
  pool: POOL_SIZE,
  eligibility: `cosine similarity ≥ ${minSimilarity}`,
  abstention: NONE_ELIGIBLE,
  minSimilarity,
});

/** Reciprocal rank fusion: Σ 1 / (k + rank) over each provider's top `depth`. */
export const RRF = { k: 60, depth: 50 } as const;

export const HYBRID_POLICY: ProviderPolicy = {
  id: `hybrid-rrf${RRF.k}`,
  version: 1,
  pool: POOL_SIZE,
  eligibility:
    "keyword-eligible or semantic-eligible, each under its own policy",
  abstention: NONE_ELIGIBLE,
};

/** One passage the semantic provider ranked, before it is joined to evidence. */
export interface SemanticHit {
  /** `${noteId}#${position}`. */
  chunkKey: string;
  revision: string;
  spanHash: string;
  /** Cosine; never shown as a number. */
  similarity: number;
  /** 1-based within the scope. */
  rank: number;
  closest?: { start: number; end: number };
}

export interface SemanticCoverage {
  indexed: number;
  eligible: number;
}

export interface SemanticRanking {
  embedderId: string;
  policy: SemanticPolicy;
  /** Already scoped by inScope, best first, at most RRF.depth. */
  hits: SemanticHit[];
  coverage: SemanticCoverage;
}

/** A keyword ranker other than TF-IDF. Evaluation only (BM25). */
export interface KeywordProvider {
  policy: ProviderPolicy;
  rank: (
    terms: readonly string[],
    noteIds: ReadonlySet<string> | undefined,
    depth: number,
  ) => ScoredChunk[];
  /** Why the policy sets a ranked chunk aside; empty when it is eligible. */
  rejections: (chunk: ScoredChunk) => Rejection[];
}

export type RetrievalMode = "keyword" | "semantic-only" | "hybrid";

export interface ExecuteOptions {
  /** Absent: keyword only. */
  semantic?: SemanticRanking;
  /** Replaces TF-IDF ranking. Evaluation only. */
  keyword?: KeywordProvider;
  /** Default: hybrid when semantic is given, else keyword. */
  mode?: RetrievalMode;
}

export const chunkKeyOf = (chunk: Pick<Chunk, "noteId" | "position">) =>
  `${chunk.noteId}#${chunk.position}`;

/**
 * What a passage is embedded as (D3): its title and its text, the same title
 * folding TF-IDF scores, so a title-only match is not lost.
 */
export const semanticPassageText = (
  chunk: Pick<Chunk, "noteTitle" | "text">,
): string => `${chunk.noteTitle}\n${chunk.text}`;

/**
 * What a question is embedded as (D3): the topic (the question with a
 * recognised date phrase and tag removed) and any added meaning words,
 * verbatim, not stemmed.
 */
export const semanticQueryText = (
  request: Pick<StructuredRequest, "topic" | "contextTerms">,
): string => [request.topic, ...request.contextTerms].join(" ").trim();
