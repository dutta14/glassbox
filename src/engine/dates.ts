// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D2)
import type { DateBasis, Note } from "../types";
import type { ImportRecord, TypedDate } from "../provenance/types";
import { localDateOf, localMidnight } from "./clock";

/**
 * A note's dates, each of one declared kind. A kind the note does not have is
 * null and stays null: nothing here substitutes an import time, a file time or
 * another kind of date for a missing one.
 */

export interface ResolvedDate {
  instant: string;
  precision: "day" | "instant";
  /** Where it came from, as the card states it. */
  origin: string;
}

export interface NoteDates {
  created: ResolvedDate | null;
  published: ResolvedDate | null;
  modified: ResolvedDate | null;
}

/** The note's effective import record, or nothing for a note never imported. */
export type RecordLookup = (noteId: string) => ImportRecord | null | undefined;

export const ORIGIN = {
  source: "source metadata",
  glassbox: "Glassbox",
  saved: "Saved in Glassbox",
  fileTime: "File modified time",
  importTime: "Import time",
} as const;

const readable = (iso: string): boolean => !Number.isNaN(Date.parse(iso));

const fromTyped = (
  dates: readonly TypedDate[],
  type: TypedDate["type"],
): ResolvedDate | null => {
  const found = dates.find((d) => d.type === type && readable(d.value));
  return found
    ? {
        instant: found.value,
        precision: found.precision,
        origin: ORIGIN.source,
      }
    : null;
};

const modifiedOf = (
  note: Note,
  record: ImportRecord | null | undefined,
): ResolvedDate | null => {
  if (!readable(note.updatedAt)) return null;
  const origin =
    record && note.updatedAt === record.importedAt
      ? ORIGIN.importTime
      : note.source?.kind === "markdown"
        ? ORIGIN.fileTime
        : ORIGIN.saved;
  return { instant: note.updatedAt, precision: "instant", origin };
};

const compute = (
  note: Note,
  record: ImportRecord | null | undefined,
): NoteDates => {
  const modified = modifiedOf(note, record);
  if (record) {
    const typed = [
      ...(record.sourceDate ? [record.sourceDate] : []),
      ...record.otherDates,
    ];
    return {
      created: fromTyped(typed, "created"),
      published: fromTyped(typed, "published"),
      modified,
    };
  }
  if (note.source?.kind === "markdown") {
    const typed = note.source.sourceDates ?? [];
    return {
      created: fromTyped(typed, "created"),
      published: fromTyped(typed, "published"),
      modified,
    };
  }
  return {
    created:
      note.dateUnknown || !readable(note.createdAt)
        ? null
        : {
            instant: note.createdAt,
            precision: "instant",
            origin: ORIGIN.glassbox,
          },
    published: null,
    modified,
  };
};

const memo = new WeakMap<
  Note,
  { record: ImportRecord | null | undefined; dates: NoteDates }
>();

/** Memoised on the note and record objects, so it costs nothing at boot and
    once per note per change after that. */
export const datesOf = (
  note: Note,
  record: ImportRecord | null | undefined,
): NoteDates => {
  const hit = memo.get(note);
  if (hit && hit.record === record) return hit.dates;
  const dates = compute(note, record);
  memo.set(note, { record, dates });
  return dates;
};

export const basisInstant = (
  dates: NoteDates,
  basis: DateBasis,
): ResolvedDate | null =>
  basis === "created"
    ? dates.created
    : basis === "published"
      ? dates.published
      : dates.modified;

/**
 * The instant a date is compared at. A day-precision date names a calendar
 * day, not a moment, so it is placed at the start of that day in `timeZone`
 * and lands on its stated day whatever hour it was stored at.
 */
export const comparableTime = (
  date: ResolvedDate,
  timeZone: string,
): number => {
  const at = new Date(date.instant);
  return date.precision === "day"
    ? localMidnight(localDateOf(at, timeZone), timeZone).getTime()
    : at.getTime();
};

/** The time a note is measured by on `basis`, or null when it has none. */
export const basisTimeOf = (
  note: Note,
  basis: DateBasis,
  timeZone: string,
  recordFor?: RecordLookup,
): number | null => {
  const date = basisInstant(datesOf(note, recordFor?.(note.id)), basis);
  return date ? comparableTime(date, timeZone) : null;
};
