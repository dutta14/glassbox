import type { CandidateDecision, Rejection, ScoredChunk } from "../types";
import { tokenize } from "./tokenize";

/**
 * Retrieval gate.
 *
 * Cosine similarity alone cannot separate a good answer from a bad one. Measured
 * on a real corpus:
 *
 *   "why is my bread flat"       score 0.306  coverage 0.50  <- correct answer
 *   "quarterly revenue forecast" score 0.339  coverage 0.33  <- wrong answer
 *
 * The wrong result scores higher, so any single cosine threshold either accepts
 * the false positive or rejects the true one. Coverage, the fraction of the
 * user's content words the passage actually contains, is what separates them.
 *
 * So the gate is two-factor, and coverage is the hard requirement: at least half
 * of what you asked about has to appear in the passage.
 */
export const GATE = { minScore: 0.15, minCoverage: 0.5 } as const;

/** How many ranked passages are judged. Anything below is never looked at,
    which is a recall limit the pane states rather than hides. */
export const POOL_SIZE = 5;

/**
 * Tier thresholds are calibrated to the range TF-IDF cosine actually produces on
 * short natural-language queries, which clusters between 0.1 and 0.5. Treating
 * the raw score as if it spanned 0 to 1 would label almost every correct answer
 * weak and make an accurate product feel broken.
 *
 * A tier describes how many of the question's words a passage shares and how
 * rare they are. It is not a probability that the passage is right, and the
 * pane words it that way.
 */
export const TIERS = {
  high: { minScore: 0.4, minCoverage: 0.67 },
  medium: { minScore: 0.25, minCoverage: 0.5 },
} as const;

export type ConfidenceTier = "high" | "medium" | "low";

export const tierFor = (
  chunk: Pick<ScoredChunk, "score" | "coverage">,
): ConfidenceTier => {
  if (
    chunk.score >= TIERS.high.minScore &&
    chunk.coverage >= TIERS.high.minCoverage
  )
    return "high";
  if (
    chunk.score >= TIERS.medium.minScore &&
    chunk.coverage >= TIERS.medium.minCoverage
  )
    return "medium";
  return "low";
};

export const passesGate = (
  chunk: Pick<ScoredChunk, "score" | "coverage">,
): boolean =>
  chunk.score >= GATE.minScore && chunk.coverage >= GATE.minCoverage;

/**
 * Judges every candidate in the pool on its own. The old router gated the
 * whole pool on the top candidate, so a first passage that failed hid an
 * eligible second one. Here each candidate carries its own verdict and its own
 * reasons, and the first eligible one leads.
 */
export const decide = (results: readonly ScoredChunk[]): CandidateDecision[] =>
  results.slice(0, POOL_SIZE).map((chunk, i) => {
    const scorePass = chunk.score >= GATE.minScore;
    const coveragePass = chunk.coverage >= GATE.minCoverage;
    const rejections: Rejection[] = [];
    if (!scorePass) rejections.push("score-below-threshold");
    if (!coveragePass) rejections.push("coverage-below-threshold");
    return {
      chunk,
      rank: i + 1,
      scorePass,
      coveragePass,
      eligible: scorePass && coveragePass,
      rejections,
    };
  });

/** Eligible candidates, at most one per note, in rank order. */
export const eligibleByNote = (
  decisions: readonly CandidateDecision[],
  limit: number,
): CandidateDecision[] => {
  const seen = new Set<string>();
  const picked: CandidateDecision[] = [];
  for (const d of decisions) {
    if (!d.eligible || seen.has(d.chunk.noteId)) continue;
    seen.add(d.chunk.noteId);
    picked.push(d);
    if (picked.length === limit) break;
  }
  return picked;
};

export interface Excerpt {
  /** A contiguous, unmodified slice of the passage. */
  text: string;
  /** True when the slice starts after the passage does. */
  before: boolean;
  /** True when the slice ends before the passage does. */
  after: boolean;
}

/**
 * A short excerpt that is a contiguous slice of the passage, cut at word
 * boundaries and never rewritten. The ellipses are flags, not characters in
 * the text, so the pane can draw them outside the quotation marks.
 */
export const excerptOf = (
  text: string,
  matchedStems: readonly string[],
  max = 180,
): Excerpt => {
  if (text.length <= max) return { text, before: false, after: false };

  const words = [...text.matchAll(/\S+/g)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    word: m[0],
  }));
  const matched = new Set(matchedStems);
  const firstHit = words.findIndex((w) =>
    tokenize(w.word).some((term) => matched.has(term)),
  );

  // Lead in with a little context before the first shared word, so the
  // excerpt reads as a sentence rather than starting on the match.
  let first = firstHit === -1 ? 0 : firstHit;
  while (first > 0 && words[firstHit].start - words[first - 1].start < max / 3)
    first -= 1;

  let last = first;
  while (
    last + 1 < words.length &&
    words[last + 1].end - words[first].start <= max
  )
    last += 1;

  const start = words[first].start;
  const end = words[last].end;
  return {
    text: text.slice(start, end),
    before: start > 0,
    after: end < text.trimEnd().length,
  };
};
