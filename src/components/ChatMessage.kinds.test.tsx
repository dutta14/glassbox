import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChatMessage } from "./ChatMessage";
import { createIndex, route } from "../engine/router";
import { COPY } from "../engine/copy";
import type { Answer, ChatMessage as ChatMessageType, Note } from "../types";

/**
 * Each result kind the engine decides is rendered by its own heading, so the
 * reader can tell passages from a question back from nothing found. Answers
 * come from the real router, so a change in either half shows up here.
 */

const clock = { now: new Date("2026-03-14T12:00:00Z"), timeZone: "UTC" };

const note = (id: string, title: string, body: string): Note => ({
  id,
  title,
  body,
  tags: [],
  createdAt: "2026-02-01T10:00:00.000Z",
  updatedAt: "2026-02-01T10:00:00.000Z",
});

const notes = [
  note(
    "job",
    "Work",
    "I left Amazon in 2019 after six years on the Alexa team, mostly because the reorg moved me away from the work I cared about.",
  ),
  note(
    "parcel",
    "Errands",
    "The Amazon package was waiting at the pickup locker by the station, so I collected it on the way home.",
  ),
  note("pg", "Postgres tuning", "Postgres vacuum settings need tuning."),
];

const ask = (raw: string): Answer =>
  route(raw, notes, createIndex(notes), clock);

const asMessage = (answer: Answer): ChatMessageType => ({
  id: "m1",
  role: "assistant",
  text: answer.text,
  answer,
  createdAt: clock.now.toISOString(),
});

const renderAnswer = (
  answer: Answer,
  raw: string,
  handlers: Partial<{
    onJumpToNote: (id: string) => void;
    onSearchAgain: (raw: string) => void;
    onSearchMeaning: (raw: string, terms: string[]) => void;
    onHelp: () => void;
  }> = {},
) =>
  render(
    <ul>
      <ChatMessage
        message={asMessage(answer)}
        userQuery={raw}
        notes={notes}
        onJumpToNote={handlers.onJumpToNote ?? vi.fn()}
        onSearchAgain={handlers.onSearchAgain ?? vi.fn()}
        onSearchMeaning={handlers.onSearchMeaning ?? vi.fn()}
        onHelp={handlers.onHelp ?? vi.fn()}
        defaultReasoningExpanded
      />
    </ul>,
  );

describe("ChatMessage result kinds", () => {
  it("heads matching passages as Matching passages", () => {
    renderAnswer(ask("postgres vacuum"), "postgres vacuum");
    expect(screen.getByText(COPY.matchingPassages)).toBeInTheDocument();
    expect(screen.getByRole("blockquote")).toHaveTextContent(
      "Postgres vacuum settings need tuning.",
    );
  });

  it("asks which meaning was intended, with both passages and no answer", () => {
    renderAnswer(ask("Why did I leave Amazon?"), "Why did I leave Amazon?");
    expect(
      screen.getByText(
        `${COPY.matchingPassages} · ${COPY.clarificationNeeded}`,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: COPY.clarifyHeading }),
    ).toBeInTheDocument();
    expect(screen.getByText(COPY.clarifyBody)).toBeInTheDocument();
    const quotes = screen.getAllByRole("blockquote");
    expect(quotes).toHaveLength(2);
  });

  it("names the scope when nothing matched", () => {
    renderAnswer(
      ask("quarterly revenue forecast"),
      "quarterly revenue forecast",
    );
    expect(screen.getByText(COPY.notFound)).toBeInTheDocument();
    expect(screen.queryByRole("blockquote")).toBeNull();
  });

  it("names a date phrase it could not read", () => {
    renderAnswer(ask("postgres the other day"), "postgres the other day");
    expect(
      screen.getByText(COPY.clarifyDate("the other day")),
    ).toBeInTheDocument();
  });

  it.each([
    ["postgres vacuum"],
    ["Why did I leave Amazon?"],
    ["quarterly revenue forecast"],
  ])('shows no confidence, score or percentage text for "%s"', (raw) => {
    const { container } = renderAnswer(ask(raw), raw);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/confidence/i);
    expect(text).not.toMatch(/\d+%/);
    expect(text).not.toMatch(/\b0\.\d{2}\b/);
    expect(text).not.toMatch(/High|Medium|Low/);
    for (const el of container.querySelectorAll("[aria-label]")) {
      expect(el.getAttribute("aria-label")).not.toMatch(/confidence|score|%/i);
    }
  });
});

