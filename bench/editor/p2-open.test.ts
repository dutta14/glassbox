import { describe, expect, it } from "vitest";
import { budgetById } from "./budgets.ts";
import { summarise } from "./metrics.ts";
import { measuredResult } from "./scenarios/result.ts";
import { withOpenFailures } from "./scenarios/p2-open.ts";

const measured = (runs: number, ms: number) =>
  measuredResult(budgetById("P2"), "absolute", {
    stats: summarise(Array.from({ length: runs }, () => ms)),
    runs,
    samplesPerRun: 1,
  });

describe("withOpenFailures", () => {
  it("fails P2 for an open that never became editable even with fewer than 30 samples", () => {
    const short = measured(12, 100);
    expect(short.verdict).toBe("Not measured");
    const r = withOpenFailures(
      short,
      ["The editor never opened"],
      13,
      "absolute",
    );
    expect(r.verdict).toBe("Fail");
    expect(r.cause).toBeNull();
    expect(r.reason).toBe(
      "1 of 13 opens never became editable; only 12 runs of 30 measured",
    );
    expect(r.stats?.p95).toBe(100);
  });

  it("fails P2 for a failed open even when the timing held", () => {
    const r = withOpenFailures(measured(30, 100), ["x"], 31, "absolute");
    expect(r.verdict).toBe("Fail");
    expect(r.reason).toBe("1 of 31 opens never became editable");
  });

  it("leaves the smoke tier unjudged but notes the failed open", () => {
    const smoke = measuredResult(budgetById("P2"), "smoke", {
      stats: summarise([100]),
      runs: 1,
      samplesPerRun: 1,
    });
    const r = withOpenFailures(smoke, ["x"], 2, "smoke");
    expect(r.cause).toBe("tier");
    expect(r.notes.join(" ")).toMatch(/1 of 2 opens never became editable/);
  });
});
