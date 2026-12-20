// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (Validation, Storybook)
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, within } from "storybook/test";
import { WorkspacesPanel, type WorkspacesBackend } from "./WorkspacesPanel";
import type { LocationEntry } from "../storage/workspaceDb";

/* Stand-in folder handles: each answers the permission and existence checks
   the panel makes, without a real file system behind it. */
type FolderState = "readwrite" | "read" | "unavailable" | "missing";

const folder = (name: string, state: FolderState): FileSystemDirectoryHandle =>
  ({
    kind: "directory",
    name,
    queryPermission: async ({ mode }: { mode: string }) =>
      state === "unavailable"
        ? "prompt"
        : state === "read" && mode === "readwrite"
          ? "prompt"
          : "granted",
    requestPermission: async () => "prompt",
    isSameEntry: async () => false,
    values: () => ({
      next: async () => {
        if (state === "missing")
          throw new DOMException("Gone", "NotFoundError");
        return { done: true, value: undefined };
      },
    }),
  }) as unknown as FileSystemDirectoryHandle;

const entry = (
  entryId: string,
  name: string,
  state: FolderState,
  extra: Partial<LocationEntry> = {},
): LocationEntry => ({
  schema: 1,
  entryId,
  workspaceId: `ws-${entryId}`,
  name,
  folderName: name,
  handle: folder(name, state),
  addedAt: "2026-03-01T10:00:00.000Z",
  lastOpenedAt: "2026-03-04T10:00:00.000Z",
  ...extra,
});

const backend = (
  locations: LocationEntry[],
  currentEntryId: string | null,
  access: WorkspacesBackend["access"] = "readwrite",
): WorkspacesBackend => ({
  locations,
  currentEntryId,
  workspaceName:
    locations.find((l) => l.entryId === currentEntryId)?.name ?? null,
  access,
  pendingSwitch: null,
  rememberError: null,
  remembers: true,
  pickFolder: async () => ({ kind: "cancelled" }),
  refreshLocations: async () => {},
  cancelSwitch: () => {},
  workspaceDb: async () => null,
});

const field = entry("field", "Field notebook", "readwrite");
const reading = entry("reading", "Reading room", "readwrite");

const meta = {
  title: "Workspace/WorkspacesPanel",
  component: WorkspacesPanel,
  parameters: { layout: "fullscreen" },
  args: {
    backend: backend([field, reading], "field"),
    supported: true,
    browserHasData: false,
    requestSwitch: fn(async () => "committed" as const),
    onOpenFolder: fn(async () => null),
    onOpenPicked: fn(async () => null),
    onClose: fn(),
  },
} satisfies Meta<typeof WorkspacesPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/* The panel is portalled to <body>, so it is queried through `screen`. */

export const CurrentAndOther: Story = {
  play: async () => {
    const panel = await screen.findByRole("dialog", { name: "Workspaces" });
    await expect(within(panel).getByText("Current")).toBeInTheDocument();
    await expect(
      await within(panel).findByRole("button", {
        name: "Switch to Reading room",
      }),
    ).toBeInTheDocument();
  },
};

export const CurrentAndOtherDark: Story = {
  ...CurrentAndOther,
  globals: { theme: "dark" },
};

export const DisconnectedAndMissing: Story = {
  args: {
    backend: backend(
      [
        field,
        entry("archive", "Archive", "unavailable"),
        entry("travel", "Travel log", "missing"),
      ],
      "field",
    ),
  },
  play: async () => {
    const panel = await screen.findByRole("dialog", { name: "Workspaces" });
    await expect(
      await within(panel).findByText(
        "Folder not found. It may have been moved or deleted.",
      ),
    ).toBeInTheDocument();
    await expect(
      within(panel).getByText("Folder access is unavailable."),
    ).toBeInTheDocument();
  },
};

export const DisconnectedAndMissingDark: Story = {
  ...DisconnectedAndMissing,
  globals: { theme: "dark" },
};

export const SameName: Story = {
  args: {
    backend: backend(
      [
        field,
        entry("field-2", "Field notebook", "readwrite", {
          lastOpenedAt: null,
        }),
      ],
      "field",
    ),
  },
};

export const SameNameDark: Story = { ...SameName, globals: { theme: "dark" } };

export const ReadOnly: Story = {
  args: {
    backend: backend(
      [field, entry("shared", "Shared", "read")],
      "field",
      "read",
    ),
  },
};

export const ReadOnlyDark: Story = { ...ReadOnly, globals: { theme: "dark" } };

export const Unsupported: Story = {
  args: { backend: backend([], null), supported: false },
  play: async () => {
    const panel = await screen.findByRole("dialog", { name: "Workspaces" });
    await expect(
      within(panel).getByText(/This browser cannot open folders/),
    ).toBeInTheDocument();
    await expect(
      within(panel).queryByRole("button", { name: "Open folder" }),
    ).toBeNull();
  },
};

export const UnsupportedDark: Story = {
  ...Unsupported,
  globals: { theme: "dark" },
};

export const Empty: Story = {
  args: { backend: backend([], null) },
};

export const EmptyDark: Story = { ...Empty, globals: { theme: "dark" } };
