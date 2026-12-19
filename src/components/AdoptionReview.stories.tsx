// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, item 6)
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { AdoptionReview } from "./AdoptionReview";
import {
  browserCollectionsInventory,
  browserNotesInventory,
  emptyBrowserInventory,
  folderInventory,
  reviewProps,
} from "../test/adoptionFixtures";

const meta = {
  title: "Workspace/AdoptionReview",
  component: AdoptionReview,
  parameters: { layout: "fullscreen" },
  args: {
    ...reviewProps(),
    onDecide: fn(),
    onResolve: fn(),
    onChooseBackup: fn(),
    onConfirm: fn(),
    onCancel: fn(),
    onResume: fn(),
    onDiscard: fn(),
    onOpenWorkspace: fn(),
    onBlockedConfirm: fn(),
  },
} satisfies Meta<typeof AdoptionReview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const UndecidedAndBlocked: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const button = canvas.getByRole("button", {
      name: "Create backup and adopt",
    });
    await expect(button).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button);
    await expect(args.onConfirm).not.toHaveBeenCalled();
    await userEvent.click(
      within(
        canvas.getByRole("group", {
          name: "Where do the browser notes belong?",
        }),
      ).getByRole("radio", { name: "Leave untouched" }),
    );
    await expect(args.onDecide).toHaveBeenCalledWith("browser-notes", "leave");
  },
};

export const ReadyToAdopt: Story = {
  args: {
    decisions: { "browser-notes": "adopt", "browser-collections": "leave" },
    blocks: [],
    backupLocation: "Backups",
  },
  play: async ({ canvasElement, args }) => {
    const button = within(canvasElement).getByRole("button", {
      name: "Create backup and adopt",
    });
    await userEvent.click(button);
    await expect(args.onConfirm).toHaveBeenCalledTimes(1);
  },
};

export const WithConflictsAndCorruptRecords: Story = {
  args: {
    inventories: [
      folderInventory(),
      browserNotesInventory({
        corrupt: [
          {
            sourceId: "browser-notes",
            path: "glassbox.notes.v1[2]",
            reason: "The record has no id.",
          },
        ],
      }),
      browserCollectionsInventory([
        {
          sourceId: "browser-collections",
          fromKind: "collection",
          fromId: "c1",
          missingNoteId: "gone",
          where: "chapterIds[1]",
        },
      ]),
      emptyBrowserInventory("browser-conversations", "Browser conversations"),
    ],
    decisions: { "browser-notes": "adopt" },
    conflicts: [
      {
        id: "note:b1",
        noteId: "b1",
        kind: "note",
        between: ["folder", "browser-notes"],
      },
    ],
    blocks: [
      {
        code: "unresolved-conflict",
        sourceId: "browser-notes",
        message: "Choose what happens to the note that is in both places.",
      },
    ],
  },
};

export const BackupFolderRejected: Story = {
  args: {
    backupError:
      "The backup folder is the workspace folder. Choose a different folder for the backup.",
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("alert")).toHaveTextContent(
      "Choose a different folder",
    );
  },
};

export const InProgress: Story = {
  args: {
    phase: "running",
    decisions: { "browser-notes": "adopt", "browser-collections": "leave" },
    blocks: [],
    backupLocation: "Backups",
    progress: "Backup checked: 14 files. Adopting\u2026",
  },
};

export const Paused: Story = {
  args: {
    phase: "paused",
    blocks: [],
    failure: {
      message:
        "The folder stopped accepting writes. Check that there is free space, then resume.",
      remaining: [
        { id: "op1", label: "note Reading list", error: "disk full" },
      ],
    },
    backupSummary: {
      name: "glassbox-backup-2026-03-01",
      checkedAt: "2026-03-01 09:14",
      fileCount: 14,
    },
  },
};

export const Complete: Story = {
  args: {
    phase: "complete",
    blocks: [],
    progress: "Workspace ready. Original sources were kept.",
    accounting: { adopted: 3, deferred: 1, blocked: 0 },
  },
};

export const OpenOnly: Story = {
  args: {
    mode: "open-only",
    decisions: { "browser-notes": "leave", "browser-collections": "leave" },
    blocks: [],
  },
};
