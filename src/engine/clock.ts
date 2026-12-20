/**
 * Local calendar arithmetic for date questions.
 *
 * A day here is a calendar date in the reader's time zone, never a multiple
 * of 86,400,000 ms. On the day the clocks go forward a local day is 23 hours
 * long and on the day they go back it is 25, so "yesterday" computed by
 * subtracting a fixed number of milliseconds lands an hour into the wrong day
 * twice a year. Every boundary below is found by asking Intl what the
 * wall-clock date is in `timeZone`, then finding the instant that local
 * midnight falls on.
 *
 * Pure: the clock is passed in, so tests pin both the instant and the zone.
 */
export interface Clock {
  now: Date;
  timeZone: string;
}

/** The clock for one request, captured once so every bound agrees. */
export const systemClock = (now: Date = new Date()): Clock => ({
  now,
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
});

export interface LocalDate {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

const partsFormatter = (timeZone: string): Intl.DateTimeFormat => {
  let formatter = partsFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    partsFormatters.set(timeZone, formatter);
  }
  return formatter;
};

interface WallClock extends LocalDate {
  hour: number;
  minute: number;
  second: number;
}

const wallClock = (instant: Date, timeZone: string): WallClock => {
  const fields: Record<string, number> = {};
  for (const part of partsFormatter(timeZone).formatToParts(instant)) {
    if (part.type !== "literal") fields[part.type] = Number(part.value);
  }
  return {
    year: fields.year,
    month: fields.month,
    day: fields.day,
    hour: fields.hour,
    minute: fields.minute,
    second: fields.second,
  };
};

/** How far the zone's wall clock is ahead of UTC at this instant, in ms. */
const offsetAt = (instant: Date, timeZone: string): number => {
  const w = wallClock(instant, timeZone);
  const asUtc = Date.UTC(
    w.year,
    w.month - 1,
    w.day,
    w.hour,
    w.minute,
    w.second,
  );
  const whole = instant.getTime() - instant.getUTCMilliseconds();
  return asUtc - whole;
};

/** The wall-clock date of an instant in `timeZone`. */
export const localDateOf = (instant: Date, timeZone: string): LocalDate => {
  const { year, month, day } = wallClock(instant, timeZone);
  return { year, month, day };
};

const normalise = (date: LocalDate): LocalDate => {
  const d = new Date(Date.UTC(date.year, date.month - 1, date.day));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
};

const sameDate = (a: LocalDate, b: LocalDate): boolean =>
  a.year === b.year && a.month === b.month && a.day === b.day;

const before = (a: LocalDate, b: LocalDate): boolean =>
  a.year !== b.year
    ? a.year < b.year
    : a.month !== b.month
      ? a.month < b.month
      : a.day < b.day;

const HOUR = 3_600_000;

/**
 * The instant a calendar date begins locally: midnight, or, in a zone whose
 * clocks jump forward at midnight (America/Santiago, America/Havana,
 * Atlantic/Azores, Asia/Beirut), the first instant after the gap, because
 * that day has no 00:00. Month and day may overflow (day 0, month 13); they
 * are normalised like Date.UTC does, which is what makes adding days and
 * months calendar arithmetic.
 */
export const localMidnight = (date: LocalDate, timeZone: string): Date => {
  const target = normalise(date);
  const guess = Date.UTC(target.year, target.month - 1, target.day);
  // The offset at midnight is the offset either just before or just after
  // it, so trying both finds midnight whenever it exists. On a day with two
  // midnights (clocks back at 01:00 into 00:00) the earlier one starts it.
  const candidates = [
    guess - offsetAt(new Date(guess - 12 * HOUR), timeZone),
    guess - offsetAt(new Date(guess + 12 * HOUR), timeZone),
    guess - offsetAt(new Date(guess), timeZone),
  ];
  const starts = candidates.filter((t) =>
    sameDate(localDateOf(new Date(t), timeZone), target),
  );
  const earliest = Math.min(...starts);
  if (
    starts.length > 0 &&
    before(localDateOf(new Date(earliest - 1), timeZone), target)
  )
    return new Date(earliest);

  // Midnight falls in a gap: the day starts at the first instant whose local
  // date is the target. Search the window that must contain it.
  let lo = guess - 15 * HOUR;
  let hi = guess + 15 * HOUR;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (before(localDateOf(new Date(mid), timeZone), target)) lo = mid;
    else hi = mid;
  }
  return new Date(hi);
};

export const startOfLocalDay = (instant: Date, timeZone: string): Date =>
  localMidnight(localDateOf(instant, timeZone), timeZone);

/** Midnight `n` calendar days after the local day `dayStart` falls on. */
export const addLocalDays = (
  dayStart: Date,
  n: number,
  timeZone: string,
): Date => {
  const d = localDateOf(dayStart, timeZone);
  return localMidnight(normalise({ ...d, day: d.day + n }), timeZone);
};

/** Monday of the local week containing `instant`, at midnight. */
export const startOfLocalWeek = (instant: Date, timeZone: string): Date => {
  const d = localDateOf(instant, timeZone);
  const weekday = new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
  const sinceMonday = (weekday + 6) % 7;
  return localMidnight(normalise({ ...d, day: d.day - sinceMonday }), timeZone);
};

/** Midnight on the first of the month `n` months from the one `instant` is in. */
export const startOfLocalMonth = (
  instant: Date,
  timeZone: string,
  n = 0,
): Date => {
  const d = localDateOf(instant, timeZone);
  return localMidnight(
    normalise({ year: d.year, month: d.month + n, day: 1 }),
    timeZone,
  );
};

/** "2026-03-14" for an `<input type="date">` value, or null if unreadable. */
export const parseLocalDate = (value: string): LocalDate | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
  const n = normalise(date);
  if (n.year !== date.year || n.month !== date.month || n.day !== date.day)
    return null;
  return date;
};

/** "Mar 14" for the local day an instant falls on. */
export const formatLocalDay = (
  instant: Date,
  timeZone: string,
  withYear = false,
): string =>
  instant.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone,
  });
