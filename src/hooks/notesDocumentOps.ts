// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D7, D8, D9, D12)
/* The document operations a writer reaches by choosing them: first save,
   metadata, rename and reload. Loaded on first use, so opening and typing
   carry none of it (D18.5). useNotes hands in its refs and setters. */
import {
  CHANGED_ON_DISK_MESSAGE,
  DocumentChangedOnDisk,
  DocumentExists,
} from "../document/write";
import type { MetaChange } from "../document/metaPatch";
import type { NotesStore } from "../storage/types";
import type { Note } from "../types";
import {
  PROVENANCE_TAGS,
  errorMessage,
  sortByCreated,
  storedTagsOf,
  tagsFor,
  writeFailureOf,
  type NoteWriteState,
  type PatchMetaResult,
  type RenameNoteResult,
  type SaveNewResult,
  type SaveStatus,
} from "./useNotes";

export interface NotesOpsContext {
  store: () => NotesStore;
  notes: { current: Note[] };
  newDocs: { current: Note[] };
  setNotes: (update: (prev: Note[]) => Note[]) => void;
  replaceNewDoc: (id: string, note: Note | null) => void;
  setStatus: (id: string, status: SaveStatus | null) => void;
  setMessage: (id: string, message: string | null) => void;
  saveMessage: (id: string) => string | null;
  revisionOf: (id: string) => number;
  bumpRevision: (id: string) => number;
  bufferRevisions: Map<string, number>;
  savedUpdatedAt: Map<string, string>;
  savedRevision: Map<string, string>;
  scheduleWrite: (note: Note) => void;
  writeStates: Map<string, NoteWriteState>;
  newState: (id: string) => NoteWriteState;
  flushState: (state: NoteWriteState) => Promise<void>;
  conflicts: Set<string>;
  setConflict: (id: string, on: boolean) => void;
  isDirty: (id: string) => boolean;
  updateNote: (id: string, patch: { title?: string; body?: string }) => void;
  dismissConflict: (id: string) => void;
  remountNote: (id: string) => void;
  accessLost: () => void;
}

export const saveNew = async (
  ctx: NotesOpsContext,
  id: string,
  fileName: string | null,
): Promise<SaveNewResult> => {
  const doc = ctx.newDocs.current.find((n) => n.id === id);
  if (!doc) return { ok: false, failure: "other", message: "Not found" };
  const bound = ctx.store();
  const captured = ctx.revisionOf(id);
  ctx.setStatus(id, "saving");
  let created: Note;
  try {
    created = bound.createDocument
      ? await bound.createDocument(doc, fileName ?? "")
      : (await bound.put(doc), doc);
  } catch (error) {
    if (ctx.store() === bound) ctx.setStatus(id, "unsaved");
    if (error instanceof DocumentExists)
      return { ok: false, exists: error.fileName };
    const failure = writeFailureOf(error);
    if (failure === "permission" && ctx.store() === bound) ctx.accessLost();
    console.error("Failed to create document", error);
    return { ok: false, failure, message: errorMessage(error) };
  }
  if (ctx.store() !== bound) return { ok: true, id: created.id };
  const latest = ctx.newDocs.current.find((n) => n.id === id) ?? doc;
  ctx.replaceNewDoc(id, null);
  ctx.setStatus(id, null);
  ctx.bufferRevisions.set(created.id, ctx.revisionOf(id));
  ctx.savedUpdatedAt.set(created.id, created.updatedAt);
  if (created.source?.revision)
    ctx.savedRevision.set(created.id, created.source.revision);
  /* The buffer stays the owner's: the note keeps the text on screen, with
     the file's identity and source. */
  const note: Note = {
    ...created,
    title: created.source?.metadataLocked ? created.title : latest.title,
    body: latest.body,
    tags: tagsFor(storedTagsOf(created), latest.body),
  };
  ctx.notes.current = sortByCreated([note, ...ctx.notes.current]);
  ctx.setNotes((prev) => sortByCreated([note, ...prev]));
  if (ctx.revisionOf(id) !== captured || latest.body !== created.body)
    ctx.scheduleWrite(note);
  else ctx.setStatus(created.id, "saved");
  return { ok: true, id: created.id };
};

