// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D4, D7, D8, D9)
import type {
  Book,
  DateConstraint,
  ExplorePeriod,
  ExploreScope,
  Note,
  ScoredChunk,
  StructuredRequest,
} from "../types";
import type { Clock } from "./clock";
import {
  basisInstant,
  comparableTime,
  datesOf,
  type NoteDates,
  type RecordLookup,
  type ResolvedDate,
} from "./dates";
import {
  resolveInterval,
  type DateBounds,
  type IntervalResult,
} from "./interval";
import { inScope, searchTermsOf } from "./router";
import { passesGate } from "./select";
import { searchTerms, type TfIdfIndex } from "./tfidf";
import { tokenize } from "./tokenize";
import type { ExploreView } from "./exploreUrl";

/**
 * Explore lists eligible passages; it never answers. Everything here is pure:
 * the same scope over the same notes and index gives the same groups in the
 * same order, which is what lets a URL stand for a result.
 */

export const PAGE_SIZE = 20;

export type GroupId = "all" | "a" | "b" | "missing";

export interface ExplorePassage {
  chunk: ScoredChunk;
  note: Note;
  dates: NoteDates;
  /** The date on the basis, or null: shown as Unknown, never substituted. */
  date: ResolvedDate | null;
  /** Gated passages in the same note that this one stands for. */
  moreInNote: number;
  /** The other period this note's passage also appears in, if any. */
  alsoIn: "a" | "b" | null;
}

export type GroupProblem = "needs-date" | "invalid-date" | null;

export interface ExploreGroup {
  id: GroupId;
  bounds: DateBounds;
  interval: DateConstraint | null;
  problem: GroupProblem;
  passages: ExplorePassage[];
  total: number;
}

export interface ExploreOverlap {
  overlaps: boolean;
  /** Inclusive day bounds of the shared stretch, when there is one. */
  bounds: DateBounds | null;
  /** Notes shown in both groups. */
  count: number;
}

export type ExploreProblem = "no-topic" | "invalid-date" | null;

export interface ExploreResult {
  request: StructuredRequest;
  /** Whether any date constraint applies, to the range or to a period. */
  dated: boolean;
  groups: ExploreGroup[];
  missing: { count: number; basis: ExploreScope["basis"] };
  overlap: ExploreOverlap | null;
  problem: ExploreProblem;
  /** Collection ids in the scope that this workspace does not have. */
  unknownCollections: string[];
}

export interface ExploreInput {
  scope: ExploreScope;
  notes: readonly Note[];
  books: readonly Book[];
  index: TfIdfIndex;
  records?: RecordLookup;
  view?: ExploreView;
}

/** The clock a scope was applied at. Rerunning it later sees the same now. */
export const clockOf = (scope: ExploreScope): Clock => ({
  now: new Date(scope.capturedNow),
  timeZone: scope.timeZone,
});

const resolve = (bounds: DateBounds, scope: ExploreScope): IntervalResult =>
  resolveInterval(bounds, scope.basis, clockOf(scope), "filter");

/** The AI 01 request an Explore scope stands for (D4). */
export const toRequest = (scope: ExploreScope): StructuredRequest => {
  const topic = scope.topic.trim();
  const range = resolve(scope, scope);
  return {
    raw: topic,
    command: "none",
    topic,
    topicTerms: tokenize(topic),
    contextTerms: [],
    tag: scope.tags[0] ?? null,
    tags: [...scope.tags],
    date: range.kind === "ok" ? range.date : null,
    dateProblem:
      range.kind === "invalid"
        ? {
            phrase: range.label,
            reason:
              range.problem === "unreadable" ? "unsupported" : range.problem,
          }
        : null,
  };
};

interface Entry {
  best: ScoredChunk;
  others: number;
  note: Note;
  dates: NoteDates;
  date: ResolvedDate | null;
  time: number | null;
}

const start = (chunk: ScoredChunk): number =>
  chunk.locator?.start ?? chunk.position;

const byRelevance = (a: Entry, b: Entry): number =>
  b.best.score - a.best.score ||
  (a.note.id < b.note.id ? -1 : a.note.id > b.note.id ? 1 : 0) ||
  start(a.best) - start(b.best);

