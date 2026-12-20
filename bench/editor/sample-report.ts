import {
  absentResult,
  BUDGETS,
  budgetById,
  DIAGNOSTIC_REASON,
  emptyResult,
} from "./budgets.ts";
import { CHECKLIST } from "./checklist.ts";
import { DEFAULT_CORPUS_OPTIONS } from "./corpus/generate.ts";
import { SHAPE_IDS } from "./corpus/shapes.ts";
import { computeGate } from "./gate.ts";
import { summarise } from "./metrics.ts";
import {
  SCHEMA_VERSION,
  type BenchReport,
  type BudgetResult,
} from "./types.ts";

const measured = (
  id: string,
  samples: number[],
  verdict: BudgetResult["verdict"],
  reason: string | null,
  runs = 30,
): BudgetResult => ({
  ...emptyResult(budgetById(id)),
  verdict,
  reason,
  runs,
  samplesPerRun: 500,
  stats: summarise(samples),
  runP95: summarise([40, 42, 44]),
  breakdown: [
    { label: "start", runs: 10, stats: summarise(samples) },
    { label: "middle", runs: 10, stats: summarise(samples) },
  ],
  notes: ["Fixed sample used by the golden test."],
});

/** A fixed, fully populated report for the golden Markdown test. */
export const sampleReport = (): BenchReport => {
  const budgets: BudgetResult[] = BUDGETS.flatMap((def) => {
    if (def.id === "P1") {
      return [
        {
          ...measured(
            "P1",
            [150, 200, 250, 300],
            "Not measured",
            "Only 1 of 30 runs completed with the 5,019-note library; the completed run measured p95 300.0 ms, about 6.0 times the 50 ms budget",
            1,
          ),
          cause: "failure" as const,
        },
        {
          ...measured(
            "P1-small",
            [10, 20, 30, 40, 120],
            "Not measured",
            DIAGNOSTIC_REASON,
          ),
          cause: "diagnostic" as const,
        },
      ];
    }
    if (def.id === "P2") return measured("P2", [100, 110, 120], "Pass", null);
    if (def.id === "P3a")
      return measured("P3a", [900, 1000, 1100], "Pass", null);
    if (def.id === "P3b")
      return measured("P3b", [4000, 4500, 5000], "Pass", null);
    if (def.id === "P4") return measured("P4", [20, 25, 30], "Pass", null);
    return absentResult(def);
  });
  const inputMethods = [
    {
      id: "ime-1",
      name: "Japanese kana-to-kanji conversion mid-line",
      verdict: "Pass" as const,
      cause: null,
      reason: null,
      checks: [],
      manual: {
        tester: null,
        tool: null,
        date: null,
        status: "Not tested" as const,
      },
    },
  ];
  const accessibility = [
    {
      id: "a11y-names",
      requirement: "Accessible names",
      method: "Testing Library" as const,
      status: "Pass" as const,
      cause: null,
      detail: "",
      manual: null,
    },
    {
      id: "a11y-sr",
      requirement: "Save state announced",
      method: "Manual" as const,
      status: "Not tested" as const,
      cause: null,
      detail: "Needs a screen-reader pass",
      manual: {
        tester: null,
        tool: null,
        date: null,
        status: "Not tested" as const,
      },
    },
  ];
  return {
    schemaVersion: SCHEMA_VERSION,
    tier: "absolute",
    generatedAt: "2026-03-01T12:00:00.000Z",
    app: {
      commit: "abc1234",
      appTreeClean: true,
      ignoredChanges: [],
      subject: "textarea",
      servedBuild: "dist/ (production build)",
    },
    corpus: {
      options: DEFAULT_CORPUS_OPTIONS,
      checksum: "0".repeat(64),
      fileCount: 5016,
      noteCount: 5000,
      shapes: [...SHAPE_IDS],
      description: "Synthetic, seeded corpus.",
    },
    machine: {
      os: "darwin 25.0.0",
      arch: "arm64",
      cpuModel: "Example CPU",
      cores: 8,
      memoryGiB: 8,
      referenceMachine: false,
    },
    browser: {
      name: "Chrome",
      version: "1.2.3.4",
      channel: "chrome",
      headless: true,
    },
    node: "v22.0.0",
    sampleSizes: {
      p1FullRunsPerPosition: 1,
      p1RunsPerPosition: 30,
      p1SmallLibraryNotes: 200,
      p1Keystrokes: 500,
      p1WarmupKeystrokes: 20,
      p1KeyDelayMs: 25,
      p2Runs: 30,
      p3Runs: 30,
      p3NoteCount: 5000,
    },
    comparator: null,
    budgets,
    regressions: [],
    regressionNote:
      "Not measured: the absolute tier does not run the regression check.",
    bundle: {
      jsGzipBytes: 1000,
      cssGzipBytes: 200,
      totalGzipBytes: 1200,
      files: [],
      comparator: null,
      growthBytes: null,
    },
    inputMethods,
    accessibility,
    checklist: [...CHECKLIST],
    limitations: ["Example limitation."],
    reproduce: { command: "npm run bench:editor -- --seed 20260301" },
    gate: computeGate({
      tier: "absolute",
      budgets,
      regressions: [],
      inputMethods,
      accessibility,
    }),
  };
};