/* Runs `work` in the note's write queue after its pending text (D9.1). */
const inQueue = async <T>(
  ctx: NotesOpsContext,
  id: string,
  work: () => Promise<T>,
): Promise<T> => {
  let state = ctx.writeStates.get(id);
  if (!state) {
    state = ctx.newState(id);
    ctx.writeStates.set(id, state);
  }
  if (state.timer !== null) {
    window.clearTimeout(state.timer);
    state.timer = null;
  }
  await ctx.flushState(state);
  if (state.running) await state.running;
  let result!: T;
  let thrown: unknown = null;
  state.running = work().then(
    (value) => {
      result = value;
    },
    (error: unknown) => {
      thrown = error ?? new Error("Write failed");
    },
  );
  await state.running;
  state.running = null;
  if (thrown !== null) throw thrown;
  return result;
};

/* The note with a new source from the store, the buffer kept (D9.3). */
const adoptSource = (
  ctx: NotesOpsContext,
  id: string,
  from: Note,
  keepTitle: boolean,
): void => {
  const apply = (n: Note): Note => {
    if (n.id !== id) return n;
    return {
      ...n,
      title: keepTitle ? n.title : from.title,
      ...(from.source ? { source: from.source } : {}),
      tags: tagsFor(storedTagsOf(from), n.body),
    };
  };
  ctx.notes.current = ctx.notes.current.map(apply);
  ctx.setNotes((prev) => prev.map(apply));
  const state = ctx.writeStates.get(id);
  if (state?.pending) state.pending = apply(state.pending);
  if (from.source?.revision) ctx.savedRevision.set(id, from.source.revision);
};

const refusedOnDisk = (ctx: NotesOpsContext, id: string): void => {
  ctx.setConflict(id, true);
  ctx.setMessage(id, CHANGED_ON_DISK_MESSAGE);
  ctx.setStatus(id, "failed");
};

