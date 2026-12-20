import { describe, expect, it } from "vitest";
import {
  absentResult,
  BUDGETS,
  budgetById,
  describeThresholds,
  judge,
  MIN_RUNS,
} from "./budgets.ts";
import { summarise } from "./metrics.ts";

const run = (id: string, samples: number[], runs = 30, per = 500) =>
  judge(
    budgetById(id),
    { stats: summarise(samples), runs, samplesPerRun: per },
    "absolute",
  );

describe("budgets as data", () => {
  it("has P1 to P7, with P3 as two halves", () => {
    expect(BUDGETS.map((b) => b.id)).toEqual([
      "P1",
      "P2",
      "P3a",
      "P3b",
      "P4",
      "P5",
      "P6",
      "P7",
    ]);
  });

  it("matches the lane contract thresholds", () => {
    expect(describeThresholds(budgetById("P1"))).toBe(
      "p95 ≤ 50 ms · p99 ≤ 100 ms",
    );
    expect(describeThresholds(budgetById("P2"))).toBe("p95 ≤ 300 ms");
    expect(describeThresholds(budgetById("P3a"))).toBe("p95 ≤ 3 s");
    expect(describeThresholds(budgetById("P3b"))).toBe("p95 ≤ 15 s");
    expect(describeThresholds(budgetById("P4"))).toBe("p95 ≤ 200 ms");
    expect(describeThresholds(budgetById("P5"))).toBe("p95 ≤ 100 ms");
    expect(describeThresholds(budgetById("P6"))).toBe("p95 ≤ 150 ms");
    expect(describeThresholds(budgetById("P7"))).toBe("≤ 300 KB");
  });

  it("gives every absent subject an owner and a reason", () => {
    for (const id of ["P3b", "P4", "P5", "P6", "P7"]) {
      const r = absentResult(budgetById(id));
      expect(r.verdict).toBe("Not measured");
      expect(r.cause).toBe("absent-subject");
      expect(r.reason).toMatch(/Editor 0\d/);
    }
  });

  it("refuses to call a measurable budget absent", () => {
    expect(() => absentResult(budgetById("P1"))).toThrow();
  });
});

describe("judge", () => {
  const fast = Array.from({ length: 100 }, () => 10);

  it("passes within budget", () => {
    expect(run("P1", fast).verdict).toBe("Pass");
  });

  it("fails and names the breached statistic", () => {
    const slow = Array.from({ length: 100 }, () => 80);
    const r = run("P1", slow);
    expect(r.verdict).toBe("Fail");
    expect(r.reason).toMatch(/p95 80\.0 ms exceeds 50 ms/);
  });

  it("fails on p99 alone", () => {
    const tail = [...Array.from({ length: 97 }, () => 10), 150, 150, 150];
    const r = run("P1", tail);
    expect(r.verdict).toBe("Fail");
    expect(r.reason).toMatch(/p99/);
    expect(r.reason).not.toMatch(/p95/);
  });

  it("treats fewer than 30 runs as Not measured by failure, never a pass", () => {
    const r = run("P1", fast, MIN_RUNS - 1);
    expect(r.verdict).toBe("Not measured");
    expect(r.cause).toBe("failure");
  });

  it("treats fewer than 500 keystrokes per P1 run as Not measured", () => {
    const r = run("P1", fast, 30, 499);
    expect(r.verdict).toBe("Not measured");
    expect(r.cause).toBe("failure");
  });

  it("never judges the smoke tier against an absolute budget", () => {
    const r = judge(
      budgetById("P1"),
      { stats: summarise(fast), runs: 3, samplesPerRun: 50 },
      "smoke",
    );
    expect(r.verdict).toBe("Not measured");
    expect(r.cause).toBe("tier");
  });
});
