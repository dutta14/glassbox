// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D12)
// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (D10)
export const WORKSPACES_PANEL_ID = "workspaces-panel";

interface WorkspaceButtonProps {
  name: string | null;
  expanded: boolean;
  onOpen: () => void;
}

const Chevron = () => (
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
);

/** The masthead name, clamped to two lines; shared by the rail and the settings preview. */
export const MastheadName = ({ name }: { name: string }) => (
  <span className="notes-rail__workspace-name" dir="auto">
    {name}
  </span>
);

/** The workspace tagline, or nothing at all when there is none. */
export const MastheadTagline = ({ tagline }: { tagline: string | null }) =>
  tagline === null ? null : (
    <p
      className="notes-rail__tagline notes-rail__tagline--workspace"
      dir="auto"
    >
      {tagline}
    </p>
  );

/** The settings preview's copy of the masthead: the same type, nothing to press. */
export const MastheadPreview = ({
  name,
  tagline,
}: {
  name: string;
  tagline: string | null;
}) => (
  <div className="notes-rail__masthead-preview">
    <span className="notes-rail__workspace notes-rail__workspace--static">
      <MastheadName name={name} />
      <Chevron />
    </span>
    <MastheadTagline tagline={tagline} />
  </div>
);

/** The masthead itself: the open workspace's name, which opens the Workspaces panel. */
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
    <MastheadName name={name ?? "Choose a workspace"} />
    <Chevron />
  </button>
);
