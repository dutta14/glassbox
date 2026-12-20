import { describe, expect, it } from "vitest";
import { computeGate } from "./gate.ts";
import { summarise } from "./metrics.ts";
import { sampleReport } from "./sample-report.ts";
import { notMeasured, budgetById } from "./budgets.ts";
import type { BudgetResult, RegressionResult } from "./types.ts";

const base = () => {
  const r = sampleReport();
  return {
    tier: r.tier,
    budgets: r.budgets.map((b): BudgetResult =>
      b.verdict === "Fail" || b.cause === "failure"
        ? { ...b, verdict: "Pass", cause: null, reason: null }
        : b,
    ),
    regressions: [] as RegressionResult[],
    inputMethods: r.inputMethods,
    accessibility: r.accessibility,
  };
};

describe("computeGate", () => {
  it("passes when nothing failed; absent subjects are excluded, not passed", () => {
    const g = computeGate(base());
    expect(g.exitCode).toBe(0);
    expect(g.verdict).toBe("Pass");
    expect(g.notMeasuredIds).toContain("P4");
    expect(g.failedIds).toEqual([]);
  });

  it("exits 1 and names the failed budget ids", () => {
    const input = base();
    input.budgets = input.budgets.map((b) =>
      b.id === "P2" ? { ...b, verdict: "Fail", reason: "slow" } : b,
    );
    const g = computeGate(input);
    expect(g.exitCode).toBe(1);
    expect(g.failedIds).toEqual(["P2"]);
    expect(g.summary).toMatch(/failed: P2/);
  });

  it("exits 2 when something that should have been measured was not", () => {
    const input = base();
    input.budgets = input.budgets.map((b) =>
      b.id === "P1"
        ? notMeasured(budgetById("P1"), "failure", "no browser")
        : b,
    );
    const g = computeGate(input);
    expect(g.exitCode).toBe(2);
    expect(g.harnessFailureIds).toEqual(["P1"]);
  });

  it("leaves diagnostic rows out of the gate", () => {
    const input = base();
    input.budgets = [
      ...input.budgets,
      {
        ...notMeasured(budgetById("P1-small"), "diagnostic", "not judged"),
        stats: summarise([500]),
      },
    ];
    const g = computeGate(input);
    expect(g.exitCode).toBe(0);
    expect(g.summary).not.toMatch(/P1-small/);
  });

  it("a failed IME scenario fails the absolute tier only", () => {
    const input = base();
    input.inputMethods = input.inputMethods.map((m) => ({
      ...m,
      verdict: "Fail" as const,
      reason: "lost a character",
    }));
    expect(computeGate(input).exitCode).toBe(1);
    expect(computeGate({ ...input, tier: "smoke" }).exitCode).toBe(0);
  });

  it("smoke tier fails on a regression and retries nothing here", () => {
    const input = { ...base(), tier: "smoke" as const };
    input.regressions = [
      {
        id: "P1",
        metric: "P1 p95",
        cause: null,
        baseline: 10,
        current: 30,
        deltaPercent: 200,
        verdict: "Fail",
        reason: "rose",
      },
    ];
    const g = computeGate(input);
    expect(g.exitCode).toBe(1);
    expect(g.failedIds).toEqual(["P1 regression"]);
  });

  it("smoke tier with no comparison reports Not measured, never Pass", () => {
    const g = computeGate({ ...base(), tier: "smoke" });
    expect(g.exitCode).toBe(0);
    expect(g.verdict).toBe("Not measured");
  });
});
