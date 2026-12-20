// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (Validation, Storybook)
import type { Meta, StoryObj } from "@storybook/react-vite";
import { MemoryRouter } from "react-router-dom";
import { expect, fn, userEvent, within } from "storybook/test";
import ExplorePage from "./ExplorePage";
import { createIndex } from "../../engine/router";
import { EXPLORE_COPY as C } from "../../engine/exploreCopy";
import type { Book, Note } from "../../types";

/* Every story runs the real Explore engine over a small archive; only the URL
   changes, because the URL is the Explore state. */

const note = (
  id: string,
  title: string,
  body: string,
  createdAt: string,
  extra: Partial<Note> = {},
): Note => ({
  id,
  title,
  body,
  tags: ["work"],
  createdAt,
  updatedAt: createdAt,
  ...extra,
});

const notes: Note[] = [
  note(
    "a",
    "Standup",
    "Asking for help early saved the release. I said I was stuck on the migration and two people offered to pair that afternoon.",
    "2019-06-01T12:00:00Z",
  ),
  note(
    "b",
    "Retro",
    "We kept asking for help in the retro until it became a habit rather than an admission.",
    "2020-06-01T12:00:00Z",
  ),
  note(
    "c",
    "Offsite",
    "Asking for help across teams is still slow; the request sits in a queue for a week.",
    "2021-03-01T12:00:00Z",
  ),
  note(
    "d",
    "Fragment",
    "Asking for help, a fragment without a date.",
    "2026-01-10T12:00:00Z",
    { dateUnknown: true },
  ),
  note("e", "Bread", "Sourdough starter notes.", "2020-02-01T12:00:00Z", {
    tags: [],
  }),
];

const books: Book[] = [
  {
    id: "book-work",
    title: "Work journal",
    chapterIds: ["b"],
    createdAt: "2019-01-01T00:00:00Z",
    updatedAt: "2019-01-01T00:00:00Z",
  },
];

const index = createIndex(notes);
const AT = encodeURIComponent("2026-03-14T12:00:00.000Z");
const at = (query: string) => `/explore?${query}&tz=UTC&at=${AT}`;

const meta = {
  title: "Explore/ExplorePage",
  component: ExplorePage,
  parameters: { layout: "padded", route: at("topic=asking+for+help") },
  decorators: [
    (Story, { parameters }) => (
      <MemoryRouter initialEntries={[parameters.route as string]}>
        <Story />
      </MemoryRouter>
    ),
  ],
  args: {
    notes,
    books,
    getIndex: () => index,
    records: () => undefined,
    authorship: new Map(),
    ready: true,
    onOpenNote: fn(),
  },
} satisfies Meta<typeof ExplorePage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NoTopic: Story = {
  parameters: { route: "/explore" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("heading", { name: C.titleEmpty, level: 1 }),
    ).toBeVisible();
  },
};

/* No date constraint: the undated note stays in, labelled Unknown. */
export const WithUnknown: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText(C.basisUnknown("Source created")),
    ).toBeVisible();
  },
};

export const DatedRange: Story = {
  parameters: {
    route: at("topic=asking+for+help&from=2019-01-01&to=2021-12-31"),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole("link", {
        name: C.missingLink("Source created"),
      }),
    ).toBeVisible();
  },
};

export const DatedRangeDark: Story = {
  ...DatedRange,
  globals: { theme: "dark" },
};

export const MissingView: Story = {
  parameters: {
    route: at(
      "topic=asking+for+help&from=2019-01-01&to=2021-12-31&view=missing",
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole("button", { name: C.backToDated }),
    ).toBeVisible();
  },
};

export const Empty: Story = {
  parameters: {
    route: at("topic=asking+for+help&from=2024-01-01&to=2024-12-31"),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    /* The first is on screen; the second is the live announcement. */
    const [shown] = await canvas.findAllByText(C.empty);
    await expect(shown).toBeVisible();
  },
};

export const InvalidRange: Story = {
  parameters: {
    route: at("topic=asking+for+help&from=2022-01-01&to=2019-12-31"),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      (await canvas.findAllByText(C.invalidRange)).length,
    ).toBeGreaterThan(0);
  },
};

export const InvalidOnApply: Story = {
  ...DatedRange,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const from = await canvas.findByLabelText(C.from);
    await userEvent.clear(from);
    await userEvent.type(from, "2022-01-01");
    await userEvent.click(canvas.getByRole("button", { name: C.apply }));
    await expect(canvas.getByLabelText(C.to)).toHaveAccessibleDescription(
      C.invalidRange,
    );
  },
};

export const ComparePeriods: Story = {
  parameters: {
    route: at("topic=asking+for+help&a=2019-01-01..2019-12-31&b=2020-01-01.."),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(C.noOverlap)).toBeVisible();
  },
};

export const CompareOverlapping: Story = {
  parameters: {
    route: at(
      "topic=asking+for+help&a=2019-01-01..2020-12-31&b=2020-01-01..2021-12-31",
    ),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/^Periods overlap: /)).toBeVisible();
  },
};

export const CompareDark: Story = {
  ...CompareOverlapping,
  globals: { theme: "dark" },
};

/* Nothing here has a published date, so that basis is off with its reason. */
export const DisabledBasis: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const basis = await canvas.findByRole("combobox", { name: C.basis });
    await expect(
      within(basis).getByRole("option", { name: C.bases.published }),
    ).toBeDisabled();
    await expect(basis).toHaveAccessibleDescription(
      expect.stringContaining(C.basisDisabled.published),
    );
  },
};
