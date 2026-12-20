import type {
  A11yRow,
  BudgetResult,
  GateResult,
  InputMethodResult,
  RegressionResult,
  Tier,
} from "./types.ts";

export interface GateInput {
  tier: Tier;
  budgets: readonly BudgetResult[];
  regressions: readonly RegressionResult[];
  inputMethods: readonly InputMethodResult[];
  accessibility: readonly A11yRow[];
}

/**
 * Exit codes: 0 the gate held, 1 something failed, 2 something that should
 * have been measured was not. A subject that does not exist yet is excluded
 * and never counts as a pass or a failure; so are diagnostic rows.
 *
 * Absolute tier: failed budgets, failed input-method scenarios and failed
 * accessibility rows. Smoke tier: only regressions against the baseline, and
 * it never reports a pass when there was no baseline to compare with.
 */
export const computeGate = (input: GateInput): GateResult => {
  const failedIds: string[] = [];
  const harnessFailureIds: string[] = [];
  const notMeasuredIds: string[] = [];

  for (const b of input.budgets) {
    if (b.cause === "diagnostic") continue;
    if (b.verdict === "Fail") {
      if (input.tier === "absolute") failedIds.push(b.id);
    } else if (b.verdict === "Not measured") {
      if (b.cause === "failure") harnessFailureIds.push(b.id);
      else notMeasuredIds.push(b.id);
    }
  }
  for (const r of input.regressions) {
    if (input.tier !== "smoke") break;
    if (r.verdict === "Fail") failedIds.push(`${r.id} regression`);
    else if (r.verdict === "Not measured" && r.cause === "failure") {
      harnessFailureIds.push(`${r.id} regression`);
    }
  }
  if (input.tier === "absolute") {
    for (const m of input.inputMethods) {
      if (m.verdict === "Fail") failedIds.push(m.id);
      else if (m.verdict === "Not measured" && m.cause === "failure") {
        harnessFailureIds.push(m.id);
      }
    }
    for (const a of input.accessibility) {
      if (a.status === "Fail") failedIds.push(a.id);
      else if (a.status === "Not measured" && a.cause === "failure") {
        harnessFailureIds.push(a.id);
      }
    }
  }

  const compared = input.regressions.some(
    (r) => r.verdict === "Pass" || r.verdict === "Fail",
  );
  const exitCode =
    failedIds.length > 0 ? 1 : harnessFailureIds.length > 0 ? 2 : 0;
  const verdict =
    exitCode === 1
      ? "Fail"
      : exitCode === 2
        ? "Not measured"
        : input.tier === "smoke" && !compared
          ? "Not measured"
          : "Pass";

  const parts = [
    `Gate: ${verdict} · exit ${exitCode}`,
    failedIds.length > 0 ? `failed: ${failedIds.join(" ")}` : null,
    harnessFailureIds.length > 0
      ? `not measured because of a failure: ${harnessFailureIds.join(" ")}`
      : null,
    notMeasuredIds.length > 0
      ? `Not measured: ${notMeasuredIds.join(" ")}`
      : null,
  ].filter((part): part is string => part !== null);

  return {
    verdict,
    exitCode,
    failedIds,
    harnessFailureIds,
    notMeasuredIds,
    summary: parts.join(" · "),
  };
};
