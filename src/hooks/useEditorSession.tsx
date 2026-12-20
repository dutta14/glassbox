// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D4, D7, D8, D12, D13, D14, D15)
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  EditorDialogState,
  NameSubmitResult,
} from "../components/editor/EditorDialogs";
import { LazyEditorDialogs } from "../components/editor/LazyEditorDialogs";
import type { EditorSession } from "../components/editor/session";
import { COPY } from "../engine/copy";
import type { Note } from "../types";
import type { NotesStore } from "../storage/types";
import type { WorkspaceDb } from "../storage/workspaceDb";
import type { UseNotesResult } from "./useNotes";

/* Copy, Download, drafts and file-name suggestions run only when chosen. */
const loadActions = () => import("./editorActions");

/** How long leaving waits for a queued autosave before it asks (D15.2). */
const LEAVE_FLUSH_MS = 1000;

type NotesApi = Pick<
  UseNotesResult,
  | "saveNow"
  | "saveNew"
  | "patchMeta"
  | "renameNote"
  | "reloadFromDisk"
  | "remountKeyFor"
  | "changedOnDisk"
  | "markDraftKept"
  | "setComposing"
  | "needsSaving"
  | "flushNote"
  | "discardNote"
  | "saveStatusFor"
  | "unsavedNotes"
>;

export interface UseEditorSessionOptions {
  api: NotesApi;
  /** The note open for writing, or null when the editor is closed. */
  note: Note | null;
  isNew: boolean;
  /** Saved documents, for the names a new file cannot take. */
  notes: readonly Note[];
  storeKind: NotesStore["kind"];
  readOnly: boolean;
  /** Reads the file as it is on disk now, for Review versions. */
  readDisk: (note: Note) => Promise<string | null>;
  workspaceDb?: () => Promise<WorkspaceDb | null>;
  workspaceId: string;
  workspaceName: string;
  /** A first save gave the document its file and, maybe, a new id. */
  onSavedNew: (fromId: string, toId: string) => void;
}

export interface EditorSessionHandle {
  session: EditorSession | undefined;
  /** Runs `proceed` once the open note's text is safe, asking when it is not. */
  guardLeave: (proceed: () => void) => void;
  /** The open note's text is not yet in its file, nor kept as a draft. */
  unsafeToLeave: () => boolean;
  dialogs: ReactNode;
}

const baseName = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1);

export const fileNameOf = (note: Note): string | null =>
  note.source ? baseName(note.source.path) : null;

