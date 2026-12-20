// Contract: specs/roadmap-architecture/ai-05-semantic-retrieval.md
import type {
  Answer,
  AnswerRetrieval,
  CandidateDecision,
  Chunk,
  Note,
  Rejection,
  ScoredChunk,
  StructuredRequest,
} from "../types";
import { COPY } from "./copy";
import type { RecordLookup } from "./dates";
import {
  answer,
  answerable,
  execute,
  EXPLANATION,
  inScope,
  meaningTermsOf,
  needsMeaning,
  rankScoped,
  searchTermsOf,
  SELF_ATTRIBUTION,
  withAuthorship,
  type AuthorshipMap,
} from "./router";
import { eligibleByNote, GATE, POOL_SIZE } from "./select";
import type { TfIdfIndex } from "./tfidf";
import { tokenize } from "./tokenize";
import {
  chunkKeyOf,
  HYBRID_POLICY,
  KEYWORD_POLICY,
  policyId,
  RRF,
  type ExecuteOptions,
  type KeywordProvider,
  type RetrievalMode,
  type SemanticHit,
} from "./providers";

/**
 * The provider seam (AI 05 D7). Pure, and imported by nothing in the app
 * until phase 2: `execute` keeps running exactly what it ran before, and this
 * module runs a request through a keyword provider, a semantic ranking, or
 * both, combined by reciprocal rank fusion.
 */

/** A semantic hit that matched a chunk in the current keyword index. */
export interface JoinedHit extends SemanticHit {
  /** The very chunk the keyword path would cite. */
  chunk: Chunk;
}

export interface FusedCandidate {
  chunk: Chunk;
  keyword: ScoredChunk | null;
  keywordRank: number | null;
  semantic: JoinedHit | null;
  semanticRank: number | null;
  /** Σ 1 / (k + rank). For reports and tests only; never shown. */
  fused: number;
}

export interface RankedCandidates {
  keyword: ScoredChunk[];
  semantic: JoinedHit[];
  fused: FusedCandidate[];
  /** Semantic hits dropped because their chunk changed or is gone. */
  stale: number;
}

/* The router's SHOWN. Not imported: exporting it costs the app bundle a byte. */
const SHOWN = 3;

const tfidfRejections = (chunk: ScoredChunk): Rejection[] => {
  const rejections: Rejection[] = [];
  if (chunk.score < GATE.minScore) rejections.push("score-below-threshold");
  if (chunk.coverage < GATE.minCoverage)
    rejections.push("coverage-below-threshold");
  return rejections;
};

const modeOf = (options: ExecuteOptions): RetrievalMode =>
  options.mode ?? (options.semantic ? "hybrid" : "keyword");

/**
 * Accepts a hit only when the keyword index holds a chunk with the same key,
 * revision and span hash, so semantic retrieval can never cite text the
 * keyword path would not. A hit outside `allowed` is dropped as out of scope;
 * one that fails the join is stale. Ranks are renumbered from 1 afterwards.
 */
export const joinHits = (
  hits: readonly SemanticHit[],
  index: TfIdfIndex,
  allowed?: ReadonlySet<string>,
): { joined: JoinedHit[]; stale: number } => {
  const byKey = new Map(index.chunks.map((c) => [chunkKeyOf(c), c]));
  const joined: JoinedHit[] = [];
  let stale = 0;
  for (const hit of [...hits].sort((a, b) => a.rank - b.rank)) {
    const chunk = byKey.get(hit.chunkKey);
    if (
      !chunk ||
      chunk.revision !== hit.revision ||
      chunk.spanHash !== hit.spanHash
    ) {
      stale += 1;
      continue;
    }
    if (allowed && !allowed.has(chunk.noteId)) continue;
    joined.push({ ...hit, chunk, rank: joined.length + 1 });
  }
  return { joined, stale };
};

/**
 * Reciprocal rank fusion. A chunk absent from a list contributes nothing for
 * that provider. Ordered by fused value, then note id, then position; never
 * by a sum of raw scores, which are not comparable across providers.
 */
