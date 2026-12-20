import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CandidateRow } from "./CandidateRow";
import type { CandidateDecision, ScoredChunk } from "../types";

/**
 * Each row in "Why these appeared" says how a candidate matched in words:
 * rank, title, a qualitative term-match label or the reasons it was set
 * aside, and how many of the question's words it shares. It never shows a
 * score, a percentage or a bar, because those read as a probability that the
 * passage is right.
 */

const mkCandidate = (over: Partial<ScoredChunk> = {}): ScoredChunk => ({
  noteId: "n1",
  noteTitle: "Postgres tuning",
  position: 0,
  text: "shared_buffers should be 25% of RAM.",
  score: 0.4235,
  matchedTerms: ["postgr", "tune"],
  coverage: 0.67,
  ...over,
});

const mkDecision = (
  chunk: ScoredChunk = mkCandidate(),
  over: Partial<CandidateDecision> = {},
): CandidateDecision => ({
  chunk,
  rank: 1,
  scorePass: true,
  coveragePass: true,
  eligible: true,
  rejections: [],
  ...over,
});

const renderRow = (decision: CandidateDecision, onOpen = vi.fn()) =>
  render(
    <ol>
      <CandidateRow decision={decision} totalTerms={3} onOpen={onOpen} />
    </ol>,
  );

describe("CandidateRow", () => {
  it("labels an eligible strong candidate as a strong term match", () => {
    renderRow(mkDecision());
    expect(screen.getByText("Strong term match")).toBeInTheDocument();
  });

  it("labels an eligible mid-strength candidate as a partial term match", () => {
    renderRow(mkDecision(mkCandidate({ score: 0.3, coverage: 0.5 })));
    expect(screen.getByText("Partial term match")).toBeInTheDocument();
  });

  it("names the reason a candidate was set aside", () => {
    renderRow(
      mkDecision(mkCandidate({ coverage: 0.33, matchedTerms: ["postgr"] }), {
        eligible: false,
        coveragePass: false,
        rejections: ["coverage-below-threshold"],
      }),
    );
    expect(
      screen.getByText("Set aside: Too few of your words"),
    ).toBeInTheDocument();
  });

  it("names a weak match when the score fails the gate", () => {
    renderRow(
      mkDecision(mkCandidate({ score: 0.1 }), {
        eligible: false,
        scorePass: false,
        rejections: ["score-below-threshold"],
      }),
    );
    expect(screen.getByText("Set aside: Weak term match")).toBeInTheDocument();
  });

  it("says how many of the question's words the passage shares", () => {
    renderRow(mkDecision());
    expect(screen.getByText("Shares 2 of 3 words")).toBeInTheDocument();
  });

  it("shows no score, percentage, bar or confidence wording", () => {
    const { container } = renderRow(mkDecision());
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/0\.42|\d+%\s*match|confidence/i);
    expect(container.querySelector(".candidate__bar")).toBeNull();
    expect(screen.getByRole("button")).not.toHaveAccessibleName(
      /score|confidence|\d+%\s*match/i,
    );
  });

  it("renders the rank and the source note title", () => {
    renderRow(mkDecision(mkCandidate(), { rank: 3 }));
    expect(screen.getByText("#3")).toBeInTheDocument();
    expect(screen.getByText("Postgres tuning")).toBeInTheDocument();
  });

  it('renders "Untitled note" when the candidate has an empty title', () => {
    renderRow(mkDecision(mkCandidate({ noteTitle: "   " })));
    expect(screen.getByText("Untitled note")).toBeInTheDocument();
  });

  it("truncates the snippet to at most 140 characters with an ellipsis", () => {
    const { container } = renderRow(
      mkDecision(mkCandidate({ text: "a".repeat(500) })),
    );
    const text =
      container.querySelector(".candidate__snippet")?.textContent ?? "";
    expect(text.length).toBeLessThanOrEqual(140);
    expect(text.endsWith("…")).toBe(true);
  });

  it("names the button by its visible text, so the label matches what is shown", () => {
    renderRow(mkDecision(mkCandidate(), { rank: 2 }));
    const button = screen.getByRole("button");
    expect(button).not.toHaveAttribute("aria-label");
    expect(button).toHaveAccessibleName(
      /^#2\s*Postgres tuning\s*Strong term match\s*Shares 2 of 3 words/,
    );
  });

  it("calls onOpen once when the row is clicked", async () => {
    const onOpen = vi.fn();
    renderRow(mkDecision(), onOpen);
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: /Postgres tuning/ }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
