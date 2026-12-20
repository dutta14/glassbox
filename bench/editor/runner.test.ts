import { describe, expect, it, vi } from "vitest";
import type { Browser } from "@playwright/test";
import { budgetById, notMeasured } from "./budgets.ts";
import { BrowserUnavailableError } from "./browser/launch.ts";
import type { BenchNote } from "./browser/library.ts";
import { LIBRARY_ROUTE, P1_LIBRARY_ROUTE } from "./browser/server.ts";
import { parseCliArgs, type CliOptions } from "./cli-args.ts";
import { generateBenchCorpus } from "./corpus/generate.ts";
import { CorpusMissingError } from "./corpus/write.ts";
import { summarise } from "./metrics.ts";
import { runBench, type RunnerDeps, type Scenarios } from "./runner.ts";
import {
  P1_LIBRARY_NOTES,
  p1LibraryNotes,
  shortRunReason,
} from "./scenarios/p1-keystroke.ts";
import { measuredResult } from "./scenarios/result.ts";
import type { ScenarioContext } from "./scenarios/context.ts";
import type { BenchReport, BudgetResult } from "./types.ts";

const options = (argv: string[] = []): CliOptions => {
  const parsed = parseCliArgs(["--notes", "3", ...argv]);
  if (parsed === "help") throw new Error("unexpected help");
  return parsed;
};

const fakeBrowser = { close: async () => {} } as unknown as Browser;

/** A scenario that reports `ms` for every sample, with as many runs as asked. */
const steady =
  (id: "P1" | "P1-small" | "P2" | "P3a" | "P3b" | "P4", ms: number) =>
  async (ctx: ScenarioContext): Promise<BudgetResult> => {
    const runs =
      id === "P1"
        ? ctx.sizes.p1FullRunsPerPosition
        : id === "P1-small"
          ? ctx.sizes.p1RunsPerPosition
          : ctx.sizes.p2Runs;
    if (runs === 0) return notMeasured(budgetById(id), "tier", "not run");
    const perRun = id.startsWith("P1") ? ctx.sizes.p1Keystrokes : 1;
    return measuredResult(budgetById(id), ctx.tier, {
      stats: summarise(Array.from({ length: runs * perRun }, () => ms)),
      runs,
      samplesPerRun: perRun,
    });
  };

const fastScenarios = (): Scenarios => ({
  P1: steady("P1", 10),
  "P1-small": steady("P1-small", 10),
  P2: steady("P2", 100),
  P3a: steady("P3a", 1000),
  P3b: steady("P3b", 4000),
  P4: steady("P4", 20),
  ime: async () => [],
  a11y: async () => [],
});

const deps = (overrides: Partial<RunnerDeps> = {}): RunnerDeps => ({
  buildProblem: () => null,
  loadCorpus: async (o) => ({
    options: o,
    files: generateBenchCorpus(o).files,
  }),
  launch: async () => ({
    browser: fakeBrowser,
    info: { name: "Fake", version: "1", channel: "chromium", headless: true },
  }),
  serve: async () => ({ origin: "http://127.0.0.1:1", close: async () => {} }),
  scenarios: fastScenarios(),
  revision: () => ({
    commit: "abc1234",
    appTreeClean: true,
    ignoredChanges: [],
  }),
  machine: (referenceMachine) => ({
    os: "test",
    arch: "test",
    cpuModel: "test",
    cores: 1,
    memoryGiB: 1,
    referenceMachine,
  }),
  bundle: () => null,
  readText: async () => null,
  manual: { ime: null, a11y: null },
  now: () => new Date("2026-03-01T12:00:00Z"),
  log: () => {},
  ...overrides,
});

const budget = (report: BenchReport, id: string): BudgetResult => {
  const found = report.budgets.find((b) => b.id === id);
  if (!found) throw new Error(`no ${id}`);
  return found;
};

