import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { ChatMessage } from "./ChatMessage";
import { createIndex, route } from "../engine/router";
import { COPY } from "../engine/copy";
import type { Answer, Note } from "../types";

/* Every answer here comes from the real router over a small archive, so the
   stories show what the engine decides rather than a hand-made shape. */

const clock = { now: new Date("2026-03-14T12:00:00Z"), timeZone: "UTC" };

const note = (
  id: string,
  title: string,
  body: string,
  createdAt: string,
): Note => ({ id, title, body, tags: [], createdAt, updatedAt: createdAt });

const notes: Note[] = [
  note(
    "job",
    "Work",
    "I left Amazon in 2019 after six years on the Alexa team, mostly because the reorg moved me away from the work I cared about. The new group wanted a platform team, and I wanted to keep shipping things people used.",
    "2026-02-10T10:00:00Z",
  ),
  note(
    "parcel",
    "Errands",
    "The Amazon package was waiting at the pickup locker by the station, so I collected it on the way home.",
    "2026-03-11T10:00:00Z",
  ),
  note(
    "pg",
    "Postgres tuning",
    "Postgres vacuum settings need tuning before the next import, or the table bloats again.",
    "2026-03-12T10:00:00Z",
  ),
];

const index = createIndex(notes);
const ask = (raw: string): Answer => route(raw, notes, index, clock);

const message = (answer: Answer) => ({
  id: "m1",
  role: "assistant" as const,
  text: answer.text,
  answer,
  createdAt: clock.now.toISOString(),
});

const meta = {
  title: "Ask/ChatMessage",
  component: ChatMessage,
  parameters: { layout: "padded" },
  decorators: [
    (Story) => (
      <ul style={{ listStyle: "none", margin: 0, padding: 0, maxWidth: 640 }}>
        <Story />
      </ul>
    ),
  ],
  args: {
    message: message(ask("postgres vacuum")),
    userQuery: "postgres vacuum",
    notes,
    onJumpToNote: fn(),
    onSearchAgain: fn(),
    onSearchMeaning: fn(),
    onHelp: fn(),
  },
} satisfies Meta<typeof ChatMessage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MatchingPassages: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(COPY.matchingPassages)).toBeInTheDocument();
    await userEvent.click(
      canvas.getByRole("button", { name: COPY.searchAgain }),
    );
    await expect(args.onSearchAgain).toHaveBeenCalledWith("postgres vacuum");
  },
};

export const WhyTheseAppearedOpen: Story = {
  args: { defaultReasoningExpanded: true },
};

export const ClarifyMeaning: Story = {
  args: {
    message: message(ask("Why did I leave Amazon?")),
    userQuery: "Why did I leave Amazon?",
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("heading", { name: COPY.clarifyHeading }),
    ).toBeInTheDocument();
    const [meaning] = canvas.getAllByRole("button", {
      name: COPY.searchThisMeaning,
    });
    await userEvent.click(meaning);
    await expect(args.onSearchMeaning).toHaveBeenCalledTimes(1);
  },
};

export const ClarifyDate: Story = {
  args: {
    message: message(ask("postgres the other day")),
    userQuery: "postgres the other day",
  },
};

export const NoMatch: Story = {
  args: {
    message: message(ask("quarterly revenue forecast")),
    userQuery: "quarterly revenue forecast",
  },
};

export const List: Story = {
  args: {
    message: message(ask("notes from this month")),
    userQuery: "notes from this month",
  },
};

export const Help: Story = {
  args: { message: message(ask("help")), userQuery: "help" },
};

/* A conversation saved before result kinds existed: no kind, no decisions,
   a confidence on the trace. It still renders as a matching passage. */
export const LegacySavedAnswer: Story = {
  args: {
    message: message({
      text: "Postgres vacuum settings need tuning before the next import, or the table bloats again.",
      sources: [
        {
          noteId: "pg",
          noteTitle: "Postgres tuning",
          position: 0,
          text: "Postgres vacuum settings need tuning before the next import, or the table bloats again.",
          score: 0.52,
          matchedTerms: ["postgr", "vacuum"],
          coverage: 1,
        },
      ],
      trace: {
        intent: "search",
        confidence: 0.52,
        queryTerms: ["postgr", "vacuum"],
        candidatesConsidered: 3,
        results: [],
        reason: "quoted the highest scoring passage",
      },
    }),
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.textContent).not.toMatch(/confidence|\d+%/i);
  },
};
