// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D3, D7, D12, D13)
/* Loaded only once someone opens the panel, picks a folder or is asked about
   unsaved notes, so none of it is in the first load (D13). */
import type {
  IdentityQuestion,
  SwitchOutcome,
  SwitchTarget,
  UseStorageBackendResult,
} from "../hooks/useStorageBackend";
import { useEffect, useState } from "react";
import type {
  DecisionContext,
  SwitchAsk,
  SwitchDialogState,
  UseWorkspaceSwitchResult,
} from "../hooks/useWorkspaceSwitch";
import { keepDraftThenSwitch, saveThenSwitch } from "../hooks/switchDecisions";
import { IdentityDialog, WorkspacesPanel } from "./WorkspacesPanel";
import { SwitchDialog } from "./SwitchDialog";
import { focusAfterDialogs } from "../hooks/useModalDialog";
import { classifyOpen } from "../workspace/recents";
import { displayName } from "../workspace/displayName";
import { NOTES_KEY } from "../storage/notes";
import { BOOKS_KEY } from "../storage/bookStore";
import { CONVERSATIONS_KEY } from "../storage/conversationStore";

/* Only an independent copy needs this, so it stays in its own chunk (D3). */
const makeIndependentCopy = async (
  picked: FileSystemDirectoryHandle,
  fromId: string,
): Promise<void> => {
  const { makeIndependentCopy: copy } =
    await import("../workspace/identityChange");
  await copy(picked, fromId);
};

export type RequestSwitch = (
  target: SwitchTarget,
  name: string,
) => Promise<SwitchOutcome | "asked">;

interface IdentityQuestionDialogProps {
  question: IdentityQuestion;
  requestSwitch: RequestSwitch;
  onDone: () => void;
}

/** A known workspace id picked at a new place: relocate it, or copy it (D3). */
export const IdentityQuestionDialog = ({
  question,
  requestSwitch,
  onDone,
}: IdentityQuestionDialogProps) => {
  const { picked, classification } = question;
  const settle = (outcome: SwitchOutcome | "asked") => {
    if (outcome === "failed")
      throw new Error(`${picked.name} is not available.`);
    onDone();
  };
  return (
    <IdentityDialog
      picked={picked}
      classification={classification}
      onRelocate={async () =>
        settle(
          await requestSwitch(
            { picked, entryId: classification.entry.entryId },
            displayName(classification.entry.name),
          ),
        )
      }
      onCopy={async () => {
        await makeIndependentCopy(picked, classification.workspaceId);
        settle(await requestSwitch({ picked }, picked.name));
      }}
      onCancel={onDone}
    />
  );
};

interface SwitchControllerProps {
  switching: UseWorkspaceSwitchResult;
  ask: SwitchAsk;
}

/** Save and switch, or keep a recovery draft and switch, or stay (D7). */
export const SwitchController = ({ switching, ask }: SwitchControllerProps) => {
  const [dialog, setDialog] = useState<SwitchDialogState>(() => {
    const o = switching.options();
    return {
      targetName: ask.targetName,
      workspaceName: o.workspaceName,
      browserOnly: o.browserOnly,
      unsaved: o.unsavedNotes(),
      phase: "idle",
      saveError: null,
      draftError: null,
      draftDisabled: false,
      draftsUnavailable: false,
    };
  });

  const readOptions = switching.options;
  useEffect(() => {
    let live = true;
    void readOptions()
      .workspaceDb()
      .then((db) => {
        if (live && db === null)
          setDialog((d) => ({ ...d, draftsUnavailable: true }));
      });
    return () => {
      live = false;
    };
  }, [readOptions]);

  const isCurrent = () => switching.current() === ask;
  const decide = (kind: "save" | "keep") => {
    setDialog((d) =>
      kind === "save"
        ? { ...d, phase: "saving", saveError: null }
        : { ...d, phase: "keeping", draftError: null },
    );
    const context: DecisionContext = {
      options: switching.options,
      isCurrent,
      update: setDialog,
      finish: async () => {
        if (!isCurrent()) return "stale";
        switching.settle(null);
        return switching.run(ask.request);
      },
    };
    void (kind === "save" ? saveThenSwitch : keepDraftThenSwitch)(context);
  };

  return (
    <SwitchDialog
      state={dialog}
      onSave={() => decide("save")}
      onKeepDraft={() => decide("keep")}
      onCancel={() => {
        if (dialog.phase !== "idle") return;
        switching.settle(null);
        const back = ask.returnFocus;
        focusAfterDialogs(
          back?.isConnected
            ? back
            : document.querySelector<HTMLElement>(".notes-rail__workspace"),
        );
      }}
    />
  );
};

