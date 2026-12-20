// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (Validation, Storybook)
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen } from "storybook/test";
import { DRAFTS_UNAVAILABLE, SwitchDialog } from "./SwitchDialog";
import type { SwitchDialogState } from "../hooks/useWorkspaceSwitch";
import type { UnsavedNote } from "../hooks/useNotes";

const unsaved = (id: string, title: string): UnsavedNote => ({
  id,
  title,
  note: {
    id,
    title,
    body: "A line not yet saved.",
    tags: [],
    createdAt: "2026-02-01T09:00:00.000Z",
    updatedAt: "2026-02-02T09:00:00.000Z",
  },
  failed: false,
  savedUpdatedAt: "2026-02-02T09:00:00.000Z",
  savedRevision: null,
});

const state = (change: Partial<SwitchDialogState> = {}): SwitchDialogState => ({
  targetName: "Reading room",
  workspaceName: "Field notebook",
  browserOnly: false,
  unsaved: [unsaved("17", "Tide tables")],
  phase: "idle",
  saveError: null,
  draftError: null,
  draftDisabled: false,
  draftsUnavailable: false,
  ...change,
});

const meta = {
  title: "Workspace/SwitchDialog",
  component: SwitchDialog,
  parameters: { layout: "fullscreen" },
  args: {
    state: state(),
    onSave: fn(),
    onKeepDraft: fn(),
    onCancel: fn(),
  },
} satisfies Meta<typeof SwitchDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/* The dialog is portalled to <body>, so it is queried through `screen`. */

export const Single: Story = {
  play: async () => {
    const dialog = await screen.findByRole("alertdialog");
    await expect(dialog).toHaveTextContent("Keep this draft in its notebook.");
    await expect(
      screen.getByRole("button", { name: "Save and switch" }),
    ).toHaveFocus();
  },
};

export const SingleDark: Story = { ...Single, globals: { theme: "dark" } };

export const Plural: Story = {
  args: {
    state: state({
      unsaved: [unsaved("17", "Tide tables"), unsaved("18", "Moorings")],
    }),
  },
  play: async () => {
    await expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "Keep these drafts in their notebook.",
    );
  },
};

export const PluralDark: Story = { ...Plural, globals: { theme: "dark" } };

export const SaveFailed: Story = {
  args: {
    state: state({
      saveError:
        "Tide tables could not be saved, so Field notebook is still open. The disk is full.",
    }),
  },
  play: async () => {
    await expect(await screen.findByRole("alert")).toHaveTextContent(
      "could not be saved, so Field notebook is still open",
    );
  },
};

export const SaveFailedDark: Story = {
  ...SaveFailed,
  globals: { theme: "dark" },
};

export const DraftFailed: Story = {
  args: {
    state: state({
      draftError:
        "This browser could not keep a recovery copy, so Field notebook is still open. Save and switch still works.",
      draftDisabled: true,
    }),
  },
  play: async () => {
    await screen.findByRole("alertdialog");
    await expect(
      screen.getByRole("button", { name: "Keep draft and switch" }),
    ).toBeDisabled();
  },
};

export const DraftFailedDark: Story = {
  ...DraftFailed,
  globals: { theme: "dark" },
};

export const DraftsUnavailable: Story = {
  args: { state: state({ draftsUnavailable: true }) },
  play: async () => {
    await screen.findByRole("alertdialog");
    await expect(screen.getByText(DRAFTS_UNAVAILABLE)).toBeInTheDocument();
    await expect(
      screen.getByRole("button", { name: "Keep draft and switch" }),
    ).toBeDisabled();
  },
};

export const DraftsUnavailableDark: Story = {
  ...DraftsUnavailable,
  globals: { theme: "dark" },
};
