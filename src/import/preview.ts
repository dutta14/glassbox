// Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (D6)
import type { Note } from "../types";
import {
  contentRevision,
  EXCLUDED_TAGS,
  isExcluded,
} from "../provenance/evidence";
import type {
  Authorship,
  ImportRecord,
  ProvenanceDoc,
} from "../provenance/types";
import type { CannotRead, PreviewRow, SourceRecord } from "./types";

export const CANNOT_READ_COPY: Record<CannotRead, string> = {
  "not-utf8": "Not UTF-8 text, so it can't be read without guessing",
  "too-large": "Larger than 5 MB",
  unreadable: "The file couldn't be read",
  "not-markdown": "Not a Markdown file",
};

/** What the source itself declares. The owner may override it per row. */
export const sourceAuthorship = (source: SourceRecord): Authorship => {
  const conflicts = source.authorshipConflicts;
  const declared =
    conflicts.length > 0 ||
    source.sourceClassification !== null ||
    source.declaredAuthors.length > 0;
  return {
    classification: source.sourceClassification ?? "unknown",
    declaredAuthors: source.declaredAuthors,
    origin: declared ? "source metadata" : "none",
    conflicts,
    quotation: source.quotation,
    metaRevision: 1,
  };
};

const sameTags = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length &&
  [...a].sort().join("\n") === [...b].sort().join("\n");

const titleKey = (title: string): string => title.trim().toLowerCase();

interface Library {
  byId: Map<string, Note>;
  byRevision: Map<string, Note>;
  byTitle: Map<string, Note>;
  saved: ImportRecord[];
  pendingByPath: Map<string, ImportRecord>;
  tombstoned: Set<string>;
}

const indexLibrary = (
  library: readonly Note[],
  doc: ProvenanceDoc,
): Library => {
  const byId = new Map<string, Note>();
  const byRevision = new Map<string, Note>();
  const byTitle = new Map<string, Note>();
  for (const note of library) {
    byId.set(note.id, note);
    byRevision.set(contentRevision(note), note);
    const key = titleKey(note.title);
    if (key && !byTitle.has(key)) byTitle.set(key, note);
  }
  const records = Object.values(doc.records);
  return {
    byId,
    byRevision,
    byTitle,
    saved: records.filter((r) => r.state === "saved"),
    pendingByPath: new Map(
      records
        .filter((r) => r.state === "pending")
        .map((r) => [r.source.path, r]),
    ),
    tombstoned: new Set(doc.tombstones.map((t) => t.noteId)),
  };
};

type Draft = Omit<PreviewRow, "key" | "source" | "authorship">;

const row = (
  fields: Partial<Draft> & Pick<Draft, "status" | "reason">,
): Draft => ({
  reviewReasons: [],
  selectable: true,
  selectedByDefault: false,
  noteId: null,
  existingNote: null,
  changed: null,
  pending: null,
  ...fields,
});

const ref = (note: Note) => ({ id: note.id, title: note.title });

/**
 * One row per source, deterministic and without writes. Identity is decided
 * by the rules in D6, in order, the first match winning. A title is never
 * identity and a timestamp never authorises an overwrite: the source's file
 * date is not read here at all.
 */
export const buildPreview = (
  sources: readonly SourceRecord[],
  library: readonly Note[],
  doc: ProvenanceDoc,
): PreviewRow[] => {
  const lib = indexLibrary(library, doc);
  const seenBytes = new Map<string, string>();
  const seenTitles = new Map<string, string>();
  const seenIds = new Map<string, string>();

  return sources.map((source, index) => {
    const draft = classify(source, lib, seenBytes, seenTitles, seenIds);
    if (source.readable.ok) {
      const id = source.glassboxNote?.id;
      if (id && !seenIds.has(id)) seenIds.set(id, source.path);
      if (!seenBytes.has(source.bytesFingerprint))
        seenBytes.set(source.bytesFingerprint, source.path);
      const key = titleKey(source.title);
      if (key && !seenTitles.has(key)) seenTitles.set(key, source.path);
    }
    return {
      key: `${index}:${source.path}`,
      source,
      authorship: sourceAuthorship(source),
      ...draft,
    };
  });
};