describe("ChatMessage actions", () => {
  it("opens only the source with Open source", async () => {
    const onJumpToNote = vi.fn();
    const onSearchMeaning = vi.fn();
    renderAnswer(ask("Why did I leave Amazon?"), "Why did I leave Amazon?", {
      onJumpToNote,
      onSearchMeaning,
    });
    const [first] = screen.getAllByRole("button", { name: COPY.openSource });
    await userEvent.setup().click(first);
    expect(onJumpToNote).toHaveBeenCalledTimes(1);
    expect(onSearchMeaning).not.toHaveBeenCalled();
  });

  it("reruns the same question with that passage's words from Search this meaning", async () => {
    const onSearchMeaning = vi.fn();
    const onJumpToNote = vi.fn();
    renderAnswer(ask("Why did I leave Amazon?"), "Why did I leave Amazon?", {
      onSearchMeaning,
      onJumpToNote,
    });
    const card = [...document.querySelectorAll<HTMLElement>(".cand-card")].find(
      (li) => li.textContent?.includes("Work"),
    );
    await userEvent
      .setup()
      .click(
        within(card!).getByRole("button", { name: COPY.searchThisMeaning }),
      );
    expect(onSearchMeaning).toHaveBeenCalledTimes(1);
    const [raw, terms] = onSearchMeaning.mock.calls[0];
    expect(raw).toBe("Why did I leave Amazon?");
    expect(terms.length).toBeGreaterThan(0);
    expect(terms.length).toBeLessThanOrEqual(3);
    expect(onJumpToNote).not.toHaveBeenCalled();
  });

  it("offers Search this meaning only when asking which meaning", () => {
    renderAnswer(ask("postgres vacuum"), "postgres vacuum");
    expect(
      screen.queryByRole("button", { name: COPY.searchThisMeaning }),
    ).toBeNull();
  });

  it("hands the original question to Search again", async () => {
    const onSearchAgain = vi.fn();
    renderAnswer(ask("postgres vacuum"), "postgres vacuum", { onSearchAgain });
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: COPY.searchAgain }));
    expect(onSearchAgain).toHaveBeenCalledWith("postgres vacuum");
  });

  it("dispatches Help", async () => {
    const onHelp = vi.fn();
    renderAnswer(ask("postgres vacuum"), "postgres vacuum", { onHelp });
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: COPY.helpAction }));
    expect(onHelp).toHaveBeenCalledTimes(1);
  });
});

describe("Why these appeared", () => {
  it("separates matched terms, provenance and limitations", () => {
    renderAnswer(ask("postgres vacuum"), "postgres vacuum");
    const panel = screen.getByRole("group", { name: COPY.whyTheseAppeared });
    for (const name of [
      "Matched terms",
      "Source provenance",
      "Known limitations",
    ])
      expect(within(panel).getByRole("heading", { name })).toBeInTheDocument();
    expect(panel).toHaveTextContent(COPY.keywordDisclaimer);
    expect(panel).toHaveTextContent(COPY.poolLimit);
    expect(panel).toHaveTextContent(COPY.authorshipLimit);
    expect(panel).toHaveTextContent(/Postgres tuning · created/);
  });
});

describe("legacy saved answers", () => {
  const legacy: Answer = {
    text: "Postgres vacuum settings need tuning.",
    sources: [
      {
        noteId: "pg",
        noteTitle: "Postgres tuning",
        position: 0,
        text: "Postgres vacuum settings need tuning.",
        score: 0.52,
        matchedTerms: ["postgr"],
        coverage: 1,
      },
    ],
    trace: {
      intent: "search",
      confidence: 0.52,
      queryTerms: ["postgr"],
      candidatesConsidered: 3,
      results: [],
      reason: "quoted the highest scoring passage",
    },
  };

  it("renders a saved answer with a source as a matching passage", () => {
    renderAnswer(legacy, "postgres");
    expect(screen.getByText(COPY.matchingPassages)).toBeInTheDocument();
    expect(screen.getByRole("blockquote")).toHaveTextContent(legacy.text);
    expect(
      screen.getByRole("button", { name: COPY.whyTheseAppeared }),
    ).toBeInTheDocument();
  });

  /* Saved answers kept the whole top-5 pool in sources. Rank 1 passed the
     gate; 2 repeats its note; 3 to 5 fail on score or coverage. */
  const pooled: Answer = {
    ...legacy,
    sources: [
      legacy.sources[0],
      { ...legacy.sources[0], position: 1, text: "Vacuum again later." },
      {
        noteId: "job",
        noteTitle: "Work",
        position: 0,
        text: notes[0].body,
        score: 0.05,
        matchedTerms: ["postgr"],
        coverage: 1,
      },
      {
        noteId: "parcel",
        noteTitle: "Errands",
        position: 0,
        text: notes[1].body,
        score: 0.4,
        matchedTerms: ["postgr"],
        coverage: 0.25,
      },
      {
        noteId: "ghost",
        noteTitle: "Gone",
        position: 0,
        text: "Something else entirely.",
        score: 0.01,
        matchedTerms: [],
        coverage: 0,
      },
    ],
  };

  it("shows only the saved sources that pass the gate, one per note", () => {
    renderAnswer(pooled, "postgres");
    const quotes = screen.getAllByRole("blockquote");
    expect(quotes).toHaveLength(1);
    expect(quotes[0]).toHaveTextContent(legacy.text);
    const cards = document.querySelectorAll(".cand-card");
    expect(cards).toHaveLength(1);
    expect(cards[0]).not.toHaveTextContent(/Work|Errands|Gone|Vacuum again/);
  });

  it("renders a saved answer whose sources all fail the gate as its text, not as passages", () => {
    const failing: Answer = {
      ...pooled,
      text: "I couldn't find a strong match.",
      sources: pooled.sources.slice(2),
    };
    renderAnswer(failing, "postgres");
    expect(
      screen.getByText("I couldn't find a strong match."),
    ).toBeInTheDocument();
    expect(screen.queryByText(COPY.matchingPassages)).toBeNull();
    expect(document.querySelectorAll(".cand-card")).toHaveLength(0);
  });

  it("renders a saved answer without a source as its text", () => {
    renderAnswer({ ...legacy, text: "Nothing here.", sources: [] }, "postgres");
    expect(screen.getByText("Nothing here.")).toBeInTheDocument();
    expect(screen.queryByText(COPY.matchingPassages)).toBeNull();
  });
});
