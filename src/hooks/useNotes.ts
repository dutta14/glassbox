import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Note, NoteFormat } from "../types";
import type { LoadReport, NotesStore } from "../storage/types";
import type { MetaChange } from "../document/metaPatch";
import { isStillCurrent, type SaveCapture } from "../editor/saveCapture";
import { newNote, parseTags } from "../storage/notes";
import { StaleWorkspaceError } from "../workspace/scope";
import { classifyFsError } from "../workspace/types";
import {
  CHANGED_ON_DISK_MESSAGE,
  DocumentChangedOnDisk,
  NEWLINES_NORMALISED_MESSAGE,
} from "../document/write";
import type { NotesOpsContext } from "./notesDocumentOps";

const loadOps = () => import("./notesDocumentOps");

export const errorMessage = (error: unknown): string =>
  typeof error === "object" && error !== null && "message" in error
    ? String((error as { message: unknown }).message)
    : String(error);

const AUTOSAVE_MS = 500;

/**
 * Tags that describe where a note came from, not something the user wrote in
 * the body. These are preserved across edits so typing into a note does not
 * silently strip its provenance.
 *
 * `ai-generated` is here because it is load-bearing rather than descriptive:
 * it is what keeps writing the user did not write out of every answer. Losing
 * it does not show up as a missing label, it shows up months later as a poem
 * a machine wrote being quoted back as theirs. `no-ask` is the owner's own
 * exclusion (AI 03) and is load-bearing for the same reason.
 */
export const PROVENANCE_TAGS: ReadonlySet<string> = new Set([
  "ai-generated",
  "no-ask",
]);

