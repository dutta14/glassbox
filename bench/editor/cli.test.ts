import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Browser } from "@playwright/test";
import {
  BaselineExistsError,
  baselineName,
  recordBaseline,
  recordBlockers,
} from "./baseline-files.ts";
import { BrowserUnavailableError, launchBrowser } from "./browser/launch.ts";
import {
  parseCliArgs,
  reproduceCommand,
  SMOKE_CI_BASELINE,
  UsageError,
} from "./cli-args.ts";
import { MANUAL_ROWS } from "./a11y/matrix.ts";
import { IME_SCENARIOS } from "./ime/scenarios.ts";
import { manualFor, parseManualTable } from "./manual.ts";
import { sampleReport } from "./sample-report.ts";

describe("parseCliArgs", () => {
  it("defaults to the absolute tier over 5,000 notes", () => {
    expect(parseCliArgs([])).toMatchObject({
      tier: "absolute",
      notes: 5000,
      compare: null,
      record: null,
    });
  });

  it("uses the smoke corpus and the CI baseline for --smoke --compare", () => {
    expect(parseCliArgs(["--smoke", "--compare"])).toMatchObject({
      tier: "smoke",
      notes: 200,
      compare: SMOKE_CI_BASELINE,
    });
  });

  it("takes an optional path after --record without swallowing the next flag", () => {
    expect(parseCliArgs(["--record", "--smoke"])).toMatchObject({
      record: "auto",
      tier: "smoke",
    });
    expect(parseCliArgs(["--record", "out/x.json"])).toMatchObject({
      record: "out/x.json",
    });
  });

  it("rejects unknown flags and bad numbers", () => {
    expect(() => parseCliArgs(["--fast"])).toThrow(UsageError);
    expect(() => parseCliArgs(["--runs", "0"])).toThrow(UsageError);
    expect(() => parseCliArgs(["--browser", "firefox"])).toThrow(UsageError);
    expect(() => parseCliArgs(["--p1-full-runs", "-1"])).toThrow(UsageError);
  });

  it("reads --p1-full-runs, including 0, and repeats it in the reproduce command", () => {
    const parsed = parseCliArgs(["--p1-full-runs", "30"]);
    expect(parsed).toMatchObject({ p1FullRuns: 30 });
    if (parsed === "help") throw new Error("unexpected help");
    expect(reproduceCommand(parsed)).toContain("--p1-full-runs 30");
    expect(parseCliArgs(["--p1-full-runs", "0"])).toMatchObject({
      p1FullRuns: 0,
    });
  });
});

describe("recordBaseline", () => {
  const memory = (existing: string[] = []) => {
    const files = new Map(existing.map((p) => [p, "old"]));
    return {
      files,
      exists: (p: string) => files.has(p),
      createNew: async (p: string, data: string) => {
        if (files.has(p)) throw new Error("EEXIST");
        files.set(p, data);
      },
    };
  };

  it("names a baseline by subject, commit, day and tier", () => {
    expect(baselineName(sampleReport())).toBe(
      "textarea-abc1234-20260301-absolute.json",
    );
  });

  it("writes the JSON and Markdown pair when neither exists", async () => {
    const fs = memory();
    await recordBaseline("b/x.json", "{}", "# r", fs);
    expect([...fs.files.keys()]).toEqual(["b/x.json", "b/x.md"]);
  });

  it("records a budget with numbers but too few runs, not one with no numbers", () => {
    const report = sampleReport();
    report.gate = { ...report.gate, harnessFailureIds: ["P1"] };
    expect(recordBlockers(report)).toEqual([]);
    report.budgets = report.budgets.map((b) =>
      b.id === "P1" ? { ...b, stats: null } : b,
    );
    expect(recordBlockers(report)).toEqual(["P1"]);
    report.gate = { ...report.gate, harnessFailureIds: ["ime-escape"] };
    expect(recordBlockers(report)).toEqual(["ime-escape"]);
  });

  it("refuses to overwrite either file and writes nothing", async () => {
    const fs = memory(["b/x.md"]);
    await expect(recordBaseline("b/x.json", "{}", "# r", fs)).rejects.toThrow(
      BaselineExistsError,
    );
    expect(fs.files.get("b/x.md")).toBe("old");
    expect(fs.files.has("b/x.json")).toBe(false);
  });
});

describe("launchBrowser", () => {
  it("throws BrowserUnavailableError naming each channel that failed", async () => {
    const failing = async (): Promise<Browser> => {
      throw new Error("Executable doesn't exist\nmore detail");
    };
    await expect(launchBrowser("auto", failing)).rejects.toThrow(
      /chrome: Executable doesn't exist; chromium: Executable doesn't exist/,
    );
    await expect(launchBrowser("auto", failing)).rejects.toBeInstanceOf(
      BrowserUnavailableError,
    );
  });
});

describe("manual-pass tables", () => {
  it("has a valid row for every IME scenario and screen-reader check", () => {
    const ids = (file: string) =>
      parseManualTable(
        readFileSync(`bench/editor/${file}/manual-passes.json`, "utf8"),
      ).rows.map((r) => r.id);
    expect(ids("ime")).toEqual(IME_SCENARIOS.map((s) => s.id));
    expect(ids("a11y")).toEqual(MANUAL_ROWS.map((r) => r.id));
  });

  it("rejects a Pass without tester, tool and date", () => {
    const raw = JSON.stringify({
      rows: [{ id: "x", tester: null, tool: null, date: null, status: "Pass" }],
    });
    expect(() => parseManualTable(raw)).toThrow(
      /without tester, tool and date/,
    );
  });

  it("reads a missing row as Not tested", () => {
    expect(manualFor(null, "anything").status).toBe("Not tested");
  });
});
