// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D2-D5, D8-D10, D12)
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import type {
  OpenClassification,
  SwitchOutcome,
  SwitchTarget,
  UseStorageBackendResult,
} from "../hooks/useStorageBackend";
import type { LocationEntry } from "../storage/workspaceDb";
import { useModalDialog } from "../hooks/useModalDialog";
import {
  checkLocation,
  classifyCreate,
  forgetLocation,
  locationHint,
  requestAccess,
  sortLocations,
  type LocationStatus,
  type PriorLocation,
} from "../workspace/recents";
import { createManifest } from "../workspace/manifestWrite";
import { BROWSER_ONLY_LABEL } from "../workspace/identity";
import { displayName } from "../workspace/displayName";
import { WORKSPACES_PANEL_ID } from "./WorkspaceButton";
import "../styles/WorkspacesPanel.css";

/** What the panel needs from the storage backend. */
export type WorkspacesBackend = Pick<
  UseStorageBackendResult,
  | "locations"
  | "currentEntryId"
  | "workspaceName"
  | "access"
  | "pendingSwitch"
  | "rememberError"
  | "remembers"
  | "pickFolder"
  | "refreshLocations"
  | "cancelSwitch"
  | "workspaceDb"
>;

export type RequestSwitch = (
  request: SwitchTarget,
  name: string,
) => Promise<SwitchOutcome | "asked">;

export interface WorkspacesPanelProps {
  backend: WorkspacesBackend;
  /** False when this browser cannot open folders at all (D10). */
  supported: boolean;
  /** The Browser-only workspace holds data, so it is listed (D9). */
  browserHasData: boolean;
  requestSwitch: RequestSwitch;
  /** The "Open folder" path, picker included. Resolves to a sentence to announce. */
  onOpenFolder: () => Promise<string | null>;
  /** The "Open folder" path for a folder already picked. */
  onOpenPicked: (picked: FileSystemDirectoryHandle) => Promise<string | null>;
  onClose: () => void;
}

export const PANEL_FOOTER =
  "Forgetting removes this location from this browser. Files are not deleted. A disconnected folder is never replaced with browser storage.";
export const UNSUPPORTED_TEXT =
  "This browser cannot open folders. Notes can live in this browser's storage instead. They stay in this browser only and are not saved as files.";
export const CANNOT_REMEMBER =
  "This browser cannot remember folders. Choose the folder again next time.";

type RowStatus = LocationStatus | "checking";

const STATUS_TEXT: Record<Exclude<RowStatus, "checking">, string> = {
  readwrite: "Folder connected · independent workspace",
  read: "Folder connected · read-only",
  unavailable: "Folder access is unavailable.",
  missing: "Folder not found. It may have been moved or deleted.",
};

const currentStatusText = (access: WorkspacesBackend["access"]): string =>
  access === "readwrite"
    ? "Folder connected · write access"
    : access === "read"
      ? STATUS_TEXT.read
      : STATUS_TEXT.unavailable;

type CreateView =
  | { kind: "same"; entry: LocationEntry }
  | { kind: "workspace"; picked: FileSystemDirectoryHandle }
  | { kind: "not-empty"; picked: FileSystemDirectoryHandle };

const BROWSER_KEY = "browser-only";

