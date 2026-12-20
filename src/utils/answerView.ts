import type {
  Answer,
  CandidateDecision,
  Rejection,
  ScoredChunk,
} from "../types";
import { COPY } from "../engine/copy";
import { decide, passesGate } from "../engine/select";
import { tierFor, type ConfidenceTier } from "../engine/router";

/* How the Ask pane reads an answer for display. Kept out of the component
   files so those export only components. */

/** Decisions as recorded, or rebuilt from the trace for older answers. */
export const decisionsOf = (answer: Answer): CandidateDecision[] =>
  Array.isArray(answer.decisions)
    ? answer.decisions
    : decide(answer.trace.results);

/** How many passages from distinct notes a result shows. */
const SHOWN = 3;

const firstPerNote = (chunks: ScoredChunk[]): ScoredChunk[] =>
  chunks
    .filter((c, i, all) => all.findIndex((o) => o.noteId === c.noteId) === i)
    .slice(0, SHOWN);

/** The passages the result put in front of the reader. */
export const shownOf = (answer: Answer): ScoredChunk[] => {
  if (answer.kind === "clarify-meaning")
    return firstPerNote(
      decisionsOf(answer)
        .filter((d) => d.eligible)
        .map((d) => d.chunk),
    );
  if (answer.kind !== undefined) return answer.sources;
  // Answers saved before result kinds kept every ranked passage in sources,
  // including ones that failed the gate and repeats from one note. Only what
  // would pass today is shown as a matching passage.
  return firstPerNote(answer.sources.filter(passesGate));
};

/** The result kind, inferred only for answers saved before kinds existed:
    passages when any saved source passes the gate, else the saved text. */
export const kindOf = (answer: Answer) =>
  answer.kind ?? (shownOf(answer).length > 0 ? "passages" : "legacy-text");

/* Words, not numbers. A score out of 1.00 reads as a probability that the
   passage is right, which term overlap cannot give. */
export const MATCH_LABEL: Record<ConfidenceTier, string> = {
  high: COPY.matchStrong,
  medium: COPY.matchPartial,
  low: COPY.matchWeak,
};

const REJECTION_LABEL: Record<Rejection, string> = {
  "coverage-below-threshold": COPY.rejectedCoverage,
  "score-below-threshold": COPY.matchWeak,
};

/** The verdict in words: the match label when eligible, else every reason it
    was set aside. */
export const verdictOf = (decision: CandidateDecision): string =>
  decision.eligible
    ? MATCH_LABEL[tierFor(decision.chunk)]
    : [...new Set(decision.rejections.map((r) => REJECTION_LABEL[r]))].join(
        "; ",
      );
