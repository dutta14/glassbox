// Contract: specs/roadmap-architecture/editor-03-document-index.md (D2, D3, O1)
import { describe, expect, it } from "vitest";
import type { Heading as MdHeading, Root } from "mdast";
import { toString } from "mdast-util-to-string";
import {
  assignSlugs,
  collectHeadings,
  extractHeadings,
  headingSlug,
} from "./headings";
import { HEADING_FIXTURES } from "./headings.fixtures";
import { parseMarkdown } from "./render/parse";
import { firstHeading, resolveTitle } from "./title";

const pairs = (text: string): [number, string][] =>
  extractHeadings(text).map((h) => [h.level, h.text]);

describe("extractHeadings", () => {
  it.each(HEADING_FIXTURES)("$name", ({ text, headings }) => {
    expect(pairs(text)).toEqual(headings);
  });

  it("reports 1-based lines and offsets relative to the full text, front matter included", () => {
    const text = "---\ntitle: x\n---\n\n# One\n\nTwo\n---";
    const [one, two] = extractHeadings(text);
    expect(one).toMatchObject({ line: 5, offset: text.indexOf("# One") });
    expect(two).toMatchObject({ line: 7, offset: text.indexOf("Two") });
  });

  it("reports lines and offsets without front matter", () => {
    const text = "intro\n\n## Two";
    expect(extractHeadings(text)[0]).toMatchObject({
      line: 3,
      offset: text.indexOf("## Two"),
    });
  });

  it("keeps CRLF offsets in the text it was given", () => {
    const text = "a\r\n\r\n# B";
    expect(extractHeadings(text)[0]).toMatchObject({
      line: 3,
      offset: text.indexOf("# B"),
    });
  });

  it("treats an unclosed front matter block as body", () => {
    expect(pairs("---\n# Visible")).toEqual([[1, "Visible"]]);
  });

  it("stops at the limit and says it was truncated", () => {
    const text = Array.from({ length: 5 }, (_, i) => `# H${i}`).join("\n");
    const { headings, truncated } = collectHeadings(text, { limit: 3 });
    expect(headings).toHaveLength(3);
    expect(truncated).toBe(true);
    expect(collectHeadings(text, { limit: 5 }).truncated).toBe(false);
  });
});

/* R1: the reader's parser and the index's scanner read the same headings. */
describe("renderer parity", () => {
  const rootHeadings = (tree: Root): [number, string][] =>
    tree.children
      .filter((node): node is MdHeading => node.type === "heading")
      .map((node) => [node.depth, toString(node).trim()]);

  it.each(HEADING_FIXTURES.filter((f) => !f.frontMatter))(
    "$name",
    ({ text, headings }) => {
      expect(rootHeadings(parseMarkdown(text))).toEqual(headings);
    },
  );
});

describe("headingSlug", () => {
  it.each([
    ["Observations", "observations"],
    ["Hello, World!", "hello-world"],
    ["A  B", "a--b"],
    ["already-hyphen - ated", "already-hyphen---ated"],
    ["snake_case stays", "snake_case-stays"],
    ["Café Ünïcode 日本語", "café-ünïcode-日本語"],
    ["Cafe\u0301", "café"],
    ["v2.0 (beta)", "v20-beta"],
    ["???", ""],
  ])("%s → %s", (text, slug) => {
    expect(headingSlug(text)).toBe(slug);
  });
});

describe("assignSlugs", () => {
  const slugs = (...texts: string[]) =>
    assignSlugs(texts.map((text) => ({ text }))).map((h) => h.slug);

  it("dedupes in document order with -1, -2", () => {
    expect(slugs("Observations", "Observations", "Observations")).toEqual([
      "observations",
      "observations-1",
      "observations-2",
    ]);
  });

  it("skips a suffix a literal heading already took", () => {
    expect(slugs("Observations", "Observations-1", "Observations")).toEqual([
      "observations",
      "observations-1",
      "observations-2",
    ]);
  });

  it("gives an empty heading no slug and consumes no suffix", () => {
    expect(slugs("", "Notes", "!!", "Notes")).toEqual([
      null,
      "notes",
      null,
      "notes-1",
    ]);
  });
});

describe("firstHeading on the shared scanner (O1)", () => {
  it.each([
    ["# Title\nbody", "Title"],
    ["Title\n=====", "Title"],
    ["## Sub\n# Main", "Main"],
    ["```\n# no\n```\n# yes", "yes"],
    ["#\n# Real", "Real"],
    ["Under\n---\n# H1", "H1"],
  ])("%j → %s", (body, title) => {
    expect(firstHeading(body)).toBe(title);
  });

  /* The titles that change with O1, written down (Build notes). */
  it.each([
    ["a heading inside a list continuation", "- item\n\n  # Inside\n"],
    ["a heading inside a multi-line HTML block", "<div>\n# Inside\n</div>\n"],
    ["a setext underline under a lazy quote line", "> q\nInside\n===\n"],
  ])("no longer takes %s as the title", (_, body) => {
    expect(firstHeading(body)).toBeNull();
    expect(resolveTitle(null, body, "stem").title).toBe("stem");
  });

  it("now takes a setext title whose text starts with inline HTML", () => {
    expect(firstHeading("<span>T</span>\n===")).toBe("<span>T</span>");
  });
});
