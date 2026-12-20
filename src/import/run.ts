// Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (D6, D8)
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
import type { ImportWriteResult } from "../hooks/useNotes";
import type {
  ImportPlan,
  ImportReport,
  PlannedNote,
  PreviewRow,
  ReportRow,
  RowChoice,
  RowOutcome,
} from "./types";

export const COMMIT_FAILED = "Couldn't record the import. Nothing was saved.";
export const NOT_SAVED_YET = "Not saved yet";
const KEPT = "Kept the current version";
const KEEP_NOT_RECORDED =
  "Couldn't record Keep current. This file will be asked about again.";
const RECORD_LATE =
  "Saved. Where it came from will be recorded the next time this workspace opens.";

const FAILURE_COPY: Record<
  Extract<ImportWriteResult, { ok: false }>["failure"],
  string
> = {
  quota: "Not saved: there's no storage space left",
  permission: "Not saved: Glassbox isn't allowed to write here",
  other: "Not saved: the write failed",
};

/** The choice a row starts with, before the owner touches it. */
export const defaultChoice = (row: PreviewRow): RowChoice => ({
  selected: row.selectable && row.selectedByDefault,
  authorship: null,
  // An Update must not quietly put a note the owner kept out of Ask back in.
  keepOutOfAsk: row.source.excluded || (row.changed?.keptOutOfAsk ?? false),
  changeAction: "skip",
});

/** Whether a row will write a note. A changed source writes only on Update. */
export const willWrite = (row: PreviewRow, choice: RowChoice): boolean =>
  row.selectable &&
  (row.changed
    ? choice.changeAction === "update" && row.changed.updateLocked === null
    : choice.selected);

const sameAuthorship = (a: Authorship, b: Authorship): boolean =>
  a.classification === b.classification &&
  a.origin === b.origin &&
  a.quotation === b.quotation &&
  a.declaredAuthors.join("\n") === b.declaredAuthors.join("\n") &&
  a.conflicts.join("\n") === b.conflicts.join("\n");

const authorshipFor = (row: PreviewRow, choice: RowChoice): Authorship =>
  choice.authorship === null
    ? row.authorship
    : {
        ...row.authorship,
        classification: choice.authorship,
        origin: "owner declaration",
        conflicts: [],
      };

const noteFor = (
  row: PreviewRow,
  choice: RowChoice,
  id: string,
  importedAt: string,
  existing: Note | undefined,
): Note => {
  const { source } = row;
  const tags = [...source.tags];
  // An Update keeps the note's exclusion tags; the file never removes them.
  for (const tag of existing?.tags ?? [])
    if (EXCLUDED_TAGS.has(tag) && !tags.includes(tag)) tags.push(tag);
  if ((choice.keepOutOfAsk || source.excluded) && !isExcluded({ tags }))
    tags.push("no-ask");
  // A verse note stays verse: Markdown has no way to say so.
  const format = existing?.format ?? source.glassboxNote?.format;
  if (source.glassboxNote)
    return {
      ...source.glassboxNote,
      id,
      tags,
      updatedAt: importedAt,
      ...(format ? { format } : {}),
    };
  const date = source.sourceDate?.value;
  const unknown =
    date === undefined && (existing ? existing.dateUnknown : true);
  return {
    id,
    title: source.title,
    body: source.body,
    tags,
    createdAt: date ?? existing?.createdAt ?? importedAt,
    updatedAt: importedAt,
    ...(unknown ? { dateUnknown: true } : {}),
    ...(format ? { format } : {}),
  };
};

export interface PlanContext {
  importedAt: string;
  createId: () => string;
  library: readonly Note[];
  doc: ProvenanceDoc;
}

/**
 * Turns the preview and the owner's choices into exactly what will be
 * written. New notes get their ids here, not in the preview, so the preview
 * stays deterministic and a pending record's id is reused on retry.
 */
