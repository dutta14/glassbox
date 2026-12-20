import { describe, expect, it } from "vitest";
import { mean, percentile, round, summarise, variance } from "./metrics.ts";

describe("percentile (nearest rank)", () => {
  it("returns the observed value at rank ceil(p/100 * n)", () => {
    const five = [50, 15, 40, 20, 35];
    expect(percentile(five, 50)).toBe(35);
    expect(percentile(five, 95)).toBe(50);
    expect(percentile(five, 99)).toBe(50);
    expect(percentile(five, 20)).toBe(15);
    expect(percentile(five, 21)).toBe(20);
  });

  it("matches 1..100 exactly", () => {
    const hundred = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(hundred, 50)).toBe(50);
    expect(percentile(hundred, 95)).toBe(95);
    expect(percentile(hundred, 99)).toBe(99);
  });

  it("takes the extremes at 0 and 100 and never interpolates", () => {
    const two = [10, 1000];
    expect(percentile(two, 0)).toBe(10);
    expect(percentile(two, 50)).toBe(10);
    expect(percentile(two, 51)).toBe(1000);
    expect(percentile(two, 100)).toBe(1000);
  });

  it("handles one sample, repeats and does not reorder its input", () => {
    expect(percentile([7], 99)).toBe(7);
    expect(percentile([3, 3, 3], 95)).toBe(3);
    const input = [3, 1, 2];
    percentile(input, 50);
    expect(input).toEqual([3, 1, 2]);
  });

  it("rejects no samples and impossible percentiles", () => {
    expect(() => percentile([], 50)).toThrow(RangeError);
    expect(() => percentile([1], 101)).toThrow(RangeError);
    expect(() => percentile([1], -1)).toThrow(RangeError);
  });
});

describe("variance and summarise", () => {
  const set = [2, 4, 4, 4, 5, 5, 7, 9];

  it("uses the sample variance of a hand-checked set", () => {
    expect(mean(set)).toBe(5);
    expect(variance(set)).toBeCloseTo(32 / 7, 10);
  });

  it("has no spread for one sample", () => {
    expect(variance([42])).toBe(0);
  });

  it("summarises everything at once", () => {
    const s = summarise(set);
    expect(s).toMatchObject({ count: 8, min: 2, max: 9, mean: 5, p50: 4 });
    expect(s.p95).toBe(9);
    expect(s.p99).toBe(9);
    expect(s.stdev).toBeCloseTo(Math.sqrt(32 / 7), 10);
  });

  it("refuses an empty set", () => {
    expect(() => summarise([])).toThrow(RangeError);
  });

  it("rounds for display", () => {
    expect(round(1.2345)).toBe(1.2);
    expect(round(1.2355, 2)).toBe(1.24);
  });
});
