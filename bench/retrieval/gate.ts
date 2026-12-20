import type { CaseResult } from "./evaluate.ts";
import { NOT_EVALUATED, type Metric, type NotEvaluated } from "./metrics.ts";
import { CATEGORIES } from "./schema.ts";

export type Verdict = "Pass" | "Fail" | NotEvaluated;

export interface GateRow {
  id: string;
  label: string;
  verdict: Verdict;
  reason: string;
  /** Case ids behind the verdict, for diagnosis. */
  caseIds: string[];
}

export interface GateResult {
  verdict: Verdict;
  /** 0 held, 1 a row failed, 2 a row could not be evaluated. */
  exitCode: 0 | 1 | 2;
  rows: GateRow[];
  summary: string;
}

/** The parts of a comparator report the gate reads. */
export interface ComparatorView {
  revision: string;
  adapterName: string;
  corpusChecksum: string;
  cases: readonly Pick<
    CaseResult,
    | "id"
    | "answerability"
    | "refused"
    | "support"
    | "supportCandidate"
    | "supportedRetrieved"
  >[];
  metrics: readonly Metric[];
}

/** What this run is, so a comparator from another corpus or adapter is caught. */
export interface RunIdentity {
  adapterName: string;
  corpusChecksum: string;
  /**
   * An in-run comparison of two adapters over the same corpus (AI 05). Skips
   * only the adapter-name check; a corpus mismatch still blocks.
   */
  crossAdapter?: true;
}

/**
 * Why the comparator cannot be compared case by case with this run, or null.
 * Case ids and labels mean the same thing only over the same corpus bytes
 * (manifest, notes, partition files and judgments) and the same adapter.
 */
export const comparatorMismatch = (
  comparator: ComparatorView,
  current: RunIdentity,
): string | null => {
  const problems: string[] = [];
  if (comparator.corpusChecksum !== current.corpusChecksum) {
    problems.push(
      `comparator corpus differs: comparator ${comparator.corpusChecksum}, this run ${current.corpusChecksum}`,
    );
  }
  if (!current.crossAdapter && comparator.adapterName !== current.adapterName) {
    problems.push(
      `comparator adapter differs: comparator ${comparator.adapterName}, this run ${current.adapterName}`,
    );
  }
  return problems.length > 0 ? problems.join("; ") : null;
};

/** More than this many lost supported cases fails the gate. */
export const MAX_LOST_SUPPORTED = 1;

const categoryRows = (cases: readonly CaseResult[]): GateRow[] =>
  CATEGORIES.map((category) => {
    const n = cases.filter((c) => c.category === category).length;
    return {
      id: `category:${category}`,
      label: `Category ${category} has cases`,
      verdict: n > 0 ? "Pass" : NOT_EVALUATED,
      reason:
        n > 0
          ? `${n} cases`
          : "no cases in this category, so nothing about it can be claimed",
      caseIds: [],
    };
  });

const newFalseAnswers = (
  cases: readonly CaseResult[],
  comparator: ComparatorView | null,
  mismatch: string | null,
): GateRow => {
  const id = "no-new-false-answers";
  const label = "No new false answer to an unanswerable question";
  const unanswerable = cases.filter((c) => c.answerability === "unanswerable");
  if (!comparator) {
    return {
      id,
      label,
      verdict: NOT_EVALUATED,
      reason: "no comparator baseline",
      caseIds: [],
    };
  }
  if (mismatch !== null) {
    return { id, label, verdict: NOT_EVALUATED, reason: mismatch, caseIds: [] };
  }
  if (unanswerable.length === 0) {
    return {
      id,
      label,
      verdict: NOT_EVALUATED,
      reason: "no unanswerable cases",
      caseIds: [],
    };
  }
  const before = new Map(comparator.cases.map((c) => [c.id, c]));
  const fresh = unanswerable
    .filter((c) => !c.refused)
    .filter((c) => {
      const prior = before.get(c.id);
      return prior === undefined || prior.refused;
    })
    .map((c) => c.id);
  return {
    id,
    label,
    verdict: fresh.length === 0 ? "Pass" : "Fail",
    reason:
      fresh.length === 0
        ? `0 new false answers across ${unanswerable.length} unanswerable cases against ${comparator.revision}`
        : `${fresh.length} new false answers against ${comparator.revision}`,
    caseIds: fresh,
  };
};

type Retention =
  { kind: "retained" } | { kind: "lost"; why: string } | { kind: "pending" };