export const planImport = (
  rows: readonly PreviewRow[],
  choices: ReadonlyMap<string, RowChoice>,
  { importedAt, createId, library, doc }: PlanContext,
): ImportPlan => {
  const byId = new Map(library.map((n) => [n.id, n]));
  const plan: ImportPlan = {
    importedAt,
    notes: [],
    keepCurrent: [],
    skipped: [],
  };
  for (const row of rows) {
    const choice = choices.get(row.key) ?? defaultChoice(row);
    const { source } = row;
    if (row.changed && row.selectable && choice.changeAction === "keep") {
      plan.keepCurrent.push({
        noteId: row.noteId!,
        bytesFingerprint: source.bytesFingerprint,
        path: source.path,
      });
      continue;
    }
    if (!willWrite(row, choice)) {
      plan.skipped.push({
        path: source.path,
        reason: row.selectable ? "Not selected" : row.reason,
      });
      continue;
    }
    const id = row.noteId ?? createId();
    const existing = row.changed ? byId.get(id) : undefined;
    const note = noteFor(row, choice, id, importedAt, existing);
    const authorship = authorshipFor(row, choice);
    const before = doc.records[id];
    const prior = before?.state === "saved" ? before : before?.previous;
    const metaRevision =
      !existing || !prior
        ? 1
        : sameAuthorship(prior.authorship, authorship)
          ? prior.authorship.metaRevision
          : prior.authorship.metaRevision + 1;
    const record: ImportRecord = {
      noteId: id,
      state: "pending",
      source: {
        path: source.path,
        name: source.name,
        size: source.size,
        bytesFingerprint: source.bytesFingerprint,
        fileModified: source.fileModified,
      },
      importedAt,
      importedRevision: contentRevision(note),
      sourceDate: source.sourceDate,
      otherDates: source.otherDates,
      titleOrigin: source.titleOrigin,
      rawFrontMatter: source.rawFrontMatter,
      metadataIssues: source.metadataIssues,
      conversions: source.conversions,
      seenSourceFingerprints: prior?.seenSourceFingerprints ?? [],
      authorship: { ...authorship, metaRevision },
    };
    plan.notes.push({
      row,
      note,
      record,
      kind: existing ? "update" : "new",
    });
  }
  return plan;
};

export interface RunDeps {
  commit: (
    mutate: (doc: ProvenanceDoc) => ProvenanceDoc,
  ) => Promise<ProvenanceDoc>;
  importNotes: (
    notes: readonly Note[],
    onResult: (id: string, result: ImportWriteResult) => void,
  ) => Promise<void>;
  onProgress?: (done: number, total: number) => void;
}

const countsOf = (rows: readonly ReportRow[]): Record<RowOutcome, number> => {
  const counts: Record<RowOutcome, number> = {
    saved: 0,
    skipped: 0,
    failed: 0,
    pending: 0,
  };
  for (const r of rows) counts[r.outcome] += 1;
  return counts;
};

/** Step 1: every planned note is recorded as pending before any is written. */
const markPending =
  (notes: readonly PlannedNote[]) =>
  (doc: ProvenanceDoc): ProvenanceDoc => {
    const records = { ...doc.records };
    for (const { record } of notes) {
      const before = records[record.noteId];
      // The record an update replaces, restored if the write never lands.
      const previous = before?.state === "saved" ? before : before?.previous;
      records[record.noteId] = previous ? { ...record, previous } : record;
    }
    return { ...doc, records };
  };

/** Step 3: what actually happened, recorded as one commit. */
const settle =
  (
    notes: readonly PlannedNote[],
    saved: ReadonlySet<string>,
    keepCurrent: ImportPlan["keepCurrent"],
  ) =>
  (doc: ProvenanceDoc): ProvenanceDoc => {
    const records = { ...doc.records };
    for (const { record } of notes) {
      const current = records[record.noteId];
      if (!current || current.state !== "pending") continue;
      if (saved.has(record.noteId)) {
        const { previous: _previous, ...rest } = current;
        records[record.noteId] = {
          ...rest,
          state: "saved",
          importedRevision: record.importedRevision,
        };
      } else if (current.previous) {
        // The update never landed. The note still has its old provenance.
        records[record.noteId] = current.previous;
      }
    }
    for (const { noteId, bytesFingerprint } of keepCurrent) {
      const current = records[noteId];
      if (!current || current.seenSourceFingerprints.includes(bytesFingerprint))
        continue;
      records[noteId] = {
        ...current,
        seenSourceFingerprints: [
          ...current.seenSourceFingerprints,
          bytesFingerprint,
        ],
      };
    }
    return { ...doc, records };
  };

