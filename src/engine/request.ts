import type {
  CommandKind,
  DateConstraint,
  DateProblem,
  StructuredRequest,
} from "../types";
import {
  addLocalDays,
  localDateOf,
  localMidnight,
  startOfLocalDay,
  startOfLocalMonth,
  startOfLocalWeek,
  type Clock,
} from "./clock";
import {
  boundsLabel,
  isoDay,
  rangeText,
  resolveInterval,
  type DateBounds,
} from "./interval";
import { tokenize } from "./tokenize";

export { ceilingOf } from "./interval";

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

interface SupportedPhrase {
  pattern: RegExp;
  label: string;
  /** Inclusive local days, resolved by the one interval resolver. */
  bounds: (clock: Clock) => DateBounds;
}

const days = (from: Date, to: Date, timeZone: string): DateBounds => ({
  from: isoDay(from, timeZone),
  to: isoDay(to, timeZone),
});

/* Every bound is a local calendar day, the interval is half open, and the end
   is capped at the captured now so a note dated in the future never counts as
   recent. */
const SUPPORTED_PHRASES: SupportedPhrase[] = [
  {
    pattern: /\btoday\b/i,
    label: "today",
    bounds: ({ now, timeZone }) => days(now, now, timeZone),
  },
  {
    pattern: /\byesterday\b/i,
    label: "yesterday",
    bounds: ({ now, timeZone }) => {
      const day = addLocalDays(startOfLocalDay(now, timeZone), -1, timeZone);
      return days(day, day, timeZone);
    },
  },
  {
    pattern: /\bthis week\b/i,
    label: "this week",
    bounds: ({ now, timeZone }) =>
      days(startOfLocalWeek(now, timeZone), now, timeZone),
  },
  {
    pattern: /\blast week\b/i,
    label: "last week",
    bounds: ({ now, timeZone }) => {
      const monday = startOfLocalWeek(now, timeZone);
      return days(
        addLocalDays(monday, -7, timeZone),
        addLocalDays(monday, -1, timeZone),
        timeZone,
      );
    },
  },
  {
    pattern: /\bthis month\b/i,
    label: "this month",
    bounds: ({ now, timeZone }) =>
      days(startOfLocalMonth(now, timeZone), now, timeZone),
  },
  {
    pattern: /\blast month\b/i,
    label: "last month",
    bounds: ({ now, timeZone }) => {
      const first = startOfLocalMonth(now, timeZone);
      return days(
        startOfLocalMonth(now, timeZone, -1),
        addLocalDays(first, -1, timeZone),
        timeZone,
      );
    },
  },
  /* The proposed default: the past 30 local calendar dates, today included. */
  {
    pattern: /\b(?:recently|lately|recent)\b/i,
    label: "recently",
    bounds: ({ now, timeZone }) =>
      days(
        addLocalDays(startOfLocalDay(now, timeZone), -29, timeZone),
        now,
        timeZone,
      ),
  },
];

/* AI 04 (D5). A year is a date only straight after one of these words, so
   "the 2019 budget" stays a topic. Each resolves to whole calendar years. */
const FIRST_YEAR = 1900;
const YEAR_RANGE =
  /\b(?:between\s+(\d{4})\s+and\s+(\d{4})|from\s+(\d{4})\s+(?:to|until|through)\s+(\d{4})|(\d{4})\s*[–—-]\s*(\d{4}))\b/i;
const YEAR_SINCE = /\b(since|after)\s+(\d{4})\b/i;
const YEAR_BEFORE = /\bbefore\s+(\d{4})\b/i;
const YEAR_IN = /\b(?:in|during)\s+(\d{4})\b/i;

interface YearPhrase {
  match: RegExpExecArray;
  label: string;
  bounds: DateBounds;
}

const jan1 = (year: number) => `${year}-01-01`;
const dec31 = (year: number) => `${year}-12-31`;
const findYearPhrase = (text: string, clock: Clock): YearPhrase | null => {
  /* Only a year that has begun is a date: "in 5000 words" or "postgres in
     2030" keep their number in the topic rather than asking about the future. */
  const thisYear = localDateOf(clock.now, clock.timeZone).year;
  const isYear = (...years: number[]) =>
    years.every((y) => y >= FIRST_YEAR && y <= thisYear);
  const range = YEAR_RANGE.exec(text);
  if (range) {
    const [a, b] = [
      range[1] ?? range[3] ?? range[5],
      range[2] ?? range[4] ?? range[6],
    ].map(Number);
    if (isYear(a, b))
      return {
        match: range,
        label: `${a}–${b}`,
        bounds: { from: jan1(a), to: dec31(b) },
      };
  }
  const since = YEAR_SINCE.exec(text);
  if (since) {
    const year = Number(since[2]);
    const after = since[1].toLowerCase() === "after";
    if (isYear(year))
      return {
        match: since,
        label: `${since[1].toLowerCase()} ${year}`,
        bounds: { from: jan1(after ? year + 1 : year), to: null },
      };
  }
  const before = YEAR_BEFORE.exec(text);
  if (before) {
    const year = Number(before[1]);
    if (isYear(year))
      return {
        match: before,
        label: `before ${year}`,
        bounds: { from: null, to: dec31(year - 1) },
      };
  }
  const during = YEAR_IN.exec(text);
  if (during) {
    const year = Number(during[1]);
    if (isYear(year))
      return {
        match: during,
        label: String(year),
        bounds: { from: jan1(year), to: dec31(year) },
      };
  }
  return null;
};

