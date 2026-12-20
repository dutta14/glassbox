import type {
  CommandKind,
  DateConstraint,
  DateProblem,
  StructuredRequest,
} from "../types";
import {
  addLocalDays,
  formatLocalDay,
  localDateOf,
  localMidnight,
  parseLocalDate,
  startOfLocalDay,
  startOfLocalMonth,
  startOfLocalWeek,
  type Clock,
} from "./clock";
import { tokenize } from "./tokenize";

/**
 * Turns what was typed into what will be searched, before anything is ranked.
 *
 * Interpretation is kept apart from ranking and from presentation so each can
 * be tested on its own: a date bug shows up here as a wrong interval, not as a
 * wrong passage three layers later.
 */

/**
 * The date notes are measured against. The rail groups and dates notes by
 * createdAt (utils/groupByYear), so "what did I write yesterday" means the
 * notes the rail shows under yesterday. updatedAt moves on every edit, so a
 * typo fixed today would make an old note "written today".
 */
export const DATE_BASIS = "created" as const;

/** Explicit From and To bounds from the pane, as local calendar dates. */
export interface RequestScope {
  /** "YYYY-MM-DD", inclusive. */
  from: string | null;
  /** "YYYY-MM-DD", inclusive in the pane, stored as the next day's start. */
  to: string | null;
  /** Words added by Search this meaning, as shown. */
  contextTerms: string[];
}

export const EMPTY_SCOPE: RequestScope = {
  from: null,
  to: null,
  contextTerms: [],
};

/* Commands are recognised only when they are the whole input. A question that
   mentions help ("what did I write about asking for help?") is a question,
   and has to be searched like one. */
const HELP_COMMAND =
  /^(?:\/help|help|what can you do|how do (?:i|you) use (?:this|it|glassbox))[\s?!.]*$/i;
const GREETING =
  /^(?:hi|hey|hello|yo|good (?:morning|afternoon|evening))[\s!.?]*$/i;
const COUNT_COMMAND =
  /^(?:how many|number of|count(?: of)?)\s+(?:my\s+)?(?:notes?|entries)(?:\s+(?:do|have)\s+i\s+(?:have|got|written))?[\s?!.]*$/i;

const TAG = /#([a-z0-9][a-z0-9-]*)/i;

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const MONTH = MONTHS.join("|");

/* Phrases that name a time without saying which dates. Each one clarifies
   rather than being dropped: dropping it would quietly search every date,
   which is a wider question than the one asked. "earlier", "before" and
   "last time" count only at the end of the question, because inside one
   they are ordinary words ("before the launch", "the last time we met"). */
const AMBIGUOUS_PHRASES = [
  /\bthe other day\b/i,
  /\ba while (?:ago|back)\b/i,
  /\bsome time ago\b/i,
  /\bback then\b/i,
  /\b(?:earlier|before|last time)(?=[\s?!.]*$)/i,
];

const TIME_WORDS = [
  "night",
  "year",
  "summer",
  "winter",
  "spring",
  "autumn",
  "fall",
  "weekend",
  "quarter",
  "season",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
  ...MONTHS,
].join("|");

const UNSUPPORTED_PHRASES = [
  new RegExp(`\\blast (?:${TIME_WORDS})\\b`, "i"),
  new RegExp(`\\bin (?:${MONTH})\\b(?!\\s+\\d{4})`, "i"),
];

const MONTH_YEAR = new RegExp(`\\b(?:in\\s+)?(${MONTH})\\s+(\\d{4})\\b`, "i");

interface Interval {
  from: Date;
  to: Date;
}

interface SupportedPhrase {
  pattern: RegExp;
  label: string;
  interval: (clock: Clock) => Interval;
}

const earlier = (a: Date, b: Date): Date => (a < b ? a : b);

/** The exclusive end that admits the captured instant itself and nothing
    later: a note saved at the very moment of asking was written "today", a
    note dated a millisecond after was not. */
export const ceilingOf = (now: Date): Date => new Date(now.getTime() + 1);

/* Every bound is a local calendar day, the interval is half open, and the end
   is capped at the captured now so a note dated in the future never counts as
   recent. */
