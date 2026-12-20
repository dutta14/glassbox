// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D6)
import type { ExplorePeriod, ExploreScope } from "../types";

/**
 * The Explore URL is the Explore state. Writing is exact and eager, so Ask can
 * link to it; reading lives in exploreParse.ts and loads with Explore.
 */

export const EXPLORE_PATH = "/explore";

export type ExploreView = "dated" | "missing";

const periodText = (p: ExplorePeriod): string =>
  `${p.from ?? ""}..${p.to ?? ""}`;

export const exploreSearch = (
  scope: ExploreScope,
  view: ExploreView = "dated",
): string => {
  const params = new URLSearchParams();
  params.set("topic", scope.topic);
  if (scope.from) params.set("from", scope.from);
  if (scope.to) params.set("to", scope.to);
  params.set("basis", scope.basis);
  for (const tag of scope.tags) params.append("tag", tag);
  for (const col of scope.collections) params.append("col", col);
  params.set("tz", scope.timeZone);
  params.set("at", scope.capturedNow);
  if (scope.compare) {
    params.set("a", periodText(scope.compare.a));
    params.set("b", periodText(scope.compare.b));
  }
  if (view === "missing") params.set("view", "missing");
  return params.toString();
};

export const explorePath = (
  scope: ExploreScope,
  view: ExploreView = "dated",
): string => `${EXPLORE_PATH}?${exploreSearch(scope, view)}`;
