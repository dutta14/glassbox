// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D1)
import type { DateBasis, DateConstraint } from "../types";
import {
  addLocalDays,
  formatLocalDay,
  localDateOf,
  localMidnight,
  parseLocalDate,
  type Clock,
} from "./clock";

/**
 * The one place a pair of typed calendar dates becomes a half-open interval.
 * Ask's From and To, its finite date phrases, Explore's range and each
 * comparison period all come through here, so a day means the same thing
 * wherever it was typed.
 */

/** Date-only bounds as typed: "YYYY-MM-DD", both inclusive. */
export interface DateBounds {
  from: string | null;
  to: string | null;
}

export type IntervalProblem = "unreadable" | "inverted" | "future";

export type IntervalResult =
  | { kind: "none" }
  | { kind: "ok"; date: DateConstraint }
  | { kind: "invalid"; problem: IntervalProblem; label: string };

/** The exclusive end that admits the captured instant itself and nothing
    later: a note saved at the very moment of asking was written "today", a
    note dated a millisecond after was not. */
export const ceilingOf = (now: Date): Date => new Date(now.getTime() + 1);

export const earlier = (a: Date, b: Date): Date => (a < b ? a : b);

/** The last day an interval covers, for display: the day before its end. */
export const lastDayOf = (to: Date): Date => new Date(to.getTime() - 1);

/** Days carry their year when it isn't the current one, or the ends differ. */
const yearsOf = (days: Date[], timeZone: string, now: Date): boolean => {
  const year = localDateOf(now, timeZone).year;
  return days.some((d) => localDateOf(d, timeZone).year !== year);
};

export const rangeText = (
  from: Date,
  to: Date,
  timeZone: string,
  now: Date,
): string => {
  const last = lastDayOf(to);
  const withYear = yearsOf([from, last], timeZone, now);
  const a = formatLocalDay(from, timeZone, withYear);
  const b = formatLocalDay(last, timeZone, withYear);
  return a === b ? a : `${a} – ${b}`;
};

export const dayText = (day: Date, timeZone: string, now: Date): string =>
  formatLocalDay(day, timeZone, yearsOf([day], timeZone, now));

/** "YYYY-MM-DD" of the local day an instant falls on. */
export const isoDay = (instant: Date, timeZone: string): string => {
  const { year, month, day } = localDateOf(instant, timeZone);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

interface Resolved {
  from: Date | null;
  /** The start of the day after To, uncapped. */
  to: Date | null;
  label: string;
  unreadable: boolean;
}

const resolveBounds = (bounds: DateBounds, clock: Clock): Resolved | null => {
  const { timeZone, now } = clock;
  const fromDate = bounds.from ? parseLocalDate(bounds.from) : null;
  const toDate = bounds.to ? parseLocalDate(bounds.to) : null;
  const unreadable =
    (bounds.from !== null && bounds.from !== "" && fromDate === null) ||
    (bounds.to !== null && bounds.to !== "" && toDate === null);
  if (unreadable)
    return {
      from: null,
      to: null,
      label: [bounds.from, bounds.to].filter(Boolean).join(" – "),
      unreadable,
    };
  if (!fromDate && !toDate) return null;

  const from = fromDate ? localMidnight(fromDate, timeZone) : null;
  // The next calendar day, never To plus 24 hours: a 23- or 25-hour day
  // still ends at the following local midnight.
  const to = toDate
    ? addLocalDays(localMidnight(toDate, timeZone), 1, timeZone)
    : null;

  let label: string;
  if (from && to && from >= to)
    label = `From ${dayText(from, timeZone, now)}, To ${dayText(lastDayOf(to), timeZone, now)}`;
  else if (from && to) label = rangeText(from, to, timeZone, now);
  else if (from) label = `From ${dayText(from, timeZone, now)}`;
  else label = `To ${dayText(lastDayOf(to as Date), timeZone, now)}`;
  return { from, to, label, unreadable: false };
};

/** The label Ask's scope bar shows for its From and To, or null when unset. */
export const boundsLabel = (bounds: DateBounds, clock: Clock): string | null =>
  resolveBounds(bounds, clock)?.label ?? null;

/**
 * Resolves typed day bounds to a half-open interval on `basis` in the clock's
 * zone. From is local midnight of From; the end is local midnight of the day
 * after To, capped at the captured now. An omitted From stays open; an
 * omitted To ends at now. Both omitted is no constraint at all. Anything that
 * cannot be read, or leaves no day to search, is invalid and must not run.
 */
export const resolveInterval = (
  bounds: DateBounds,
  basis: DateBasis,
  clock: Clock,
  source: DateConstraint["source"],
): IntervalResult => {
  const resolved = resolveBounds(bounds, clock);
  if (!resolved) return { kind: "none" };
  const { label } = resolved;
  if (resolved.unreadable)
    return { kind: "invalid", problem: "unreadable", label };
  const { from } = resolved;
  if (from && resolved.to && from >= resolved.to)
    return { kind: "invalid", problem: "inverted", label };
  // An open or future end is still capped, so a From date never admits a
  // note dated after the request was made.
  const ceiling = ceilingOf(clock.now);
  // A bound past the representable range is an Invalid Date, which compares
  // false with everything and would throw on toISOString, so it cannot run.
  if (
    ![ceiling, from, resolved.to].every(
      (d) => d === null || Number.isFinite(d.getTime()),
    )
  )
    return { kind: "invalid", problem: "unreadable", label };
  const to = resolved.to ? earlier(resolved.to, ceiling) : ceiling;
  if (from && from >= to) return { kind: "invalid", problem: "future", label };
  return {
    kind: "ok",
    date: {
      basis,
      timeZone: clock.timeZone,
      precision: "day",
      capturedNow: clock.now.toISOString(),
      from: from?.toISOString() ?? null,
      to: to.toISOString(),
      label,
      source,
    },
  };
};

/** The inclusive day bounds an interval was resolved from, for editing. A
    end capped at now reads as open, because that is what an omitted To
    means. */
export const boundsOf = (date: DateConstraint): DateBounds => {
  const capped =
    date.to !== null &&
    Date.parse(date.to) === ceilingOf(new Date(date.capturedNow)).getTime();
  return {
    from: date.from ? isoDay(new Date(date.from), date.timeZone) : null,
    to:
      date.to && !capped
        ? isoDay(lastDayOf(new Date(date.to)), date.timeZone)
        : null,
  };
};