const SUPPORTED_PHRASES: SupportedPhrase[] = [
  {
    pattern: /\btoday\b/i,
    label: "today",
    interval: ({ now, timeZone }) => ({
      from: startOfLocalDay(now, timeZone),
      to: earlier(
        addLocalDays(startOfLocalDay(now, timeZone), 1, timeZone),
        ceilingOf(now),
      ),
    }),
  },
  {
    pattern: /\byesterday\b/i,
    label: "yesterday",
    interval: ({ now, timeZone }) => {
      const today = startOfLocalDay(now, timeZone);
      return { from: addLocalDays(today, -1, timeZone), to: today };
    },
  },
  {
    pattern: /\bthis week\b/i,
    label: "this week",
    interval: ({ now, timeZone }) => ({
      from: startOfLocalWeek(now, timeZone),
      to: ceilingOf(now),
    }),
  },
  {
    pattern: /\blast week\b/i,
    label: "last week",
    interval: ({ now, timeZone }) => {
      const monday = startOfLocalWeek(now, timeZone);
      return { from: addLocalDays(monday, -7, timeZone), to: monday };
    },
  },
  {
    pattern: /\bthis month\b/i,
    label: "this month",
    interval: ({ now, timeZone }) => ({
      from: startOfLocalMonth(now, timeZone),
      to: ceilingOf(now),
    }),
  },
  {
    pattern: /\blast month\b/i,
    label: "last month",
    interval: ({ now, timeZone }) => ({
      from: startOfLocalMonth(now, timeZone, -1),
      to: startOfLocalMonth(now, timeZone),
    }),
  },
  /* The proposed default: the past 30 local calendar dates, today included. */
  {
    pattern: /\b(?:recently|lately|recent)\b/i,
    label: "recently",
    interval: ({ now, timeZone }) => ({
      from: addLocalDays(startOfLocalDay(now, timeZone), -29, timeZone),
      to: ceilingOf(now),
    }),
  },
];

const commandOf = (raw: string): CommandKind => {
  const q = raw.trim();
  if (HELP_COMMAND.test(q)) return "help";
  if (GREETING.test(q)) return "greeting";
  if (COUNT_COMMAND.test(q)) return "count";
  return "none";
};

const capitalise = (s: string): string =>
  s.length === 0 ? s : `${s[0].toUpperCase()}${s.slice(1)}`;

const removeMatch = (text: string, match: RegExpExecArray): string =>
  `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`;

const collapse = (text: string): string => text.replace(/\s+/g, " ").trim();

interface PhraseResult {
  text: string;
  phrase: { label: string; interval: Interval; matched: string } | null;
  problem: DateProblem | null;
}

const findDatePhrase = (text: string, clock: Clock): PhraseResult => {
  for (const pattern of AMBIGUOUS_PHRASES) {
    const match = pattern.exec(text);
    if (match)
      return {
        text: removeMatch(text, match),
        phrase: null,
        problem: { phrase: match[0].trim(), reason: "ambiguous" },
      };
  }

  const monthYear = MONTH_YEAR.exec(text);
  if (monthYear) {
    const month = MONTHS.indexOf(monthYear[1].toLowerCase()) + 1;
    const year = Number(monthYear[2]);
    const from = localMidnight({ year, month, day: 1 }, clock.timeZone);
    const next = localMidnight(
      { year, month: month + 1, day: 1 },
      clock.timeZone,
    );
    const label = `${capitalise(monthYear[1].toLowerCase())} ${year}`;
    const to = earlier(next, ceilingOf(clock.now));
    if (from >= to)
      return {
        text: removeMatch(text, monthYear),
        phrase: null,
        problem: { phrase: label, reason: "future" },
      };
    return {
      text: removeMatch(text, monthYear),
      phrase: {
        label,
        interval: { from, to },
        matched: monthYear[0].trim(),
      },
      problem: null,
    };
  }

  for (const pattern of UNSUPPORTED_PHRASES) {
    const match = pattern.exec(text);
    if (match)
      return {
        text: removeMatch(text, match),
        phrase: null,
        problem: { phrase: match[0].trim(), reason: "unsupported" },
      };
  }

  for (const supported of SUPPORTED_PHRASES) {
    const match = supported.pattern.exec(text);
    if (match)
      return {
        text: removeMatch(text, match),
        phrase: {
          label: supported.label,
          interval: supported.interval(clock),
          matched: match[0].trim(),
        },
        problem: null,
      };
  }

  return { text, phrase: null, problem: null };
};

/** The last day an interval covers, for display: the day before its end. */
const lastDayOf = (to: Date): Date => new Date(to.getTime() - 1);

/** Days carry their year when it isn't the current one, or the ends differ. */
const yearsOf = (days: Date[], timeZone: string, now: Date): boolean => {
  const year = localDateOf(now, timeZone).year;
  return days.some((d) => localDateOf(d, timeZone).year !== year);
};

