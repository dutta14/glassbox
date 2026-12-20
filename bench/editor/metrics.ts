/**
 * Percentiles are nearest-rank: sort ascending, take the value at rank
 * ceil(p / 100 * n), counting from 1. Every reported percentile is therefore
 * a sample that was actually observed, never an interpolation between two.
 * p0 is the minimum and p100 the maximum.
 */
export const percentile = (samples: readonly number[], p: number): number => {
  if (samples.length === 0) throw new RangeError("percentile of no samples");
  if (p < 0 || p > 100) throw new RangeError("percentile must be 0 to 100");
  const sorted = [...samples].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1] as number;
};

export const mean = (samples: readonly number[]): number => {
  if (samples.length === 0) throw new RangeError("mean of no samples");
  return samples.reduce((sum, v) => sum + v, 0) / samples.length;
};

/** Sample variance (divides by n - 1). One sample has no spread, so 0. */
export const variance = (samples: readonly number[]): number => {
  if (samples.length < 2) return 0;
  const m = mean(samples);
  return (
    samples.reduce((sum, v) => sum + (v - m) ** 2, 0) / (samples.length - 1)
  );
};

export interface Summary {
  count: number;
  min: number;
  max: number;
  mean: number;
  /** Sample variance, in the square of the sample unit. */
  variance: number;
  /** Square root of `variance`, in the sample unit. */
  stdev: number;
  p50: number;
  p95: number;
  p99: number;
}

export const summarise = (samples: readonly number[]): Summary => {
  if (samples.length === 0) throw new RangeError("summary of no samples");
  const v = variance(samples);
  return {
    count: samples.length,
    min: percentile(samples, 0),
    max: percentile(samples, 100),
    mean: mean(samples),
    variance: v,
    stdev: Math.sqrt(v),
    p50: percentile(samples, 50),
    p95: percentile(samples, 95),
    p99: percentile(samples, 99),
  };
};

/** Rounds for display and storage without hiding sub-millisecond detail. */
export const round = (value: number, places = 1): number => {
  const f = 10 ** places;
  return Math.round(value * f) / f;
};