/**
 * Runs a plan: one provenance commit, the writes, one provenance commit.
 * A plan with nothing to write or record does nothing at all, so re-importing
 * an unchanged selection touches no store.
 */
export const runImport = async (
  plan: ImportPlan,
  deps: RunDeps,
): Promise<ImportReport> => {
  const skippedRows: ReportRow[] = plan.skipped.map(({ path, reason }) => ({
    path,
    outcome: "skipped" as const,
    reason,
  }));
  const keptRows = (reason: string): ReportRow[] =>
    plan.keepCurrent.map(({ path, noteId }) => ({
      path,
      outcome: "skipped" as const,
      reason,
      noteId,
    }));
  const finish = (rows: ReportRow[], aborted = false): ImportReport => ({
    rows,
    counts: countsOf(rows),
    aborted,
    plan,
  });

  if (plan.notes.length === 0 && plan.keepCurrent.length === 0)
    return finish(skippedRows);

  if (plan.notes.length > 0) {
    try {
      await deps.commit(markPending(plan.notes));
    } catch (err) {
      console.error("Failed to record the import", err);
      return finish(
        [
          ...plan.notes.map(({ row, note }) => ({
            path: row.source.path,
            outcome: "failed" as const,
            reason: COMMIT_FAILED,
            noteId: note.id,
          })),
          ...keptRows(COMMIT_FAILED),
          ...skippedRows,
        ],
        true,
      );
    }
  }

  const results = new Map<string, ImportWriteResult>();
  let done = 0;
  try {
    await deps.importNotes(
      plan.notes.map((p) => p.note),
      (id, result) => {
        results.set(id, result);
        done += 1;
        deps.onProgress?.(done, plan.notes.length);
      },
    );
  } catch (err) {
    // Whatever did not report is left pending, never counted as saved.
    console.error("Import stopped", err);
  }

  const saved = new Set([...results].filter(([, r]) => r.ok).map(([id]) => id));
  let recordedLate = false;
  try {
    await deps.commit(settle(plan.notes, saved, plan.keepCurrent));
  } catch (err) {
    console.error("Failed to record the import result", err);
    recordedLate = true;
  }

  const written: ReportRow[] = plan.notes.map(({ row, note }) => {
    const result = results.get(note.id);
    const base = { path: row.source.path, noteId: note.id };
    if (!result) return { ...base, outcome: "pending", reason: NOT_SAVED_YET };
    if (result.ok)
      return recordedLate
        ? { ...base, outcome: "saved", reason: RECORD_LATE }
        : { ...base, outcome: "saved" };
    return { ...base, outcome: "failed", reason: FAILURE_COPY[result.failure] };
  });
  return finish([
    ...written,
    ...keptRows(recordedLate ? KEEP_NOT_RECORDED : KEPT),
    ...skippedRows,
  ]);
};

/**
 * Re-runs only the rows that failed or never finished, with the same note
 * ids. A saved row is never in it, so nothing is written twice.
 */
export const retryFailed = async (
  report: ImportReport,
  deps: RunDeps,
): Promise<ImportReport> => {
  const retry = new Set(
    report.rows
      .filter((r) => r.outcome === "failed" || r.outcome === "pending")
      .map((r) => r.noteId)
      .filter((id): id is string => id !== undefined),
  );
  const subPlan: ImportPlan = {
    ...report.plan,
    notes: report.plan.notes.filter((p) => retry.has(p.note.id)),
    keepCurrent: [],
    skipped: [],
  };
  const again = await runImport(subPlan, deps);
  const byId = new Map(again.rows.map((r) => [r.noteId, r]));
  const rows = report.rows.map((r) =>
    r.noteId !== undefined && retry.has(r.noteId)
      ? (byId.get(r.noteId) ?? r)
      : r,
  );
  return {
    rows,
    counts: countsOf(rows),
    aborted: again.aborted,
    plan: report.plan,
  };
};
