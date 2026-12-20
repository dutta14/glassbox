import { describe, expect, it } from "vitest";
import {
  appendEntry,
  checkAgainst,
  emptyBaseline,
  gzipSize,
  initialAssets,
  summariseFiles,
  type BundleEntry,
} from "./bundle.ts";

const entry = (total: number): BundleEntry => ({
  date: "2026-01-01T00:00:00.000Z",
  commit: "abc1234",
  node: "v22.0.0",
  justification: "initial",
  jsGzipBytes: total,
  cssGzipBytes: 0,
  totalGzipBytes: total,
  files: [],
});

describe("initialAssets", () => {
  it("lists scripts, modulepreloads and stylesheets, and skips external urls", () => {
    const html = `<link rel="icon" href="/favicon.svg">
      <script type="module" crossorigin src="/assets/index-a.js"></script>
      <link rel="modulepreload" crossorigin href="/assets/vendor-b.js">
      <link rel="stylesheet" crossorigin href="/assets/index-c.css">
      <script src="https://example.com/x.js"></script>`;
    expect(initialAssets(html)).toEqual([
      "assets/index-a.js",
      "assets/index-c.css",
      "assets/vendor-b.js",
    ]);
  });

  it("handles a relative base", () => {
    expect(initialAssets('<script src="./assets/i.js"></script>')).toEqual([
      "assets/i.js",
    ]);
  });
});

describe("checkAgainst", () => {
  const baseline = appendEntry(emptyBaseline(), entry(1000));

  it("fails on one byte of growth", () => {
    const r = checkAgainst({ totalGzipBytes: 1001 }, baseline);
    expect(r.ok).toBe(false);
    expect(r.growthBytes).toBe(1);
  });

  it("passes when unchanged or smaller", () => {
    expect(checkAgainst({ totalGzipBytes: 1000 }, baseline).ok).toBe(true);
    expect(checkAgainst({ totalGzipBytes: 900 }, baseline).ok).toBe(true);
  });

  it("fails when there is no baseline", () => {
    expect(checkAgainst({ totalGzipBytes: 1 }, emptyBaseline()).ok).toBe(false);
  });

  it("compares against the last entry only", () => {
    const grown = appendEntry(baseline, entry(1200));
    expect(checkAgainst({ totalGzipBytes: 1150 }, grown).ok).toBe(true);
  });
});

describe("appendEntry", () => {
  it("never rewrites earlier entries and needs a justification", () => {
    const first = appendEntry(emptyBaseline(), entry(1));
    const second = appendEntry(first, entry(2));
    expect(second.entries.slice(0, 1)).toEqual(first.entries);
    expect(first.entries).toHaveLength(1);
    expect(() =>
      appendEntry(first, { ...entry(3), justification: "  " }),
    ).toThrow(/justification/);
  });
});

describe("sizes", () => {
  it("gzips deterministically and sums by extension", () => {
    expect(gzipSize("a".repeat(1000))).toBe(gzipSize("a".repeat(1000)));
    expect(
      summariseFiles([
        { path: "a.js", gzipBytes: 10 },
        { path: "b.css", gzipBytes: 4 },
      ]),
    ).toEqual({ jsGzipBytes: 10, cssGzipBytes: 4, totalGzipBytes: 14 });
  });
});
