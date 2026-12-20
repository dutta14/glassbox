// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D7, Restore draft)
import { useCallback, useEffect, useState } from "react";
import type { Note } from "../types";
import type { NewNoteContent, SaveStatus } from "../hooks/useNotes";
import type { RecoveryDraft, WorkspaceDb } from "../storage/workspaceDb";
import { ConfirmDialog } from "./ConfirmDialog";
import { COPY } from "../engine/copy";
import "../styles/WorkspacesPanel.css";

export interface RecoveryDraftsProps {
  workspaceId: string;
  /** The open workspace's display name now, which a rename may have changed since the draft. */
  workspaceName?: string;
  db: WorkspaceDb;
  notes: Note[];
  /** Set when the workspace is read-only: the id of the notice saying why. */
  readOnlyReasonId: string | null;
  updateNote: (id: string, patch: { title?: string; body?: string }) => void;
  /** Creates a note holding this content, written through autosave. */
  createNote: (content: NewNoteContent) => Note;
  saveStatusFor: (id: string) => SaveStatus | null;
  /** Called once no draft is left, so the notice can go. */
  onEmpty: () => void;
}

const formatWhen = (value: string | number): string => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? String(value)
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date);
};

/* A draft may replace a note's text only when the note is still the version
   it was based on. Anything else restores beside it, never over it. */
const matchesBase = (draft: RecoveryDraft, note: Note | undefined): boolean => {
  if (!note) return false;
  if (draft.baseRevision !== null)
    return note.source?.revision === draft.baseRevision;
  return Date.parse(note.updatedAt) === draft.baseUpdatedAt;
};

export const RecoveryDrafts = ({
  workspaceId,
  db,
  notes,
  readOnlyReasonId,
  updateNote,
  createNote,
  saveStatusFor,
  onEmpty,
  workspaceName,
}: RecoveryDraftsProps) => {
  const [drafts, setDrafts] = useState<RecoveryDraft[] | null>(null);
  // Draft note id -> the note whose save must land before the draft goes.
  const [restoring, setRestoring] = useState<Record<string, string>>({});
  const [discarding, setDiscarding] = useState<RecoveryDraft | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    db.listDrafts(workspaceId).then(
      (list) => {
        if (!cancelled) setDrafts(list);
      },
      () => {
        if (!cancelled) setDrafts([]);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [db, workspaceId]);

  const remove = useCallback(
    async (draft: RecoveryDraft) => {
      try {
        await db.removeDraft(draft.workspaceId, draft.noteId);
      } catch {
        setError("This browser could not remove the recovery draft.");
        return;
      }
      setDrafts(
        (prev) => prev?.filter((d) => d.noteId !== draft.noteId) ?? prev,
      );
    },
    [db],
  );

  // The draft stays until the store confirms the restored text.
  useEffect(() => {
    for (const [draftId, noteId] of Object.entries(restoring)) {
      if (saveStatusFor(noteId) !== "saved") continue;
      const draft = drafts?.find((d) => d.noteId === draftId);
      setRestoring(({ [draftId]: _done, ...rest }) => rest);
      if (draft) void remove(draft);
    }
  }, [restoring, saveStatusFor, drafts, remove]);

  useEffect(() => {
    if (drafts !== null && drafts.length === 0) onEmpty();
  }, [drafts, onEmpty]);

  if (!drafts || drafts.length === 0) return null;

  return (
    <section
      className="stage__banner stage__banner--warn recovery-drafts"
      aria-label="Recovery drafts"
    >
      {drafts.map((draft) => {
        const note = notes.find((n) => n.id === draft.noteId);
        const same = matchesBase(draft, note);
        const title = draft.title.trim() || COPY.untitled;
        const pending = draft.noteId in restoring;
        return (
          <div key={draft.noteId} className="recovery-drafts__item">
            <p>
              Recovery draft: <strong>{title}</strong>, kept{" "}
              {formatWhen(draft.savedAt)} from{" "}
              <bdi>{workspaceName ?? draft.workspaceName}</bdi>. Based on the
              version saved {formatWhen(draft.baseUpdatedAt)}
              {draft.baseRevision
                ? ` (revision ${draft.baseRevision.slice(0, 7)})`
                : ""}
              .
            </p>
            <div className="workspaces__row-actions">
              <button
                type="button"
                className="workspaces__button workspaces__button--primary"
                disabled={readOnlyReasonId !== null || pending}
                aria-describedby={readOnlyReasonId ?? undefined}
                onClick={() => {
                  // A note that moved on keeps its text; the draft becomes its own note.
                  let target = draft.noteId;
                  if (same)
                    updateNote(target, {
                      title: draft.title,
                      body: draft.body,
                    });
                  else
                    target = createNote({
                      title: `${draft.title.trim() || COPY.untitled} (recovered)`,
                      body: draft.body,
                      format: draft.format,
                    }).id;
                  setRestoring((prev) => ({ ...prev, [draft.noteId]: target }));
                }}
              >
                {pending
                  ? "Restoring…"
                  : same
                    ? "Restore draft"
                    : "Restore as new note"}
              </button>
              <button
                type="button"
                className="workspaces__button"
                disabled={pending}
                onClick={() => setDiscarding(draft)}
              >
                Discard draft
              </button>
            </div>
          </div>
        );
      })}
      {error && (
        <p className="switch-dialog__alert" role="alert">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={discarding !== null}
        title="Discard this recovery draft?"
        description="The text exists only in this browser."
        confirmLabel="Discard draft"
        destructive
        onConfirm={() => {
          if (discarding) void remove(discarding);
          setDiscarding(null);
        }}
        onCancel={() => setDiscarding(null)}
      />
    </section>
  );
};