/**
 * A previously supported case is lost only for a measured reason. When the
 * answer is otherwise sound but its support is not adjudicated, nobody knows
 * yet, so it is pending, never retained and never lost.
 */
const retention = (now: CaseResult | undefined): Retention => {
  if (!now) return { kind: "lost", why: "case not in this run" };
  if (now.refused) return { kind: "lost", why: "refused" };
  if (!now.relevantInTop5) {
    return { kind: "lost", why: "grade-2 note no longer in the top 5" };
  }
  if (now.citation?.valid !== true) {
    return { kind: "lost", why: "invalid citation" };
  }
  if (now.answerGrade === 0) {
    return { kind: "lost", why: "answered from a grade-0 note" };
  }
  if (now.support === "partial" || now.support === "unsupported") {
    return { kind: "lost", why: `adjudicated ${now.support}` };
  }
  return now.support === "supported"
    ? { kind: "retained" }
    : { kind: "pending" };
};

const lostSupported = (
  cases: readonly CaseResult[],
  comparator: ComparatorView | null,
  mismatch: string | null,
): GateRow => {
  const id = "supported-cases-retained";
  const label = `At most ${MAX_LOST_SUPPORTED} previously retrieved supported case lost`;
  const open = (reason: string, caseIds: string[] = []): GateRow => ({
    id,
    label,
    verdict: NOT_EVALUATED,
    reason,
    caseIds,
  });
  if (!comparator) return open("no comparator baseline");
  if (mismatch !== null) return open(mismatch);

  const now = new Map(cases.map((c) => [c.id, c]));
  const supported = comparator.cases.filter((c) => c.supportedRetrieved);
  const candidates = comparator.cases.filter((c) => c.supportCandidate);
  const unadjudicatedBefore = candidates
    .filter((c) => c.support === "not adjudicated")
    .map((c) => c.id);
  const lost: string[] = [];
  const why: string[] = [];
  const pending: string[] = [];
  for (const c of supported) {
    const r = retention(now.get(c.id));
    if (r.kind === "lost") {
      lost.push(c.id);
      why.push(`${c.id}: ${r.why}`);
    } else if (r.kind === "pending") {
      pending.push(c.id);
    }
  }
  const counts = `${supported.length} supported of ${candidates.length} candidate cases in ${comparator.revision}; ${lost.length} lost${lost.length > 0 ? ` (${why.join("; ")})` : ""}`;

  if (lost.length > MAX_LOST_SUPPORTED) {
    return { id, label, verdict: "Fail", reason: counts, caseIds: lost };
  }
  if (unadjudicatedBefore.length > 0) {
    return open(
      `${counts}; ${unadjudicatedBefore.length} comparator candidate cases have no adjudicated support, so what could be lost is unknown. A human must adjudicate judgments.json and record a new baseline`,
      unadjudicatedBefore,
    );
  }
  if (pending.length > 0) {
    return open(
      `${counts}; ${pending.length} cases answer soundly now but their current answer's support is not adjudicated`,
      pending,
    );
  }
  if (supported.length === 0) {
    return open(
      `${counts}; the comparator has no adjudicated supported case, so there is nothing to retain`,
    );
  }
  return { id, label, verdict: "Pass", reason: counts, caseIds: lost };
};

/**
 * Exit codes match the editor benchmark: 1 when any row fails, otherwise 2
 * when any row could not be evaluated, otherwise 0. A row that could not be
 * evaluated is never a pass.
 */
export const computeGate = (
  cases: readonly CaseResult[],
  comparator: ComparatorView | null,
  current: RunIdentity,
): GateResult => {
  const mismatch = comparator ? comparatorMismatch(comparator, current) : null;
  const rows = [
    ...categoryRows(cases),
    newFalseAnswers(cases, comparator, mismatch),
    lostSupported(cases, comparator, mismatch),
  ];
  const failed = rows.filter((r) => r.verdict === "Fail").map((r) => r.id);
  const open = rows.filter((r) => r.verdict === NOT_EVALUATED).map((r) => r.id);
  const exitCode = failed.length > 0 ? 1 : open.length > 0 ? 2 : 0;
  const verdict: Verdict =
    exitCode === 1 ? "Fail" : exitCode === 2 ? NOT_EVALUATED : "Pass";
  const summary = [
    `Gate: ${verdict} · exit ${exitCode}`,
    failed.length > 0 ? `failed: ${failed.join(" ")}` : null,
    open.length > 0 ? `${NOT_EVALUATED}: ${open.join(" ")}` : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
  return { verdict, exitCode, rows, summary };
};