const byTime = (a: Entry, b: Entry): number =>
  (a.time ?? 0) - (b.time ?? 0) ||
  (a.note.id < b.note.id ? -1 : a.note.id > b.note.id ? 1 : 0) ||
  start(a.best) - start(b.best);

/**
 * Splits topic-matching notes by the basis against one interval. Every note
 * lands in exactly one of the three; a note with no usable date is never
 * placed in or out of a range by any other date.
 */
export const partition = <T extends { time: number | null }>(
  entries: readonly T[],
  interval: DateConstraint,
): { inRange: T[]; outOfRange: T[]; missing: T[] } => {
  const from = interval.from ? Date.parse(interval.from) : null;
  const to = interval.to ? Date.parse(interval.to) : null;
  const inRange: T[] = [];
  const outOfRange: T[] = [];
  const missing: T[] = [];
  for (const entry of entries) {
    const t = entry.time;
    if (t === null) missing.push(entry);
    else if ((from !== null && t < from) || (to !== null && t >= to))
      outOfRange.push(entry);
    else inRange.push(entry);
  }
  return { inRange, outOfRange, missing };
};

const passage = (
  entry: Entry,
  alsoIn: "a" | "b" | null = null,
): ExplorePassage => ({
  chunk: entry.best,
  note: entry.note,
  dates: entry.dates,
  date: entry.date,
  moreInNote: entry.others,
  alsoIn,
});

const group = (
  id: GroupId,
  bounds: DateBounds,
  interval: DateConstraint | null,
  problem: GroupProblem,
  passages: ExplorePassage[] = [],
): ExploreGroup => ({
  id,
  bounds,
  interval,
  problem,
  passages,
  total: passages.length,
});

/** One gated passage per note: the best scoring, then the earliest. */
const entriesOf = (
  chunks: readonly ScoredChunk[],
  notesById: ReadonlyMap<string, Note>,
  scope: ExploreScope,
  records?: RecordLookup,
): Entry[] => {
  const byNote = new Map<string, { best: ScoredChunk; count: number }>();
  for (const chunk of chunks) {
    if (!passesGate(chunk)) continue;
    const seen = byNote.get(chunk.noteId);
    if (!seen) byNote.set(chunk.noteId, { best: chunk, count: 1 });
    else {
      seen.count += 1;
      if (
        chunk.score > seen.best.score ||
        (chunk.score === seen.best.score && start(chunk) < start(seen.best))
      )
        seen.best = chunk;
    }
  }
  const entries: Entry[] = [];
  for (const [noteId, { best, count }] of byNote) {
    const note = notesById.get(noteId);
    if (!note) continue;
    const dates = datesOf(note, records?.(noteId));
    const date = basisInstant(dates, scope.basis);
    entries.push({
      best,
      others: count - 1,
      note,
      dates,
      date,
      time: date ? comparableTime(date, scope.timeZone) : null,
    });
  }
  return entries;
};

const periodGroup = (
  id: "a" | "b",
  period: ExplorePeriod,
  scope: ExploreScope,
  entries: readonly Entry[],
): { group: ExploreGroup; entries: Entry[] } => {
  if (period.from === null && period.to === null)
    return { group: group(id, period, null, "needs-date"), entries: [] };
  const resolved = resolve(period, scope);
  if (resolved.kind !== "ok")
    return { group: group(id, period, null, "invalid-date"), entries: [] };
  const inRange = partition(entries, resolved.date).inRange.sort(byTime);
  return {
    group: group(id, period, resolved.date, null),
    entries: inRange,
  };
};

const overlapOf = (a: ExploreGroup, b: ExploreGroup): ExploreOverlap | null => {
  if (!a.interval || !b.interval) return null;
  const aFrom = a.interval.from ? Date.parse(a.interval.from) : -Infinity;
  const bFrom = b.interval.from ? Date.parse(b.interval.from) : -Infinity;
  const aTo = a.interval.to ? Date.parse(a.interval.to) : Infinity;
  const bTo = b.interval.to ? Date.parse(b.interval.to) : Infinity;
  if (!(aFrom < bTo && bFrom < aTo))
    return { overlaps: false, bounds: null, count: 0 };
  return {
    overlaps: true,
    bounds: {
      from: later(a.bounds.from, b.bounds.from),
      to: sooner(a.bounds.to, b.bounds.to),
    },
    count: 0,
  };
};