export const patchMeta = async (
  ctx: NotesOpsContext,
  id: string,
  change: MetaChange,
): Promise<PatchMetaResult> => {
  const current = ctx.notes.current.find((n) => n.id === id);
  if (!current) return { ok: false, reason: "failed" };
  if (ctx.conflicts.has(id)) return { ok: false, reason: "conflict" };
  const bound = ctx.store();

  // Legacy and browser notes: Glassbox owns the format (D9.9).
  if (current.source?.kind !== "markdown" || !bound.putMeta) {
    if (change.kind === "title") {
      ctx.updateNote(id, { title: change.value });
      return { ok: true };
    }
    const tag = change.tag.trim().replace(/^#/, "").toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(tag))
      return { ok: false, reason: "invalid-tag" };
    if (change.kind === "removeTag" && PROVENANCE_TAGS.has(tag))
      return { ok: false, reason: "protected" };
    const stored = storedTagsOf(current);
    const nextStored =
      change.kind === "addTag"
        ? [...new Set([...stored, tag])]
        : stored.filter((t) => t !== tag);
    const tags = tagsFor(nextStored, current.body);
    if (tags.join(",") === current.tags.join(",")) return { ok: true };
    ctx.bumpRevision(id);
    const next: Note = {
      ...current,
      tags,
      updatedAt: new Date().toISOString(),
    };
    ctx.notes.current = ctx.notes.current.map((n) => (n.id === id ? next : n));
    ctx.setNotes((prev) => prev.map((n) => (n.id === id ? next : n)));
    ctx.scheduleWrite(next);
    return { ok: true };
  }

  ctx.setStatus(id, "saving");
  try {
    const putMeta = bound.putMeta;
    const result = await inQueue(ctx, id, async () => {
      const latest = ctx.notes.current.find((n) => n.id === id) ?? current;
      if (ctx.conflicts.has(id)) return null;
      if (ctx.writeStates.get(id)?.failed) return null;
      const out = await putMeta(latest, change);
      if (out.ok && out.changed && ctx.store() === bound)
        adoptSource(
          ctx,
          id,
          out.note,
          out.note.source?.titleSource !== "front matter",
        );
      return out;
    });
    if (ctx.store() !== bound) return { ok: true };
    if (result === null) {
      ctx.setStatus(id, "failed");
      return {
        ok: false,
        reason: ctx.conflicts.has(id) ? "conflict" : "failed",
      };
    }
    ctx.setStatus(id, ctx.isDirty(id) ? "unsaved" : "saved");
    return result.ok ? { ok: true } : { ok: false, reason: result.reason };
  } catch (error) {
    if (ctx.store() !== bound) return { ok: false, reason: "failed" };
    console.error("Failed to change metadata", error);
    if (error instanceof DocumentChangedOnDisk) {
      refusedOnDisk(ctx, id);
      return { ok: false, reason: "conflict" };
    }
    if (writeFailureOf(error) === "permission") ctx.accessLost();
    ctx.setStatus(id, ctx.isDirty(id) ? "unsaved" : "saved");
    return { ok: false, reason: "failed", message: errorMessage(error) };
  }
};

export const renameNote = async (
  ctx: NotesOpsContext,
  id: string,
  fileName: string,
): Promise<RenameNoteResult> => {
  const current = ctx.notes.current.find((n) => n.id === id);
  const bound = ctx.store();
  const rename = bound.renameDocument;
  if (!current || !rename)
    return { ok: false, failure: "other", message: "Not supported" };
  const changed = {
    ok: false,
    failure: "other",
    message: CHANGED_ON_DISK_MESSAGE,
    conflict: true,
  } as const;
  if (ctx.conflicts.has(id)) return changed;
  try {
    const result = await inQueue(ctx, id, async () => {
      if (ctx.writeStates.get(id)?.failed) return null;
      const latest = ctx.notes.current.find((n) => n.id === id) ?? current;
      const out = await rename(latest, fileName);
      if (ctx.store() === bound) adoptSource(ctx, id, out.note, true);
      return out;
    });
    if (result === null)
      return {
        ok: false,
        failure: "other",
        message: ctx.saveMessage(id) ?? "Save failed",
      };
    return { ok: true, oldRemoved: result.oldRemoved };
  } catch (error) {
    if (error instanceof DocumentExists)
      return { ok: false, exists: error.fileName };
    if (error instanceof DocumentChangedOnDisk) {
      refusedOnDisk(ctx, id);
      return changed;
    }
    console.error("Failed to rename", error);
    return {
      ok: false,
      failure: writeFailureOf(error),
      message: errorMessage(error),
    };
  }
};

/* Replaces the buffer with the file on disk (D12). */
export const reloadFromDisk = async (
  ctx: NotesOpsContext,
  id: string,
): Promise<boolean> => {
  const current = ctx.notes.current.find((n) => n.id === id);
  const bound = ctx.store();
  if (!current || !bound.readDocument) return false;
  let fresh: Note;
  try {
    fresh = await bound.readDocument(current);
  } catch (error) {
    console.error("Failed to reload", error);
    return false;
  }
  if (ctx.store() !== bound) return false;
  const state = ctx.writeStates.get(id);
  if (state) {
    if (state.timer !== null) window.clearTimeout(state.timer);
    state.timer = null;
    state.pending = null;
    state.failed = false;
    state.failure = null;
    if (state.running) await state.running.catch(() => undefined);
  }
  ctx.bumpRevision(id);
  ctx.notes.current = ctx.notes.current.map((n) => (n.id === id ? fresh : n));
  ctx.setNotes((prev) => prev.map((n) => (n.id === id ? fresh : n)));
  if (fresh.source?.revision) ctx.savedRevision.set(id, fresh.source.revision);
  ctx.savedUpdatedAt.set(id, fresh.updatedAt);
  ctx.setConflict(id, false);
  ctx.setMessage(id, null);
  ctx.setStatus(id, null);
  ctx.dismissConflict(id);
  ctx.remountNote(id);
  return true;
};