export const fuse = (
  keyword: readonly ScoredChunk[],
  semantic: readonly JoinedHit[],
  k: number = RRF.k,
): FusedCandidate[] => {
  const byKey = new Map<string, FusedCandidate>();
  keyword.forEach((chunk, i) => {
    byKey.set(chunkKeyOf(chunk), {
      chunk,
      keyword: chunk,
      keywordRank: i + 1,
      semantic: null,
      semanticRank: null,
      fused: 1 / (k + i + 1),
    });
  });
  semantic.forEach((hit, i) => {
    const key = chunkKeyOf(hit.chunk);
    const existing = byKey.get(key);
    const share = 1 / (k + i + 1);
    byKey.set(
      key,
      existing
        ? {
            ...existing,
            semantic: hit,
            semanticRank: i + 1,
            fused: existing.fused + share,
          }
        : {
            chunk: hit.chunk,
            keyword: null,
            keywordRank: null,
            semantic: hit,
            semanticRank: i + 1,
            fused: share,
          },
    );
  });
  return [...byKey.values()].sort(
    (a, b) =>
      b.fused - a.fused ||
      (a.chunk.noteId < b.chunk.noteId
        ? -1
        : a.chunk.noteId > b.chunk.noteId
          ? 1
          : 0) ||
      a.chunk.position - b.chunk.position,
  );
};

/** Ranks a request through the providers `options` selects, scope first. */
export const rankCandidates = (
  request: StructuredRequest,
  notes: readonly Note[],
  index: TfIdfIndex,
  records: RecordLookup | undefined,
  options: ExecuteOptions,
): RankedCandidates => {
  const mode = modeOf(options);
  const corpus = answerable([...notes]);
  const scope = new Set(inScope(request, corpus, { records }).map((n) => n.id));
  const keyword =
    mode === "semantic-only"
      ? []
      : options.keyword
        ? options.keyword.rank(searchTermsOf(request), scope, RRF.depth)
        : rankScoped(request, corpus, index, RRF.depth, { records });
  const { joined, stale } =
    mode === "keyword" || !options.semantic
      ? { joined: [], stale: 0 }
      : joinHits(options.semantic.hits, index, scope);
  return { keyword, semantic: joined, fused: fuse(keyword, joined), stale };
};

/** A semantic-only candidate: keyword score 0, coverage from its own words. */
const scoredOf = (
  candidate: FusedCandidate,
  terms: readonly string[],
): ScoredChunk => {
  if (candidate.keyword) return candidate.keyword;
  const { chunk } = candidate;
  const present = new Set(tokenize(`${chunk.noteTitle} ${chunk.text}`));
  const unique = [...new Set(terms)];
  const matchedTerms = unique.filter((t) => present.has(t));
  return {
    ...chunk,
    score: 0,
    matchedTerms,
    coverage: unique.length > 0 ? matchedTerms.length / unique.length : 0,
  };
};

/**
 * Judges each pooled candidate by the provider(s) that ranked it, each under
 * its own policy (D2). A semantic candidate is never rejected for failing
 * keyword coverage, and eligibility is `keyword-eligible || semantic-eligible`.
 * Keyword rejections are always recorded, so an ineligible candidate always
 * says why.
 */
export const decideCandidates = (
  pool: readonly FusedCandidate[],
  terms: readonly string[],
  keyword: Pick<KeywordProvider, "rejections">,
  minSimilarity: number | undefined,
): CandidateDecision[] =>
  pool.map((candidate, i): CandidateDecision => {
    const chunk = scoredOf(candidate, terms);
    const ranked = keyword.rejections(chunk);
    const rejections: Rejection[] =
      candidate.keyword === null && ranked.length === 0
        ? ["score-below-threshold"]
        : ranked;
    const keywordEligible =
      candidate.keyword !== null && rejections.length === 0;
    const semanticEligible =
      candidate.semantic !== null &&
      minSimilarity !== undefined &&
      candidate.semantic.similarity >= minSimilarity;
    return {
      chunk,
      rank: i + 1,
      scorePass: !rejections.includes("score-below-threshold"),
      coveragePass: !rejections.includes("coverage-below-threshold"),
      eligible: keywordEligible || semanticEligible,
      rejections,
      keywordRank: candidate.keywordRank,
      ...(minSimilarity !== undefined
        ? {
            semantic: {
              rank: candidate.semanticRank,
              eligible: semanticEligible,
              ...(candidate.semantic !== null && !semanticEligible
                ? { rejection: "similarity-below-threshold" as const }
                : {}),
              ...(candidate.semantic?.closest
                ? { closest: candidate.semantic.closest }
                : {}),
            },
          }
        : {}),
      fusedRank: i + 1,
    };
  });

const keywordEligibleOf = (d: CandidateDecision): boolean =>
  d.keywordRank !== null &&
  d.keywordRank !== undefined &&
  d.rejections.length === 0;

const leadOf = (d: CandidateDecision): AnswerRetrieval["lead"] => {
  const byKeyword = keywordEligibleOf(d);
  const bySemantic = d.semantic?.eligible === true;
  return byKeyword && bySemantic ? "both" : byKeyword ? "keyword" : "semantic";
};