export const WorkspacesPanel = ({
  backend,
  supported,
  browserHasData,
  requestSwitch,
  onOpenFolder,
  onOpenPicked,
  onClose,
}: WorkspacesPanelProps) => {
  const {
    locations,
    currentEntryId,
    access,
    pendingSwitch,
    rememberError,
    remembers,
  } = backend;
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [statuses, setStatuses] = useState<Record<string, RowStatus>>({});
  const [announcement, setAnnouncement] = useState("");
  const [forgetting, setForgetting] = useState<{
    entryId: string;
    drafts: number;
  } | null>(null);
  const [createView, setCreateView] = useState<CreateView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const focusAfterRef = useRef<string | null>(null);

  const browserCurrent = currentEntryId === null;
  const rows = useMemo(
    () => (supported ? sortLocations(locations, currentEntryId) : []),
    [supported, locations, currentEntryId],
  );
  const showBrowserRow = !supported || browserCurrent || browserHasData;

  const announce = useCallback((text: string) => {
    // Cleared first so the same sentence twice is still said twice.
    setAnnouncement("");
    window.setTimeout(() => setAnnouncement(text), 0);
  }, []);

  const recheck = useCallback(async (entry: LocationEntry) => {
    const status = await checkLocation(entry);
    setStatuses((prev) => ({ ...prev, [entry.entryId]: status }));
    return status;
  }, []);

  // Each row checked without a prompt, in parallel, when the panel opens (D4).
  const openedWith = useRef({ locations, currentEntryId });
  useEffect(() => {
    let cancelled = false;
    const { locations: initial, currentEntryId: open } = openedWith.current;
    for (const entry of initial) {
      if (entry.entryId === open) continue;
      void checkLocation(entry).then((status) => {
        if (!cancelled)
          setStatuses((prev) => ({ ...prev, [entry.entryId]: status }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const closeOrBack = useCallback(() => {
    if (forgetting) {
      focusAfterRef.current = `forget:${forgetting.entryId}`;
      setForgetting(null);
      return;
    }
    if (createView) {
      setCreateView(null);
      focusAfterRef.current = "create";
      return;
    }
    onClose();
  }, [createView, forgetting, onClose]);

  useModalDialog(dialogRef, closeOrBack);

  const focusByKey = useCallback((key: string | null) => {
    const root = dialogRef.current;
    if (!root) return;
    const target =
      (key && root.querySelector<HTMLElement>(`[data-focus="${key}"]`)) ||
      root.querySelector<HTMLElement>("[data-primary]") ||
      root.querySelector<HTMLElement>('[data-focus="open"]') ||
      root.querySelector<HTMLElement>('[data-focus="close"]');
    target?.focus();
  }, []);

  // On open: the first row's primary action, or "Open folder".
  useLayoutEffect(() => {
    focusByKey(null);
  }, [focusByKey]);

  // After an inline view opens or closes, focus lands where it was asked to.
  useLayoutEffect(() => {
    const key = focusAfterRef.current;
    if (key === null) return;
    focusAfterRef.current = null;
    focusByKey(key);
  });

  const onRowsKeyDown = (e: ReactKeyboardEvent<HTMLUListElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const primaries = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>(
        "[data-primary]:not([disabled])",
      ),
    );
    if (primaries.length === 0) return;
    e.preventDefault();
    const at = primaries.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === "ArrowDown"
        ? (at + 1) % primaries.length
        : (at - 1 + primaries.length) % primaries.length;
    primaries[next].focus();
  };

  const settle = (outcome: SwitchOutcome | "asked", name: string) => {
    if (outcome === "failed") announce(`${name} is not available.`);
  };

  const switchToEntry = async (entry: LocationEntry) => {
    setError(null);
    // The click's only prompt, and its first await (D4).
    const granted = await requestAccess(entry.handle);
    if (granted === "unavailable") {
      setStatuses((prev) => ({ ...prev, [entry.entryId]: "unavailable" }));
      announce(
        `${displayName(entry.name)} is not available. ${STATUS_TEXT.unavailable}`,
      );
      return;
    }
    const outcome = await requestSwitch(
      { entryId: entry.entryId },
      displayName(entry.name),
    );
    if (outcome === "failed") {
      const status = await recheck(entry);
      announce(
        `${displayName(entry.name)} is not available. ${STATUS_TEXT[status]}`,
      );
      return;
    }
    settle(outcome, displayName(entry.name));
  };

  const reconnect = async (entry: LocationEntry) => {
    setError(null);
    const granted = await requestAccess(entry.handle);
    if (granted === "unavailable") {
      announce(
        `${displayName(entry.name)} is not available. ${STATUS_TEXT.unavailable}`,
      );
      return;
    }
    // Refreshes the row only. Switching stays a separate choice (D4).
    const status = await recheck(entry);
    announce(`${displayName(entry.name)}: ${STATUS_TEXT[status]}`);
  };

  const startForget = async (entry: LocationEntry) => {
    const db = await backend.workspaceDb();
    let drafts = 0;
    if (db && entry.workspaceId) {
      try {
        drafts = await db.countDrafts(entry.workspaceId);
      } catch {
        drafts = 0;
      }
    }
    focusAfterRef.current = "forget-heading";
    setForgetting({ entryId: entry.entryId, drafts });
  };

  const forget = async (entry: LocationEntry, discardDrafts: boolean) => {
    const index = rows.findIndex((r) => r.entryId === entry.entryId);
    const next = rows[index + 1] ?? null;
    const db = await backend.workspaceDb();
    if (db) {
      await forgetLocation(db, entry, {
        currentEntryId: backend.currentEntryId,
        discardDrafts,
      });
      await backend.refreshLocations();
    }
    setForgetting(null);
    focusAfterRef.current = next ? `row:${next.entryId}` : "open";
    announce(`${displayName(entry.name)} was removed from this browser.`);
  };

  const openFolder = async () => {
    setError(null);
    const message = await onOpenFolder();
    if (message) setError(message);
  };

  const create = async () => {
    setError(null);
    setCreateView(null);
    const pick = await backend.pickFolder();
    if (pick.kind === "cancelled") return;
    if (pick.kind === "error") {
      setError(pick.message);
      return;
    }
    const picked = pick.handle;
    const kind = await classifyCreate(picked, backend.locations);
    switch (kind.kind) {
      case "same":
        focusAfterRef.current = "create-heading";
        setCreateView({ kind: "same", entry: kind.entry });
        return;
      case "workspace":
        focusAfterRef.current = "create-heading";
        setCreateView({ kind: "workspace", picked });
        return;
      case "not-empty":
        focusAfterRef.current = "create-heading";
        setCreateView({ kind: "not-empty", picked });
        return;
      case "unreadable":
        // Opening it raises the folder-problem gate; never treated as empty.
        settle(await requestSwitch({ picked }, picked.name), picked.name);
        return;
      case "empty":
        try {
          await createManifest(picked, picked.name);
        } catch (err) {
          setError(
            err instanceof Error && err.message
              ? `Glassbox could not create a workspace in ${picked.name}. ${err.message}`
              : `Glassbox could not create a workspace in ${picked.name}.`,
          );
          return;
        }
        settle(await requestSwitch({ picked }, picked.name), picked.name);
    }
  };

  const statusFor = (entry: LocationEntry): RowStatus =>
    statuses[entry.entryId] ?? "checking";

  const renderRow = (entry: LocationEntry) => {
    const current = entry.entryId === currentEntryId;
    const pending = pendingSwitch?.key === entry.entryId;
    const status = statusFor(entry);
    const hint = locationHint(entry, rows);
    const nameId = `workspace-row-${entry.entryId}`;
    const confirming = forgetting?.entryId === entry.entryId;
    const canSwitch =
      status === "readwrite" || status === "read" || status === "checking";
    return (
      <li key={entry.entryId} className="workspaces__row">
        <div className="workspaces__row-main">
          <span id={nameId} className="workspaces__row-name" dir="auto">
            {displayName(entry.name)}
          </span>
          {current && <span className="workspaces__badge">Current</span>}
          {pending && (
            <span className="workspaces__badge workspaces__badge--pending">
              Opening…
            </span>
          )}
        </div>
        {hint && <p className="workspaces__row-hint">{hint}</p>}
        <p className="workspaces__row-status">
          {current
            ? currentStatusText(access)
            : status === "checking"
              ? "Checking folder access…"
              : STATUS_TEXT[status]}
        </p>
        {confirming ? (
          <ForgetConfirm
            entry={entry}
            drafts={forgetting.drafts}
            onForget={(discard) => void forget(entry, discard)}
            onCancel={() => {
              focusAfterRef.current = `forget:${entry.entryId}`;
              setForgetting(null);
            }}
          />
        ) : current ? null : pending ? (
          <div className="workspaces__row-actions">
            <button
              type="button"
              className="workspaces__button"
              data-primary
              data-focus={`row:${entry.entryId}`}
              onClick={() => backend.cancelSwitch()}
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="workspaces__row-actions">
            {canSwitch && (
              <button
                type="button"
                className="workspaces__button workspaces__button--primary"
                data-primary
                data-focus={`row:${entry.entryId}`}
                onClick={() => void switchToEntry(entry)}
              >
                Switch to <bdi>{displayName(entry.name)}</bdi>
              </button>
            )}
            {status !== "readwrite" && status !== "checking" && (
              <button
                type="button"
                className="workspaces__button"
                data-primary={canSwitch ? undefined : true}
                data-focus={canSwitch ? undefined : `row:${entry.entryId}`}
                aria-describedby={nameId}
                onClick={() => void reconnect(entry)}
              >
                Reconnect folder
              </button>
            )}
            <button
              type="button"
              className="workspaces__button workspaces__button--quiet"
              data-focus={`forget:${entry.entryId}`}
              aria-describedby={nameId}
              onClick={() => void startForget(entry)}
            >
              Forget location
            </button>
          </div>
        )}
      </li>
    );
  };

  const browserRow = (
    <li key={BROWSER_KEY} className="workspaces__row">
      <div className="workspaces__row-main">
        <span className="workspaces__row-name">{BROWSER_ONLY_LABEL}</span>
        {browserCurrent && <span className="workspaces__badge">Current</span>}
      </div>
      <p className="workspaces__row-status">Stored in this browser only</p>
      {!browserCurrent && (
        <div className="workspaces__row-actions">
          <button
            type="button"
            className="workspaces__button workspaces__button--primary"
            data-primary
            data-focus={`row:${BROWSER_KEY}`}
            onClick={() =>
              void requestSwitch({ browserOnly: true }, BROWSER_ONLY_LABEL)
            }
          >
            Switch to {BROWSER_ONLY_LABEL}
          </button>
        </div>
      )}
    </li>
  );

  return createPortal(
    <div
      className="workspaces-backdrop workspaces-backdrop--panel"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        id={WORKSPACES_PANEL_ID}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="workspaces"
      >
        <header className="workspaces__header">
          <div>
            <p className="workspaces__eyebrow">Glassbox</p>
            <h2 id={titleId} className="workspaces__title">
              Workspaces
            </h2>
            <p className="workspaces__subtitle">
              Separate folders. Separate writing, collections, search and AI
              context.
            </p>
          </div>
          <button
            type="button"
            className="workspaces__close"
            data-focus="close"
            onClick={onClose}
          >
            Close
          </button>
        </header>

        {!supported && <p className="workspaces__note">{UNSUPPORTED_TEXT}</p>}
        {supported && !remembers && (
          <p className="workspaces__note">{CANNOT_REMEMBER}</p>
        )}
        {rememberError && (
          <p className="workspaces__note workspaces__note--warn">
            {rememberError}
          </p>
        )}

        {(rows.length > 0 || showBrowserRow) && (
          <ul className="workspaces__rows" onKeyDown={onRowsKeyDown}>
            {rows.map(renderRow)}
            {showBrowserRow && browserRow}
          </ul>
        )}

        {createView && (
          <CreateNotice
            view={createView}
            onSwitch={(entry) => {
              setCreateView(null);
              void switchToEntry(entry);
            }}
            onOpenWorkspace={async (picked) => {
              setCreateView(null);
              const message = await onOpenPicked(picked);
              if (message) setError(message);
            }}
            onReview={async (picked) => {
              setCreateView(null);
              settle(await requestSwitch({ picked }, picked.name), picked.name);
            }}
            onChooseAnother={() => void create()}
            onCancel={() => {
              focusAfterRef.current = "create";
              setCreateView(null);
            }}
          />
        )}

        {error && (
          <p className="workspaces__note workspaces__note--warn" role="alert">
            {error}
          </p>
        )}

        {supported && (
          <div className="workspaces__actions">
            <button
              type="button"
              className="workspaces__button"
              data-focus="open"
              onClick={() => void openFolder()}
            >
              Open folder
            </button>
            <button
              type="button"
              className="workspaces__button"
              data-focus="create"
              onClick={() => void create()}
            >
              Create workspace
            </button>
          </div>
        )}

        <p className="workspaces__footer">{PANEL_FOOTER}</p>
        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>
      </div>
    </div>,
    document.body,
  );
};

interface ForgetConfirmProps {
  entry: LocationEntry;
  drafts: number;
  onForget: (discardDrafts: boolean) => void;
  onCancel: () => void;
}

const ForgetConfirm = ({
  entry,
  drafts,
  onForget,
  onCancel,
}: ForgetConfirmProps) => {
  const headingId = useId();
  return (
    <div
      className="workspaces__confirm"
      role="group"
      aria-labelledby={headingId}
    >
      <h3
        id={headingId}
        className="workspaces__confirm-title"
        tabIndex={-1}
        data-focus="forget-heading"
      >
        Forget <bdi>{displayName(entry.name)}</bdi>?
      </h3>
      <p>
        Forgetting removes this location from this browser. Files are not
        deleted.
      </p>
      {drafts > 0 && (
        <p>
          This browser also keeps {drafts} recovery{" "}
          {drafts === 1 ? "draft" : "drafts"} for this workspace.
        </p>
      )}
      <div className="workspaces__row-actions">
        {drafts > 0 ? (
          <>
            <button
              type="button"
              className="workspaces__button"
              onClick={() => onForget(false)}
            >
              Forget and keep drafts
            </button>
            <button
              type="button"
              className="workspaces__button workspaces__button--destructive"
              onClick={() => onForget(true)}
            >
              Forget and discard drafts
            </button>
          </>
        ) : (
          <button
            type="button"
            className="workspaces__button workspaces__button--destructive"
            onClick={() => onForget(false)}
          >
            Forget location
          </button>
        )}
        <button type="button" className="workspaces__button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
};

interface CreateNoticeProps {
  view: CreateView;
  onSwitch: (entry: LocationEntry) => void;
  onOpenWorkspace: (picked: FileSystemDirectoryHandle) => void;
  onReview: (picked: FileSystemDirectoryHandle) => void;
  onChooseAnother: () => void;
  onCancel: () => void;
}

const CreateNotice = ({
  view,
  onSwitch,
  onOpenWorkspace,
  onReview,
  onChooseAnother,
  onCancel,
}: CreateNoticeProps) => {
  const headingId = useId();
  const heading =
    view.kind === "same"
      ? "This folder is already in your list."
      : view.kind === "workspace"
        ? "This folder already holds a Glassbox workspace."
        : "This folder is not empty";
  return (
    <section className="workspaces__confirm" aria-labelledby={headingId}>
      <h3
        id={headingId}
        className="workspaces__confirm-title"
        tabIndex={-1}
        data-focus="create-heading"
      >
        {heading}
      </h3>
      {view.kind === "not-empty" && (
        <p>
          Glassbox will not treat existing files as a blank workspace. Review
          them first, and nothing changes until you confirm.
        </p>
      )}
      <div className="workspaces__row-actions">
        {view.kind === "same" && (
          <button
            type="button"
            className="workspaces__button workspaces__button--primary"
            onClick={() => onSwitch(view.entry)}
          >
            Switch to <bdi>{displayName(view.entry.name)}</bdi>
          </button>
        )}
        {view.kind === "workspace" && (
          <button
            type="button"
            className="workspaces__button workspaces__button--primary"
            onClick={() => onOpenWorkspace(view.picked)}
          >
            Open workspace
          </button>
        )}
        {view.kind === "not-empty" && (
          <>
            <button
              type="button"
              className="workspaces__button workspaces__button--primary"
              onClick={() => onReview(view.picked)}
            >
              Review existing folder
            </button>
            <button
              type="button"
              className="workspaces__button"
              onClick={onChooseAnother}
            >
              Choose another folder
            </button>
          </>
        )}
        <button type="button" className="workspaces__button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </section>
  );
};

const PRIOR_TEXT: Record<PriorLocation, string> = {
  missing: "Its previous location can no longer be found.",
  elsewhere: "Its previous location now holds a different workspace.",
  present:
    "Its previous location still holds it, so this folder is probably a copy.",
  unverified:
    "Glassbox cannot check the previous location without access, so it cannot tell whether this folder was moved or copied.",
};

export const COPY_NEEDS_WRITE =
  "Making a copy needs write access to this folder.";

export interface IdentityDialogProps {
  picked: FileSystemDirectoryHandle;
  classification: Extract<OpenClassification, { kind: "known" }>;
  /** Moves the known workspace to the picked folder. */
  onRelocate: () => Promise<void>;
  /** Gives the picked folder its own id, then opens it. */
  onCopy: () => Promise<void>;
  onCancel: () => void;
}

/** A known workspace id at a new location: relocate or copy (D3). */
export const IdentityDialog = ({
  picked,
  classification,
  onRelocate,
  onCopy,
  onCancel,
}: IdentityDialogProps) => {
  const { entry, prior, canWrite } = classification;
  const dialogRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const bodyId = useId();
  const copyReasonId = useId();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const relocateFirst = prior === "missing" || prior === "elsewhere";

  const back = useCallback(() => {
    if (busy) return;
    if (confirming) setConfirming(false);
    else onCancel();
  }, [busy, confirming, onCancel]);
  useModalDialog(dialogRef, back);

  useLayoutEffect(() => {
    primaryRef.current?.focus();
  }, [confirming]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : "The folder could not be changed.",
      );
      setBusy(false);
    }
  };

  const relocateButton = (
    <button
      ref={relocateFirst ? primaryRef : undefined}
      type="button"
      className={`workspaces__button${relocateFirst ? " workspaces__button--primary" : ""}`}
      disabled={busy}
      onClick={() => setConfirming(true)}
    >
      Relocate this workspace
    </button>
  );
  const copyButton = (
    <button
      ref={relocateFirst || !canWrite ? undefined : primaryRef}
      type="button"
      className={`workspaces__button${relocateFirst ? "" : " workspaces__button--primary"}`}
      disabled={busy || !canWrite}
      aria-describedby={canWrite ? undefined : copyReasonId}
      onClick={() => void run(onCopy)}
    >
      Open as independent copy
    </button>
  );

  return createPortal(
    <div className="workspaces-backdrop">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        className="switch-dialog"
      >
        {confirming ? (
          <>
            <h2 id={titleId} className="switch-dialog__title">
              Move <bdi>{displayName(entry.name)}</bdi> to{" "}
              <bdi>{picked.name}</bdi>?
            </h2>
            <div id={bodyId} className="switch-dialog__body">
              <p>
                Glassbox will open this workspace from the new folder and stop
                using the previous one. Files in both folders stay as they are.
              </p>
            </div>
            {error && (
              <p className="switch-dialog__alert" role="alert">
                {error}
              </p>
            )}
            <div className="switch-dialog__actions">
              <button
                ref={primaryRef}
                type="button"
                className="workspaces__button workspaces__button--primary"
                disabled={busy}
                onClick={() => void run(onRelocate)}
              >
                Relocate
              </button>
              <button
                type="button"
                className="workspaces__button"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                Back
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 id={titleId} className="switch-dialog__title">
              This workspace is already in your list
            </h2>
            <div id={bodyId} className="switch-dialog__body">
              <p>
                <strong>{picked.name}</strong> has the same workspace ID as{" "}
                <strong>
                  <bdi>{displayName(entry.name)}</bdi>
                </strong>
                . {PRIOR_TEXT[prior]}
              </p>
            </div>
            <p className="switch-dialog__footer">
              Folders are never merged. This browser only knows the locations it
              has opened, so it cannot detect every earlier copy.
            </p>
            {!canWrite && (
              <p id={copyReasonId} className="switch-dialog__footer">
                {COPY_NEEDS_WRITE}
              </p>
            )}
            {error && (
              <p className="switch-dialog__alert" role="alert">
                {error}
              </p>
            )}
            <div className="switch-dialog__actions">
              {relocateFirst ? (
                <>
                  {relocateButton}
                  {copyButton}
                </>
              ) : (
                <>
                  {copyButton}
                  {relocateButton}
                </>
              )}
              <button
                ref={!relocateFirst && !canWrite ? primaryRef : undefined}
                type="button"
                className="workspaces__button"
                disabled={busy}
                onClick={onCancel}
              >
                Cancel
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
};
