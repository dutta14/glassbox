// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D7, D12)
import { useId, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { SwitchDialogState } from "../hooks/useWorkspaceSwitch";
import { useModalDialog } from "../hooks/useModalDialog";
import { COPY } from "../engine/copy";
import "../styles/WorkspacesPanel.css";

export interface SwitchDialogProps {
  state: SwitchDialogState;
  onSave: () => void;
  onKeepDraft: () => void;
  onCancel: () => void;
}

export const DRAFTS_UNAVAILABLE = "This browser cannot keep recovery copies.";

export const SwitchDialog = ({
  state,
  onSave,
  onKeepDraft,
  onCancel,
}: SwitchDialogProps) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const draftReasonId = useId();
  useModalDialog(dialogRef, onCancel);

  // Same commit as the dialog appears, so nothing behind it keeps focus.
  useLayoutEffect(() => {
    saveRef.current?.focus();
  }, []);

  // A disabled button drops focus; give it back once a failure re-enables it.
  useLayoutEffect(() => {
    if (state.phase === "idle" && (state.saveError || state.draftError))
      saveRef.current?.focus();
  }, [state.phase, state.saveError, state.draftError]);

  const busy = state.phase !== "idle";
  const plural = state.unsaved.length > 1;
  const where = state.browserOnly ? "this browser's storage" : "this folder";
  const draftReason = state.draftsUnavailable
    ? DRAFTS_UNAVAILABLE
    : state.draftDisabled
      ? state.draftError
      : null;
  const first = state.unsaved[0];

  return createPortal(
    <div className="workspaces-backdrop">
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        className="switch-dialog"
      >
        <p className="workspaces__eyebrow">
          Before opening <bdi>{state.targetName}</bdi>
        </p>
        <h2 id={titleId} className="switch-dialog__title">
          {plural
            ? "Keep these drafts in their notebook."
            : "Keep this draft in its notebook."}
        </h2>
        <div id={bodyId} className="switch-dialog__body">
          <p>
            {plural ? (
              <strong>{state.unsaved.length} notes</strong>
            ) : (
              <strong>{first?.title.trim() || COPY.untitled}</strong>
            )}{" "}
            {plural ? "have" : "has"} unsaved changes in{" "}
            <strong>
              <bdi>{state.workspaceName}</bdi>
            </strong>
            .
          </p>
          <p>
            Save and switch waits for {where} to confirm the save. Keep draft
            and switch waits for this browser to confirm a recovery copy.
          </p>
        </div>
        {state.saveError && (
          <p className="switch-dialog__alert" role="alert">
            {state.saveError}
          </p>
        )}
        {(state.draftError || state.draftsUnavailable) && (
          <p
            id={draftReasonId}
            className="switch-dialog__alert"
            role={state.draftError ? "alert" : undefined}
          >
            {state.draftError ?? DRAFTS_UNAVAILABLE}
          </p>
        )}
        <div className="switch-dialog__actions">
          <button
            ref={saveRef}
            type="button"
            className="workspaces__button workspaces__button--primary"
            disabled={busy}
            onClick={onSave}
          >
            {state.phase === "saving" ? "Saving…" : "Save and switch"}
          </button>
          <button
            type="button"
            className="workspaces__button"
            disabled={busy || draftReason !== null}
            aria-describedby={draftReason ? draftReasonId : undefined}
            onClick={onKeepDraft}
          >
            Keep draft and switch
          </button>
          <button
            type="button"
            className="workspaces__button"
            disabled={busy}
            onClick={onCancel}
          >
            Cancel
          </button>
        </div>
        <p className="switch-dialog__footer">
          Still active: <bdi>{state.workspaceName}</bdi>. Its search, Ask and
          pending writes keep their original scope. A failed save keeps this
          workspace open.
        </p>
      </div>
    </div>,
    document.body,
  );
};
