// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D5)
import type { ExploreScope, StructuredRequest } from "../types";
import type { Clock } from "./clock";
import { boundsOf } from "./interval";
import { DATE_BASIS } from "./request";

/**
 * Whether an Ask question is about a topic across time, and if so the Explore
 * scope it reads as. Eager and tiny on purpose: Explore itself is lazy, and
 * this only decides whether to show a link to it.
 */

export const EXPLORE_CUE =
  /\b(?:over (?:time|the years)|across (?:the )?(?:years|time)|how (?:has|have|did)\b.*\b(?:change|evolve)|evolv\w*)/i;

const CUE_PHRASES =
  /\b(?:over (?:time|the years)|across (?:the )?(?:years|time))\b/gi;

const QUESTION_FRAME =
  /^(?:what|how|when|where)\s+(?:did|do|have|has)\s+i\s+(?:write|written|say|said|note|noted|think|thought)\s+(?:about|on|of)\s+/i;

const CHANGE_FRAME =
  /^how\s+(?:has|have|did)\s+(?:my\s+)?(.+?)\s+(?:changed?|evolved?)\b.*$/i;

const DAY_MS = 86_400_000;
const LONG_SPAN_DAYS = 31;

/** The topic as the Topic field should show it: the subject, without the
    question around it. */
export const exploreTopic = (topic: string): string =>
  topic
    .replace(CUE_PHRASES, " ")
    .trim()
    .replace(CHANGE_FRAME, "$1")
    .replace(QUESTION_FRAME, "")
    .replace(/[\s?.!,;:]+$/, "")
    .replace(/\s+/g, " ")
    .trim();

const spansLong = (request: StructuredRequest): boolean => {
  const date = request.date;
  if (!date) return false;
  if (date.from === null || date.to === null) return true;
  return Date.parse(date.to) - Date.parse(date.from) > LONG_SPAN_DAYS * DAY_MS;
};

const sortedUnique = (values: readonly string[]): string[] =>
  [...new Set(values)].sort();

export const exploreOffer = (
  request: StructuredRequest,
  clock: Clock,
): ExploreScope | null => {
  if (request.topicTerms.length === 0) return null;
  if (request.command !== "none" && request.command !== "tag") return null;
  if (!spansLong(request) && !EXPLORE_CUE.test(request.raw)) return null;
  const topic = exploreTopic(request.topic);
  if (topic === "") return null;
  const bounds = request.date
    ? boundsOf(request.date)
    : { from: null, to: null };
  return {
    topic,
    from: bounds.from,
    to: bounds.to,
    basis: request.date?.basis ?? DATE_BASIS,
    tags: sortedUnique(
      request.tags ?? (request.tag !== null ? [request.tag] : []),
    ),
    collections: [],
    timeZone: request.date?.timeZone ?? clock.timeZone,
    capturedNow: request.date?.capturedNow ?? clock.now.toISOString(),
    compare: null,
  };
};