/* "YYYY-MM-DD" compares as text. Null is open on that side. */
const later = (x: string | null, y: string | null): string | null =>
  x === null ? y : y === null ? x : x > y ? x : y;
const sooner = (x: string | null, y: string | null): string | null =>
  x === null ? y : y === null ? x : x < y ? x : y;

export const runExplore = ({
  scope,
  notes,
  books,
  index,
  records,
  view = "dated",
}: ExploreInput): ExploreResult => {
  const request = toRequest(scope);
  const known = new Set(books.map((b) => b.id));
  const unknownCollections = scope.collections.filter((id) => !known.has(id));
  const missing = { count: 0, basis: scope.basis };
  const base = { request, missing, unknownCollections, overlap: null };

  if (request.topicTerms.length === 0)
    return { ...base, dated: false, groups: [], problem: "no-topic" };

  const range = resolve(scope, scope);
  if (range.kind === "invalid" && !scope.compare)
    return { ...base, dated: true, groups: [], problem: "invalid-date" };

  /* Steps 1–2: the scope without its date, then every chunk in it, scored.
     No pool cut: the depth is the whole scope. */
  const collections = books.filter((b) => scope.collections.includes(b.id));
  const eligible = inScope({ ...request, date: null }, notes, {
    collections,
    records,
  });
  const noteIds = new Set(eligible.map((n) => n.id));
  const notesById = new Map(eligible.map((n) => [n.id, n]));
  const scored = searchTerms(index, searchTermsOf(request), Infinity, {
    noteIds,
  });
  const entries = entriesOf(scored, notesById, scope, records);
  const undated = entries.filter((e) => e.time === null);
  const dated = scope.compare !== null || range.kind === "ok";
  const result = { ...base, dated, problem: null };
  const missingResult = {
    count: dated ? undated.length : 0,
    basis: scope.basis,
  };

  if (dated && view === "missing")
    return {
      ...result,
      missing: missingResult,
      groups: [
        group(
          "missing",
          { from: scope.from, to: scope.to },
          null,
          null,
          undated.sort(byRelevance).map((e) => passage(e)),
        ),
      ],
    };

  if (scope.compare) {
    const a = periodGroup("a", scope.compare.a, scope, entries);
    const b = periodGroup("b", scope.compare.b, scope, entries);
    const overlap = overlapOf(a.group, b.group);
    const inA = new Set(a.entries.map((e) => e.note.id));
    const inB = new Set(b.entries.map((e) => e.note.id));
    const shared = [...inA].filter((id) => inB.has(id)).length;
    const fill = (
      side: typeof a,
      other: ReadonlySet<string>,
      otherId: "a" | "b",
    ): ExploreGroup => {
      const passages = side.entries.map((e) =>
        passage(e, other.has(e.note.id) ? otherId : null),
      );
      return { ...side.group, passages, total: passages.length };
    };
    return {
      ...result,
      missing: missingResult,
      overlap: overlap ? { ...overlap, count: shared } : null,
      groups: [fill(a, inB, "b"), fill(b, inA, "a")],
    };
  }

  if (range.kind === "ok") {
    const { inRange } = partition(entries, range.date);
    return {
      ...result,
      missing: missingResult,
      groups: [
        group(
          "all",
          { from: scope.from, to: scope.to },
          range.date,
          null,
          inRange.sort(byTime).map((e) => passage(e)),
        ),
      ],
    };
  }

  return {
    ...result,
    groups: [
      group(
        "all",
        { from: null, to: null },
        null,
        null,
        entries.sort(byRelevance).map((e) => passage(e)),
      ),
    ],
  };
};

/* Pure calendar arithmetic on "YYYY-MM-DD", which has no zone. */

interface Ymd {
  y: number;
  m: number;
  d: number;
}

const ymd = (value: string): Ymd => {
  const [y, m, d] = value.split("-").map(Number);
  return { y, m, d };
};

const pad = (n: number): string => String(n).padStart(2, "0");
const text = ({ y, m, d }: Ymd): string => `${y}-${pad(m)}-${pad(d)}`;
const daysIn = (y: number, m: number): number =>
  new Date(Date.UTC(y, m, 0)).getUTCDate();
