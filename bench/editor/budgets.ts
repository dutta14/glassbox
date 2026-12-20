import type { Summary } from "./metrics.ts";
import type { BudgetResult, NotMeasuredCause, Tier } from "./types.ts";

/** Minimum runs behind any absolute budget verdict (criterion 4, 5, 11). */
export const MIN_RUNS = 30;
/** Minimum recorded keystrokes in each P1 run. */
export const MIN_KEYSTROKES = 500;

export type Stat = "p50" | "p95" | "p99" | "max";

export interface Threshold {
  stat: Stat;
  limit: number;
  unit: "ms" | "KB";
}

export type Applicability =
  { available: true } | { available: false; reason: string; owner: string };

export interface BudgetDef {
  id: string;
  /** The shared budget this row belongs to (P3a and P3b are both P3). */
  budget: string;
  name: string;
  scenario: string;
  thresholds: readonly Threshold[];
  markers: { start: string; end: string };
  minRuns: number;
  applicability: Applicability;
  /** A diagnostic row: measured and shown, never judged or gated. */
  diagnostic?: boolean;
}

const absent = (owner: string, reason: string): Applicability => ({
  available: false,
  owner,
  reason: `${reason} (${owner})`,
});

/**
 * P1 to P7 as data, from specs/roadmap-architecture/editor-lane-contract.md.
 * P3 is two rows because it has two halves and only one has a subject today.
 */
export const BUDGETS: readonly BudgetDef[] = [
  {
    id: "P1",
    budget: "P1",
    name: "Keystroke-to-paint, 20,000-word document",
    scenario: "p1-keystroke",
    thresholds: [
      { stat: "p95", limit: 50, unit: "ms" },
      { stat: "p99", limit: 100, unit: "ms" },
    ],
    markers: {
      start: "keydown event timestamp",
      end: "second requestAnimationFrame after the input event",
    },
    minRuns: MIN_RUNS,
    applicability: { available: true },
  },
  {
    id: "P2",
    budget: "P2",
    name: "Open a 5,000-word note to editable",
    scenario: "p2-open",
    thresholds: [{ stat: "p95", limit: 300, unit: "ms" }],
    markers: {
      start: "click on the note's Edit link",
      end: "body field focused with the full text present, then a painted frame",
    },
    minRuns: MIN_RUNS,
    applicability: { available: true },
  },
  {
    id: "P3a",
    budget: "P3",
    name: "Documents list usable over 5,000 notes",
    scenario: "p3-documents",
    thresholds: [{ stat: "p95", limit: 3000, unit: "ms" }],
    markers: {
      start: "navigation start, minus the harness's corpus hand-over",
      end: "every note listed in the rail, then a painted frame",
    },
    minRuns: MIN_RUNS,
    applicability: { available: true },
  },
  {
    id: "P3b",
    budget: "P3",
    name: "Background index complete, typing unaffected",
    scenario: "p3-index",
    thresholds: [{ stat: "p95", limit: 15000, unit: "ms" }],
    markers: { start: "workspace opened", end: "index reports complete" },
    minRuns: MIN_RUNS,
    applicability: absent("Editor 03", "No derived index exists yet"),
  },
  {
    id: "P4",
    budget: "P4",
    name: "Incremental reindex after one save",
    scenario: "p4-reindex",
    thresholds: [{ stat: "p95", limit: 200, unit: "ms" }],
    markers: { start: "save committed", end: "index updated" },
    minRuns: MIN_RUNS,
    applicability: absent("Editor 03", "No index exists yet"),
  },
  {
    id: "P5",
    budget: "P5",
    name: "Command palette keystroke-to-results",
    scenario: "p5-palette",
    thresholds: [{ stat: "p95", limit: 100, unit: "ms" }],
    markers: { start: "keystroke in the palette", end: "results painted" },
    minRuns: MIN_RUNS,
    applicability: absent("Editor 08", "No command palette exists yet"),
  },
  {
    id: "P6",
    budget: "P6",
    name: "Backlinks panel, 200 backlinks",
    scenario: "p6-backlinks",
    thresholds: [{ stat: "p95", limit: 150, unit: "ms" }],
    markers: { start: "index ready", end: "panel painted" },
    minRuns: MIN_RUNS,
    applicability: absent("Editor 05", "No backlinks panel exists yet"),
  },
  {
    id: "P7",
    budget: "P7",
    name: "Lazy-loaded editor chunk, gzip",
    scenario: "p7-bundle",
    thresholds: [{ stat: "max", limit: 300, unit: "KB" }],
    markers: {
      start: "production build",
      end: "gzip size of the editor chunk",
    },
    minRuns: 1,
    applicability: absent(
      "Editor 02",
      "No lazy editor chunk exists yet: the textarea ships in the initial route",
    ),
  },
];

