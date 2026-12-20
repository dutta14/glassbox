import { describe, expect, it } from "vitest";
import {
  comparabilityProblem,
  compareToBaseline,
  isRegression,
} from "./compare.ts";
import { sampleReport } from "./sample-report.ts";
import { summarise } from "./metrics.ts";
import type { BenchReport } from "./types.ts";

const withP1 = (p95: number | null): BenchReport => {
  const r = sampleReport();
  r.budgets = r.budgets.map((b) =>
    b.id === "P1-small"
      ? { ...b, stats: p95 === null ? null : summarise([p95, p95, p95]) }
      : b,
  );
  return r;
};

describe("isRegression", () => {
  it("needs both more than 20 percent and more than 5 ms", () => {
    expect(isRegression(100, 121)).toBe(true);
    expect(isRegression(100, 119)).toBe(false);
    expect(isRegression(10, 14)).toBe(false); // 40 percent, but only 4 ms
    expect(isRegression(10, 16)).toBe(true);
    expect(isRegression(10, 15)).toBe(false); // exactly 5 ms is not over
  });

  it("never flags an improvement", () => {
    expect(isRegression(100, 10)).toBe(false);
  });
});

describe("compareToBaseline", () => {
  it("passes a stable p95 and fails a regressed one", () => {
    const base = withP1(40);
    expect(
      compareToBaseline(withP1(41), base).find((r) => r.id === "P1-small")
        ?.verdict,
    ).toBe("Pass");
    const bad = compareToBaseline(withP1(60), base).find(
      (r) => r.id === "P1-small",
    );
    expect(bad?.verdict).toBe("Fail");
    expect(bad?.reason).toMatch(/50%/);
  });

  it("is Not measured by failure when either side lacks a number", () => {
    const missingNow = compareToBaseline(withP1(null), withP1(40)).find(
      (r) => r.id === "P1-small",
    );
    expect(missingNow?.verdict).toBe("Not measured");
    expect(missingNow?.cause).toBe("failure");
    const missingBase = compareToBaseline(withP1(40), withP1(null)).find(
      (r) => r.id === "P1-small",
    );
    expect(missingBase?.cause).toBe("failure");
  });
});

describe("comparabilityProblem", () => {
  it("rejects a different corpus, tier or schema", () => {
    const a = sampleReport();
    expect(comparabilityProblem(a, sampleReport())).toBeNull();
    const other = sampleReport();
    other.corpus.checksum = "f".repeat(64);
    expect(comparabilityProblem(a, other)).toMatch(/checksum/);
    const tier = sampleReport();
    tier.tier = "smoke";
    expect(comparabilityProblem(a, tier)).toMatch(/tier/);
  });
});
