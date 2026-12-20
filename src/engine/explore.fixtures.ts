// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D14)
import type { ExploreScope, Note } from "../types";
import type { ImportRecord, TypedDate } from "../provenance/types";
import type { DocumentSource } from "../document/types";
import type { RecordLookup } from "./dates";

/* Synthetic notes with typed dates and records. The boundary fixtures are the
   release instrument for Explore: each test asserts an exact eligible set. */

export const note = (
  id: string,
  body: string,
  createdAt: string,
  extra: Partial<Note> = {},
): Note => ({
  id,
  title: extra.title ?? `Note ${id}`,
  body,
  tags: extra.tags ?? [],
  createdAt,
  updatedAt: extra.updatedAt ?? createdAt,
  ...extra,
});

export const typed = (
  type: TypedDate["type"],
  value: string,
  precision: TypedDate["precision"] = "instant",
): TypedDate => ({ type, value, precision, origin: "front matter" });

export const record = (
  noteId: string,
  importedAt: string,
  dates: TypedDate[],
): ImportRecord => ({
  noteId,
  state: "saved",
  source: {
    path: `${noteId}.md`,
    name: `${noteId}.md`,
    size: 1,
    bytesFingerprint: "f",
    fileModified: null,
  },
  importedAt,
  importedRevision: "r",
  sourceDate: dates[0] ?? null,
  otherDates: dates.slice(1),
  titleOrigin: "file name",
  rawFrontMatter: null,
  metadataIssues: [],
  conversions: [],
  seenSourceFingerprints: [],
  authorship: {
    classification: "unknown",
    declaredAuthors: [],
    origin: "none",
    conflicts: [],
    quotation: null,
    metaRevision: 1,
  },
});

export const lookup =
  (...records: ImportRecord[]): RecordLookup =>
  (id) =>
    records.find((r) => r.noteId === id);

/** A Markdown note read from a folder, with the dates its front matter typed. */
export const markdown = (
  id: string,
  body: string,
  updatedAt: string,
  sourceDates: TypedDate[],
): Note =>
  note(id, body, updatedAt, {
    source: {
      path: `${id}.md`,
      kind: "markdown",
      sourceDates,
    } as unknown as DocumentSource,
  });

export const scope = (extra: Partial<ExploreScope> = {}): ExploreScope => ({
  topic: "lighthouse",
  from: null,
  to: null,
  basis: "created",
  tags: [],
  collections: [],
  timeZone: "UTC",
  capturedNow: "2026-03-14T12:00:00.000Z",
  compare: null,
  ...extra,
});

/** One note per boundary, every one about the lighthouse. */
export const BOUNDARY_NOTES: Note[] = [
  // Year boundary, in America/Los_Angeles: Dec 31 23:30 and Jan 1 00:00.
  note("nye", "lighthouse at the end of the year", "2020-01-01T07:30:00.000Z"),
  note("ny", "lighthouse at the start of the year", "2020-01-01T08:00:00.000Z"),
  // Leap day, UTC.
  note("leap", "lighthouse on the leap day", "2020-02-29T12:00:00.000Z"),
  note("feb28", "lighthouse on the 28th", "2020-02-28T12:00:00.000Z"),
  // America/Los_Angeles spring forward (2021-03-14) and fall back (2021-11-07).
  note("spring-early", "lighthouse at 00:30", "2021-03-14T08:30:00.000Z"),
  note("spring-late", "lighthouse at 23:30", "2021-03-15T06:30:00.000Z"),
  note("spring-next", "lighthouse next day", "2021-03-15T07:00:00.000Z"),
  note("fall-early", "lighthouse at 00:30", "2021-11-07T07:30:00.000Z"),
  note("fall-late", "lighthouse at 23:30", "2021-11-08T07:30:00.000Z"),
  note("fall-next", "lighthouse next day", "2021-11-08T08:00:00.000Z"),
  // Europe/London spring forward (2021-03-28).
  note("london-late", "lighthouse in london", "2021-03-28T22:30:00.000Z"),
  note("london-next", "lighthouse in london", "2021-03-28T23:00:00.000Z"),
];

export const ids = (notes: readonly { id: string }[]): string[] =>
  notes.map((n) => n.id).sort();
