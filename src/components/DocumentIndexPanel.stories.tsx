// Contract: specs/roadmap-architecture/editor-03-document-index.md (D16, D17)
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, userEvent } from "storybook/test";
import { DocumentIndexPanelView } from "./DocumentIndexPanel";
import { INDEX_COPY } from "./documentIndexCopy";

const ready = {
  state: "ready",
  done: 1840,
  total: 1840,
  notIndexed: 0,
  rebuilding: false,
  durable: true,
} as const;

const meta = {
  title: "Settings/DocumentIndexPanel",
  component: DocumentIndexPanelView,
  args: {
    status: ready,
    notIndexed: [],
    excluded: [],
    onRebuild: fn(),
    onCancelRebuild: fn(),
    onSaveExcluded: fn(),
  },
} satisfies Meta<typeof DocumentIndexPanelView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const ReadyWithNotIndexed: Story = {
  args: {
    status: { ...ready, total: 1842, done: 1842, notIndexed: 2 },
    notIndexed: [
      { key: "exports/huge.md", path: "exports/huge.md", reason: "too-large" },
      { key: "notes/open.md", path: "notes/open.md", reason: "front-matter" },
    ],
    excluded: ["drafts/", "archive/2019/"],
  },
};

export const Building: Story = {
  args: { status: { ...ready, state: "building", done: 612 } },
  play: async () => {
    await expect(
      screen.getByRole("progressbar", {
        name: "Indexing 612 of 1,840 documents",
      }),
    ).toBeVisible();
  },
};

export const Rebuilding: Story = {
  args: { status: { ...ready, state: "building", done: 90, rebuilding: true } },
};

export const Stale: Story = {
  args: { status: { ...ready, state: "stale", done: 1838 } },
};

export const MemoryOnly: Story = {
  args: { status: { ...ready, state: "memory-only", durable: false } },
};

export const ConfirmOpen: Story = {
  play: async ({ args }) => {
    await userEvent.click(
      screen.getByRole("button", { name: INDEX_COPY.rebuild }),
    );
    await expect(
      screen.getByRole("button", { name: INDEX_COPY.rebuild }),
    ).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect(
      screen.queryByRole("group", { name: INDEX_COPY.confirm }),
    ).toBeNull();
    await expect(args.onRebuild).not.toHaveBeenCalled();
  },
};

export const Narrow: Story = {
  ...ReadyWithNotIndexed,
  decorators: [
    (Story) => (
      <div style={{ width: 320 }}>
        <Story />
      </div>
    ),
  ],
};

export const Dark: Story = {
  ...ReadyWithNotIndexed,
  globals: { theme: "dark" },
};

export const BuildingDark: Story = {
  args: { status: { ...ready, state: "building", done: 612 } },
  globals: { theme: "dark" },
};