const rangeText = (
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

const dayText = (day: Date, timeZone: string, now: Date): string =>
  formatLocalDay(day, timeZone, yearsOf([day], timeZone, now));

interface FilterBounds {
  from: Date | null;
  to: Date | null;
  label: string;
  /** From is after To: no day is in both, so nothing can be searched. */
  inverted: boolean;
}

const filterBounds = (
  scope: RequestScope,
  clock: Clock,
): FilterBounds | null => {
  const { timeZone, now } = clock;
  const fromDate = scope.from ? parseLocalDate(scope.from) : null;
  const toDate = scope.to ? parseLocalDate(scope.to) : null;
  if (!fromDate && !toDate) return null;

  const from = fromDate ? localMidnight(fromDate, timeZone) : null;
  const to = toDate
    ? localMidnight({ ...toDate, day: toDate.day + 1 }, timeZone)
    : null;

  const inverted = from !== null && to !== null && from >= to;
  let label: string;
  if (inverted)
    label = `From ${dayText(from, timeZone, now)}, To ${dayText(lastDayOf(to), timeZone, now)}`;
  else if (from && to) label = rangeText(from, to, timeZone, now);
  else if (from) label = `From ${dayText(from, timeZone, now)}`;
  else label = `To ${dayText(lastDayOf(to as Date), timeZone, now)}`;
  return { from, to, label, inverted };
};

/** The scope bar's label for the From and To bounds, or null when unset. */
export const scopeLabel = (scope: RequestScope, clock: Clock): string | null =>
  filterBounds(scope, clock)?.label ?? null;

/**
 * Reads a question into a structured request. Pure: the clock and the scope
 * are passed in, nothing is read from the environment.
 */
export const interpret = (
  raw: string,
  clock: Clock,
  scope: RequestScope = EMPTY_SCOPE,
): StructuredRequest => {
  const command = commandOf(raw);
  const contextTerms = [...scope.contextTerms];

  if (command !== "none") {
    return {
      raw,
      command,
      topic: "",
      topicTerms: [],
      contextTerms,
      tag: null,
      date: null,
      dateProblem: null,
    };
  }

  let text = raw;
  const tagMatch = TAG.exec(text);
  const tag = tagMatch ? tagMatch[1].toLowerCase() : null;
  if (tagMatch) text = removeMatch(text, tagMatch);

  const found = findDatePhrase(text, clock);
  text = found.text;

  const base = {
    basis: DATE_BASIS,
    timeZone: clock.timeZone,
    precision: "day",
    capturedNow: clock.now.toISOString(),
  } as const;

  /* An explicit filter wins over a phrase, and says so, because the reader
     set it on purpose and can see it in the scope bar. */
  const filter = filterBounds(scope, clock);
  let date: DateConstraint | null = null;
  let dateProblem = found.problem;
  if (filter) {
    // An open or future end is still capped, so a From date never admits a
    // note dated after the question was asked.
    const ceiling = ceilingOf(clock.now);
    const to = filter.to ? earlier(filter.to, ceiling) : ceiling;
    const replaced = found.phrase?.matched ?? found.problem?.phrase ?? null;
    if (filter.inverted)
      dateProblem = { phrase: filter.label, reason: "inverted" };
    else if (filter.from && filter.from >= to)
      dateProblem = { phrase: filter.label, reason: "future" };
    else {
      date = {
        ...base,
        from: filter.from?.toISOString() ?? null,
        to: to.toISOString(),
        label: replaced
          ? `${filter.label} (filter replaces “${replaced}”)`
          : filter.label,
        source: "filter",
      };
      dateProblem = null;
    }
  } else if (found.phrase) {
    date = {
      ...base,
      from: found.phrase.interval.from.toISOString(),
      to: found.phrase.interval.to.toISOString(),
      label: found.phrase.label,
      source: "phrase",
    };
  }

  const topic = collapse(text);
  return {
    raw,
    command: tag !== null ? "tag" : "none",
    topic,
    topicTerms: tokenize(topic),
    contextTerms,
    tag,
    date,
    dateProblem,
  };
};

/** The Help control's request. It never parses text, so nothing typed can
    turn into it by accident and nothing it shows depends on wording. */
export const commandRequest = (
  command: "help",
  raw: string,
): StructuredRequest => ({
  raw,
  command,
  topic: "",
  topicTerms: [],
  contextTerms: [],
  tag: null,
  date: null,
  dateProblem: null,
});

/** "Recently: Feb 13 – Mar 14", "From Mar 1". What the pane shows. */
export const describeInterval = (date: DateConstraint): string => {
  if (date.source === "filter") return date.label;
  if (!date.from || !date.to) return capitalise(date.label);
  const range = rangeText(
    new Date(date.from),
    new Date(date.to),
    date.timeZone,
    new Date(date.capturedNow),
  );
  return `${capitalise(date.label)}: ${range}`;
};
