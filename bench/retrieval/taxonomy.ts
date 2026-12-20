import type { CitationCheck } from "./citations.ts";
import type { Answerability, Grade } from "./schema.ts";

/**
 * The four failure labels, exactly as the spec words them. A case either
 * passes (null) or carries one label with a reason. Precedence follows the
 * order of the checks below, so each case is counted once:
 * - ambiguous questions always need human judgment;
 * - an answer to an unanswerable question is a wrong selected passage;
 * - a refusal is a missed supporting passage when a grade-2 note was ranked
 *   below the top five, otherwise no supporting passage;
 * - an invalid citation (for a list, any listed item's) is a wrong selected
 *   passage;
 * - a passage graded 0, or a list in which no note is graded 1 or more, is a
 *   wrong selected passage;
 * - a grade-1 answer (for a list: no listed note graded 2) with no grade-2
 *   note in the top five is missed (ranked deeper) or has no supporting
 *   passage (not ranked);
 * - otherwise the adjudicated support label decides, and without one the
 *   case needs human judgment. A list answer is never judged by its first
 *   item: its support always needs a human.
 */
export const FAILURE_LABELS = [
  "No supporting passage",
  "Wrong selected passage",
  "Missed supporting passage",
  "Needs human judgment",
] as const;
export type FailureLabel = (typeof FAILURE_LABELS)[number];

/**
 * Human support for the selected passage. Only an adjudicated label is a
 * support decision; a draft label is reported as "not adjudicated".
 */
export type SupportStatus =
  | "supported"
  | "partial"
  | "unsupported"
  | "not adjudicated"
  | "not applicable";

export const TOP_K = 5;

export type AnswerKind = "passage" | "list";

export interface ClassifyInput {
  answerability: Answerability;
  refused: boolean;
  /** Null when refused. */
  answerKind: AnswerKind | null;
  /** The selected passage's note, or for a list the listed note ids joined. */
  selectedNoteId: string | null;
  /** The passage's grade, or for a list the best grade of any listed note. */
  selectedGrade: Grade | null;
  citation: CitationCheck | null;
  support: SupportStatus;
  /** 1-based rank, among de-duplicated notes, of the first grade-2 note. */
  firstRelevantRank: number | null;
}

export interface Classification {
  label: FailureLabel | null;
  reason: string;
}

const rankText = (rank: number | null): string =>
  rank === null
    ? "no grade-2 note was ranked"
    : `the first grade-2 note was ranked ${rank}`;

export const LIST_SUPPORT_REASON = "list answer: support needs a human";

export const classifyCase = (input: ClassifyInput): Classification => {
  const isList = input.answerKind === "list";
  const selected = isList
    ? `a list (${input.selectedNoteId ?? "none"})`
    : (input.selectedNoteId ?? "none");

  if (input.answerability === "ambiguous") {
    return {
      label: "Needs human judgment",
      reason: input.refused
        ? "ambiguous question, refused; excluded from the answer and refusal rates"
        : `ambiguous question, answered from ${selected}; excluded from the answer and refusal rates`,
    };
  }

  if (input.answerability === "unanswerable") {
    return input.refused
      ? { label: null, reason: "refused a question the corpus cannot answer" }
      : {
          label: "Wrong selected passage",
          reason: `answered a question the corpus cannot answer, from ${selected} (grade ${input.selectedGrade ?? 0})`,
        };
  }

  if (input.refused) {
    if (input.firstRelevantRank !== null && input.firstRelevantRank > TOP_K) {
      return {
        label: "Missed supporting passage",
        reason: `refused an answerable question; ${rankText(input.firstRelevantRank)}, outside the top ${TOP_K}`,
      };
    }
    return {
      label: "No supporting passage",
      reason: `refused an answerable question; ${rankText(input.firstRelevantRank)}`,
    };
  }
  if (input.citation && !input.citation.valid) {
    return {
      label: "Wrong selected passage",
      reason: `${isList ? "a listed note's citation is" : "citation"} invalid (${input.citation.problem ?? "unknown"}); never counted as supported`,
    };
  }
  if (input.selectedGrade === 0) {
    return {
      label: "Wrong selected passage",
      reason: isList
        ? `answered with ${selected}, in which no note is graded 1 or more for this question`
        : `answered from ${selected}, which is graded 0 for this question`,
    };
  }
  const gradeText = isList
    ? `best listed grade ${input.selectedGrade ?? 0}`
    : `grade ${input.selectedGrade ?? 0}`;
  if (input.selectedGrade !== 2) {
    if (input.firstRelevantRank === null) {
      return {
        label: "No supporting passage",
        reason: `answered from ${selected} (${gradeText}); no grade-2 note was ranked`,
      };
    }
    if (input.firstRelevantRank > TOP_K) {
      return {
        label: "Missed supporting passage",
        reason: `answered from ${selected} (${gradeText}); ${rankText(input.firstRelevantRank)}, outside the top ${TOP_K}`,
      };
    }
  }
  switch (input.support) {
    case "supported":
      return { label: null, reason: "adjudicated as supported" };
    case "partial":
    case "unsupported":
      return {
        label: "Wrong selected passage",
        reason: `valid citation from ${selected}, adjudicated ${input.support}`,
      };
    default:
      return {
        label: "Needs human judgment",
        reason: isList
          ? `${LIST_SUPPORT_REASON}; answered with ${selected} (${gradeText}), not adjudicated`
          : `answered from ${selected} (${gradeText}); support not adjudicated`,
      };
  }
};
