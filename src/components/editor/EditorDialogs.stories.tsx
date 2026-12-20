// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D7, D8, D10, D12)
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";
import EditorDialogs from "./EditorDialogs";

const meta = {
  title: "Dialogs/EditorDialogs",
  component: EditorDialogs,
  parameters: { layout: "fullscreen" },
  args: {
    dialog: { kind: "save", id: "d1", suggested: "map.md", taken: [] },
    onClose: fn(),
    onSubmitName: fn(async () => null),
    onLeaveSave: fn(),
    onLeaveKeepDraft: fn(),
    onReloadKeepDraft: fn(),
    onReloadWithoutDraft: fn(),
  },
} satisfies Meta<typeof EditorDialogs>;

export default meta;
type Story = StoryObj<typeof meta>;

/* Portalled to <body>, so queried through `screen`. */

export const FirstSave: Story = {
  play: async ({ args }) => {
    await screen.findByRole("dialog", { name: "Save document" });
    const field = screen.getByRole("textbox", { name: "File name" });
    await expect(field).toHaveFocus();
    await expect(field).toHaveValue("map.md");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await expect(args.onSubmitName).toHaveBeenCalledWith("map.md");
  },
};

export const NameTaken: Story = {
  args: {
    dialog: { kind: "save", id: "d1", suggested: "map.md", taken: ["map.md"] },
    onSubmitName: fn(async (name: string) =>
      name === "map.md" ? { exists: "map.md" } : null,
    ),
  },
  play: async ({ args }) => {
    await screen.findByRole("dialog", { name: "Save document" });
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const use = await screen.findByRole("button", { name: "Use map-2.md" });
    await expect(
      screen.getByRole("textbox", { name: "File name" }),
    ).toHaveAttribute("aria-invalid", "true");
    await userEvent.click(use);
    await expect(args.onSubmitName).toHaveBeenLastCalledWith("map-2.md");
  },
};

export const Rename: Story = {
  args: {
    dialog: { kind: "rename", id: "d1", current: "map.md", taken: [] },
  },
};

export const Leave: Story = {
  args: { dialog: { kind: "leave", id: "d1", name: "A smaller map" } },
  play: async ({ args }) => {
    await screen.findByRole("alertdialog", {
      name: "Save changes to A smaller map?",
    });
    await expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalledTimes(1);
    await expect(args.onLeaveSave).not.toHaveBeenCalled();
  },
};

export const Reload: Story = {
  args: { dialog: { kind: "reload", id: "d1" } },
  play: async () => {
    await screen.findByRole("alertdialog", {
      name: "Replace your text with the file on disk?",
    });
    await expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  },
};

export const ReviewVersions: Story = {
  args: {
    dialog: {
      kind: "review",
      id: "d1",
      disk: "# A smaller map\n\nChanged somewhere else.\n",
      yours:
        "# A smaller map\n\nThe path behind the station ends at the river.",
    },
  },
};

export const Shortcuts: Story = {
  args: { dialog: { kind: "shortcuts" } },
};