const classify = (
  source: SourceRecord,
  lib: Library,
  seenBytes: ReadonlyMap<string, string>,
  seenTitles: ReadonlyMap<string, string>,
  seenIds: ReadonlyMap<string, string>,
): Draft => {
  // 1. Cannot read.
  if (!source.readable.ok)
    return row({
      status: "Cannot read",
      reason: CANNOT_READ_COPY[source.readable.reason],
      selectable: false,
    });

  const revision = contentRevision(source);
  const gb = source.glassboxNote;
  const recordFor = (noteId: string): ImportRecord | undefined =>
    lib.saved.find((r) => r.noteId === noteId);

  // 2. A Glassbox file whose id is in the library.
  if (gb && lib.byId.has(gb.id)) {
    const current = lib.byId.get(gb.id)!;
    if (
      current.title === gb.title &&
      current.body === gb.body &&
      sameTags(current.tags, gb.tags)
    )
      return row({
        status: "Already imported",
        reason: `Already in your library as "${current.title || "Untitled"}"`,
        selectable: false,
        existingNote: ref(current),
      });
    return changedSource(source, current, recordFor(gb.id));
  }

  // 3. An exact duplicate earlier in this selection.
  const duplicateOf = seenBytes.get(source.bytesFingerprint);
  if (duplicateOf !== undefined)
    return row({
      status: "Needs review",
      reason: `Exact duplicate of ${duplicateOf} in this selection`,
      reviewReasons: [`Exact duplicate of ${duplicateOf} in this selection`],
      selectable: false,
    });

  /* 3b. Two Glassbox files claiming one id, which isn't in the library. Both
     would be written under it and the second would replace the first, so
     the later one waits for the owner rather than being given a new id. */
  const sameIdAs = gb ? seenIds.get(gb.id) : undefined;
  if (sameIdAs !== undefined)
    return row({
      status: "Needs review",
      reason: `Same Glassbox id as ${sameIdAs}`,
      reviewReasons: [
        `Same Glassbox id as ${sameIdAs}. Only one of them can be imported in a selection.`,
      ],
      selectable: false,
    });

  // 4. Already imported: the same bytes, or the same words.
  const sameBytes = lib.saved.find(
    (r) =>
      r.source.bytesFingerprint === source.bytesFingerprint &&
      lib.byId.has(r.noteId),
  );
  const sameWords = sameBytes
    ? lib.byId.get(sameBytes.noteId)
    : lib.byRevision.get(revision);
  if (sameWords)
    return row({
      status: "Already imported",
      reason: `Already in your library as "${sameWords.title || "Untitled"}"`,
      selectable: false,
      existingNote: ref(sameWords),
    });

  // 5. Previously deleted: imported from this file once, then deleted.
  const deleted = lib.saved.find(
    (r) =>
      lib.tombstoned.has(r.noteId) &&
      !lib.byId.has(r.noteId) &&
      (r.source.path === source.path ||
        r.source.bytesFingerprint === source.bytesFingerprint),
  );
  if (deleted || (gb && lib.tombstoned.has(gb.id)))
    return row({
      status: "Needs review",
      reason: "You deleted the note imported from this file",
      reviewReasons: [
        "You deleted the note imported from this file. Importing it again makes a new note.",
      ],
    });

  // 6. Changed source: imported from this path before, now different.
  const samePath = lib.saved.find(
    (r) => r.source.path === source.path && lib.byId.has(r.noteId),
  );
  if (samePath)
    return changedSource(source, lib.byId.get(samePath.noteId)!, samePath);

  // 7. A pending record for this path: reuse its id, so a retry never doubles a note.
  const pending = lib.pendingByPath.get(source.path) ?? null;
  /* Its note may exist: the write landed but the run (or a later settle)
     never recorded it. Writing a "new" note over it would be a silent
     overwrite, so it is judged as a note already written from this path. */
  const written = pending ? lib.byId.get(pending.noteId) : undefined;
  if (pending && written) {
    if (contentRevision(written) === pending.importedRevision)
      return row({
        status: "Already imported",
        reason: `Already in your library as "${written.title || "Untitled"}"`,
        selectable: false,
        existingNote: ref(written),
      });
    return changedSource(source, written, pending.previous, true);
  }
  const noteId = pending?.noteId ?? gb?.id ?? null;

  // 8. Needs review.
  const reasons: string[] = [];
  if (
    source.metadataIssues.length > 0 ||
    source.frontMatterState === "unclosed" ||
    source.frontMatterState === "partial"
  )
    reasons.push("Metadata needs review");
  if (source.authorshipConflicts.length > 0)
    reasons.push("Conflicting authorship");
  const key = titleKey(source.title);
  const sameTitle =
    (key && lib.byTitle.get(key)?.title) ||
    (key && seenTitles.has(key) ? seenTitles.get(key) : undefined);
  if (sameTitle)
    reasons.push(`Same title as ${sameTitle}. Imported as a separate note`);
  if (source.body.trim() === "") reasons.push("Empty note");
  if (reasons.length > 0)
    return row({
      status: "Needs review",
      reason: reasons[0],
      reviewReasons: reasons,
      noteId,
      pending,
    });

  // 9. Excluded.
  if (source.excluded)
    return row({
      status: "Excluded",
      reason:
        "Marked to stay out of Ask. It can be imported as a readable note",
      noteId,
      pending,
    });

  // 10. Ready.
  return row({
    status: "Ready",
    reason: source.sourceDate
      ? "Metadata read"
      : "No source date. Import time kept separately",
    selectedByDefault: true,
    noteId,
    pending,
  });
};

