// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D6)
import type { DateBasis, ExplorePeriod, ExploreScope } from "../types";
import type { Clock } from "./clock";
import type { ExploreView } from "./exploreUrl";

/**
 * Reading the Explore URL is total: anything unknown or malformed is dropped
 * and nothing here throws. Lazy, with Explore; writing stays in exploreUrl.ts.
 */

export interface ParsedExplore {
  scope: ExploreScope;
  view: ExploreView;
  /** True when the URL had no usable `at`, so now was used and should be
      recorded with a replace. */
  missingAt: boolean;
}

const BASES: readonly DateBasis[] = ["created", "published", "updated"];

/* The shape only. An impossible day like 2021-02-30 is kept so the resolver
   reports it, rather than silently widening the range by dropping it. */
const DAY_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

const day = (value: string | null): string | null =>
  value !== null && DAY_SHAPE.test(value) ? value : null;

const isZone = (value: string): boolean => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const period = (value: string | null): ExplorePeriod | null => {
  if (value === null) return null;
  const parts = value.split("..");
  if (parts.length !== 2) return null;
  const from = parts[0] === "" ? null : day(parts[0]);
  const to = parts[1] === "" ? null : day(parts[1]);
  if (parts[0] !== "" && from === null) return null;
  if (parts[1] !== "" && to === null) return null;
  return { from, to };
};

const sortedUnique = (values: readonly string[]): string[] =>
  [...new Set(values.filter((v) => v.trim() !== ""))].sort();

const EMPTY_PERIOD: ExplorePeriod = { from: null, to: null };

/** The largest time value a Date can hold. */
const MAX_TIME = 8.64e15;

export const parseExploreUrl = (
  search: string,
  clock: Clock,
): ParsedExplore => {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    params = new URLSearchParams();
  }
  const basisParam = params.get("basis");
  const basis = BASES.find((b) => b === basisParam) ?? "created";
  const tz = params.get("tz");
  const at = params.get("at");
  const atTime = at !== null ? Date.parse(at) : Number.NaN;
  /* The interval's ceiling is one millisecond after `at`, so the latest
     usable `at` is one millisecond before the last representable Date. */
  const missingAt = !(Number.isFinite(atTime) && atTime + 1 <= MAX_TIME);
  const a = period(params.get("a"));
  const b = period(params.get("b"));
  return {
    scope: {
      topic: (params.get("topic") ?? "").trim(),
      from: day(params.get("from")),
      to: day(params.get("to")),
      basis,
      tags: sortedUnique(params.getAll("tag").map((t) => t.toLowerCase())),
      collections: sortedUnique(params.getAll("col")),
      timeZone: tz !== null && isZone(tz) ? tz : clock.timeZone,
      capturedNow: missingAt
        ? clock.now.toISOString()
        : new Date(atTime).toISOString(),
      compare: a || b ? { a: a ?? EMPTY_PERIOD, b: b ?? EMPTY_PERIOD } : null,
    },
    view: params.get("view") === "missing" ? "missing" : "dated",
    missingAt,
  };
};