describe("runBench failure states", () => {
  it("passes the gate when every available budget holds with full samples", async () => {
    const { report } = await runBench(
      options(["--p1-full-runs", "30"]),
      deps(),
    );
    expect(report.gate.exitCode).toBe(0);
    expect(budget(report, "P1").verdict).toBe("Pass");
    expect(budget(report, "P5").cause).toBe("absent-subject");
  });

  it("leaves P1 Not measured by failure with the default single full-library run", async () => {
    const { report } = await runBench(options(), deps());
    expect(report.sampleSizes.p1FullRunsPerPosition).toBe(1);
    expect(budget(report, "P1").verdict).toBe("Not measured");
    expect(budget(report, "P1").cause).toBe("failure");
    expect(report.gate.harnessFailureIds).toEqual(["P1"]);
    expect(report.gate.exitCode).toBe(2);
  });

  it("never judges or gates P1-small, even when it breaches the P1 thresholds", async () => {
    const { report } = await runBench(
      options(["--p1-full-runs", "30"]),
      deps({
        scenarios: { ...fastScenarios(), "P1-small": steady("P1-small", 500) },
      }),
    );
    const small = budget(report, "P1-small");
    expect(small.verdict).toBe("Not measured");
    expect(small.cause).toBe("diagnostic");
    expect(small.stats?.p95).toBe(500);
    expect(report.gate.exitCode).toBe(0);
    expect(report.gate.summary).not.toMatch(/P1-small/);
  });

  it("lists P1-small directly after P1", async () => {
    const { report } = await runBench(options(), deps());
    expect(report.budgets.map((b) => b.id).slice(0, 3)).toEqual([
      "P1",
      "P1-small",
      "P2",
    ]);
  });

  it("reports a missing corpus as Not measured and exits 2", async () => {
    const { report } = await runBench(
      options(),
      deps({
        loadCorpus: async () => {
          throw new CorpusMissingError("No corpus manifest at /x");
        },
      }),
    );
    expect(report.gate.exitCode).toBe(2);
    for (const id of ["P1", "P1-small", "P2", "P3a", "P3b", "P4"]) {
      expect(budget(report, id).verdict).toBe("Not measured");
      expect(budget(report, id).reason).toMatch(/corpus is missing/);
    }
    expect(report.inputMethods.every((m) => m.verdict === "Not measured")).toBe(
      true,
    );
  });

  it("reports an unavailable browser as Not measured and exits 2", async () => {
    const { report } = await runBench(
      options(),
      deps({
        launch: async () => {
          throw new BrowserUnavailableError("No Chrome or Chromium");
        },
      }),
    );
    expect(report.gate.exitCode).toBe(2);
    expect(report.browser.name).toBe("none");
    expect(budget(report, "P1").reason).toMatch(/No browser available/);
    expect(
      report.accessibility
        .filter((a) => a.method === "Playwright")
        .every((a) => a.status === "Not measured"),
    ).toBe(true);
  });

  it("reports a missing production build as Not measured and exits 2", async () => {
    const { report } = await runBench(
      options(),
      deps({ buildProblem: () => "dist/index.html not found" }),
    );
    expect(report.gate.exitCode).toBe(2);
    expect(budget(report, "P2").reason).toMatch(/No production build/);
  });

  it("never passes an absolute budget measured with fewer than 30 runs", async () => {
    const { report } = await runBench(options(["--runs", "5"]), deps());
    expect(budget(report, "P2").verdict).toBe("Not measured");
    expect(budget(report, "P2").reason).toBe(
      "Only 5 of 30 required runs completed",
    );
    expect(report.gate.exitCode).toBe(2);
  });

  it("stops measuring after a scenario times out, closes the browser and marks the rest Not measured", async () => {
    const close = vi.fn(async () => {});
    const p2 = vi.fn(steady("P2", 100));
    const ime = vi.fn(async () => []);
    const a11y = vi.fn(async () => []);
    const { report } = await runBench(
      { ...options(["--p1-full-runs", "30"]), timeoutMinutes: 0.001 },
      deps({
        launch: async () => ({
          browser: { close } as unknown as Browser,
          info: {
            name: "Fake",
            version: "1",
            channel: "chromium",
            headless: true,
          },
        }),
        scenarios: {
          ...fastScenarios(),
          P1: () => new Promise<BudgetResult>(() => {}),
          P2: p2,
          ime,
          a11y,
        },
      }),
    );
    expect(budget(report, "P1").reason).toMatch(/timed out/);
    expect(budget(report, "P1-small").verdict).toBe("Not measured");
    expect(budget(report, "P1-small").stats).not.toBeNull();
    for (const id of ["P2", "P3a", "P3b", "P4"]) {
      expect(budget(report, id).verdict).toBe("Not measured");
      expect(budget(report, id).cause).toBe("failure");
      expect(budget(report, id).reason).toMatch(/measuring stopped/);
    }
    expect(p2).not.toHaveBeenCalled();
    expect(ime).not.toHaveBeenCalled();
    expect(a11y).not.toHaveBeenCalled();
    expect(report.inputMethods.every((m) => m.verdict === "Not measured")).toBe(
      true,
    );
    expect(close).toHaveBeenCalled();
    expect(report.gate.exitCode).toBe(2);
  });

  it("does not run the accessibility matrix after the input-method matrix times out", async () => {
    const a11y = vi.fn(async () => []);
    const { report } = await runBench(
      { ...options(["--p1-full-runs", "30"]), timeoutMinutes: 0.001 },
      deps({
        scenarios: {
          ...fastScenarios(),
          ime: () => new Promise<never>(() => {}),
          a11y,
        },
      }),
    );
    expect(a11y).not.toHaveBeenCalled();
    expect(
      report.accessibility
        .filter((a) => a.method === "Playwright")
        .every((a) => a.status === "Not measured" && a.cause === "failure"),
    ).toBe(true);
    expect(report.gate.exitCode).toBe(2);
  });

  it("refuses a --corpus whose manifest disagrees with --seed and --notes", async () => {
    const { report } = await runBench(
      options(["--corpus", "elsewhere"]),
      deps({
        loadCorpus: async (o) => {
          const other = { ...o, seed: 7 };
          return { options: other, files: generateBenchCorpus(other).files };
        },
      }),
    );
    expect(report.gate.exitCode).toBe(2);
    expect(budget(report, "P2").reason).toMatch(
      /generated with seed 7, but this run asked for seed 20260301/,
    );
    expect(report.reproduce.command).toContain("--seed 20260301");
    expect(report.corpus.checksum).toBe("n/a");
  });

  it("reports a scenario that throws as Not measured with its error", async () => {
    const { report } = await runBench(
      options(),
      deps({
        scenarios: {
          ...fastScenarios(),
          P3a: async () => {
            throw new Error("rail never rendered");
          },
        },
      }),
    );
    expect(budget(report, "P3a").reason).toBe(
      "The scenario could not run: rail never rendered",
    );
  });
});

