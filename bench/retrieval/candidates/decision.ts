import type { CaseResult } from "../evaluate.ts";
import type { GateResult } from "../gate.ts";
import { NOT_EVALUATED } from "../metrics.ts";

/**
 * AI 05 D6: the predeclared go / no-go thresholds, applied to a candidate
 * against the in-run TF-IDF arm on the dev partition. Pure, so every rule
 * is tested on constructed cases before any real number is read.
 */

export const TAU_GRID = [0.3, 0.35, 0.4, 0.45, 0.5] as const;
/** G1: at least this paraphrase Recall@5 gain, in proportion (10 points). */
export const MIN_PARAPHRASE_GAIN = 0.1;
/** G4: at most this many more non-paraphrase answerable refusals. */
export const MAX_EXTRA_REFUSALS = 1;

export type GateId = "G1" | "G2" | "G3" | "G4" | "G5" | "G6" | "G7";
export type CheckVerdict = "Pass" | "Fail" | typeof NOT_EVALUATED;

export interface GateCheck {
  id: GateId;
  label: string;
  verdict: CheckVerdict;
  /** G7 is reported only; it never blocks and never counts as a pass. */
  blocks: boolean;
  detail: string;
  caseIds: string[];
}

export interface Interval {
  low: number;
  high: number;
}

