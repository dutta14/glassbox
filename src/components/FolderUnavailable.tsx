// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, items 3 and 4)
import { useEffect, useRef } from "react";
import type { UnavailableReason } from "../hooks/useStorageBackend";
import { BROWSER_ONLY_LABEL } from "../workspace/identity";
import { displayName } from "../workspace/displayName";
import "../styles/WorkspaceGate.css";

interface FolderUnavailableProps {
  reason: UnavailableReason;
  folderName: string | null;
  /** Folders cannot be chosen where the browser has no File System Access. */
  canChooseFolder: boolean;
  error: string | null;
  onReconnect: () => void;
  onChooseAnother: () => void;
  onOpenBrowserOnly: () => void;
}

const copyFor = (
  reason: UnavailableReason,
  name: string | null,
): { title: string; body: string } => {
  // The name can be a workspace's, which may be blank (notes-03 D2).
  const folder = name === null ? "your folder" : `"${displayName(name)}"`;
  switch (reason) {
    case "needs-reconnect":
      return {
        title: "Reconnect your folder",
        body: `Chrome needs a click before Glassbox can open ${folder} again. Nothing was changed, and the notes saved in this browser were not opened in its place.`,
      };
    case "denied":
      return {
        title: "Reconnect your folder",
        body: `Access to ${folder} was denied. Nothing was changed. Choose Reconnect folder and allow access, or choose another folder.`,
      };
    case "missing":
      return {
        title: "Reconnect your folder",
        body: `${folder === "your folder" ? "The folder" : folder} was moved or deleted, so Glassbox cannot open it. Nothing was changed. Move it back and choose Reconnect folder, or choose another folder.`,
      };
    case "disconnected":
      return {
        title: "Choose a workspace",
        body: "The folder was disconnected. Nothing was copied out of it and nothing was deleted. Choose a folder to open a workspace there, or open the Browser-only workspace.",
      };
    case "cancelled":
      return {
        title: "Choose a workspace",
        body: "Nothing was changed. Choose a folder to open a workspace there, or open the Browser-only workspace.",
      };
  }
};

export const FolderUnavailable = ({
  reason,
  folderName,
  canChooseFolder,
  error,
  onReconnect,
  onChooseAnother,
  onOpenBrowserOnly,
}: FolderUnavailableProps) => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  const { title, body } = copyFor(reason, folderName);
  const canReconnect = folderName !== null;

  return (
    <main className="gate" aria-labelledby="gate-title">
      <h1
        id="gate-title"
        className="gate__title"
        ref={headingRef}
        tabIndex={-1}
      >
        {title}
      </h1>
      <p className="gate__body">{body}</p>
      {error && (
        <p className="gate__error" role="alert">
          {error}
        </p>
      )}
      <div className="gate__actions">
        {canReconnect && (
          <button
            type="button"
            className="gate__button gate__button--primary"
            onClick={onReconnect}
          >
            Reconnect folder
          </button>
        )}
        {canChooseFolder && (
          <button
            type="button"
            className={`gate__button${canReconnect ? "" : " gate__button--primary"}`}
            onClick={onChooseAnother}
          >
            {canReconnect ? "Choose another folder" : "Choose a folder"}
          </button>
        )}
        <button
          type="button"
          className="gate__button"
          onClick={onOpenBrowserOnly}
        >
          Open {BROWSER_ONLY_LABEL}
        </button>
      </div>
      <p className="gate__note">
        The {BROWSER_ONLY_LABEL} holds notes saved in this browser. It is
        separate from your folder, and nothing moves between them unless you
        review it first.
      </p>
    </main>
  );
};
