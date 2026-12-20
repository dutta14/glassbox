// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D12)
export const WORKSPACES_PANEL_ID = "workspaces-panel";

interface WorkspaceButtonProps {
  name: string | null;
  expanded: boolean;
  onOpen: () => void;
}

/** The masthead trigger for the Workspaces panel, under the wordmark. */
export const WorkspaceButton = ({
  name,
  expanded,
  onOpen,
}: WorkspaceButtonProps) => (
  <button
    type="button"
    className="notes-rail__workspace"
    aria-haspopup="dialog"
    aria-expanded={expanded}
    aria-controls={WORKSPACES_PANEL_ID}
    aria-label={name ? `Workspaces, ${name} open` : "Choose a workspace"}
    onClick={onOpen}
  >
    <span className="notes-rail__workspace-name">
      {name ?? "Choose a workspace"}
    </span>
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="m3 4.5 3 3 3-3"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  </button>
);
