import { describe, expect, it } from "vitest";
import { decide, eligibleByNote, excerptOf } from "./select";
import type { ScoredChunk } from "../types";

const filler = (n: number) =>
  Array.from({ length: n }, (_, i) => `word${i}`).join(" ");

describe("excerptOf", () => {
  it("returns a short passage whole, with no ellipsis flags", () => {
    expect(excerptOf("Postgres vacuum.", ["postgr"])).toEqual({
      text: "Postgres vacuum.",
      before: false,
      after: false,
    });
  });

  it("cuts a contiguous slice of the original text on word boundaries", () => {
    const text = `${filler(60)} the Amazon reorg moved me ${filler(60)}`;
    const excerpt = excerptOf(text, ["amazon"]);
    expect(text).toContain(excerpt.text);
    expect(excerpt.text).toContain("Amazon");
    expect(excerpt.text.length).toBeLessThanOrEqual(180);
    expect(excerpt.text).toMatch(/^\S/);
    expect(excerpt.text).toMatch(/\S$/);
    const start = text.indexOf(excerpt.text);
    expect(start === 0 || text[start - 1] === " ").toBe(true);
    expect(excerpt.before).toBe(true);
    expect(excerpt.after).toBe(true);
  });

  it("starts at the beginning when no shared word is found", () => {
    const text = filler(80);
    const excerpt = excerptOf(text, ["absent"]);
    expect(text.startsWith(excerpt.text)).toBe(true);
    expect(excerpt.before).toBe(false);
    expect(excerpt.after).toBe(true);
  });
});

const result = (
  noteId: string,
  position: number,
  score: number,
  coverage: number,
): ScoredChunk => ({
  noteId,
  noteTitle: noteId,
  position,
  text: `${noteId} ${position}`,
  score,
  matchedTerms: ["x"],
  coverage,
});

describe("decide and eligibleByNote", () => {
  it("judges each candidate on its own, so a rejected leader does not sink the rest", () => {
    const decisions = decide([
      result("a", 0, 0.5, 0.2),
      result("b", 0, 0.3, 1),
    ]);
    expect(decisions[0].eligible).toBe(false);
    expect(decisions[0].rejections).toContain("coverage-below-threshold");
    expect(decisions[1].eligible).toBe(true);
    expect(eligibleByNote(decisions, 3).map((d) => d.chunk.noteId)).toEqual([
      "b",
    ]);
  });

  it("keeps one passage per note, up to the limit", () => {
    const decisions = decide([
      result("a", 0, 0.5, 1),
      result("a", 1, 0.4, 1),
      result("b", 0, 0.3, 1),
      result("c", 0, 0.3, 1),
    ]);
    expect(
      eligibleByNote(decisions, 2).map((d) => [
        d.chunk.noteId,
        d.chunk.position,
      ]),
    ).toEqual([
      ["a", 0],
      ["b", 0],
    ]);
  });
});
