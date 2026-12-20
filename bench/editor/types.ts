import type { CorpusOptions } from "./corpus/generate.ts";
import type { Summary } from "./metrics.ts";

/**
 * The result document. `schemaVersion` is bumped only when an existing field
 * changes meaning; later milestones add scenarios and rows without redefining
 * the ones here.
 */
export const SCHEMA_VERSION = 1;

export type Verdict = "Pass" | "Fail" | "Not measured";
export type Tier = "absolute" | "smoke";

/**
 * Why a budget has no number:
 * - absent-subject: the thing to measure does not exist yet. Excluded from the
 *   gate, because there is nothing to fail.
 * - failure: it should have been measured and was not (missing corpus, browser
 *   unavailable, too few samples, timeout). Nonzero exit.
 * - tier: this tier does not judge absolute budgets. Excluded from the gate.
 * - diagnostic: a row that is not a budget (for example P1-small, P1 over a
 *   200-note library). It has numbers and is never judged. Excluded from the
 *   gate.
 */
export type NotMeasuredCause =
  "absent-subject" | "failure" | "tier" | "diagnostic";

export interface BudgetBreakdown {
  label: string;
  runs: number;
  stats: Summary;
}

export interface BudgetResult {
  id: string;
  name: string;
  scenario: string;
  /** The threshold in words, as printed, for example "p95 ≤ 50 ms". */
  budget: string;
  markers: { start: string; end: string };
  verdict: Verdict;
  cause: NotMeasuredCause | null;
  /** Always set for Not measured; names the breached threshold for Fail. */
  reason: string | null;
  runs: number;
  minRuns: number;
  samplesPerRun: number | null;
  unit: "ms";
  stats: Summary | null;
  /** Spread of the per-run p95, so run-to-run variance is visible. */
  runP95: Summary | null;
  breakdown: BudgetBreakdown[];
  notes: string[];
}

export interface RegressionResult {
  id: string;
  metric: string;
  /** failure: should have compared and could not. */
  cause: NotMeasuredCause | null;
  baseline: number | null;
  current: number | null;
  deltaPercent: number | null;
  verdict: Verdict;
  reason: string | null;
}

export interface ManualPass {
  tester: string | null;
  tool: string | null;
  date: string | null;
  status: "Not tested" | "Pass" | "Fail";
}

export interface ScenarioCheck {
  name: string;
  pass: boolean;
  detail: string;
}

export interface InputMethodResult {
  id: string;
  name: string;
  /** The scripted (CDP composition) result. */
  verdict: Verdict;
  cause: NotMeasuredCause | null;
  reason: string | null;
  checks: ScenarioCheck[];
  manual: ManualPass;
}

export type A11yMethod =
  "Storybook" | "Testing Library" | "Playwright" | "Manual";
export type A11yStatus = Verdict | "Not tested";

export interface A11yRow {
  id: string;
  requirement: string;
  method: A11yMethod;
  status: A11yStatus;
  cause: NotMeasuredCause | null;
  detail: string;
  manual: ManualPass | null;
}

export type ChecklistStatus = "Not built" | "Built, not verified" | "Verified";

export interface ChecklistRow {
  capability: string;
  status: ChecklistStatus;
  milestone: string;
}

export interface BundleSummary {
  jsGzipBytes: number;
  cssGzipBytes: number;
  totalGzipBytes: number;
  files: { path: string; gzipBytes: number }[];
  comparator: { date: string; totalGzipBytes: number } | null;
  growthBytes: number | null;
}

export interface MachineInfo {
  os: string;
  arch: string;
  cpuModel: string;
  cores: number;
  memoryGiB: number;
  /** True only when the operator declared it with --reference-machine. */
  referenceMachine: boolean;
}

export interface BrowserInfo {
  name: string;
  version: string;
  /** `chrome` for an installed stable Chrome, `chromium` for Playwright's. */
  channel: "chrome" | "chromium";
  headless: boolean;
}

export interface Comparator {
  file: string;
  commit: string | null;
  tier: Tier;
  corpusChecksum: string;
}

export interface SampleSizes {
  /** P1 over the whole corpus; 0 when this run does not measure it. */
  p1FullRunsPerPosition: number;
  /** P1-small, the diagnostic over a small library. */
  p1RunsPerPosition: number;
  p1SmallLibraryNotes: number;
  p1Keystrokes: number;
  p1WarmupKeystrokes: number;
  p1KeyDelayMs: number;
  p2Runs: number;
  p3Runs: number;
  p3NoteCount: number;
}

export interface GateResult {
  verdict: Verdict;
  exitCode: 0 | 1 | 2;
  /** Budgets, input-method scenarios and accessibility rows that failed. */
  failedIds: string[];
  /** Subjects that should have been measured and were not. */
  harnessFailureIds: string[];
  /** Subjects that do not exist yet or are not judged in this tier. */
  notMeasuredIds: string[];
  summary: string;
}

export interface BenchReport {
  schemaVersion: typeof SCHEMA_VERSION;
  tier: Tier;
  generatedAt: string;
  app: {
    commit: string;
    /** True when nothing that builds the app differs from the commit. */
    appTreeClean: boolean;
    /** Changed app paths judged not to affect the build, and why. */
    ignoredChanges: string[];
    subject: string;
    servedBuild: string;
  };
  corpus: {
    options: CorpusOptions;
    checksum: string;
    fileCount: number;
    noteCount: number;
    shapes: string[];
    description: string;
  };
  machine: MachineInfo;
  browser: BrowserInfo;
  node: string;
  sampleSizes: SampleSizes;
  comparator: Comparator | null;
  budgets: BudgetResult[];
  regressions: RegressionResult[];
  /** Why there are no regression rows, when there are none. */
  regressionNote: string | null;
  bundle: BundleSummary | null;
  inputMethods: InputMethodResult[];
  accessibility: A11yRow[];
  checklist: ChecklistRow[];
  limitations: string[];
  reproduce: { command: string };
  gate: GateResult;
}
