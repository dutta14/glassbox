import { describe, expect, it } from "vitest";
import { stem } from "../../engine/tokenize";
import { embedFake, FAKE_CONCEPTS, fakeEmbedder } from "./fake";
import { cosine } from "./types";

const norm = (v: Float32Array) => Math.sqrt(cosine(v, v));

describe("fake-hash-v1", () => {
  it("gives the same vector for the same text every time", async () => {
    const [a, b] = await fakeEmbedder.embed([
      "I handed the report to a colleague",
      "I handed the report to a colleague",
    ]);
    expect([...a]).toEqual([...b]);
    expect(a).toHaveLength(fakeEmbedder.dimensions);
  });

  it("returns unit vectors for text with content words", () => {
    expect(norm(embedFake("the quarterly budget review"))).toBeCloseTo(1, 6);
  });

  it("returns the zero vector for empty or stop-word-only text", () => {
    expect(norm(embedFake(""))).toBe(0);
    expect(norm(embedFake("the and of"))).toBe(0);
    expect(cosine(embedFake(""), embedFake("budget"))).toBe(0);
  });

  it("places a paraphrase that shares no words near its passage", () => {
    expect(FAKE_CONCEPTS.get(stem("delegate"))).toBe("C:delegate");
    const passage = embedFake("delegate");
    expect(cosine(passage, embedFake("colleague"))).toBeCloseTo(1, 6);
    expect(cosine(passage, embedFake("weather"))).toBeLessThan(0.35);
  });
});

describe("the test fetch guard", () => {
  it("refuses any request for model assets", async () => {
    await expect(
      fetch("https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/x"),
    ).rejects.toThrow("Tests must not download model assets");
    await expect(fetch("/semantic/models/x.onnx")).rejects.toThrow(
      "Tests must not download model assets",
    );
  });
});
