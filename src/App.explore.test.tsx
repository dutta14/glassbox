// Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (Validation, App-level)
import { beforeEach, describe, expect, it } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { AppReady } from "./App";
import { COPY } from "./engine/copy";
import { EXPLORE_COPY as C } from "./engine/exploreCopy";
import type { Note } from "./types";
import type { BookStore, ConversationStore, NotesStore } from "./storage/types";

const mk = (
  id: string,
  title: string,
  body: string,
  createdAt: string,
  extra: Partial<Note> = {},
): Note => ({
  id,
  title,
  body,
  tags: [],
  createdAt,
  updatedAt: createdAt,
  ...extra,
});

const NOTES: Note[] = [
  mk(
    "w19",
    "Standup",
    "Asking for help early saved the release.",
    "2019-06-01T12:00:00.000Z",
    { tags: ["work"] },
  ),
  mk(
    "w20",
    "Retro",
    "We kept asking for help in the retro.",
    "2020-06-01T12:00:00.000Z",
    { tags: ["work"] },
  ),
  mk(
    "w22",
    "Later",
    "Asking for help is easier now.",
    "2022-06-01T12:00:00.000Z",
    { tags: ["work"] },
  ),
  mk(
    "undated",
    "Fragment",
    "Asking for help, a fragment.",
    "2026-01-10T12:00:00.000Z",
    { tags: ["work"], dateUnknown: true },
  ),
  mk(
    "gen",
    "Generated",
    "Asking for help, written by a model.",
    "2020-01-01T12:00:00.000Z",
    { tags: ["work", "ai-generated"] },
  ),
  mk("f1", "Bread", "Sourdough starter notes.", "2020-02-01T12:00:00.000Z"),
  mk("f2", "Bus", "The bus was late again.", "2020-03-01T12:00:00.000Z"),
  mk("f3", "Garden", "Tomatoes in spring.", "2020-04-01T12:00:00.000Z"),
];

const notesStore = (notes: Note[]): NotesStore => ({
  kind: "local",
  label: "Test",
  isAvailable: () => true,
  async list() {
    return notes;
  },
  async put() {},
  async remove() {},
});

const conversationStore: ConversationStore = {
  kind: "local",
  async list() {
    return { conversations: [], skipped: 0 };
  },
  async put() {},
  async remove() {},
};

const bookStore: BookStore = {
  kind: "local",
  async list() {
    return { books: [], skipped: 0 };
  },
  async put() {},
  async remove() {},
};

/** Where the app is, as text, so a test can say the URL came back exactly. */
const LocationProbe = () => {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{`${pathname}${search}`}</output>;
};
const here = () => screen.getByTestId("location").textContent ?? "";

type Entry = string | { pathname: string; search?: string; state?: unknown };

const renderApp = (at: Entry, notes: Note[] = NOTES) =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <AppReady
        store={notesStore(notes)}
        conversationStore={conversationStore}
        bookStore={bookStore}
        folderState="disconnected"
        folderName={null}
        connectError={null}
        onConnect={() => {}}
        onReconnect={() => {}}
        onDisconnect={() => {}}
      />
      <LocationProbe />
    </MemoryRouter>,
  );

const AT = "2026-03-14T12:00:00.000Z";
const RANGE = `/explore?topic=asking+for+help&from=2019-01-01&to=2021-12-31&basis=created&tz=UTC&at=${encodeURIComponent(AT)}`;

const results = () => screen.findByRole("region", { name: C.resultsHeading });

/** The Explore page itself, so Ask's own From and To stay out of the way. */
const page = () => screen.getByRole("region", { name: /across time$/i });

const cardTitles = (root: HTMLElement): string[] =>
  within(root)
    .queryAllByRole("listitem")
    .map((li) => li.querySelector(".cand-card__title")?.textContent ?? "")
    .filter(Boolean);

