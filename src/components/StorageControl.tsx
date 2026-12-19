import type { FolderState } from "../hooks/useStorageBackend";
import { BROWSER_ONLY_LABEL } from "../workspace/identity";
import "../styles/StorageControl.css";

interface StorageControlProps {
  folderState: FolderState;
  folderName: string | null;
  connectError: string | null;
  onConnect: () => void;
  onReconnect: () => void;
  onDisconnect: () => void;
}

const FolderIcon = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6c.4 0 .77.16 1.06.44l.9.88c.28.29.65.44 1.05.44H12.5A1.5 1.5 0 0 1 14 6.26V12a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12V4.5Z"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
  </svg>
);

const BrowserIcon = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
  >
    <rect
      x="2"
      y="3.5"
      width="12"
      height="9"
      rx="1.5"
      stroke="currentColor"
      strokeWidth="1.3"
    />
    <path d="M2 6.5h12" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

const label = (state: FolderState, folderName: string | null): string => {
  switch (state) {
    case "connected":
      return folderName ?? "Folder";
    case "needs-reconnect":
      return folderName ? `Reconnect ${folderName}` : "Reconnect folder";
    case "denied":
      return "Folder access denied";
    default:
      return BROWSER_ONLY_LABEL;
  }
};

export const StorageControl = ({
  folderState,
  folderName,
  connectError,
  onConnect,
  onReconnect,
  onDisconnect,
}: StorageControlProps) => {
  const status = label(folderState, folderName);
  const isFolder = folderState === "connected";

  const description = ((): string => {
    switch (folderState) {
      case "connected":
        return `Your notes save to ${folderName}. Put the folder in Google Drive if you want the files on another machine.`;
      case "needs-reconnect":
        return "This is the Browser-only workspace. Your folder is not open, so its notes are not shown. Reconnect to open it; nothing is copied between the two.";
      case "denied":
        return "Folder access was denied. This is the Browser-only workspace; your folder is not open. Choose a folder to open a workspace there.";
      case "disconnected":
        return "Notes are saved in this browser only. Choose a folder to keep a workspace as Markdown files on disk. You review what moves before anything does.";
      case "unsupported":
        return "Folders are only available in Chrome or Edge. Your notes stay in this browser.";
      default:
        return "";
    }
  })();

  const actions = (
    <>
      {folderState === "needs-reconnect" && (
        <button
          type="button"
          className="storage-control__action storage-control__action--primary"
          onClick={onReconnect}
        >
          Reconnect
        </button>
      )}

      {folderState === "disconnected" && (
        <button
          type="button"
          className="storage-control__action storage-control__action--primary"
          onClick={onConnect}
        >
          Connect folder
        </button>
      )}

      {folderState === "denied" && (
        <button
          type="button"
          className="storage-control__action storage-control__action--primary"
          onClick={onConnect}
        >
          Choose a folder
        </button>
      )}

      {folderState === "connected" && (
        <>
          <button
            type="button"
            className="storage-control__action"
            onClick={onConnect}
          >
            Change
          </button>
          <button
            type="button"
            className="storage-control__action storage-control__action--danger"
            onClick={onDisconnect}
          >
            Disconnect
          </button>
        </>
      )}
    </>
  );

  return (
    <div className="storage-control">
      {/* The status and the things you can do to it share a line, because the
          actions only make sense as verbs applied to the name beside them.
          The explanation sits underneath, where it can be skipped. */}
      <div className="storage-control__row">
        <p
          className={`storage-control__status${isFolder ? " storage-control__status--folder" : ""}${
            folderState === "needs-reconnect"
              ? " storage-control__status--warn"
              : ""
          }`}
        >
          <span className="storage-control__icon">
            {isFolder ? <FolderIcon /> : <BrowserIcon />}
          </span>
          <span className="storage-control__label">{status}</span>
        </p>

        <div className="storage-control__actions">{actions}</div>
      </div>

      <p className="storage-control__desc">{description}</p>

      {connectError && (
        <p className="storage-control__error" role="alert">
          {connectError}
        </p>
      )}
    </div>
  );
};