const isMonthStart = (v: Ymd): boolean => v.d === 1;
const isMonthEnd = (v: Ymd): boolean => v.d === daysIn(v.y, v.m);

/**
 * The split Compare periods starts from (D8): whole years, the first half
 * rounded up against the rest; under two years, whole months the same way.
 * Anything else starts both periods as copies of the range.
 */
export const defaultSplit = (
  bounds: DateBounds,
): { a: ExplorePeriod; b: ExplorePeriod } => {
  const copy = { a: { ...bounds }, b: { ...bounds } };
  if (!bounds.from || !bounds.to) return copy;
  const from = ymd(bounds.from);
  const to = ymd(bounds.to);
  if (!isMonthStart(from) || !isMonthEnd(to)) return copy;
  const years = to.y - from.y + 1;
  if (from.m === 1 && to.m === 12 && years >= 2) {
    const lastA = from.y + Math.ceil(years / 2) - 1;
    return {
      a: { from: bounds.from, to: `${lastA}-12-31` },
      b: { from: `${lastA + 1}-01-01`, to: bounds.to },
    };
  }
  const months = (to.y - from.y) * 12 + (to.m - from.m) + 1;
  if (months < 2) return copy;
  const k = Math.ceil(months / 2);
  const lastIndex = from.y * 12 + (from.m - 1) + k - 1;
  const lastY = Math.floor(lastIndex / 12);
  const lastM = (lastIndex % 12) + 1;
  const nextIndex = lastIndex + 1;
  const nextY = Math.floor(nextIndex / 12);
  const nextM = (nextIndex % 12) + 1;
  return {
    a: {
      from: bounds.from,
      to: text({ y: lastY, m: lastM, d: daysIn(lastY, lastM) }),
    },
    b: { from: text({ y: nextY, m: nextM, d: 1 }), to: bounds.to },
  };
};

const fmt = (value: string, options: Intl.DateTimeFormatOptions): string => {
  const { y, m, d } = ymd(value);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(undefined, {
    ...options,
    timeZone: "UTC",
  });
};

/** "Jan 1, 2019": a calendar day as typed, never shifted by a zone. */
export const fullDay = (value: string): string =>
  fmt(value, { month: "short", day: "numeric", year: "numeric" });

/** The day after a typed To: the exclusive end it resolves to. */
export const dayAfter = (value: string): string => {
  const { y, m, d } = ymd(value);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  return text({
    y: next.getUTCFullYear(),
    m: next.getUTCMonth() + 1,
    d: next.getUTCDate(),
  });
};

const monthYear = (value: string): string =>
  fmt(value, { month: "short", year: "numeric" });
const monthDay = (value: string): string =>
  fmt(value, { month: "short", day: "numeric" });

/** A period as a calendar label: "2019–2020", "2021", "Mar 2021",
    "Mar 3–Apr 9, 2021", "since 2019". */
export const periodLabel = (bounds: DateBounds): string => {
  const { from, to } = bounds;
  if (from && to) {
    const a = ymd(from);
    const b = ymd(to);
    if (isMonthStart(a) && isMonthEnd(b)) {
      if (a.m === 1 && b.m === 12)
        return a.y === b.y ? String(a.y) : `${a.y}–${b.y}`;
      if (a.y === b.y && a.m === b.m) return monthYear(from);
      return a.y === b.y
        ? `${fmt(from, { month: "short" })}–${monthYear(to)}`
        : `${monthYear(from)}–${monthYear(to)}`;
    }
    if (from === to) return fullDay(from);
    return a.y === b.y
      ? `${monthDay(from)}–${fullDay(to)}`
      : `${fullDay(from)}–${fullDay(to)}`;
  }
  if (from) {
    const a = ymd(from);
    return `since ${a.m === 1 && a.d === 1 ? a.y : fullDay(from)}`;
  }
  if (to) {
    const b = ymd(to);
    return `through ${b.m === 12 && b.d === 31 ? b.y : fullDay(to)}`;
  }
  return "";
};

/** "Jan 1, 2019–Dec 31, 2020", with the open ends named. */
export const intervalText = (bounds: DateBounds): string =>
  `${bounds.from ? fullDay(bounds.from) : "From the beginning"}–${
    bounds.to ? fullDay(bounds.to) : "now"
  }`;
