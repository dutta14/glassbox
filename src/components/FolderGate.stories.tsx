// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, items 1 and 3)
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, within } from "storybook/test";
import { FolderProblemPanel } from "./FolderProblemPanel";
import { FolderUnavailable } from "./FolderUnavailable";

const meta = {
  title: "Workspace/Folder gates",
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const ReconnectYourFolder: Story = {
  render: () => (
    <FolderUnavailable
      reason="needs-reconnect"
      folderName="Archive"
      canChooseFolder
      error={null}
      onReconnect={fn()}
      onChooseAnother={fn()}
      onOpenBrowserOnly={fn()}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("button", { name: "Reconnect folder" }),
    ).toBeVisible();
    await expect(
      canvas.getByRole("button", { name: "Open Browser-only workspace" }),
    ).toBeVisible();
  },
};

export const FolderMissing: Story = {
  render: () => (
    <FolderUnavailable
      reason="missing"
      folderName="Archive"
      canChooseFolder
      error={null}
      onReconnect={fn()}
      onChooseAnother={fn()}
      onOpenBrowserOnly={fn()}
    />
  ),
};

export const MalformedManifest: Story = {
  render: () => (
    <FolderProblemPanel
      problem={{
        subject: "manifest",
        kind: "malformed",
        folderName: "Archive",
        message:
          'The workspace file in "Archive" could not be read. Glassbox did not open the folder and did not change it. Restore the file from a backup or choose another folder.',
        detail: ".glassbox/workspace.json is not valid JSON.",
      }}
      canChooseFolder
      onKeepCurrent={null}
      onTryAgain={fn()}
      onChooseAnother={fn()}
      onOpenBrowserOnly={fn()}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("alert")).toHaveTextContent(
      "did not change it",
    );
  },
};

export const UnsupportedManifest: Story = {
  render: () => (
    <FolderProblemPanel
      problem={{
        subject: "manifest",
        kind: "unsupported",
        folderName: "Archive",
        message:
          'The workspace file in "Archive" was written by a newer version of Glassbox. Glassbox did not open the folder and did not change it. Update Glassbox to open it, or choose another folder.',
        detail:
          ".glassbox/workspace.json has schema 99; this version reads schema 1.",
      }}
      canChooseFolder
      onKeepCurrent={fn()}
      onTryAgain={fn()}
      onChooseAnother={fn()}
      onOpenBrowserOnly={null}
    />
  ),
};
