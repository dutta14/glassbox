// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D13)
import type { DateBasis } from "../types";
import { COPY } from "./copy";

const plural = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;

/**
 * Every fixed string Explore shows (D13). Imported only by the lazy Explore
 * chunk, so none of it costs the first page anything. Never: confidence
 * percentages, belief or change language, or generated text.
 */
export const EXPLORE_COPY = {
  ...COPY.explore,
  eyebrow: "Ask · Evidence across time",
  title: (topic: string) => `${topic}, across time`,
  titleEmpty: "Evidence across time",
  subtitle:
    "Passages in date order, as recorded. Record dates are not when events happened.",
  scopeHeading: "Scope",
  scopeEyebrow: "Applied scope · Keyword search",
  topic: "Topic",
  from: "From",
  to: "To",
  basis: "Date based on",
  bases: {
    created: "Source created",
    published: "Source published",
    updated: "Last modified",
  } satisfies Record<DateBasis, string>,
  basisDisabled: {
    published: "No notes in this notebook have a Source published date.",
    updated: "No notes in this notebook have a Last modified date.",
  },
  tags: "Tags",
  collections: "Collections",
  allTags: "All tags",
  allCollections: "All collections",
  addTag: "Add a tag",
  addCollection: "Add a collection",
  removeTag: (tag: string) => `Remove tag ${tag}`,
  removeCollection: (title: string) => `Remove collection ${title}`,
  matchAnyTag: "Match any selected tag",
  matchAnyCollection: "Match any selected collection",
  timeZone: "Time zone",
  apply: "Apply filters",
  clear: "Clear filters",
  applied: (from: string, to: string, timeZone: string) =>
    `Applied ${from} → ${to} · calendar-day precision · ${timeZone}`,
  appliedFrom: (day: string) => `${day} inclusive`,
  appliedTo: (day: string) => `${day} exclusive`,
  appliedOpenFrom: "From the beginning",
  appliedOpenTo: "to now",
  appliedNone: "No date range · every matching passage, dated or not",
  rules:
    "Tags: match any selected tag · Collections: match any selected collection · current source revisions",
  orderDated: "Keyword search · chronological within each group",
  orderUndated: "Keyword search · most matching first",
  compare: "Compare periods",
  periodLabel: { a: "Period A", b: "Period B" },
  groupHeading: (period: string) => `Passages from ${period}`,
  resultsHeading: "Matching passages",
  groupLabel: (period: string, tags: string, collections: string) =>
    `${period} · ${tags} · ${collections}`,
  count: (n: number, interval: string) =>
    `${plural(n, "matching passage", "matching passages")} · ${interval}`,
  countUndated: (n: number) =>
    plural(n, "matching passage", "matching passages"),
  noOverlap: "Periods do not overlap",
  overlap: (dates: string) => `Periods overlap: ${dates}`,
  alsoIn: (period: "A" | "B") => `Also in Period ${period}`,
  inBoth: (n: number) =>
    `${plural(n, "passage appears", "passages appear")} in both periods`,
  periodNeedsDate: "Choose a From or To date for this period.",
  skipToB: "Skip to Period B",
  context:
    "Keep the context in view. These record dates do not establish when events occurred or when an idea began.",
  missingNotice: (n: number, basis: string) =>
    `${plural(n, "note has", "notes have")} no ${basis} date. Undated notes are outside this date range.`,
  missingLink: (basis: string) => `View missing ${basis}`,
  missingKeeps:
    "The missing-date view keeps this topic and these filters. No import or modification date will be substituted.",
  missingHeading: (basis: string) => `Missing ${basis}`,
  backToDated: "Back to dated results",
  unknown: "Unknown",
  basisUnknown: (basis: string) => `${basis}: Unknown`,
  empty:
    "No matching passages in this scope. Change the dates or remove a filter.",
  invalidRange: "Choose an end date on or after the start date",
  noTopic: "Enter a topic to see passages.",
  moreInNote: (n: number) =>
    `Also matches ${plural(n, "more passage", "more passages")} in this note`,
  aboutDates: "About these dates",
  dateKinds: {
    created: "Source created",
    published: "Source published",
    modified: "Last modified",
  },
  none: "None",
  authorship: {
    owner: "Owner-authored",
    other: "Other author",
    unknown: "Authorship unknown",
  },
  allDates: "all dates",
  precision: { day: "day", instant: "exact time" },
  showMore: "Show 20 more",
  backToReading: "Back to reading",
  backToResults: "Back to results",
  returnRegion: "Explore",
  stale:
    "This passage has changed since these results were shown. The note is open at the top.",
  gone: "That passage is no longer in these results.",
  unknownCollection: "A collection in this link isn't in this notebook.",
  loading: "Loading…",
  announce: (n: number, scope: string) =>
    `${plural(n, "passage", "passages")} in ${scope}`,
} as const;
