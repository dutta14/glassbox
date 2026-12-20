// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D6, D7)
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { FlushResult, UnsavedNote } from "./useNotes";
import type { SwitchOutcome, SwitchTarget } from "./useStorageBackend";
import type { WorkspaceDb } from "../storage/workspaceDb";

/** Every way out of the open workspace, Disconnect included (D6). */
export type SwitchRequest = SwitchTarget | { disconnect: true };

export type SwitchDialogPhase = "idle" | "saving" | "keeping";

export interface SwitchDialogState {
  targetName: string;
  workspaceName: string;
  browserOnly: boolean;
  unsaved: UnsavedNote[];
  phase: SwitchDialogPhase;
  /** Inline alert after Save and switch could not confirm every save. */
  saveError: string | null;
  /** Inline alert after a recovery copy could not be confirmed. */
  draftError: string | null;
  /** Keep draft and switch stays off once a draft failed in this dialog. */
  draftDisabled: boolean;
  /** This browser has no IndexedDB, so no recovery copy can be kept. */
  draftsUnavailable: boolean;
}

export interface UseWorkspaceSwitchOptions {
  workspaceId: string;
  workspaceName: string;
  browserOnly: boolean;
  unsavedNotes: () => UnsavedNote[];
  flushPending: () => Promise<FlushResult>;
  retrySave: (id: string) => void;
  holdPending: (ids: readonly string[]) => (discard: boolean) => void;
  saveMessageFor: (id: string) => string | null;
  switchTo: (target: SwitchTarget) => Promise<SwitchOutcome>;
  disconnect: () => Promise<void>;
  workspaceDb: () => Promise<WorkspaceDb | null>;
}

/** What the lazy decisions need, read at the time of use. */
export interface DecisionContext {
  options: () => UseWorkspaceSwitchOptions;
  /** False once the dialog was cancelled or replaced. */
  isCurrent: () => boolean;
  update: (change: (dialog: SwitchDialogState) => SwitchDialogState) => void;
  /** Closes the dialog and runs the request; "stale" if it moved on first. */
  finish: () => Promise<SwitchOutcome | "stale">;
}

/** A switch waiting on the unsaved-notes decision. */
export interface SwitchAsk {
  request: SwitchRequest;
  targetName: string;
  /** Where focus goes back to when the writer stays. */
  returnFocus: HTMLElement | null;
}

export interface UseWorkspaceSwitchResult {
  /** Switches now, or asks first when notes are unsaved. */
  requestSwitch: (
    request: SwitchRequest,
    targetName: string,
  ) => Promise<SwitchOutcome | "asked">;
  /** Set while the decision dialog is up; its state lives with the dialog. */
  ask: SwitchAsk | null;
  /** The latest options, for the dialog's decisions. */
  options: () => UseWorkspaceSwitchOptions;
  /** The open question now, which may have moved on since `ask` rendered. */
  current: () => SwitchAsk | null;
  /** Replaces the open question; null closes the dialog. */
  settle: (next: SwitchAsk | null) => void;
  /** Runs a request without asking. */
  run: (request: SwitchRequest) => Promise<SwitchOutcome>;
}

/* Only "is anything unsaved" is decided here. The dialog, and Save and switch
   or Keep draft, load with the dialog (D7, D13). */
export const useWorkspaceSwitch = (
  options: UseWorkspaceSwitchOptions,
): UseWorkspaceSwitchResult => {
  const optionsRef = useRef(options);
  useLayoutEffect(() => {
    optionsRef.current = options;
  });
  const [ask, setAsk] = useState<SwitchAsk | null>(null);
  const askRef = useRef<SwitchAsk | null>(null);

  const run = useCallback(
    async (request: SwitchRequest): Promise<SwitchOutcome> => {
      const o = optionsRef.current;
      if (!("disconnect" in request)) return o.switchTo(request);
      await o.disconnect();
      return "committed";
    },
    [],
  );

  const settle = useCallback((next: SwitchAsk | null) => {
    askRef.current = next;
    setAsk(next);
  }, []);

  const requestSwitch = useCallback(
    async (
      request: SwitchRequest,
      targetName: string,
    ): Promise<SwitchOutcome | "asked"> => {
      if (optionsRef.current.unsavedNotes().length === 0) return run(request);
      const focused = document.activeElement;
      settle({
        request,
        targetName,
        returnFocus: focused instanceof HTMLElement ? focused : null,
      });
      return "asked";
    },
    [run, settle],
  );

  const readOptions = useCallback(() => optionsRef.current, []);
  const current = useCallback(() => askRef.current, []);

  return { requestSwitch, ask, options: readOptions, current, settle, run };
};
