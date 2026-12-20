// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (D8, D9)
import { lazy, Suspense, useCallback, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import type { FolderState } from "../hooks/useStorageBackend";
import type { Theme } from "../hooks/useTheme";
import { StorageControl } from "./StorageControl";
import { ThemeToggle } from "./ThemeToggle";
import type {
  IdentityLeaveApi,
  WorkspaceIdentityProps,
} from "./WorkspaceIdentityForm";
import "../styles/SettingsModal.css";

// Editor 03 D16: the index panel and the read API load with the section.
const DocumentIndexPanel = lazy(() => import("./DocumentIndexPanel"));
// Notes 03 D14: the identity form, its validation and its copy load with Settings.
const WorkspaceIdentityForm = lazy(() => import("./WorkspaceIdentityForm"));

interface SettingsModalProps {
  open: boolean;
  folderState: FolderState;
  folderName: string | null;
  connectError: string | null;
  theme: Theme;
  onConnectFolder: () => void;
  onReconnectFolder: () => void;
  onDisconnectFolder: () => void;
  onToggleTheme: () => void;
  onClose: () => void;
  /** The open workspace's identity editor; absent where no backend exists. */
  identity?: WorkspaceIdentityProps;
}

const ABOUT_GLASSBOX =
  "Glassbox is a local-first Markdown notebook. It shows why it finds what it finds, and it uses no language model. Your workspace's name belongs to your folder; Glassbox is the app that opens it.";

const FOCUSABLE =
  'button:not([disabled]), summary, [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const SettingsModal = ({
  open,
  folderState,
  folderName,
  connectError,
  theme,
  onConnectFolder,
  onReconnectFolder,
  onDisconnectFolder,
  onToggleTheme,
  onClose,
  identity,
}: SettingsModalProps) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const leaveApi = useRef<IdentityLeaveApi | null>(null);
  const registerLeave = useCallback((api: IdentityLeaveApi | null) => {
    leaveApi.current = api;
  }, []);

  /* Every way out of the dialog asks the identity form first, so a dirty
     draft is never dropped silently (D9). */
  const leaveIdentity = useCallback((action: () => void) => {
    const api = leaveApi.current;
    if (api) api.leave(action);
    else action();
  }, []);
  const close = useCallback(
    () => leaveIdentity(onClose),
    [leaveIdentity, onClose],
  );

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
  }, [open]);

  /* The rest of the app is inert while this is up, so a screen reader cannot
     walk out of the dialog into the rail behind it. */
  useEffect(() => {
    if (!open) return;
    const root = document.getElementById("root");
    if (!root) return;
    const hadInert = root.hasAttribute("inert");
    root.setAttribute("inert", "");
    return () => {
      if (!hadInert) root.removeAttribute("inert");
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        if (leaveApi.current?.escape()) return;
        close();
        return;
      }
      if (e.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>(FOCUSABLE),
      ).filter(
        (el) =>
          !el.hasAttribute("inert") &&
          // Controls inside a closed disclosure cannot take focus.
          !el.closest("details:not([open]) > :not(summary)"),
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (!open) return null;

  return createPortal(
    <div
      className="settings-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="settings-modal"
      >
        <header className="settings-modal__header">
          <h2 id={titleId} className="settings-modal__title">
            Settings
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="settings-modal__close"
            onClick={close}
            aria-label="Close settings"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="m4 4 8 8M12 4l-8 8"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>

        {identity && (
          <section className="settings-modal__section">
            <h3 className="settings-modal__section-title">
              Workspace identity
            </h3>
            <Suspense fallback={null}>
              <WorkspaceIdentityForm
                {...identity}
                registerLeave={registerLeave}
              />
            </Suspense>
          </section>
        )}

        <section className="settings-modal__section">
          <h3 className="settings-modal__section-title">
            Where notes are kept
          </h3>
          <StorageControl
            folderState={folderState}
            folderName={folderName}
            connectError={connectError}
            onConnect={() => leaveIdentity(onConnectFolder)}
            // Reconnect reopens the workspace, which would drop the draft (D9).
            onReconnect={() => leaveIdentity(onReconnectFolder)}
            onDisconnect={() => leaveIdentity(onDisconnectFolder)}
          />
        </section>

        <section className="settings-modal__section">
          <h3 className="settings-modal__section-title">Appearance</h3>
          <ThemeToggle theme={theme} onToggle={onToggleTheme} />
        </section>

        <section className="settings-modal__section">
          <h3 className="settings-modal__section-title">Index</h3>
          <Suspense fallback={null}>
            <DocumentIndexPanel />
          </Suspense>
        </section>

        <section className="settings-modal__section">
          <h3 className="settings-modal__section-title">About Glassbox</h3>
          <p className="settings-modal__about">{ABOUT_GLASSBOX}</p>
        </section>
      </div>
    </div>,
    document.body,
  );
};