describe("Explore in the app", () => {
  beforeEach(() => localStorage.clear());

  it("offers Explore under an Ask answer to the spec example and opens it with the question as editable controls", async () => {
    const user = userEvent.setup();
    renderApp("/");
    await user.click(await screen.findByRole("button", { name: COPY.askOpen }));
    const composer = await screen.findByRole("textbox", { name: /ask/i });
    await user.type(
      composer,
      "What did I write about asking for help between 2019 and 2021, only in work notes?",
    );
    await user.keyboard("{Enter}");

    await user.click(
      await screen.findByRole("link", { name: COPY.explore.offer }),
    );

    const topic = await screen.findByRole("textbox", { name: "Topic" });
    expect(topic).toHaveValue("asking for help");
    expect(within(page()).getByLabelText("From")).toHaveValue("2019-01-01");
    expect(within(page()).getByLabelText("To")).toHaveValue("2021-12-31");
    expect(
      screen.getByRole("button", { name: C.removeTag("work") }),
    ).toBeInTheDocument();
    expect(cardTitles(await results())).toEqual(["Standup", "Retro"]);
  });

  it("shows the error for an inverted range on Apply and leaves the results as they were", async () => {
    const user = userEvent.setup();
    renderApp(RANGE);
    const before = cardTitles(await results());
    expect(before).toEqual(["Standup", "Retro"]);
    const location = here();

    fireEvent.change(within(page()).getByLabelText("From"), {
      target: { value: "2022-01-01" },
    });
    await user.click(screen.getByRole("button", { name: C.apply }));

    await waitFor(() =>
      expect(within(page()).getByLabelText("To")).toHaveAccessibleDescription(
        C.invalidRange,
      ),
    );
    expect(here()).toBe(location);
    expect(cardTitles(await results())).toEqual(before);
  });

  it("enables only the date bases some note has, and says why the others are off", async () => {
    renderApp(RANGE);
    await results();
    const basis = within(page()).getByRole("combobox", { name: C.basis });
    const option = (name: string) =>
      within(basis).getByRole("option", { name }) as HTMLOptionElement;
    expect(option(C.bases.created).disabled).toBe(false);
    expect(option(C.bases.updated).disabled).toBe(false);
    expect(option(C.bases.published).disabled).toBe(true);
    expect(basis).toHaveAccessibleDescription(
      expect.stringContaining(C.basisDisabled.published),
    );
  });

  it("opens the missing-date view and returns to the exact dated URL", async () => {
    const user = userEvent.setup();
    renderApp(RANGE);
    await results();
    const dated = here();

    await user.click(
      screen.getByRole("link", { name: C.missingLink("Source created") }),
    );
    await waitFor(() => expect(here()).toContain("view=missing"));
    expect(cardTitles(await results())).toEqual(["Fragment"]);

    await user.click(screen.getByRole("button", { name: C.backToDated }));
    await waitFor(() => expect(here()).toBe(dated));
    expect(cardTitles(await results())).toEqual(["Standup", "Retro"]);
  });

  it("opens a passage in its note and comes back to the same results with focus on that card", async () => {
    const user = userEvent.setup();
    renderApp(RANGE);
    const list = await results();
    const dated = here();
    const retro = within(list)
      .getAllByRole("listitem")
      .find((li) => li.textContent?.includes("Retro"))!;

    await user.click(
      within(retro).getByRole("button", { name: COPY.openSource }),
    );
    await waitFor(() => expect(here()).toBe("/note/w20?edit=1"));

    const back = await screen.findByRole("button", { name: C.backToResults });
    expect(
      screen.getByRole("region", { name: C.returnRegion }),
    ).toContainElement(back);
    await user.click(back);

    await waitFor(() => expect(here()).toBe(dated));
    await waitFor(() =>
      expect(document.activeElement?.getAttribute("data-open-key")).toMatch(
        /^w20#/,
      ),
    );
  });

  it("says so when the passage changed before it was opened", async () => {
    renderApp({
      pathname: "/note/w20",
      search: "?edit=1",
      state: { exploreReturn: RANGE, focus: "w20#all", stale: true },
    });
    expect(await screen.findByText(C.stale)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: C.backToResults }),
    ).toBeInTheDocument();
  });

  it("never shows a note tagged ai-generated", async () => {
    renderApp(RANGE.replace("from=2019-01-01&to=2021-12-31&", ""));
    const list = await results();
    expect(cardTitles(list)).not.toContain("Generated");
    expect(cardTitles(list)).toContain("Fragment");
  });

  it("renders results for an at at the last representable date instead of crashing", async () => {
    renderApp(
      `/explore?topic=asking+for+help&from=2019-01-01&basis=created&tz=UTC&at=${encodeURIComponent("+275760-09-13T00:00:00.000Z")}`,
    );
    expect(cardTitles(await results())).toEqual(["Standup", "Retro", "Later"]);
  });

  it("builds nothing and asks for a topic when there is none", async () => {
    renderApp("/explore");
    expect(
      await screen.findByRole("heading", { name: C.titleEmpty, level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(C.noTopic).length).toBeGreaterThan(0);
  });
});
