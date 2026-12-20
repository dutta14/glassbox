import type { BenchReport, RegressionResult } from "./types.ts";

/**
 * The PR regression rule: a metric fails when its p95 is more than 20 percent
 * above the baseline's AND more than the noise floor above it. The floor stops
 * a 2 ms to 3 ms wobble from reading as a 50 percent regression.
 */
export const REGRESSION_PERCENT = 20;
export const NOISE_FLOOR_MS = 5;

/**
 * Rows whose pooled p95 is compared. P1-small stands in for P1: the smoke
 * tier does not run P1 over the full corpus, and P1-small is cheap.
 */
export const COMPARED = ["P1-small", "P2", "P3a"] as const;

/** The metric's label, naming the library when it is not the corpus. */
export const metricLabel = (id: string): string =>
  id === "P1-small" ? "P1-small p95 (200-note library)" : `${id} p95`;

export const isRegression = (baseline: number, current: number): boolean =>
  current > baseline * (1 + REGRESSION_PERCENT / 100) &&
  current - baseline > NOISE_FLOOR_MS;

const p95Of = (report: BenchReport, id: string): number | null =>
  report.budgets.find((b) => b.id === id)?.stats?.p95 ?? null;

export const compareToBaseline = (
  current: BenchReport,
  baseline: BenchReport,
): RegressionResult[] =>
  COMPARED.map((id): RegressionResult => {
    const metric = metricLabel(id);
    const was = p95Of(baseline, id);
    const now = p95Of(current, id);
    if (was === null) {
      return {
        id,
        metric,
        cause: "failure",
        baseline: null,
        current: now,
        deltaPercent: null,
        verdict: "Not measured",
        reason: "The baseline has no measurement for this metric",
      };
    }
    if (now === null) {
      return {
        id,
        metric,
        cause: "failure",
        baseline: was,
        current: null,
        deltaPercent: null,
        verdict: "Not measured",
        reason: "This run has no measurement for this metric",
      };
    }
    const deltaPercent = was === 0 ? 0 : ((now - was) / was) * 100;
    const failed = isRegression(was, now);
    return {
      id,
      metric,
      cause: null,
      baseline: was,
      current: now,
      deltaPercent,
      verdict: failed ? "Fail" : "Pass",
      reason: failed
        ? `p95 rose ${deltaPercent.toFixed(0)}% (${(now - was).toFixed(1)} ms), over the ${REGRESSION_PERCENT}% and ${NOISE_FLOOR_MS} ms limits`
        : null,
    };
  });

/** Why a baseline cannot be compared against, or null when it can. */
export const comparabilityProblem = (
  current: BenchReport,
  baseline: BenchReport,
): string | null => {
  if (baseline.schemaVersion !== current.schemaVersion) {
    return `Baseline schema ${baseline.schemaVersion} differs from ${current.schemaVersion}`;
  }
  if (baseline.corpus.checksum !== current.corpus.checksum) {
    return "Baseline corpus checksum differs from this run's corpus; record a new baseline";
  }
  if (baseline.tier !== current.tier) {
    return `Baseline is the ${baseline.tier} tier, this run is ${current.tier}`;
  }
  return null;
};