export const useEditorSession = ({
  api,
  note,
  isNew,
  notes,
  storeKind,
  readOnly,
  readDisk,
  workspaceDb,
  workspaceId,
  workspaceName,
  onSavedNew,
}: UseEditorSessionOptions): EditorSessionHandle => {
  const [dialog, setDialog] = useState<EditorDialogState | null>(null);
  const afterRef = useRef<(() => void) | null>(null);
  const noteRef = useRef(note);
  const isNewRef = useRef(isNew);
  useLayoutEffect(() => {
    noteRef.current = note;
    isNewRef.current = isNew;
  });
  const id = note?.id ?? null;
  const folder = storeKind === "folder";
  /* A notice belongs to the document it was raised on, so opening another
     one clears it without an effect. */
  const [raised, setRaised] = useState<{
    id: string | null;
    text: string;
  } | null>(null);
  const notice = raised !== null && raised.id === id ? raised.text : null;
  const setNotice = useCallback((text: string | null) => {
    setRaised(text === null ? null : { id: noteRef.current?.id ?? null, text });
  }, []);

  const takenNames = useCallback(
    () => notes.flatMap((n) => (n.source ? [baseName(n.source.path)] : [])),
    [notes],
  );

  const focusBody = () =>
    window.setTimeout(() => {
      document
        .querySelector<HTMLTextAreaElement>("textarea.editor__body")
        ?.focus();
    }, 0);

  const closeDialog = useCallback(() => {
    setDialog(null);
    afterRef.current = null;
    focusBody();
  }, []);

  const requestSave = useCallback(
    (then?: () => void) => {
      const current = noteRef.current;
      if (!current) return;
      if (isNewRef.current) {
        if (folder) {
          afterRef.current = then ?? null;
          void loadActions().then((m) =>
            setDialog({
              kind: "save",
              id: current.id,
              suggested: m.suggestedFileName(current),
              taken: takenNames(),
            }),
          );
          return;
        }
        // The browser has no file names to choose (owner decision 7).
        void api.saveNew(current.id, null).then((result) => {
          if (!result.ok) {
            if ("message" in result) setNotice(result.message);
            return;
          }
          onSavedNew(current.id, result.id);
          then?.();
        });
        return;
      }
      void api.saveNow(current.id).then((result) => {
        if (result === "saved" || result === "noop") then?.();
      });
    },
    [api, folder, onSavedNew, setNotice, takenNames],
  );

  const keepDraft = useCallback(
    async (target: Note, fresh: boolean): Promise<boolean> => {
      const kept = await (
        await loadActions()
      ).keepDraft({
        note: target,
        fresh,
        unsaved: api.unsavedNotes().find((n) => n.id === target.id),
        workspaceDb,
        workspaceId,
        workspaceName,
      });
      if (kept) api.markDraftKept(target.id);
      else setNotice(COPY.editor.draftQuota);
      return kept;
    },
    [api, setNotice, workspaceDb, workspaceId, workspaceName],
  );

  const unsafeToLeave = useCallback((): boolean => {
    const current = noteRef.current;
    if (!current || !api.needsSaving(current.id)) return false;
    return api.saveStatusFor(current.id) !== "draft";
  }, [api]);

  const guardLeave = useCallback(
    (proceed: () => void) => {
      const current = noteRef.current;
      if (!current || !unsafeToLeave()) {
        proceed();
        return;
      }
      const fresh = isNewRef.current;
      void (async () => {
        if (!fresh) {
          const settled = await Promise.race([
            api.flushNote(current.id),
            new Promise<false>((resolve) =>
              window.setTimeout(() => resolve(false), LEAVE_FLUSH_MS),
            ),
          ]);
          if (settled && !api.needsSaving(current.id)) {
            proceed();
            return;
          }
        }
        afterRef.current = proceed;
        setDialog({
          kind: "leave",
          id: current.id,
          /* A browser-only note has no file, so it is named by its title. */
          name: fresh
            ? null
            : (fileNameOf(current) ??
              (current.title.trim() || COPY.editor.newTitlePlaceholder)),
        });
      })();
    },
    [api, unsafeToLeave],
  );

  /* Leaving the page with text nowhere but on screen asks the browser to ask. */
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => {
      /* A queued autosave is flushed by useNotes on the way out; only text
         with nowhere else to go holds the page (a new document, a failed or
         refused write). */
      const current = noteRef.current;
      const stranded =
        (current !== null &&
          (isNewRef.current || api.changedOnDisk(current.id)) &&
          unsafeToLeave()) ||
        api.unsavedNotes().some((n) => n.failed);
      if (!stranded) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [api, unsafeToLeave]);

  const copy = useCallback(() => {
    const current = noteRef.current;
    if (!current) return;
    void loadActions()
      .then((m) => m.copyMarkdown(current))
      .then((ok) => {
        setNotice(ok ? COPY.editor.copied : COPY.editor.copyFailed);
        if (!ok)
          document
            .querySelector<HTMLTextAreaElement>("textarea.editor__body")
            ?.select();
      });
  }, [setNotice]);

  const download = useCallback(() => {
    const current = noteRef.current;
    if (current) void loadActions().then((m) => m.downloadMarkdown(current));
  }, []);

  const submitName = useCallback(
    async (name: string): Promise<NameSubmitResult> => {
      if (!dialog) return null;
      if (dialog.kind === "save") {
        const result = await api.saveNew(dialog.id, name);
        if (result.ok) {
          const then = afterRef.current;
          afterRef.current = null;
          setDialog(null);
          onSavedNew(dialog.id, result.id);
          if (then) then();
          else focusBody();
          return null;
        }
        return "exists" in result
          ? { exists: result.exists }
          : { error: result.message };
      }
      if (dialog.kind === "rename") {
        const result = await api.renameNote(dialog.id, name);
        if (result.ok) {
          setDialog(null);
          if (!result.oldRemoved) setNotice(COPY.editor.renamePartial);
          focusBody();
          return null;
        }
        return "exists" in result
          ? { exists: result.exists }
          : { error: result.message };
      }
      return null;
    },
    [api, dialog, onSavedNew, setNotice],
  );

  const leaveSave = useCallback(() => {
    const then = afterRef.current;
    setDialog(null);
    afterRef.current = null;
    requestSave(then ?? undefined);
  }, [requestSave]);

  const leaveKeepDraft = useCallback(() => {
    const current = noteRef.current;
    const then = afterRef.current;
    const fresh = isNewRef.current;
    setDialog(null);
    afterRef.current = null;
    if (!current) return;
    void keepDraft(current, fresh).then((kept) => {
      if (!kept) {
        focusBody();
        return;
      }
      then?.();
      // Kept in the browser, the unsaved document leaves memory (D14.4).
      if (fresh) api.discardNote(current.id);
    });
  }, [api, keepDraft]);

  const reload = useCallback(
    (withDraft: boolean) => {
      const current = noteRef.current;
      setDialog(null);
      if (!current) return;
      void (async () => {
        if (withDraft && !(await keepDraft(current, false))) return;
        await api.reloadFromDisk(current.id);
        focusBody();
      })();
    },
    [api, keepDraft],
  );

  const session = useMemo((): EditorSession | undefined => {
    if (!note) return undefined;
    const conflict = api.changedOnDisk(note.id);
    const markdownFile = folder && note.source?.kind === "markdown";
    return {
      isNew,
      dirty: api.needsSaving(note.id),
      conflict,
      remountKey: api.remountKeyFor(note.id),
      notice,
      onSave: () => {
        if (api.changedOnDisk(note.id)) return;
        requestSave();
      },
      onComposing: (on) => api.setComposing(note.id, on),
      onCopy: copy,
      onDownload: download,
      onKeepDraft: () => {
        void keepDraft(note, isNew);
      },
      onShortcuts: () => setDialog({ kind: "shortcuts" }),
      onReview: () => {
        void readDisk(note).then((disk) =>
          setDialog({ kind: "review", id: note.id, disk, yours: note.body }),
        );
      },
      onReload: () => {
        if (api.needsSaving(note.id))
          setDialog({ kind: "reload", id: note.id });
        else reload(false);
      },
      ...(markdownFile && !readOnly && !isNew && !conflict
        ? {
            onRename: () =>
              setDialog({
                kind: "rename",
                id: note.id,
                current: fileNameOf(note) ?? "",
                taken: takenNames().filter((n) => n !== fileNameOf(note)),
              }),
          }
        : {}),
      ...(!readOnly && !isNew
        ? { onPatchMeta: (change) => api.patchMeta(note.id, change) }
        : {}),
    };
  }, [
    api,
    note,
    isNew,
    folder,
    readOnly,
    notice,
    requestSave,
    copy,
    download,
    keepDraft,
    readDisk,
    reload,
    takenNames,
  ]);

  const dialogs = dialog ? (
    <Suspense fallback={null}>
      <LazyEditorDialogs
        dialog={dialog}
        onClose={closeDialog}
        onSubmitName={submitName}
        onLeaveSave={leaveSave}
        onLeaveKeepDraft={leaveKeepDraft}
        onReloadKeepDraft={() => reload(true)}
        onReloadWithoutDraft={() => reload(false)}
      />
    </Suspense>
  ) : null;

  return { session, guardLeave, unsafeToLeave, dialogs };
};
