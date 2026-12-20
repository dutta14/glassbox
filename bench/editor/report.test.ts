import { describe, expect, it } from "vitest";
import { CLAIMS_RULE, renderMarkdown, SECTION_HEADINGS } from "./report.ts";
import { sampleReport } from "./sample-report.ts";

describe("renderMarkdown", () => {
  it("matches the golden report for a fixed result", async () => {
    await expect(renderMarkdown(sampleReport())).toMatchFileSnapshot(
      "./__golden__/report.md",
    );
  });

  it("uses the fixed headings, in order", () => {
    const md = renderMarkdown(sampleReport());
    const found = [...md.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(found).toEqual([...SECTION_HEADINGS]);
  });

  it("never renders Not measured as a pass", () => {
    const md = renderMarkdown(sampleReport());
    const row = md.split("\n").find((l) => l.startsWith("| P4 "));
    expect(row).toMatch(/Not measured: /);
    expect(row).not.toMatch(/Pass/);
  });

  it("never gives the P1-small diagnostic a verdict", () => {
    const row = renderMarkdown(sampleReport())
      .split("\n")
      .find((l) => l.startsWith("| P1-small "));
    expect(row).toMatch(/\| Not measured: Diagnostic, not judged/);
    expect(row).not.toMatch(/\| (Pass|Fail)/);
  });

  it("says plainly when it is not the reference machine", () => {
    expect(renderMarkdown(sampleReport())).toMatch(
      /not made on the designated reference machine/,
    );
  });

  it("prints the honest-claims rule in Known limitations", () => {
    const md = renderMarkdown(sampleReport());
    const limits = md.slice(md.indexOf("## Known limitations"));
    expect(limits).toContain(CLAIMS_RULE);
    expect(CLAIMS_RULE).toMatch(/Obsidian-grade for writing/);
  });

  it("escapes pipes so a reason cannot break a table", () => {
    const r = sampleReport();
    r.budgets[0] = { ...r.budgets[0]!, reason: "a | b" };
    expect(renderMarkdown(r)).toContain("a \\| b");
  });
});