/**
 * Rule 6. A newer file date changes nothing here: only the owner's choice in
 * the preview can replace a note, and the default is Skip.
 */
const changedSource = (
  source: SourceRecord,
  current: Note,
  record: ImportRecord | undefined,
  edited = false,
): Draft => {
  if (record?.seenSourceFingerprints.includes(source.bytesFingerprint))
    return row({
      status: "Already imported",
      reason: "You kept the current version of this note",
      selectable: false,
      existingNote: ref(current),
    });
  const editedSinceImport =
    edited || !record || contentRevision(current) !== record.importedRevision;
  /* Tags and format sit outside the content revision, so an edit to either
     wouldn't otherwise be mentioned. Update keeps both the format and the
     exclusion; this says so before the owner chooses. */
  const ownTags = (tags: readonly string[]) =>
    tags
      .filter((t) => !EXCLUDED_TAGS.has(t))
      .sort()
      .join("\n");
  const tagsOrFormatDiffer =
    ownTags(current.tags) !== ownTags(source.tags) ||
    (current.format ?? "prose") !== (source.glassboxNote?.format ?? "prose") ||
    (isExcluded(current) && !source.excluded);
  const updateLocked =
    current.source?.kind === "markdown" || current.source?.metadataLocked
      ? UPDATE_LOCKED
      : null;
  const reasons = ["Source changed since import"];
  if (updateLocked) reasons.push(updateLocked);
  else if (editedSinceImport)
    reasons.push(
      "Edited in Glassbox since import. Updating replaces those edits.",
    );
  if (tagsOrFormatDiffer && !updateLocked) reasons.push(TAGS_OR_FORMAT);
  return row({
    status: "Needs review",
    reason: "Source changed since import",
    reviewReasons: reasons,
    noteId: current.id,
    existingNote: ref(current),
    changed: {
      editedSinceImport,
      tagsOrFormatDiffer,
      keptOutOfAsk: isExcluded(current),
      updateLocked,
    },
  });
};

export const UPDATE_LOCKED =
  "Update isn't available: this note is a Markdown file in your folder, and Glassbox changes it only when you edit its text. Choose Keep current or Skip.";

export const TAGS_OR_FORMAT =
  "Tags or format changed in Glassbox. Updating keeps the note's format and Keep out of Ask; its other tags come from the file.";

export const previewCounts = (
  rows: readonly PreviewRow[],
  selected: (row: PreviewRow) => boolean,
) => ({
  readySelected: rows.filter((r) => r.status === "Ready" && selected(r)).length,
  needReview: rows.filter((r) => r.status === "Needs review").length,
  excluded: rows.filter((r) => r.status === "Excluded").length,
  alreadyImported: rows.filter((r) => r.status === "Already imported").length,
  cannotRead: rows.filter((r) => r.status === "Cannot read").length,
});