/**
 * Rows that are not budgets. P1-small is P1's scenario over a 200-note
 * library: cheap enough to run 30 times on a laptop and to compare in the
 * smoke tier, but P1 is defined over the 5,000-note corpus, so it is never a
 * P1 verdict.
 */
export const DIAGNOSTICS: readonly BudgetDef[] = [
  {
    id: "P1-small",
    budget: "P1",
    name: "Keystroke-to-paint, 20,000-word document, 200-note library (diagnostic, not judged)",
    scenario: "p1-keystroke",
    thresholds: [
      { stat: "p95", limit: 50, unit: "ms" },
      { stat: "p99", limit: 100, unit: "ms" },
    ],
    markers: {
      start: "keydown event timestamp",
      end: "second requestAnimationFrame after the input event",
    },
    minRuns: MIN_RUNS,
    applicability: { available: true },
    diagnostic: true,
  },
];

export const DIAGNOSTIC_REASON =
  "Diagnostic, not judged: P1 is defined over the 5,000-note corpus; this row uses a 200-note library";

export const budgetById = (id: string): BudgetDef => {
  const found = [...BUDGETS, ...DIAGNOSTICS].find((b) => b.id === id);
  if (!found) throw new Error(`Unknown budget ${id}`);
  return found;
};

export const describeThresholds = (def: BudgetDef): string =>
  (def.diagnostic ? "Not judged (P1: " : "") +
  def.thresholds
    .map((t) => {
      const value =
        t.unit === "ms" && t.limit >= 1000
          ? `${t.limit / 1000} s`
          : `${t.limit} ${t.unit}`;
      return t.stat === "max" ? `≤ ${value}` : `${t.stat} ≤ ${value}`;
    })
    .join(" · ") +
  (def.diagnostic ? ")" : "");

export const emptyResult = (def: BudgetDef): BudgetResult => ({
  id: def.id,
  name: def.name,
  scenario: def.scenario,
  budget: describeThresholds(def),
  markers: def.markers,
  verdict: "Not measured",
  cause: null,
  reason: null,
  runs: 0,
  minRuns: def.minRuns,
  samplesPerRun: null,
  unit: "ms",
  stats: null,
  runP95: null,
  breakdown: [],
  notes: [],
});

/** A budget that has no number, with the reason printed beside it. */
export const notMeasured = (
  def: BudgetDef,
  cause: NotMeasuredCause,
  reason: string,
): BudgetResult => ({
  ...emptyResult(def),
  verdict: "Not measured",
  cause,
  reason,
});

/** The result for a budget whose subject does not exist today. */
export const absentResult = (def: BudgetDef): BudgetResult => {
  if (def.applicability.available) {
    throw new Error(`${def.id} has a subject; it cannot be absent`);
  }
  return notMeasured(def, "absent-subject", def.applicability.reason);
};

export interface Measurement {
  stats: Summary;
  runs: number;
  samplesPerRun: number;
}

/** Each threshold the stats exceed, in words; empty when all hold. */
export const breaches = (def: BudgetDef, stats: Summary): string[] =>
  def.thresholds
    .filter((t) => stats[t.stat] > t.limit)
    .map(
      (t) => `${t.stat} ${stats[t.stat].toFixed(1)} ms exceeds ${t.limit} ms`,
    );

/**
 * Judges a measurement against a budget.
 *
 * Absolute tier: fewer than `minRuns` runs (or fewer than 500 keystrokes in a
 * P1 run) is Not measured by failure, never a pass. Smoke tier: numbers are
 * kept, but nothing is judged against the absolute budget, because shared
 * runners cannot prove absolute numbers. A diagnostic row is never judged.
 */
export const judge = (
  def: BudgetDef,
  measurement: Measurement,
  tier: Tier,
): Pick<BudgetResult, "verdict" | "cause" | "reason"> => {
  if (def.diagnostic) {
    return {
      verdict: "Not measured",
      cause: "diagnostic",
      reason: DIAGNOSTIC_REASON,
    };
  }
  if (tier === "smoke") {
    return {
      verdict: "Not measured",
      cause: "tier",
      reason:
        "Smoke tier shows numbers but never judges an absolute budget; see the regression check",
    };
  }
  if (measurement.runs < def.minRuns) {
    return {
      verdict: "Not measured",
      cause: "failure",
      reason: `Only ${measurement.runs} of ${def.minRuns} required runs completed`,
    };
  }
  if (def.id === "P1" && measurement.samplesPerRun < MIN_KEYSTROKES) {
    return {
      verdict: "Not measured",
      cause: "failure",
      reason: `Only ${measurement.samplesPerRun} of ${MIN_KEYSTROKES} required keystrokes per run`,
    };
  }
  const breached = breaches(def, measurement.stats);
  if (breached.length > 0) {
    return { verdict: "Fail", cause: null, reason: breached.join("; ") };
  }
  return { verdict: "Pass", cause: null, reason: null };
};