describe("runBench smoke comparison", () => {
  it("prints a notice and exits 0 when no CI baseline is recorded", async () => {
    const { report, notices } = await runBench(
      options(["--smoke", "--compare"]),
      deps(),
    );
    expect(report.gate.exitCode).toBe(0);
    expect(report.regressionNote).toMatch(
      /^Not measured: no CI baseline recorded/,
    );
    expect(notices).toHaveLength(1);
  });

  const baselineFrom = async (p1Ms: number): Promise<string> => {
    const { report } = await runBench(
      options(["--smoke"]),
      deps({
        scenarios: { ...fastScenarios(), "P1-small": steady("P1-small", p1Ms) },
      }),
    );
    return JSON.stringify(report);
  };

  it("does not run P1 over the whole corpus in the smoke tier", async () => {
    const { report } = await runBench(options(["--smoke"]), deps());
    expect(budget(report, "P1").cause).toBe("tier");
    expect(budget(report, "P1-small").stats?.p95).toBe(10);
  });

  it("retries once and fails when the P1-small regression repeats, labelling the metric", async () => {
    const baseline = await baselineFrom(10);
    const p1 = vi.fn(steady("P1-small", 40));
    const { report } = await runBench(
      options(["--smoke", "--compare", "base.json"]),
      deps({
        readText: async () => baseline,
        scenarios: { ...fastScenarios(), "P1-small": p1 },
      }),
    );
    expect(p1).toHaveBeenCalledTimes(2);
    const row = report.regressions.find((r) => r.id === "P1-small");
    expect(row?.verdict).toBe("Fail");
    expect(row?.metric).toBe("P1-small p95 (200-note library)");
    expect(report.gate.exitCode).toBe(1);
  });

  it("passes when the retry no longer regresses", async () => {
    const baseline = await baselineFrom(10);
    const p1 = vi
      .fn(steady("P1-small", 10))
      .mockImplementationOnce(steady("P1-small", 40));
    const { report } = await runBench(
      options(["--smoke", "--compare", "base.json"]),
      deps({
        readText: async () => baseline,
        scenarios: { ...fastScenarios(), "P1-small": p1 },
      }),
    );
    expect(p1).toHaveBeenCalledTimes(2);
    expect(report.gate.exitCode).toBe(0);
    expect(report.gate.verdict).toBe("Pass");
    expect(report.limitations.join(" ")).toMatch(/measured once more/);
  });

  it("refuses a baseline made from a different corpus", async () => {
    const baseline = await baselineFrom(10);
    const { report } = await runBench(
      options(["--smoke", "--compare", "base.json", "--seed", "7"]),
      deps({ readText: async () => baseline }),
    );
    expect(report.regressions.every((r) => r.verdict === "Not measured")).toBe(
      true,
    );
    expect(report.gate.exitCode).toBe(2);
  });
});