const extractTagsFromBody = (body: string): string[] => {
  const matches = body.match(/#[a-z0-9][a-z0-9-]*/gi) ?? [];
  return parseTags(matches.join(" "));
};

/**
 * The tags a note declares apart from its body (Notes 05 D11). A Markdown
 * document's are its front matter's, changed only by a metadata transaction.
 * A legacy or browser note's are the stored set minus what its body produces,
 * provenance tags always kept: they are never something the body wrote.
 *
 * Notes brought in from elsewhere carry tags with no hashtag anywhere in the
 * text. Deriving tags from the body alone, or letting a deleted hashtag take
 * a tag the file also declares, silently costs a note its subject, its series
 * and its exclusion from Ask.
 */
export const storedTagsOf = (note: Note): string[] => {
  if (note.source?.kind === "markdown" && note.source.storedTags)
    return note.source.storedTags;
  const fromBody = new Set(extractTagsFromBody(note.body));
  return note.tags.filter(
    (tag) => PROVENANCE_TAGS.has(tag) || !fromBody.has(tag),
  );
};

/** Stored tags first, then the body's, without duplicates. Body tags only add. */
export const tagsFor = (stored: readonly string[], body: string): string[] => [
  ...new Set([...stored, ...extractTagsFromBody(body)]),
];

/**
 * The library in the order it was written, newest first.
 *
 * Ordered on createdAt, not updatedAt. Sorting on updatedAt makes the list
 * restless: fixing one tag on a poem from 2011 rewrites its updatedAt and
 * throws it to the top, above everything written since. In a working set of a
 * dozen notes that reads as "what I touched last". In a library of several
 * hundred archived pieces it reads as the archive rearranging itself every
 * time you correct a typo, and the reader loses the place they were in.
 *
 * createdAt is the date the piece was written and never changes, so the
 * shelf stays in the same order you left it. This also matches the order
 * Previous and Next already move through, in useNoteNeighbours.
 */
/**
 * Fold a batch of freshly read notes into what is already on screen.
 *
 * Batches arrive in directory order and two files can claim one id, so this
 * applies the same newest-wins rule the store uses rather than appending
 * blindly. It is deliberately additive: a batch says what exists, never what
 * is gone, so nothing is removed here. Deletions are settled by the resolved
 * list that replaces this one a moment later.
 */
const mergeBatch = (prev: Note[], batch: Note[]): Note[] => {
  const byId = new Map(prev.map((n) => [n.id, n]));
  for (const note of batch) {
    const existing = byId.get(note.id);
    if (!existing || note.updatedAt > existing.updatedAt)
      byId.set(note.id, note);
  }
  return sortByCreated([...byId.values()]);
};

export const sortByCreated = (notes: Note[]): Note[] =>
  [...notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

export type NotesStatus = "loading" | "ready" | "error";

/**
 * Where a note's latest edit stands. `saved` is only ever set after the
 * store's put resolved, never when the write was merely handed over. A note
 * with no entry has not been edited since it was opened.
 */
export type SaveStatus = "saved" | "unsaved" | "saving" | "failed" | "draft";

/** What an explicit save did (Notes 05 D4). */
export type SaveNowResult = "saved" | "noop" | "failed" | "conflict";

/** The first save of a new document (Notes 05 D7). */
export type SaveNewResult =
  | { ok: true; id: string }
  | { ok: false; exists: string }
  | { ok: false; failure: WriteFailure; message: string };

/** A title or tag change through Document details (Notes 05 D9). */
export type PatchMetaResult =
  | { ok: true }
  | {
      ok: false;
      reason: "blocked" | "protected" | "invalid-tag" | "failed" | "conflict";
      message?: string;
    };

/** Rename file (Notes 05 D8). */
export type RenameNoteResult =
  | { ok: true; oldRemoved: boolean }
  | { ok: false; exists: string }
  | { ok: false; failure: WriteFailure; message: string; conflict?: boolean };

/** Why a note could not be written. Mirrors the store's own refusal. */
export type WriteFailure = "quota" | "permission" | "other";

export type ImportWriteResult =
  { ok: true } | { ok: false; failure: WriteFailure; message: string };

export interface DeleteOptions {
  /**
   * Runs after the note left the screen and its writes settled, before the
   * store removes it. Import uses it to record a tombstone first, so a
   * deleted note can never come back as citable evidence. A rejection is
   * logged and the delete goes ahead: the writer asked for it.
   */
  beforeRemove?: () => Promise<void>;
}

/** A note whose latest text is not yet confirmed by its store (Notes 02, D7). */
export interface UnsavedNote {
  id: string;
  title: string;
  /** The text on screen, which is what a recovery draft keeps. */
  note: Note;
  failed: boolean;
  /** `updatedAt` of the version its store last confirmed, if any. */
  savedUpdatedAt: string | null;
  /** The document revision its store last confirmed, for a Markdown document. */
  savedRevision: string | null;
}

export interface FlushResult {
  failed: { id: string; reason: WriteFailure }[];
}

export interface NewNoteContent {
  title?: string;
  body?: string;
  format?: NoteFormat;
}

export interface UseNotesOptions {
  /** Called when a write is refused for permission, so access can be marked lost. */
  onAccessLost?: () => void;
  /** A commit of this note resolved and is current: a kept draft can go (D14.5). */
  onCommitted?: (id: string) => void;
}

export interface ExternalConflict {
  id: string;
  title: string;
}

export interface UseNotesResult {
  notes: Note[];
  status: NotesStatus;
  /**
   * The whole list has been read, not only its first batches. "ready" turns
   * true on the first batch, so anything that needs every note (settling
   * pending imports) waits for this instead.
   */
  loaded: boolean;
  error: string | null;
  storeLabel: string;
  storeKind: NotesStore["kind"];
  /**
   * A new note, written through autosave. Content given here is part of the
   * note from the start, so it needs no follow-up edit (Notes 02, Restore draft).
   */
  createNote: (init?: NoteFormat | NewNoteContent) => Note;
  /**
   * A note that exists only on screen until its first edit. Nothing is written
   * for it, so abandoning it leaves no file behind. Edits make it a real note.
   */
  createDraft: (format?: NoteFormat) => Note;
  /** Drops a draft that was never edited, or deletes a note that was. */
  discardNote: (id: string) => void;
  updateNote: (id: string, patch: { title?: string; body?: string }) => void;
  /** Prose is stored as the absence of the key, which a patch cannot express. */
  setNoteFormat: (id: string, format: NoteFormat) => void;
  deleteNote: (id: string, options?: DeleteOptions) => void;
  /**
   * Writes imported notes one at a time, without the autosave delay, through
   * the same per-note serialisation as edits. A note is put on screen only
   * after its write resolved, so a failed one never reaches the list, the
   * index or Ask. An existing note with a queued or in-flight edit has that
   * edit written first, then is overwritten: the owner chose Update note.
   */
  importNotes: (
    notes: readonly Note[],
    onResult: (id: string, result: ImportWriteResult) => void,
  ) => Promise<void>;
  /**
   * Read a file a note points at, such as an image. Resolves to null on any
   * backend that has no folder to look in, so callers must handle absence as
   * a normal outcome rather than an error.
   */
  readAsset: (path: string) => Promise<Blob | null>;
  /** Notes whose on-disk copy changed while a local edit was in flight. */
  externalConflicts: ExternalConflict[];
  dismissConflict: (id: string) => void;
  /**
   * Writes every edit still waiting on its autosave timer, now, and waits for
   * each against the store it was queued for. Reports the notes still failed.
   */
  flushPending: () => Promise<FlushResult>;
  /** Current-workspace notes with a queued, running or failed write. */
  unsavedNotes: () => UnsavedNote[];
  /**
   * Pauses queued edits. Settle with true to drop them so they are never
   * written, or false to queue them again. A write already running cannot be
   * recalled and finishes in its own store.
   */
  holdPending: (ids: readonly string[]) => (discard: boolean) => void;
  /** Null for a note that has not been edited since it was opened. */
  saveStatusFor: (id: string) => SaveStatus | null;
  /** Writes the note's current text again after a failed save. */
  retrySave: (id: string) => void;
  /**
   * A sentence to show beside the save status, or null: why a document's save
   * was refused, or that its mixed line endings were written as LF (notes-04 D3).
   */
  saveMessageFor: (id: string) => string | null;
  /** Files the last read could not load, and anything else it has to say (notes-04 D6). */
  loadReport: LoadReport | null;
  /** Notes 05 D7: documents being written that have never been saved. Not in `notes`. */
  newDocuments: Note[];
  /** Saves now: Cmd/Ctrl+S and the Save button. Never during a conflict. */
  saveNow: (id: string) => Promise<SaveNowResult>;
  /** Writes a new document for the first time, under `fileName` in a folder. */
  saveNew: (id: string, fileName: string | null) => Promise<SaveNewResult>;
  patchMeta: (id: string, change: MetaChange) => Promise<PatchMetaResult>;
  renameNote: (id: string, fileName: string) => Promise<RenameNoteResult>;
  /** Replaces the buffer with the file on disk (D12). */
  reloadFromDisk: (id: string) => Promise<boolean>;
  /** The body field remounts when this changes: a reload or a restored draft. */
  remountKeyFor: (id: string) => number;
  remountNote: (id: string) => void;
  /** The file changed on disk under an edit; writes stop until reload (D12). */
  changedOnDisk: (id: string) => boolean;
  /** A recovery draft holds this note's text (D14). */
  markDraftKept: (id: string) => void;
  /** An input method is composing in this note's body (D5.3). */
  setComposing: (id: string, composing: boolean) => void;
  /** Dirty, failed or in conflict, read synchronously for the leave guard (D15). */
  needsSaving: (id: string) => boolean;
  /** Writes this note's queued text now and reports whether it is committed. */
  flushNote: (id: string) => Promise<boolean>;
}

/**
 * Per-note write coordinator. Debounces edits per note and serialises writes
 * so a second write cannot start while the first is still in flight. This
 * matters for the folder store, where an overlapping write can truncate a
 * file; it is harmless but consistent for the localStorage store.
 */
export interface NoteWriteState {
  id: string;
  /**
   * The store this note's writes belong to, fixed when the edit was queued.
   * A swap to another workspace cannot redirect them.
   */
  store: NotesStore;
  timer: number | null;
  pending: Note | null;
  running: Promise<void> | null;
  /** The last write was refused. The text is only on screen until it lands. */
  failed: boolean;
  /** Why the last write was refused, when it was. */
  failure: WriteFailure | null;
  /** The buffer revision `pending` was taken at (D3). */
  pendingRevision: number;
  /** The workspace generation the state was made in (D4.2). */
  generation: number;
}

export const writeFailureOf = (err: unknown): WriteFailure => {
  const kind = classifyFsError(err);
  return kind === "denied" ? "permission" : kind;
};

export const useNotes = (
  store: NotesStore,
  options: UseNotesOptions = {},
): UseNotesResult => {
  const onAccessLostRef = useRef(options.onAccessLost);
  const onCommittedRef = useRef(options.onCommitted);
  useLayoutEffect(() => {
    onAccessLostRef.current = options.onAccessLost;
    onCommittedRef.current = options.onCommitted;
  });
  const [notes, setNotes] = useState<Note[]>([]);
  const [status, setStatus] = useState<NotesStatus>("loading");
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [externalConflicts, setExternalConflicts] = useState<
    ExternalConflict[]
  >([]);

  const [saveStatuses, setSaveStatuses] = useState<
    Readonly<Record<string, SaveStatus>>
  >({});
  const [loadReport, setLoadReport] = useState<LoadReport | null>(null);
  const [saveMessages, setSaveMessages] = useState<
    Readonly<Record<string, string>>
  >({});
  const saveMessagesRef = useRef(saveMessages);
  useLayoutEffect(() => {
    saveMessagesRef.current = saveMessages;
  });
  const [newDocuments, setNewDocuments] = useState<Note[]>([]);
  const [remountKeys, setRemountKeys] = useState<
    Readonly<Record<string, number>>
  >({});
  const [conflicted, setConflicted] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  /* A new store is a new workspace: nothing from the previous one may be on
     screen, even for the render before its list arrives. */
  const [seenStore, setSeenStore] = useState(store);
  if (seenStore !== store) {
    setSeenStore(store);
    setNotes([]);
    setStatus("loading");
    setError(null);
    setExternalConflicts([]);
    setSaveStatuses({});
    setSaveMessages({});
    setNewDocuments([]);
    setConflicted(new Set());
  }

  const writeStates = useRef<Map<string, NoteWriteState>>(new Map());
  /* Writes still in flight for a workspace that is no longer open. They finish
     against their own store. */
  const detachedStates = useRef<NoteWriteState[]>([]);
  const pendingDeletions = useRef<Set<string>>(new Set());
  /* Drafts not yet written. They are on screen but not on disk, so a
     reconcile must not read their absence there as an outside delete. */
  const draftIds = useRef<Set<string>>(new Set());
  const storeRef = useRef(store);
  storeRef.current = store;
  const notesRef = useRef<Note[]>(notes);
  notesRef.current = notes;
  /* The last version each store confirmed, which is what a recovery draft is
     based on (Notes 02, D7). */
  const savedUpdatedAt = useRef<Map<string, string>>(new Map());
  const savedRevision = useRef<Map<string, string>>(new Map());
  const newDocsRef = useRef<Note[]>(newDocuments);
  newDocsRef.current = newDocuments;
  /* Per-note buffer revisions (D3): bumped on every edit, outside React
     state so typing re-renders nothing it did not before. */
  const bufferRevisions = useRef<Map<string, number>>(new Map());
  const generation = useRef(0);
  const composing = useRef<Set<string>>(new Set());
  const conflictRef = useRef<Set<string>>(new Set());
  conflictRef.current = conflicted as Set<string>;
  const revisionOf = (id: string): number =>
    bufferRevisions.current.get(id) ?? 0;
  const bumpRevision = (id: string): number => {
    const next = revisionOf(id) + 1;
    bufferRevisions.current.set(id, next);
    return next;
  };

  /* Reads through the ref rather than closing over the store, so the identity
     is stable for the whole session. An effect that fetches an image depends
     on this: a new function on every render would revoke and refetch the same
     picture on every keystroke in the note it sits in. */
  const readAsset = useCallback(
    (path: string): Promise<Blob | null> =>
      storeRef.current.readAsset?.(path) ?? Promise.resolve(null),
    [],
  );

  const isDirty = useCallback((id: string): boolean => {
    const state = writeStates.current.get(id);
    if (!state) return false;
    return (
      state.pending !== null ||
      state.running !== null ||
      state.timer !== null ||
      state.failed
    );
  }, []);

  const markSave = useCallback(
    (state: NoteWriteState, status: SaveStatus | null): void => {
      // Outcomes for another workspace's writes are not this screen's business.
      if (state.store !== storeRef.current) return;
      setSaveStatuses((prev) => {
        if (status === null) {
          if (!(state.id in prev)) return prev;
          const { [state.id]: _removed, ...rest } = prev;
          return rest;
        }
        return prev[state.id] === status
          ? prev
          : { ...prev, [state.id]: status };
      });
    },
    [],
  );

  const markMessage = useCallback(
    (state: NoteWriteState, message: string | null): void => {
      if (state.store !== storeRef.current) return;
      setSaveMessages((prev) => {
        if (message === null) {
          if (!(state.id in prev)) return prev;
          const { [state.id]: _removed, ...rest } = prev;
          return rest;
        }
        return prev[state.id] === message
          ? prev
          : { ...prev, [state.id]: message };
      });
    },
    [],
  );

  const setConflict = useCallback((id: string, on: boolean): void => {
    if (conflictRef.current.has(id) === on) return;
    const next = new Set(conflictRef.current);
    if (on) next.add(id);
    else next.delete(id);
    conflictRef.current = next;
    setConflicted(next);
  }, []);

  const flushState = useCallback(
    async (state: NoteWriteState): Promise<void> => {
      if (state.running) {
        await state.running;
      }
      while (state.pending) {
        const note = state.pending;
        const capture: SaveCapture = {
          workspaceGeneration: state.generation,
          noteId: note.id,
          path: note.source?.path ?? null,
          base: note.source?.revision ?? null,
          bufferRevision: state.pendingRevision,
          kind: "text",
        };
        state.pending = null;
        /* This write carries the edit the timer was waiting for. Left
           running, the timer would make a fully saved note read as unsaved. */
        if (state.timer !== null) {
          window.clearTimeout(state.timer);
          state.timer = null;
        }
        markSave(state, "saving");
        let failed = false;
        let failure: WriteFailure | null = null;
        let message: string | null = null;
        let revision: string | undefined;
        state.running = state.store.put(note).then(
          (result) => {
            revision = result?.revision;
          },
          (err: unknown) => {
            failed = true;
            failure = writeFailureOf(err);
            if (err instanceof DocumentChangedOnDisk) {
              message = CHANGED_ON_DISK_MESSAGE;
              if (state.store === storeRef.current) setConflict(note.id, true);
            }
            console.error("Failed to save note", err);
          },
        );
        await state.running;
        state.running = null;
        state.failed = failed;
        state.failure = failure;
        if (failure === "permission" && state.store === storeRef.current)
          onAccessLostRef.current?.();
        if (!failed && state.store === storeRef.current) {
          savedUpdatedAt.current.set(note.id, note.updatedAt);
          if (revision !== undefined)
            savedRevision.current.set(note.id, revision);
        }
        if (!failed && note.source?.newline === "mixed")
          message = NEWLINES_NORMALISED_MESSAGE;
        markMessage(state, message);
        // Saved only if nothing moved since the capture (D4.2).
        const current =
          state.store === storeRef.current &&
          isStillCurrent(capture, {
            workspaceGeneration: generation.current,
            bufferRevision: revisionOf(note.id),
          });
        if (failed) markSave(state, "failed");
        else if (state.pending === null && state.timer === null && current) {
          markSave(state, "saved");
          onCommittedRef.current?.(note.id);
        } else markSave(state, "unsaved");
      }
    },
    [markSave, markMessage, setConflict],
  );

  /* The autosave timer (D4.3). An input method still composing when it
     expires re-arms it instead of writing (D5.3); a document whose file
     changed on disk is never written by it (D12.3). */
  const armTimer = useCallback(
    (state: NoteWriteState): void => {
      const arm = (): void => {
        if (state.timer !== null) window.clearTimeout(state.timer);
        state.timer = window.setTimeout(() => {
          state.timer = null;
          if (state.store === storeRef.current) {
            if (composing.current.has(state.id)) {
              arm();
              return;
            }
            if (conflictRef.current.has(state.id)) return;
          }
          void flushState(state);
        }, AUTOSAVE_MS);
      };
      arm();
    },
    [flushState],
  );

  const scheduleWrite = useCallback(
    (note: Note): void => {
      let state = writeStates.current.get(note.id);
      if (!state) {
        state = {
          id: note.id,
          store: storeRef.current,
          timer: null,
          pending: null,
          running: null,
          failed: false,
          failure: null,
          pendingRevision: 0,
          generation: generation.current,
        };
        writeStates.current.set(note.id, state);
      }
      draftIds.current.delete(note.id);
      state.pending = note;
      state.pendingRevision = revisionOf(note.id);
      const inConflict = conflictRef.current.has(note.id);
      state.failed = inConflict;
      markSave(state, inConflict ? "failed" : "unsaved");
      if (state.timer !== null) {
        window.clearTimeout(state.timer);
        state.timer = null;
      }
      // Bound to the state, not looked up by id: the state may have been
      // detached by a workspace change, and must still reach its own store.
      if (!inConflict && !composing.current.has(note.id)) armTimer(state);
    },
    [armTimer, markSave],
  );

  const flushAllPending = useCallback(async (): Promise<FlushResult> => {
    const states = [...detachedStates.current, ...writeStates.current.values()];
    for (const state of states) {
      if (state.timer !== null) {
        window.clearTimeout(state.timer);
        state.timer = null;
      }
      await flushState(state);
    }
    return {
      failed: states
        .filter((state) => state.failed && state.store === storeRef.current)
        .map((state) => ({ id: state.id, reason: state.failure ?? "other" })),
    };
  }, [flushState]);

  const unsavedNotes = useCallback((): UnsavedNote[] => {
    const unsaved: UnsavedNote[] = [];
    for (const state of writeStates.current.values()) {
      if (state.store !== storeRef.current || !isDirty(state.id)) continue;
      const note =
        notesRef.current.find((n) => n.id === state.id) ?? state.pending;
      if (note === null) continue;
      unsaved.push({
        id: state.id,
        title: note.title,
        note,
        failed: state.failed,
        savedUpdatedAt: savedUpdatedAt.current.get(state.id) ?? null,
        savedRevision:
          savedRevision.current.get(state.id) ?? note.source?.revision ?? null,
      });
    }
    // A new document with anything in it is unsaved too (D14.1).
    for (const note of newDocsRef.current) {
      if (note.title.trim() === "" && note.body.trim() === "") continue;
      unsaved.push({
        id: note.id,
        title: note.title,
        note,
        failed: false,
        savedUpdatedAt: null,
        savedRevision: null,
      });
    }
    return unsaved;
  }, [isDirty]);

  const holdPending = useCallback(
    (ids: readonly string[]): ((discard: boolean) => void) => {
      const held: NoteWriteState[] = [];
      for (const id of ids) {
        const state = writeStates.current.get(id);
        if (!state || state.store !== storeRef.current) continue;
        if (state.timer !== null) {
          window.clearTimeout(state.timer);
          state.timer = null;
        }
        held.push(state);
      }
      // Bound to the states, which may since have been detached by a switch.
      // A detached one is dropped either way: its workspace is no longer open.
      return (discard) => {
        for (const state of held) {
          if (state.timer !== null) continue;
          if (discard || state.store !== storeRef.current) state.pending = null;
          else if (state.pending !== null) armTimer(state);
        }
      };
    },
    [armTimer],
  );

  useEffect(() => {
    let cancelled = false;
    generation.current += 1;
    for (const state of writeStates.current.values())
      if (state.store === store) state.generation = generation.current;
    setStatus("loading");
    setLoaded(false);
    setError(null);
    detachedStates.current = detachedStates.current.filter(
      (state) =>
        state.pending !== null || state.running !== null || state.failed,
    );
    for (const state of writeStates.current.values()) {
      if (state.store !== store) detachedStates.current.push(state);
    }
    writeStates.current = new Map(
      [...writeStates.current].filter(([, state]) => state.store === store),
    );
    if (detachedStates.current.length > 0) {
      draftIds.current.clear();
      pendingDeletions.current.clear();
    }
    setLoadReport(null);
    (async () => {
      try {
        let shown = 0;

        const existing = await store.list((batch) => {
          if (cancelled) return;
          // Paint the first batch immediately, then at most every 50ms.
          // The read is paced by file count, so a large library would
          // otherwise re-sort and re-render the whole list a few hundred
          // times on the way up, spending more on showing progress than
          // on the work it is reporting.
          const now = performance.now();
          if (shown !== 0 && now - shown < 50) return;
          shown = now;
          setNotes((prev) => mergeBatch(prev, batch));
          setStatus("ready");
        });
        if (cancelled) return;
        savedUpdatedAt.current = new Map(
          existing.map((n) => [n.id, n.updatedAt]),
        );
        savedRevision.current = new Map(
          existing.flatMap((n) =>
            n.source?.revision ? [[n.id, n.source.revision] as const] : [],
          ),
        );
        setNotes(sortByCreated(existing));
        setLoadReport(store.lastLoadReport?.() ?? null);
        setStatus("ready");
        setLoaded(true);
      } catch (e) {
        if (cancelled || e instanceof StaleWorkspaceError) return;
        setStatus("error");
        setError(e instanceof Error ? e.message : "Failed to load notes");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [store]);

  /**
   * Focus reconciliation. Drive syncs files behind the app's back, and users
   * edit them in Obsidian or a text editor. On every window focus we re-read
   * the store and reconcile:
   *
   *  - a note that is dirty locally (pending or in-flight write) always wins;
   *    if the disk copy is newer, we warn the user so silent data loss cannot
   *    happen.
   *  - otherwise, higher updatedAt wins.
   *  - a note gone from disk while dirty locally stays; a note gone from disk
   *    and clean locally is treated as an external delete and removed.
   *
   * This runs for every backend, not just the folder store. It is a no-op for
   * localStorage because nothing else writes to it, but keeping one code path
   * is safer than diverging on backend type.
   */
  const reconcile = useCallback(async (): Promise<void> => {
    if (storeRef.current !== store) return;
    let fresh: Note[];
    try {
      fresh = await store.list();
    } catch {
      return;
    }
    if (storeRef.current !== store) return;
    setLoadReport(store.lastLoadReport?.() ?? null);

    const conflicts: ExternalConflict[] = [];
    const freshById = new Map(fresh.map((n) => [n.id, n]));
    const prev = notesRef.current;
    const nextById = new Map<string, Note>();
    const remounted: string[] = [];

    for (const local of prev) {
      if (draftIds.current.has(local.id)) {
        nextById.set(local.id, local);
        continue;
      }
      const remote = freshById.get(local.id);
      if (isDirty(local.id)) {
        if (remote && remote.updatedAt > local.updatedAt) {
          conflicts.push({ id: local.id, title: local.title || "Untitled" });
        }
        nextById.set(local.id, local);
        continue;
      }
      if (!remote) continue;
      const replaced = remote.updatedAt > local.updatedAt;
      nextById.set(local.id, replaced ? remote : local);
      // A clean document whose file changed starts a fresh undo history (D3.4).
      if (replaced && remote.body !== local.body) remounted.push(local.id);
    }

    for (const [id, remote] of freshById) {
      if (nextById.has(id)) continue;
      // A note the user just deleted may still be on disk for the brief
      // window between the optimistic UI removal and the store.remove()
      // completing. Do not resurrect it: pendingDeletions is the record
      // of that window.
      if (pendingDeletions.current.has(id)) continue;
      nextById.set(id, remote);
    }

    setNotes(sortByCreated([...nextById.values()]));
    if (remounted.length > 0)
      setRemountKeys((keys) => {
        const next = { ...keys };
        for (const id of remounted) next[id] = (next[id] ?? 0) + 1;
        return next;
      });
    if (conflicts.length > 0) {
      setExternalConflicts((prevConflicts) => {
        const seen = new Set(prevConflicts.map((c) => c.id));
        const merged = [...prevConflicts];
        for (const c of conflicts) {
          if (!seen.has(c.id)) merged.push(c);
        }
        return merged;
      });
    }
  }, [isDirty, store]);

  useEffect(() => {
    if (status !== "ready") return;
    const onFocus = () => {
      void reconcile();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reconcile, status]);

  const dismissConflict = useCallback((id: string) => {
    setExternalConflicts((prev) => prev.filter((c) => c.id !== id));
  }, []);

  useEffect(() => {
    const onUnload = () => {
      void flushAllPending();
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [flushAllPending]);

  useEffect(
    () => () => {
      void flushAllPending();
    },
    [flushAllPending],
  );

  const createNote = useCallback(
    (init: NoteFormat | NewNoteContent = {}): Note => {
      const {
        title,
        body,
        format = "prose",
      } = typeof init === "string" ? { format: init } : init;
      const note = newNote({
        title,
        body,
        tags: body ? extractTagsFromBody(body) : [],
        ...(format === "prose" ? {} : { format }),
      });
      setNotes((prev) => sortByCreated([note, ...prev]));
      scheduleWrite(note);
      return note;
    },
    [scheduleWrite],
  );

  /* A new document (Notes 05 D7) lives only here until its first save: not
     in `notes`, the rail, the feed, the index or Ask, and never autosaved. */
  const createDraft = useCallback((format: NoteFormat = "prose"): Note => {
    const note = newNote(format === "prose" ? {} : { format });
    const next = [note, ...newDocsRef.current];
    newDocsRef.current = next;
    setNewDocuments(next);
    return note;
  }, []);

  const replaceNewDoc = (id: string, note: Note | null): void => {
    const next = newDocsRef.current.flatMap((n) =>
      n.id !== id ? [n] : note ? [note] : [],
    );
    newDocsRef.current = next;
    setNewDocuments(next);
  };

  /**
   * Format is its own kind of change, so it gets its own function rather than
   * joining updateNote's patch. updateNote takes a partial and reads "absent"
   * as "unchanged", which works for title and body but cannot express this
   * one: prose is stored as the *absence* of the format key, so a patch of
   * `{ format: undefined }` is indistinguishable from not asking to change it.
   *
   * Carrying prose as an absent key rather than `format: "prose"` is
   * deliberate and worth keeping. Most of the library is prose, and writing
   * the key would rewrite hundreds of files on disk to say what the default
   * already says.
   *
   * Nothing here touches the body. The same characters are laid out
   * differently, so switching back and forth has to return the note the writer
   * typed, byte for byte.
   */
  const setNoteFormat = useCallback(
    (id: string, format: NoteFormat) => {
      const current = notesRef.current.find((n) => n.id === id);
      if (!current) return;
      // A Markdown document's metadata is never written (notes-04 D7).
      if (current.source?.metadataLocked) return;
      // Already in that shape. Same reasoning as updateNote's no-op guard:
      // restamping updatedAt here would mark an untouched note as edited and
      // rewrite its file for nothing.
      if ((current.format ?? "prose") === format) return;

      bumpRevision(id);
      const { format: _dropped, ...withoutFormat } = current;
      const nextNote: Note = {
        ...withoutFormat,
        ...(format === "prose" ? {} : { format }),
        updatedAt: new Date().toISOString(),
      };
      setNotes((prev) =>
        sortByCreated(prev.map((n) => (n.id === id ? nextNote : n))),
      );
      scheduleWrite(nextNote);
    },
    [scheduleWrite],
  );

  const updateNote = useCallback(
    (id: string, patch: { title?: string; body?: string }) => {
      const fresh = newDocsRef.current.find((n) => n.id === id);
      const current = fresh ?? notesRef.current.find((n) => n.id === id);
      if (!current) return;
      /* A Markdown document's title is its front matter's and changes only
         as a metadata transaction (Notes 05 D9), never with the body. */
      const title = current.source?.metadataLocked
        ? current.title
        : (patch.title ?? current.title);
      const body = patch.body ?? current.body;
      // A patch that changes nothing is not an edit. Without this guard any
      // caller that hands back the current value still restamps updatedAt and
      // schedules a disk write, which reorders the rail, marks an untouched
      // note "Edited just now", and quietly rewrites the file on open.
      if (title === current.title && body === current.body) return;
      bumpRevision(id);
      const tags =
        body === current.body
          ? current.tags
          : tagsFor(storedTagsOf(current), body);
      const nextNote: Note = {
        ...current,
        title,
        body,
        tags,
        updatedAt: new Date().toISOString(),
      };
      if (fresh) {
        replaceNewDoc(id, nextNote);
        setSaveStatuses((prev) =>
          prev[id] === "unsaved" ? prev : { ...prev, [id]: "unsaved" },
        );
        return;
      }
      notesRef.current = notesRef.current.map((n) =>
        n.id === id ? nextNote : n,
      );
      setNotes((prev) =>
        sortByCreated(prev.map((n) => (n.id === id ? nextNote : n))),
      );
      scheduleWrite(nextNote);
    },
    [scheduleWrite],
  );

  /**
   * Retire a note's write pipeline before the store-level remove runs.
   * Steps, in order:
   *
   *   1. Cancel the pending debounce timer so no NEW write starts.
   *   2. Null out `pending` so if a write IS in flight, it will not chain a
   *      follow-up put when the current one resolves (see flushState's
   *      while-loop).
   *   3. Await `running` if there is one. That guarantees the on-disk state
   *      has stabilised BEFORE we call store.remove, which matters for the
   *      folder store: a put in flight will publish the file at close(),
   *      and only after that does its rename cache update. If we called
   *      remove without awaiting, remove could scan for a filename that
   *      does not exist yet, no-op, and then the put would commit the file
   *      with nothing to delete it.
   *   4. Drop the write-state entry.
   *
   * Any focus-driven reconcile that lands during step 3 must not resurrect
   * the note from disk, hence pendingDeletions in reconcile.
   */
  const retireWriteState = useCallback(
    async (id: string): Promise<void> => {
      const state = writeStates.current.get(id);
      if (!state) return;
      if (state.timer !== null) {
        window.clearTimeout(state.timer);
        state.timer = null;
      }
      state.pending = null;
      state.failed = false;
      markSave(state, null);
      if (state.running) {
        try {
          await state.running;
        } catch {
          // The put may fail; that is fine for deletion. Errors were already
          // logged by flushState's catch.
        }
      }
      writeStates.current.delete(id);
    },
    [markSave],
  );

  const deleteNote = useCallback(
    (id: string, options?: DeleteOptions) => {
      draftIds.current.delete(id);
      setNotes((prev) => prev.filter((n) => n.id !== id));
      pendingDeletions.current.add(id);
      // The deletion belongs to the workspace the writer deleted it in.
      const bound = storeRef.current;
      void (async () => {
        try {
          await retireWriteState(id);
          if (options?.beforeRemove) {
            try {
              await options.beforeRemove();
            } catch (err) {
              console.error("Failed to record the deletion", err);
            }
          }
          await bound.remove(id);
        } catch (err) {
          console.error("Failed to delete note", err);
        } finally {
          pendingDeletions.current.delete(id);
        }
      })();
    },
    [retireWriteState],
  );

  const discardNote = useCallback(
    (id: string) => {
      if (newDocsRef.current.some((n) => n.id === id)) {
        replaceNewDoc(id, null);
        setSaveStatuses((prev) => {
          if (!(id in prev)) return prev;
          const { [id]: _removed, ...rest } = prev;
          return rest;
        });
        return;
      }
      if (!draftIds.current.has(id)) {
        deleteNote(id);
        return;
      }
      draftIds.current.delete(id);
      setNotes((prev) => prev.filter((n) => n.id !== id));
    },
    [deleteNote],
  );

  const importNotes = useCallback(
    async (
      incoming: readonly Note[],
      onResult: (id: string, result: ImportWriteResult) => void,
    ): Promise<void> => {
      // The whole run belongs to the workspace it started in.
      const bound = storeRef.current;
      for (const note of incoming) {
        let state = writeStates.current.get(note.id);
        if (state && state.store === bound) {
          if (state.timer !== null) {
            window.clearTimeout(state.timer);
            state.timer = null;
          }
          await flushState(state);
        } else {
          state = {
            id: note.id,
            store: bound,
            timer: null,
            pending: null,
            running: null,
            failed: false,
            failure: null,
            pendingRevision: 0,
            generation: generation.current,
          };
          writeStates.current.set(note.id, state);
        }
        let failure: unknown = null;
        state.running = bound.put(note).then(
          () => undefined,
          (err: unknown) => {
            failure = err ?? new Error("Write failed");
          },
        );
        await state.running;
        state.running = null;
        if (failure !== null) {
          const kind = classifyFsError(failure);
          onResult(note.id, {
            ok: false,
            failure:
              kind === "denied"
                ? "permission"
                : kind === "quota"
                  ? "quota"
                  : "other",
            message: errorMessage(failure),
          });
          continue;
        }
        state.failed = false;
        if (storeRef.current === bound) {
          draftIds.current.delete(note.id);
          setNotes((prev) =>
            sortByCreated([...prev.filter((n) => n.id !== note.id), note]),
          );
        }
        onResult(note.id, { ok: true });
      }
    },
    [flushState],
  );

  const saveStatusFor = useCallback(
    (id: string): SaveStatus | null => saveStatuses[id] ?? null,
    [saveStatuses],
  );

  const retrySave = useCallback(
    (id: string): void => {
      const note = notesRef.current.find((n) => n.id === id);
      if (!note) return;
      scheduleWrite(note);
      // A retry is the writer asking for the write now, not after a pause.
      const state = writeStates.current.get(id);
      if (!state) return;
      if (state.timer !== null) {
        window.clearTimeout(state.timer);
        state.timer = null;
      }
      void flushState(state);
    },
    [scheduleWrite, flushState],
  );

  const saveMessageFor = useCallback(
    (id: string): string | null => saveMessages[id] ?? null,
    [saveMessages],
  );

  const setStatus_ = (id: string, status: SaveStatus | null): void =>
    setSaveStatuses((prev) => {
      if (status === null) {
        if (!(id in prev)) return prev;
        const { [id]: _removed, ...rest } = prev;
        return rest;
      }
      return prev[id] === status ? prev : { ...prev, [id]: status };
    });

  const setMessage_ = (id: string, message: string | null): void =>
    setSaveMessages((prev) => {
      if (message === null) {
        if (!(id in prev)) return prev;
        const { [id]: _removed, ...rest } = prev;
        return rest;
      }
      return { ...prev, [id]: message };
    });

  const needsSaving = useCallback(
    (id: string): boolean => {
      const fresh = newDocsRef.current.find((n) => n.id === id);
      if (fresh) return fresh.title.trim() !== "" || fresh.body.trim() !== "";
      return isDirty(id) || conflictRef.current.has(id);
    },
    [isDirty],
  );

  const flushNote = useCallback(
    async (id: string): Promise<boolean> => {
      if (newDocsRef.current.some((n) => n.id === id)) return !needsSaving(id);
      const state = writeStates.current.get(id);
      if (!state) return !conflictRef.current.has(id);
      if (conflictRef.current.has(id)) return false;
      if (state.timer !== null) {
        window.clearTimeout(state.timer);
        state.timer = null;
      }
      await flushState(state);
      return !isDirty(id);
    },
    [flushState, isDirty, needsSaving],
  );

  const saveNow = useCallback(
    async (id: string): Promise<SaveNowResult> => {
      if (conflictRef.current.has(id)) return "conflict";
      const state = writeStates.current.get(id);
      if (!state || state.store !== storeRef.current || !isDirty(id)) {
        // Nothing to write: the no-op save (D4.5).
        if (state && saveStatuses[id] !== "draft") markSave(state, "saved");
        return "noop";
      }
      if (state.failed && state.pending === null) {
        const note = notesRef.current.find((n) => n.id === id);
        if (note) {
          state.pending = note;
          state.pendingRevision = revisionOf(id);
        }
      }
      if (state.timer !== null) {
        window.clearTimeout(state.timer);
        state.timer = null;
      }
      await flushState(state);
      if (conflictRef.current.has(id)) return "conflict";
      return state.failed ? "failed" : "saved";
    },
    [flushState, isDirty, markSave, saveStatuses],
  );

  const remountNote = useCallback((id: string): void => {
    setRemountKeys((keys) => ({ ...keys, [id]: (keys[id] ?? 0) + 1 }));
  }, []);

  const remountKeyFor = useCallback(
    (id: string): number => remountKeys[id] ?? 0,
    [remountKeys],
  );

  /* The rest of the document operations load when first chosen. */
  const opsContext = (): NotesOpsContext => ({
    store: () => storeRef.current,
    notes: notesRef,
    newDocs: newDocsRef,
    setNotes,
    replaceNewDoc,
    setStatus: setStatus_,
    setMessage: setMessage_,
    saveMessage: (id) => saveMessagesRef.current[id] ?? null,
    revisionOf,
    bumpRevision,
    bufferRevisions: bufferRevisions.current,
    savedUpdatedAt: savedUpdatedAt.current,
    savedRevision: savedRevision.current,
    scheduleWrite,
    writeStates: writeStates.current,
    newState: (id) => ({
      id,
      store: storeRef.current,
      timer: null,
      pending: null,
      running: null,
      failed: false,
      failure: null,
      pendingRevision: 0,
      generation: generation.current,
    }),
    flushState,
    conflicts: conflictRef.current,
    setConflict,
    isDirty,
    updateNote,
    dismissConflict,
    remountNote,
    accessLost: () => onAccessLostRef.current?.(),
  });
  const contextRef = useRef(opsContext);
  useLayoutEffect(() => {
    contextRef.current = opsContext;
  });
  const saveNew = useCallback(
    async (id: string, fileName: string | null) =>
      (await loadOps()).saveNew(contextRef.current(), id, fileName),
    [],
  );
  const patchMeta = useCallback(
    async (id: string, change: MetaChange) =>
      (await loadOps()).patchMeta(contextRef.current(), id, change),
    [],
  );
  const renameNote = useCallback(
    async (id: string, fileName: string) =>
      (await loadOps()).renameNote(contextRef.current(), id, fileName),
    [],
  );
  const reloadFromDisk = useCallback(
    async (id: string) =>
      (await loadOps()).reloadFromDisk(contextRef.current(), id),
    [],
  );

  const changedOnDisk = useCallback(
    (id: string): boolean => conflicted.has(id),
    [conflicted],
  );

  const markDraftKept = useCallback((id: string): void => {
    setStatus_(id, "draft");
  }, []);

  const setComposing = useCallback(
    (id: string, on: boolean): void => {
      if (on) {
        composing.current.add(id);
        return;
      }
      if (!composing.current.delete(id)) return;
      // The committed text autosaves after the usual quiet (D5.3).
      const state = writeStates.current.get(id);
      if (
        state &&
        state.pending !== null &&
        state.timer === null &&
        !conflictRef.current.has(id)
      )
        armTimer(state);
    },
    [armTimer],
  );

  return {
    notes,
    status,
    loaded,
    error,
    readAsset,
    storeLabel: store.label,
    storeKind: store.kind,
    createNote,
    createDraft,
    discardNote,
    updateNote,
    setNoteFormat,
    deleteNote,
    importNotes,
    externalConflicts,
    dismissConflict,
    flushPending: flushAllPending,
    unsavedNotes,
    holdPending,
    saveStatusFor,
    retrySave,
    saveMessageFor,
    loadReport,
    newDocuments,
    saveNow,
    saveNew,
    patchMeta,
    renameNote,
    reloadFromDisk,
    remountKeyFor,
    remountNote,
    changedOnDisk,
    markDraftKept,
    setComposing,
    needsSaving,
    flushNote,
  };
};