/** Wilson score interval, 95% by default. Honest at small n, unlike ±1.96·SE. */
export const wilson = (k: number, n: number, z = 1.96): Interval => {
  if (n === 0) return { low: 0, high: 1 };
  const p = k / n;
  const z2 = z * z;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half =
    (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
};

const isParaphrase = (c: CaseResult) =>
  c.category === "paraphrase" && c.answerability === "answerable";

export interface ParaphraseRecall {
  baseline: { hits: number; n: number; interval: Interval };
  candidate: { hits: number; n: number; interval: Interval };
  /** In proportion: 2/13 is 0.1538. */
  gain: number;
  gained: string[];
  lost: string[];
}

export const paraphraseRecall = (
  baseline: readonly CaseResult[],
  candidate: readonly CaseResult[],
): ParaphraseRecall => {
  const before = baseline.filter(isParaphrase);
  const after = new Map(candidate.filter(isParaphrase).map((c) => [c.id, c]));
  const hitsBefore = before.filter((c) => c.relevantInTop5).length;
  const hitsAfter = [...after.values()].filter((c) => c.relevantInTop5).length;
  const gained = before
    .filter((c) => !c.relevantInTop5 && after.get(c.id)?.relevantInTop5)
    .map((c) => c.id);
  const lost = before
    .filter((c) => c.relevantInTop5 && !after.get(c.id)?.relevantInTop5)
    .map((c) => c.id);
  const n = before.length;
  return {
    baseline: { hits: hitsBefore, n, interval: wilson(hitsBefore, n) },
    candidate: {
      hits: hitsAfter,
      n: after.size,
      interval: wilson(hitsAfter, after.size),
    },
    gain: n === 0 ? 0 : (hitsAfter - hitsBefore) / n,
    gained,
    lost,
  };
};

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const points = (x: number) => `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)} pp`;
const interval = (i: Interval) => `[${pct(i.low)}, ${pct(i.high)}]`;

const rowOf = (gate: GateResult, id: string) =>
  gate.rows.find((r) => r.id === id);

const recall = (cases: readonly CaseResult[]) => {
  const answerable = cases.filter((c) => c.answerability === "answerable");
  return {
    hits: answerable.filter((c) => c.relevantInTop5).length,
    n: answerable.length,
  };
};

const nonParaphraseRefusals = (cases: readonly CaseResult[]) =>
  cases.filter(
    (c) =>
      c.answerability === "answerable" &&
      c.category !== "paraphrase" &&
      c.refused,
  );

/** G3: a grade-0 answer where TF-IDF refused or answered with grade ≥ 1. */
export const newWrongPassages = (
  baseline: readonly CaseResult[],
  candidate: readonly CaseResult[],
): string[] => {
  const before = new Map(baseline.map((c) => [c.id, c]));
  return candidate
    .filter((c) => !c.refused && c.answerGrade === 0)
    .filter((c) => {
      const prior = before.get(c.id);
      return !prior || prior.refused || prior.answerGrade !== 0;
    })
    .map((c) => c.id);
};

export interface GateInput {
  baseline: readonly CaseResult[];
  candidate: readonly CaseResult[];
  /** computeGate(candidate, baseline view, { crossAdapter: true }). */
  gate: GateResult;
  /** Both runs of evaluateCases agreed, and (for a model) both vector checksums. */
  deterministic: boolean;
}

/** G1–G7 for one candidate. */
export const evaluateGates = ({
  baseline,
  candidate,
  gate,
  deterministic,
}: GateInput): GateCheck[] => {
  const para = paraphraseRecall(baseline, candidate);
  const g1Pass = para.baseline.n > 0 && para.gain >= MIN_PARAPHRASE_GAIN - 1e-9;

  const falseAnswers = rowOf(gate, "no-new-false-answers");
  const wrong = newWrongPassages(baseline, candidate);

  const r0 = recall(baseline);
  const r1 = recall(candidate);
  const refusals0 = nonParaphraseRefusals(baseline);
  const refusals1 = nonParaphraseRefusals(candidate);
  const recallHolds = r0.n > 0 && r1.hits * r0.n >= r0.hits * r1.n;
  const refusalsHold =
    refusals1.length <= refusals0.length + MAX_EXTRA_REFUSALS;
  const newlyRefused = refusals1
    .filter((c) => !refusals0.some((b) => b.id === c.id))
    .map((c) => c.id);

  const cited = candidate.filter((c) => c.citation !== null);
  const invalid = cited.filter((c) => c.citation?.valid !== true);

  const supported = rowOf(gate, "supported-cases-retained");

  return [
    {
      id: "G1",
      label: `Paraphrase Recall@5 gain ≥ ${MIN_PARAPHRASE_GAIN * 100} points`,
      verdict: para.baseline.n === 0 ? NOT_EVALUATED : g1Pass ? "Pass" : "Fail",
      blocks: true,
      detail: `${para.baseline.hits}/${para.baseline.n} → ${para.candidate.hits}/${para.candidate.n} (${points(para.gain)}); Wilson 95% ${interval(para.baseline.interval)} → ${interval(para.candidate.interval)}; gained ${para.gained.length}${para.gained.length > 0 ? ` (${para.gained.join(", ")})` : ""}, lost ${para.lost.length}${para.lost.length > 0 ? ` (${para.lost.join(", ")})` : ""}`,
      caseIds: [...para.gained, ...para.lost],
    },
    {
      id: "G2",
      label: "Zero new false answers on unanswerable questions",
      verdict: falseAnswers?.verdict ?? NOT_EVALUATED,
      blocks: true,
      detail: falseAnswers?.reason ?? "gate row missing",
      caseIds: falseAnswers?.caseIds ?? [],
    },
    {
      id: "G3",
      label: "Zero new grade-0 selected passages",
      verdict: wrong.length === 0 ? "Pass" : "Fail",
      blocks: true,
      detail:
        wrong.length === 0
          ? "no case answered from a grade-0 note that TF-IDF refused or answered better"
          : `${wrong.length} new grade-0 answers: ${wrong.join(", ")}`,
      caseIds: wrong,
    },
    {
      id: "G4",
      label: `Overall Recall@5 not lower; non-paraphrase refusals at most +${MAX_EXTRA_REFUSALS}`,
      verdict:
        r0.n === 0
          ? NOT_EVALUATED
          : recallHolds && refusalsHold
            ? "Pass"
            : "Fail",
      blocks: true,
      detail: `Recall@5 ${r0.hits}/${r0.n} → ${r1.hits}/${r1.n}; non-paraphrase answerable refusals ${refusals0.length} → ${refusals1.length}${newlyRefused.length > 0 ? ` (newly refused: ${newlyRefused.join(", ")})` : ""}`,
      caseIds: newlyRefused,
    },
    {
      id: "G5",
      label: "Valid citations 100%",
      verdict:
        cited.length === 0
          ? NOT_EVALUATED
          : invalid.length === 0
            ? "Pass"
            : "Fail",
      blocks: true,
      detail: `${cited.length - invalid.length}/${cited.length} valid`,
      caseIds: invalid.map((c) => c.id),
    },
    {
      id: "G6",
      label: "Determinism (vector checksum and double run)",
      verdict: deterministic ? "Pass" : "Fail",
      blocks: true,
      detail: deterministic
        ? "both checks matched"
        : "a determinism check differed",
      caseIds: [],
    },
    {
      id: "G7",
      label: "Supported-case gate row (reported only)",
      verdict: supported?.verdict ?? NOT_EVALUATED,
      blocks: false,
      detail: supported?.reason ?? "gate row missing",
      caseIds: [],
    },
  ];
};

/** Every blocking gate passed. Not evaluated is never a pass. */
export const meetsBlocking = (
  checks: readonly GateCheck[],
  ids: readonly GateId[] = ["G1", "G2", "G3", "G4", "G5", "G6"],
): boolean =>
  checks
    .filter((c) => c.blocks && ids.includes(c.id))
    .every((c) => c.verdict === "Pass");

export interface TauPoint {
  tau: number;
  /** New hybrid false answers on unanswerable dev cases against TF-IDF. */
  newFalseAnswers: number;
}

export interface TauChoice {
  /** D6 as written: the highest τ with zero new false answers, else 0.50. */
  chosen: number;
  qualified: boolean;
  /** The lowest qualifying τ, reported so the owner can judge the rule. */
  lowestQualifying: number | null;
}

export const chooseTau = (grid: readonly TauPoint[]): TauChoice => {
  const qualifying = grid
    .filter((p) => p.newFalseAnswers === 0)
    .map((p) => p.tau)
    .sort((a, b) => a - b);
  const highest = qualifying.at(-1);
  return {
    chosen: highest ?? Math.max(...TAU_GRID),
    qualified: highest !== undefined,
    lowestQualifying: qualifying[0] ?? null,
  };
};

export interface Outcome {
  verdict: "Go (dev)" | "No-go";
  reasons: string[];
}

/**
 * Go only when hybrid meets every blocking gate and BM25 alone does not meet
 * G1–G5: "a simpler lexical candidate performs as well" is a no-go for dense.
 */
export const decide = (
  hybrid: readonly GateCheck[],
  bm25: readonly GateCheck[],
): Outcome => {
  const reasons: string[] = [];
  for (const c of hybrid)
    if (c.blocks && c.verdict !== "Pass")
      reasons.push(`Hybrid ${c.id} ${c.verdict}: ${c.detail}`);
  if (meetsBlocking(bm25, ["G1", "G2", "G3", "G4", "G5"]))
    reasons.push(
      "BM25 alone meets G1–G5 against TF-IDF, so a simpler lexical candidate performs as well: no-go for dense, and BM25 is recommended to the owner as a separate keyword change.",
    );
  return reasons.length === 0
    ? {
        verdict: "Go (dev)",
        reasons: ["Dev go. Held-out confirmation pending (owner)."],
      }
    : { verdict: "No-go", reasons };
};