describe("P1 library", () => {
  it("serves P1 a 200-note library that includes the 20,000-word document", async () => {
    let served: Record<string, string> = {};
    await runBench(
      options(["--notes", "300"]),
      deps({
        serve: async (libraries) => {
          served = libraries;
          return { origin: "http://127.0.0.1:1", close: async () => {} };
        },
      }),
    );
    const full = JSON.parse(served[LIBRARY_ROUTE] ?? "[]") as BenchNote[];
    const p1 = JSON.parse(served[P1_LIBRARY_ROUTE] ?? "[]") as BenchNote[];
    expect(full.length).toBeGreaterThan(300);
    expect(p1).toHaveLength(P1_LIBRARY_NOTES);
    expect(p1.some((n) => n.body.length > 100_000)).toBe(true);
  });

  it("explains a short full-library P1 with its runs, p95 and budget multiple", () => {
    expect(shortRunReason(1, 30, 5019, 272.1)).toBe(
      "Only 1 of 30 runs completed with the 5,019-note library; the completed run measured p95 272.1 ms, about 5.4 times the 50 ms budget",
    );
    expect(shortRunReason(2, 30, 5019, 100)).toMatch(/completed runs measured/);
  });

  it("keeps the long document when it sorts after the first 200 notes", () => {
    const longNote: BenchNote = {
      id: "long",
      title: "Long",
      body: "x",
      tags: [],
      createdAt: "2026-03-01T00:00:00.000Z",
      updatedAt: "2026-03-01T00:00:00.000Z",
    };
    const notes = Array.from({ length: 250 }, (_, i) => ({
      ...longNote,
      id: `n${i}`,
    }));
    const picked = p1LibraryNotes([...notes, longNote], longNote);
    expect(picked).toHaveLength(P1_LIBRARY_NOTES);
    expect(picked.filter((n) => n.id === "long")).toHaveLength(1);
  });
});
