// Contract: specs/roadmap-architecture/editor-03-document-index.md (D4)
import { describe, expect, it } from "vitest";
import { extractLinks, type OutgoingLink } from "./linkExtract";

const links = (text: string, frontMatter = false): OutgoingLink[] =>
  extractLinks(text, { frontMatter }).links;

const wiki = (
  target: string,
  fragment: string | null = null,
  alias: string | null = null,
  line = 1,
): OutgoingLink => ({ kind: "wikilink", target, fragment, alias, line });

const md = (
  target: string,
  fragment: string | null,
  alias: string | null,
  line = 1,
): OutgoingLink => ({ kind: "markdown", target, fragment, alias, line });

describe("extractLinks: wikilinks", () => {
  it.each([
    ["[[Target]]", wiki("Target")],
    ["[[Target|Shown]]", wiki("Target", null, "Shown")],
    ["[[Target#Heading]]", wiki("Target", "Heading")],
    ["[[Target#Heading|Shown]]", wiki("Target", "Heading", "Shown")],
    ["[[#Heading]]", wiki("", "Heading")],
    ["[[ spaced  ]]", wiki("spaced")],
  ])("%s", (text, link) => {
    expect(links(text)).toEqual([link]);
  });

  it("records nothing for embeds and block references", () => {
    expect(links("![[Image.png]] [[Note#^block]] ![[Other]]")).toEqual([]);
  });
});

describe("extractLinks: Markdown links", () => {
  it("records relative inline links with fragments and decoded paths", () => {
    expect(
      links("See [the plan](plans/Q3%20plan.md#Risks) and [top](#intro)."),
    ).toEqual([
      md("plans/Q3 plan.md", "Risks", "the plan"),
      md("", "intro", "top"),
    ]);
  });

  it("records angle-bracket destinations and ignores titles", () => {
    expect(links('[a](<my note.md> "Title")')).toEqual([
      md("my note.md", null, "a"),
    ]);
  });

  it("records full, collapsed and shortcut reference links that have a definition", () => {
    const text = [
      "[full][ref] [Ref][] [ref] [missing]",
      "",
      "[ref]: other.md#part",
    ].join("\n");
    expect(links(text)).toEqual([
      md("other.md", "part", "full"),
      md("other.md", "part", "Ref"),
      md("other.md", "part", "ref"),
    ]);
  });

  it("records nothing for external URLs, images, autolinks and protocol-relative links", () => {
    expect(
      links(
        "[web](https://example.com) [mail](mailto:a@b.c) [proto](//cdn/x) ![img](pic.png) <https://auto.link> https://bare.link",
      ),
    ).toEqual([]);
  });

  it("flattens the link text into the alias", () => {
    expect(links("[**bold** `code`](a.md)")).toEqual([
      md("a.md", null, "bold code"),
    ]);
  });

  it("skips escaped brackets", () => {
    expect(links("\\[not](a.md) \\[[not]]")).toEqual([]);
  });
});

describe("extractLinks: what is not a link", () => {
  it("ignores code spans", () => {
    expect(links("`[[no]]` and ``[no](a.md)`` then [[yes]]")).toEqual([
      wiki("yes"),
    ]);
  });

  it("ignores fenced and indented code", () => {
    expect(
      links("```\n[[no]]\n```\n\n    [no](a.md)\n\n~~~\n[[no]]\n~~~\n[[yes]]"),
    ).toEqual([wiki("yes", null, null, 10)]);
  });

  it("ignores a line that opens an HTML comment block, as CommonMark does", () => {
    expect(links("<!-- note --> [[raw]]\n\n[[yes]]")).toEqual([
      wiki("yes", null, null, 3),
    ]);
  });

  it("ignores HTML comments, inline and across lines", () => {
    expect(
      links(
        "a <!-- [[no]] --> [[yes]]\n\ntext <!-- start\n[[no]]\nend --> [[also]]",
      ),
    ).toEqual([wiki("yes"), wiki("also", null, null, 5)]);
  });

  it("ignores front matter and numbers lines from the top of the file", () => {
    expect(links("---\nrelated: '[[no]]'\n---\n[[yes]]", true)).toEqual([
      wiki("yes", null, null, 4),
    ]);
  });

  it("records links in list items and blockquotes", () => {
    expect(links("- [[One]]\n  - [two](two.md)\n> [[Three]]")).toEqual([
      wiki("One"),
      md("two.md", null, "two", 2),
      wiki("Three", null, null, 3),
    ]);
  });
});

describe("extractLinks: bounds", () => {
  it("keeps document order across kinds on one line", () => {
    expect(links("[b](b.md) [[a]]").map((l) => l.target)).toEqual([
      "b.md",
      "a",
    ]);
  });

  it("stops at the limit and says it was truncated", () => {
    const text = Array.from({ length: 6 }, (_, i) => `[[N${i}]]`).join(" ");
    const result = extractLinks(text, { limit: 4 });
    expect(result.links).toHaveLength(4);
    expect(result.truncated).toBe(true);
    expect(extractLinks(text, { limit: 6 }).truncated).toBe(false);
  });
});
