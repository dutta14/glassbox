// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D6, D7)
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";
import { DocumentProblems } from "./DocumentProblems";

const meta = {
  title: "Dialogs/DocumentProblems",
  component: DocumentProblems,
  parameters: { layout: "fullscreen" },
  args: {
    report: {
      files: [
        {
          path: "broken.md",
          noteId: "doc-2",
          problems: [
            {
              message: "Front matter is not closed.",
              location: "line 1, column 1",
            },
          ],
        },
        {
          path: "torn.md",
          noteId: null,
          problems: [
            {
              message: "This file is not supported UTF-8 Markdown",
              location: "byte 3",
            },
          ],
        },
      ],
      otherIgnored: 2,
      notice: null,
    },
    onOpen: fn(),
    onClose: fn(),
  },
} satisfies Meta<typeof DocumentProblems>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args }) => {
    await screen.findByRole("dialog", { name: "Files that need attention" });
    await userEvent.click(
      screen.getByRole("button", { name: "Open broken.md" }),
    );
    await expect(args.onOpen).toHaveBeenCalledWith("doc-2");
  },
};

export const ClosedWithEscape: Story = {
  play: async ({ args }) => {
    await screen.findByRole("dialog");
    await userEvent.keyboard("{Escape}");
    await expect(args.onClose).toHaveBeenCalledTimes(1);
  },
};

export const RegistryNotice: Story = {
  args: {
    report: {
      files: [],
      otherIgnored: 0,
      notice: "Document ids couldn't be saved. They may change next time.",
    },
  },
};
