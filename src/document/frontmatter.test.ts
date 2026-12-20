import { describe, it, expect } from "vitest";
import { parseLooseFrontMatter } from "./frontmatter";

const parse = (...lines: string[]) => parseLooseFrontMatter(lines.join("\n"));

describe("parseLooseFrontMatter", () => {
  it("reads plain, quoted and single-quoted scalars", () => {
    const { fields, issues } = parse(
      "title: Harbour: a memory",
      'subtitle: "Quoted \\"inner\\""',
      "note: 'It''s fine'",
    );
    expect(issues).toEqual([]);
    expect(fields.title.value).toBe("Harbour: a memory");
    expect(fields.subtitle.value).toBe('Quoted "inner"');
    expect(fields.note.value).toBe("It's fine");
  });

  it("reads JSON arrays, flow lists and block lists", () => {
    const { fields, issues } = parse(
      'tags: ["one", "two"]',
      "keywords: [three, 'four']",
      "authors:",
      "  - Ana",
      "  - Ben",
    );
    expect(issues).toEqual([]);
    expect(fields.tags.value).toEqual(["one", "two"]);
    expect(fields.keywords.value).toEqual(["three", "four"]);
    expect(fields.authors.value).toEqual(["Ana", "Ben"]);
  });

  it("lowercases keys and records the file line of each", () => {
    const { fields } = parse("Title: X", "", "Date: 2019-11-06");
    expect(fields.title).toEqual({ value: "X", line: 2 });
    expect(fields.date.line).toBe(4);
  });

  it("reports a block scalar as one issue with its file line and ignores the field", () => {
    const { fields, issues } = parse(
      "title: Kept",
      "draft: |",
      "  line one",
      "  line two",
      "tags: [a]",
    );
    expect(issues).toEqual(['Line 3 not understood: "draft: |"']);
    expect(fields.draft).toBeUndefined();
    expect(fields.tags.value).toEqual(["a"]);
  });

  it("reports nested maps, anchors, aliases and inline maps", () => {
    const { issues } = parse(
      "meta:",
      "  author: Ana",
      "base: &anchor x",
      "copy: *anchor",
      "inline: {a: 1}",
    );
    expect(issues).toHaveLength(4);
    expect(issues[0]).toBe('Line 2 not understood: "meta:"');
  });

  it("keeps the first of two duplicate keys and says so", () => {
    const { fields, issues } = parse("title: First", "title: Second");
    expect(fields.title.value).toBe("First");
    expect(issues).toEqual([
      'Line 3: "title" repeats an earlier key, so the first value was kept',
    ]);
  });

  it("reports a line that is not a key at all, and a broken quote", () => {
    const { issues } = parse("just some words", 'title: "unterminated');
    expect(issues).toEqual([
      'Line 2 not understood: "just some words"',
      'Line 3 not understood: "title: \\"unterminated"',
    ]);
  });

  it("never throws on arbitrary input", () => {
    for (const block of ["", ":", "- a", "[", "a: [", "  :  ", "\u0000: x"]) {
      expect(() => parseLooseFrontMatter(block)).not.toThrow();
    }
  });
});