/* The Browser-only workspace is listed only when it holds something (D9). */
const browserHoldsData = (): boolean => {
  try {
    return [NOTES_KEY, BOOKS_KEY, CONVERSATIONS_KEY].some((key) => {
      const value = localStorage.getItem(key)?.trim();
      return value !== undefined && value !== "" && value !== "[]";
    });
  } catch {
    return false;
  }
};

const focusWorkspaceButton = () =>
  focusAfterDialogs(
    document.querySelector<HTMLElement>(".notes-rail__workspace"),
  );

interface WorkspaceOverlaysProps {
  backend: UseStorageBackendResult;
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  supported: boolean;
  identity: IdentityQuestion | null;
  setIdentity: (question: IdentityQuestion | null) => void;
  switching: UseWorkspaceSwitchResult;
}

export const WorkspaceOverlays = ({
  backend,
  panelOpen,
  setPanelOpen,
  supported,
  identity,
  setIdentity,
  switching,
}: WorkspaceOverlaysProps) => {
  const [browserHasData] = useState(browserHoldsData);
  const requestSwitch: RequestSwitch = async (target, name) => {
    const outcome = await switching.requestSwitch(target, name);
    // The decision dialog takes over from the panel.
    if (outcome === "asked") setPanelOpen(false);
    return outcome;
  };
  const openPicked = (picked: FileSystemDirectoryHandle) =>
    openPickedFolder(picked, {
      backend,
      requestSwitch,
      askIdentity: (question) => {
        setPanelOpen(false);
        setIdentity(question);
      },
    });
  const openFolder = async (): Promise<string | null> => {
    // The picker is the click's first await (D4).
    const pick = await backend.pickFolder();
    if (pick.kind === "cancelled") return null;
    if (pick.kind === "error") return pick.message;
    return openPicked(pick.handle);
  };
  return (
    <>
      {panelOpen && (
        <WorkspacesPanel
          backend={backend}
          supported={supported}
          browserHasData={browserHasData}
          requestSwitch={requestSwitch}
          onOpenFolder={openFolder}
          onOpenPicked={openPicked}
          onClose={() => {
            setPanelOpen(false);
            focusWorkspaceButton();
          }}
        />
      )}
      {identity && (
        <IdentityQuestionDialog
          question={identity}
          requestSwitch={requestSwitch}
          onDone={() => {
            setIdentity(null);
            focusWorkspaceButton();
          }}
        />
      )}
      {switching.ask && (
        <SwitchController switching={switching} ask={switching.ask} />
      )}
    </>
  );
};

interface OpenPickedDeps {
  backend: UseStorageBackendResult;
  requestSwitch: RequestSwitch;
  /** A known workspace id at a new place: ask before opening it (D3). */
  askIdentity: (question: IdentityQuestion) => void;
}

/** Opens a picked folder, or says why not. Returns text for the panel. */
export const openPickedFolder = async (
  picked: FileSystemDirectoryHandle,
  { backend, requestSwitch, askIdentity }: OpenPickedDeps,
): Promise<string | null> => {
  const found = await classifyOpen(picked, backend.locations);
  if (found.kind === "known") {
    askIdentity({ picked, classification: found });
    return null;
  }
  const [target, name]: [SwitchTarget, string] =
    found.kind === "same"
      ? [{ entryId: found.entry.entryId }, displayName(found.entry.name)]
      : [{ picked }, picked.name];
  if (found.kind === "same" && found.entry.entryId === backend.currentEntryId)
    return `${name} is already open.`;
  const outcome = await requestSwitch(target, name);
  return outcome === "failed" ? `${name} is not available.` : null;
};
