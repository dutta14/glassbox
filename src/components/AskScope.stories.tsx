import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { AskScope } from "./AskScope";
import { COPY } from "../engine/copy";

const meta = {
  title: "Ask/AskScope",
  component: AskScope,
  parameters: { layout: "padded" },
  args: {
    dateChip: null,
    meaningTerms: [],
    onRemoveMeaning: fn(),
    from: null,
    to: null,
    onChangeDates: fn(),
    onFocusInput: fn(),
  },
} satisfies Meta<typeof AskScope>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole("button", { name: COPY.scopeDates });
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByLabelText(COPY.scopeFrom)).toBeVisible();
  },
};

export const DatePhrase: Story = {
  args: {
    dateChip: { label: "Recently: Feb 28 – Mar 14, 2026", onRemove: fn() },
  },
};

export const DateAndMeaning: Story = {
  args: {
    dateChip: { label: "Recently: Feb 28 – Mar 14, 2026", onRemove: fn() },
    meaningTerms: ["reorg", "alexa", "team"],
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole("button", {
        name: COPY.removeScope(COPY.scopeMeaning("reorg, alexa, team")),
      }),
    );
    await expect(args.onRemoveMeaning).toHaveBeenCalledTimes(1);
  },
};

/* A filter already set opens the panel, so the dates in force are visible. */
export const DatesOpen: Story = {
  args: { from: "2026-03-01", to: "2026-03-14" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole("button", { name: COPY.scopeDates });
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByLabelText(COPY.scopeFrom)).toHaveValue(
      "2026-03-01",
    );
  },
};