/* AI 04 (D5). Prose that names a tag, honoured only when the workspace has
   that tag; otherwise the words stay in the topic, unchanged. */
const TAG_PHRASES = [
  /\b(?:only\s+)?in\s+(?:my\s+)?([a-z0-9][a-z0-9-]*)\s+notes\b/i,
  /\btagged\s+#?([a-z0-9][a-z0-9-]*)\b/i,
];

/** What the workspace holds that prose may refer to. */
export interface RequestVocabulary {
  tags: ReadonlySet<string>;
}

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
  phrase: { label: string; bounds: DateBounds; matched: string } | null;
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
    const tz = clock.timeZone;
    const first = localMidnight({ year, month, day: 1 }, tz);
    const last = addLocalDays(
      localMidnight({ year, month: month + 1, day: 1 }, tz),
      -1,
      tz,
    );
    return {
      text: removeMatch(text, monthYear),
      phrase: {
        label: `${capitalise(monthYear[1].toLowerCase())} ${year}`,
        bounds: days(first, last, tz),
        matched: monthYear[0].trim(),
      },
      problem: null,
    };
  }

  const year = findYearPhrase(text, clock);
  if (year)
    return {
      text: removeMatch(text, year.match),
      phrase: {
        label: year.label,
        bounds: year.bounds,
        matched: year.match[0].trim(),
      },
      problem: null,
    };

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
          bounds: supported.bounds(clock),
          matched: match[0].trim(),
        },
        problem: null,
      };
  }

  return { text, phrase: null, problem: null };
};

/** The scope bar's label for the From and To bounds, or null when unset. */
export const scopeLabel = (scope: RequestScope, clock: Clock): string | null =>
  boundsLabel(scope, clock);

/**
 * Reads a question into a structured request. Pure: the clock, the scope and
 * the vocabulary are passed in, nothing is read from the environment.
 */
export const interpret = (
  raw: string,
  clock: Clock,
  scope: RequestScope = EMPTY_SCOPE,
  vocabulary?: RequestVocabulary,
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
  let tag = tagMatch ? tagMatch[1].toLowerCase() : null;
  if (tagMatch) text = removeMatch(text, tagMatch);
  if (tag === null && vocabulary && vocabulary.tags.size > 0)
    for (const pattern of TAG_PHRASES) {
      const match = pattern.exec(text);
      const named = match?.[1].toLowerCase();
      if (match && named && vocabulary.tags.has(named)) {
        tag = named;
        text = removeMatch(text, match);
        break;
      }
    }

  const found = findDatePhrase(text, clock);
  text = found.text;

  /* An explicit filter wins over a phrase, and says so, because the reader
     set it on purpose and can see it in the scope bar. */
  const filter = resolveInterval(scope, DATE_BASIS, clock, "filter");
  let date: DateConstraint | null = null;
  let dateProblem = found.problem;
  if (filter.kind === "ok") {
    const replaced = found.phrase?.matched ?? found.problem?.phrase ?? null;
    date = replaced
      ? {
          ...filter.date,
          label: `${filter.date.label} (filter replaces “${replaced}”)`,
        }
      : filter.date;
    dateProblem = null;
  } else if (filter.kind === "invalid") {
    dateProblem = {
      phrase: filter.label,
      reason: filter.problem === "unreadable" ? "unsupported" : filter.problem,
    };
  } else if (found.phrase) {
    const resolved = resolveInterval(
      found.phrase.bounds,
      DATE_BASIS,
      clock,
      "phrase",
    );
    if (resolved.kind === "ok")
      date = { ...resolved.date, label: found.phrase.label };
    else if (resolved.kind === "invalid")
      dateProblem = {
        phrase: found.phrase.label,
        reason:
          resolved.problem === "unreadable" ? "unsupported" : resolved.problem,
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
