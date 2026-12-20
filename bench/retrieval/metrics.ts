import type { CaseResult } from "./evaluate.ts";
import { CATEGORIES, type Category } from "./schema.ts";

export const NOT_EVALUATED = "Not evaluated" as const;
export type NotEvaluated = typeof NOT_EVALUATED;

export type Direction =
  "higher is better" | "lower is better" | "reported for review, no direction";

export const METRIC_IDS = [
  "recallAt5",
  "mrr",
  "falseAnswerRate",
  "falseRefusalRate",
  "ambiguousAnswered",
  "citationValidity",
  "supportedAnswers",
] as const;
export type MetricId = (typeof METRIC_IDS)[number];

export interface Comparison {
  revision: string;
  value: number | NotEvaluated;
  numerator: number;
  denominator: number;
}

/**
 * One number with its working. A metric with no eligible case is
 * `Not evaluated`, never 0 and never a pass. There is no composite score.
 */
export interface Metric {
  id: MetricId;
  label: string;
  /** Who is counted, in words, so the reader never has to guess. */
  eligibility: string;
  numerator: number;
  denominator: number;
  value: number | NotEvaluated;
  direction: Direction;
  comparison: Comparison | null;
}

interface Definition {
  id: MetricId;
  label: string;
  eligibility: string;
  direction: Direction;
  eligible: (c: CaseResult) => boolean;
  /** The case's contribution to the numerator (0 to 1). */
  score: (c: CaseResult) => number;
}

const answerable = (c: CaseResult) => c.answerability === "answerable";

export const DEFINITIONS: readonly Definition[] = [
  {
    id: "recallAt5",
    label: "Recall@5",
    eligibility: "answerable questions",
    direction: "higher is better",
    eligible: answerable,
    score: (c) => (c.relevantInTop5 ? 1 : 0),
  },
  {
    id: "mrr",
    label: "Mean reciprocal rank",
    eligibility: "answerable questions; 0 when no grade-2 note is ranked",
    direction: "higher is better",
    eligible: answerable,
    score: (c) => (c.firstRelevantRank === null ? 0 : 1 / c.firstRelevantRank),
  },
  {
    id: "falseAnswerRate",
    label: "False-answer rate",
    eligibility: "unanswerable questions; counts answers given",
    direction: "lower is better",
    eligible: (c) => c.answerability === "unanswerable",
    score: (c) => (c.refused ? 0 : 1),
  },
  {
    id: "falseRefusalRate",
    label: "False-refusal rate",
    eligibility: "answerable questions; counts refusals",
    direction: "lower is better",
    eligible: answerable,
    score: (c) => (c.refused ? 1 : 0),
  },
  {
    id: "ambiguousAnswered",
    label: "Ambiguous questions answered",
    eligibility: "ambiguous questions; excluded from both error rates",
    direction: "reported for review, no direction",
    eligible: (c) => c.answerability === "ambiguous",
    score: (c) => (c.refused ? 0 : 1),
  },
  {
    id: "citationValidity",
    label: "Valid citations",
    eligibility:
      "answers given; every cited note id resolves and every quote is verbatim (each listed title, for a list)",
    direction: "higher is better",
    eligible: (c) => c.citation !== null,
    score: (c) => (c.citation?.valid ? 1 : 0),
  },
  {
    id: "supportedAnswers",
    label: "Supported answers",
    eligibility:
      "answers to answerable questions with an adjudicated support label",
    direction: "higher is better",
    eligible: (c) =>
      answerable(c) &&
      (c.support === "supported" ||
        c.support === "partial" ||
        c.support === "unsupported"),
    score: (c) => (c.support === "supported" && c.citation?.valid ? 1 : 0),
  },
];

const round = (n: number): number => Math.round(n * 1e6) / 1e6;

export const computeMetric = (
  def: Definition,
  cases: readonly CaseResult[],
): Metric => {
  const eligible = cases.filter(def.eligible);
  const numerator = round(eligible.reduce((s, c) => s + def.score(c), 0));
  const denominator = eligible.length;
  return {
    id: def.id,
    label: def.label,
    eligibility: def.eligibility,
    numerator,
    denominator,
    value: denominator === 0 ? NOT_EVALUATED : round(numerator / denominator),
    direction: def.direction,
    comparison: null,
  };
};

export const computeMetrics = (cases: readonly CaseResult[]): Metric[] =>
  DEFINITIONS.map((d) => computeMetric(d, cases));

export interface CategoryBreakdown {
  category: Category;
  cases: number;
  metrics: Metric[];
}

/** Every required category is listed, including one with no cases. */
export const breakdownByCategory = (
  cases: readonly CaseResult[],
): CategoryBreakdown[] =>
  CATEGORIES.map((category) => {
    const inCategory = cases.filter((c) => c.category === category);
    return {
      category,
      cases: inCategory.length,
      metrics: computeMetrics(inCategory),
    };
  });

/** Attach the comparator's figures to each metric with the same id. */
export const withComparison = (
  metrics: readonly Metric[],
  comparator: { revision: string; metrics: readonly Metric[] } | null,
): Metric[] =>
  metrics.map((m) => {
    const prior = comparator?.metrics.find((p) => p.id === m.id);
    return {
      ...m,
      comparison:
        comparator && prior
          ? {
              revision: comparator.revision,
              value: prior.value,
              numerator: prior.numerator,
              denominator: prior.denominator,
            }
          : null,
    };
  });

export const formatValue = (value: number | NotEvaluated): string =>
  value === NOT_EVALUATED ? NOT_EVALUATED : value.toFixed(3);

export const formatCount = (n: number): string =>
  Number.isInteger(n) ? String(n) : n.toFixed(3);
