import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { ChatPanel } from "./ChatPanel";
import { createIndex, route } from "../engine/router";
import { COPY } from "../engine/copy";
import type { RequestScope } from "../engine/request";
import type { ChatMessage as ChatMessageType, Note } from "../types";

/**
 * The scope bar, Search again, Search this meaning and the live region, as
 * the pane wires them. A small harness plays the part of App: it routes each
 * question with the scope ChatPanel hands it and appends the answer.
 */

const clock = { now: new Date("2026-03-14T12:00:00Z"), timeZone: "UTC" };

const note = (
  id: string,
  title: string,
  body: string,
  createdAt: string,
): Note => ({
  id,
  title,
  body,
  tags: [],
  createdAt,
  updatedAt: createdAt,
});

const notes = [
  note(
    "job",
    "Work",
    "I left Amazon in 2019 after six years on the Alexa team, mostly because the reorg moved me away from the work I cared about.",
    "2026-03-10T10:00:00Z",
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
    "Postgres vacuum settings need tuning.",
    "2026-03-12T10:00:00Z",
  ),
];

const Harness = ({
  onSubmitSpy,
}: {
  onSubmitSpy?: (text: string, scope: RequestScope) => void;
}) => {
  const [messages, setMessages] = useState<ChatMessageType[]>([]);
  const submit = (text: string, scope: RequestScope) => {
    onSubmitSpy?.(text, scope);
    const answer = route(text, notes, createIndex(notes), clock, scope);
    setMessages((m) => [
      ...m,
      { id: `u${m.length}`, role: "user", text, createdAt: "" },
      {
        id: `a${m.length}`,
        role: "assistant",
        text: answer.text,
        answer,
        createdAt: "",
      },
    ]);
  };
  return (
    <ChatPanel
      messages={messages}
      notes={notes}
      onSubmit={submit}
      onJumpToNote={vi.fn()}
      onExamplePrompt={submit}
      isFirstAssistantMessage={() => false}
    />
  );
};

const input = () => screen.getByRole("textbox", { name: "Ask a question" });

const askQuestion = async (
  user: ReturnType<typeof userEvent.setup>,
  text: string,
) => {
  await user.click(input());
  await user.type(input(), text);
  await user.keyboard("{Enter}");
};

describe("ChatPanel scope and actions", () => {
  it("states the engine under the input", () => {
    render(<Harness />);
    expect(screen.getByText(COPY.engineFooter)).toBeInTheDocument();
  });

  it("announces a clarification through the pane's live region", async () => {
    const user = userEvent.setup();
    const { container } = render(<Harness />);
    await askQuestion(user, "Why did I leave Amazon?");
    const live = container.querySelector('[aria-live="polite"]');
    expect(live).toHaveTextContent(COPY.clarifyHeading);
    expect(live).toHaveTextContent("2 passages share your words.");
  });

  it("announces matching passages by source", async () => {
    const user = userEvent.setup();
    const { container } = render(<Harness />);
    await askQuestion(user, "postgres vacuum");
    expect(container.querySelector('[aria-live="polite"]')).toHaveTextContent(
      "Matching passages from Postgres tuning.",
    );
  });

  it("restores the question, focused with the caret at the end, on Search again", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await askQuestion(user, "postgres vacuum");
    expect(input()).toHaveValue("");
    await user.click(screen.getByRole("button", { name: COPY.searchAgain }));
    const box = input() as HTMLTextAreaElement;
    expect(box).toHaveValue("postgres vacuum");
    expect(box).toHaveFocus();
    expect(box.selectionStart).toBe("postgres vacuum".length);
  });

  it("adds a meaning chip, reruns the question, and focuses the input on Search this meaning", async () => {
    const spy = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSubmitSpy={spy} />);
    await askQuestion(user, "Why did I leave Amazon?");
    const [meaning] = screen.getAllByRole("button", {
      name: COPY.searchThisMeaning,
    });
    await user.click(meaning);
    expect(spy).toHaveBeenCalledTimes(2);
    const [raw, scope] = spy.mock.calls[1];
    expect(raw).toBe("Why did I leave Amazon?");
    expect(scope.contextTerms.length).toBeGreaterThan(0);
    expect(
      screen.getByText(COPY.scopeMeaning(scope.contextTerms.join(", "))),
    ).toBeInTheDocument();
    expect(input()).toHaveFocus();
  });

  it("removes the meaning chip and moves focus to the input", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await askQuestion(user, "Why did I leave Amazon?");
    await user.click(
      screen.getAllByRole("button", { name: COPY.searchThisMeaning })[0],
    );
    const remove = screen.getByRole("button", { name: /^Remove Meaning: / });
    await user.click(remove);
    expect(screen.queryByText(/^Meaning: /)).toBeNull();
    expect(input()).toHaveFocus();
  });

  it("shows the interval a date phrase resolved to as a chip", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await askQuestion(user, "postgres recently");
    expect(screen.getByText(/^Recently: /)).toBeInTheDocument();
  });

  it("removes a date phrase chip by putting the question back without its date", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await askQuestion(user, "postgres recently");
    await user.click(
      screen.getByRole("button", { name: /^Remove Recently: / }),
    );
    expect(screen.queryByText(/^Recently: /)).toBeNull();
    expect(input()).toHaveValue("postgres");
    expect(input()).toHaveFocus();
  });

  it("applies From and To to the next question, and clearing both removes the filter", async () => {
    const spy = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSubmitSpy={spy} />);
    await user.click(screen.getByRole("button", { name: COPY.scopeDates }));
    const from = screen.getByLabelText(COPY.scopeFrom);
    const to = screen.getByLabelText(COPY.scopeTo);
    act(() => {
      from.focus();
    });
    await user.type(from, "2026-03-11");
    await user.type(to, "2026-03-12");
    const chip = screen.getByRole("button", { name: /^Remove Mar 11/ });
    expect(chip).toBeInTheDocument();

    await askQuestion(user, "amazon");
    expect(spy.mock.calls[0][1]).toMatchObject({
      from: "2026-03-11",
      to: "2026-03-12",
    });

    await user.click(screen.getByRole("button", { name: /^Remove Mar 11/ }));
    expect(screen.getByLabelText(COPY.scopeFrom)).toHaveValue("");
    expect(screen.getByLabelText(COPY.scopeTo)).toHaveValue("");
    expect(input()).toHaveFocus();
  });

  it("runs an example question within the dates the scope bar shows", async () => {
    const spy = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSubmitSpy={spy} />);
    await user.click(screen.getByRole("button", { name: COPY.scopeDates }));
    await user.type(screen.getByLabelText(COPY.scopeFrom), "2026-03-11");
    await user.click(
      screen.getByRole("button", { name: "What did I write about postgres?" }),
    );
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]).toEqual([
      "What did I write about postgres?",
      { from: "2026-03-11", to: null, contextTerms: [] },
    ]);
  });
});