const TFIDF: Pick<KeywordProvider, "policy" | "rejections"> = {
  policy: KEYWORD_POLICY,
  rejections: tfidfRejections,
};

/**
 * Runs a structured request through the provider seam. With no options, and
 * for everything that searches nothing (commands, date problems, lists, a
 * question with no content words), the answer is exactly `execute`'s.
 *
 * The tie rule (clarify-meaning on a close runner-up with the same words) is
 * judged only over keyword-eligible candidates of the keyword pool, with
 * keyword scores, exactly as today; the explanation rule applies to every
 * mode.
 */
export const executeWith = (
  request: StructuredRequest,
  notes: Note[],
  index: TfIdfIndex,
  authorship?: AuthorshipMap,
  records?: RecordLookup,
  options: ExecuteOptions = {},
): Answer => {
  const keywordAnswer = execute(request, notes, index, authorship, records);
  const mode = modeOf(options);
  if (mode === "keyword" && !options.keyword) return keywordAnswer;
  if (keywordAnswer.decisions === undefined) return keywordAnswer;
  const keyword = options.keyword ?? TFIDF;
  if (mode !== "keyword" && !options.semantic) {
    return {
      ...keywordAnswer,
      retrieval: {
        mode: "keyword",
        fallback: "unavailable",
        policies: [policyId(keyword.policy)],
      },
    };
  }

  const semantic = mode === "keyword" ? undefined : options.semantic;
  const ranked = rankCandidates(request, notes, index, records, options);
  const terms = searchTermsOf(request);
  const decisions = withAuthorship(
    decideCandidates(
      ranked.fused.slice(0, POOL_SIZE),
      terms,
      keyword,
      semantic?.policy.minSimilarity,
    ),
    authorship,
  );
  const eligible = eligibleByNote(decisions, SHOWN);
  const keywordEligible =
    mode === "semantic-only"
      ? []
      : eligibleByNote(
          decideCandidates(
            fuse(ranked.keyword.slice(0, POOL_SIZE), []),
            terms,
            keyword,
            undefined,
          ),
          SHOWN,
        );

  const policies = [
    ...(mode === "semantic-only" ? [] : [policyId(keyword.policy)]),
    ...(semantic ? [policyId(semantic.policy)] : []),
    ...(mode === "hybrid" ? [policyId(HYBRID_POLICY)] : []),
  ];
  const retrievalBase: AnswerRetrieval = {
    mode,
    policies,
    ...(semantic
      ? {
          embedderId: semantic.embedderId,
          coverage: {
            indexed: Math.max(0, semantic.coverage.indexed - ranked.stale),
            eligible: semantic.coverage.eligible,
          },
        }
      : {}),
  };
  const base = {
    request,
    queryTerms: terms,
    candidatesConsidered: index.size,
    results: decisions.map((d) => d.chunk),
  };

  if (eligible.length === 0)
    return {
      ...answer({
        ...base,
        text: COPY.notFound,
        kind: "no-match",
        intent: "search",
        reason: `no pooled passage was eligible under ${policies.join(", ")}`,
        decisions,
      }),
      retrieval: retrievalBase,
    };

  const withMeaning = decisions.map((d) =>
    d.eligible ? { ...d, meaningTerms: meaningTermsOf(d, request, index) } : d,
  );
  const undeclared =
    authorship && SELF_ATTRIBUTION.test(request.raw)
      ? eligible.filter((d) => d.authorship !== "owner").length
      : 0;
  const retrieval: AnswerRetrieval = {
    ...retrievalBase,
    lead: leadOf(eligible[0]),
  };

  if (EXPLANATION.test(request.raw) || needsMeaning(request, keywordEligible))
    return {
      ...answer({
        ...base,
        text: COPY.clarifyHeading,
        kind: "clarify-meaning",
        intent: "search",
        reason: EXPLANATION.test(request.raw)
          ? "the question asks for a reason, which shared terms cannot establish"
          : "passages from different notes share the same words with similar strength",
        decisions: withMeaning,
        undeclared,
      }),
      retrieval,
    };

  const sources = eligible.map((d) => d.chunk);
  return {
    ...answer({
      ...base,
      text: sources[0].text,
      kind: "passages",
      intent: "search",
      reason:
        eligible[0].rank === 1
          ? `quoted the first passage by ${mode} rank`
          : `quoted the first eligible passage, ${mode} rank ${eligible[0].rank}; higher ranks were set aside`,
      sources,
      decisions: withMeaning,
      undeclared,
    }),
    retrieval,
  };
};
