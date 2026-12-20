import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ChatMessage } from "./ChatMessage";
import type {
  Answer,
  ChatMessage as ChatMessageType,
  Note,
  ScoredChunk,
} from "../types";

/**
 * The assistant message follows the mockup's reading order: the heading line,
 * then the passage, then "Why these appeared", then Search again and Help.
 *
 * DOM order is the screen reader reading order, so a silent reorder changes
 * what is announced first after an answer is appended to the log. The
 * passage comes first because it is what was asked for; the explanation of
 * why it appeared is there for whoever wants it.
 */

const iso = "2026-01-01T00:00:00.000Z";

const mkChunk = (): ScoredChunk => ({
  noteId: "n1",
  noteTitle: "Postgres tuning",
  position: 0,
  text: "shared_buffers should be 25% of RAM.",
  score: 0.42,
  matchedTerms: ["postgres"],
  coverage: 0.75,
});

const mkAnswer = (): Answer => {
  const source = mkChunk();
  return {
    text: source.text,
    sources: [source],
    trace: {
      intent: "search",
      confidence: 0.42,
      queryTerms: ["postgres"],
      candidatesConsidered: 3,
      results: [source],
      reason: "quoted the highest scoring passage",
    },
  };
};

const notes: Note[] = [
  {
    id: "n1",
    title: "Postgres tuning",
    body: "shared_buffers should be 25% of RAM.",
    tags: [],
    createdAt: iso,
    updatedAt: iso,
  },
];

const renderMessage = () => {
  const message: ChatMessageType = {
    id: "m1",
    role: "assistant",
    text: mkAnswer().text,
    answer: mkAnswer(),
    createdAt: iso,
  };
  return render(
    <ChatMessage
      message={message}
      userQuery="postgres tuning"
      notes={notes}
      onJumpToNote={vi.fn()}
    />,
  );
};

describe("assistant message layout order", () => {
  it("renders the Matching passages heading before the quoted passage", () => {
    renderMessage();

    const heading = screen.getByText("Matching passages");
    const quote = screen.getByRole("blockquote");

    const position = heading.compareDocumentPosition(quote);
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("renders Why these appeared after the quoted passage", () => {
    renderMessage();

    const quote = screen.getByRole("blockquote");
    const summary = screen.getByRole("button", { name: "Why these appeared" });

    const position = quote.compareDocumentPosition(summary);
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('renders the "Open source" action after the quoted passage', () => {
    renderMessage();

    const quote = screen.getByRole("blockquote");
    const open = screen.getByRole("button", { name: "Open source" });

    const position = quote.compareDocumentPosition(open);
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
