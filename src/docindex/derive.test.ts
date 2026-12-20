// Contract: specs/roadmap-architecture/editor-03-document-index.md (D5, D6, D13)
import { describe, expect, it, vi } from "vitest";
import * as headings from "../document/headings";
import { newNote } from "../storage/notes";
import { folderNote } from "../test/indexFixtures";
import { deriveRow, isRow, keyOf, recordRevision, revisionOf } from "./derive";
import { EXTRACTOR_VERSION, type Row } from "./types";

const FILE = [
  "---",
  "title: Plans",
  "aliases: [Roadmap, roadmap, ' Q3 ']",
  "tags: [work]",
  "---",
  "",
  "# Overview",
  "See [[Budget#Totals|money]] and [risks](risks.md#top). #planning",
  "",
  "## Overview",
].join("\n");

describe("deriveRow", () => {
  it("derives a folder document's row with positions in the whole file", () => {
    const note = folderNote("plans.md", FILE, "n1");
    const row = deriveRow(note, keyOf(note), "r1") as Row;
    expect(row).toMatchObject({
      key: "plans.md",
      noteId: "n1",
      path: "plans.md",
      revision: "r1",
      extractor: EXTRACTOR_VERSION,
      title: "Plans",
      aliases: ["Roadmap", "roadmap", "Q3"],
      frontMatterTags: ["work"],
      // The rail's bodyTags rule, unchanged (O5): it reads `#Totals` too.
      bodyTags: ["totals", "top", "planning"],
    });
    expect(row.headings).toEqual([
      {
        text: "Overview",
        level: 1,
        line: 7,
        offset: FILE.indexOf("# Overview"),
        slug: "overview",
      },
      {
        text: "Overview",
        level: 2,
        line: 10,
        offset: FILE.indexOf("## Overview"),
        slug: "overview-1",
      },
    ]);
    expect(row.links).toEqual([
      {
        kind: "wikilink",
        target: "Budget",
        fragment: "Totals",
        alias: "money",
        line: 8,
      },
      {
        kind: "markdown",
        target: "risks.md",
        fragment: "top",
        alias: "risks",
        line: 8,
      },
    ]);
    expect(row.truncated).toBeUndefined();
  });

  it("accepts aliases written as a single string", () => {
    const note = folderNote("a.md", "---\naliases: Only one\n---\nbody");
    expect((deriveRow(note, "a.md", "r") as Row).aliases).toEqual(["Only one"]);
  });

  it("falls back to the first heading, then the file stem, for the title", () => {
    const withHeading = folderNote("x.md", "# From heading\n");
    const bare = folderNote("Stem name.md", "just text\n");
    expect((deriveRow(withHeading, "x.md", "r") as Row).title).toBe(
      "From heading",
    );
    expect((deriveRow(bare, "Stem name.md", "r") as Row).title).toBe(
      "Stem name",
    );
  });

  it("derives a browser record from its body alone", () => {
    const note = newNote({
      id: "b1",
      title: "Saved title",
      body: "---\n# Not front matter\n[[Link]]",
      tags: ["one", "two"],
    });
    const row = deriveRow(note, keyOf(note), recordRevision(note)) as Row;
    expect(row.key).toBe("record:b1");
    expect(row.path).toBeNull();
    expect(row.title).toBe("Saved title");
    expect(row.frontMatterTags).toEqual(["one", "two"]);
    expect(row.headings.map((h) => [h.text, h.line])).toEqual([
      ["Not front matter", 2],
    ]);
    expect(row.links.map((l) => l.target)).toEqual(["Link"]);
  });

  it("never stores body text", () => {
    const secret = "a sentence only the body contains";
    const note = folderNote("s.md", `# Heading\n\n${secret}\n`);
    expect(JSON.stringify(deriveRow(note, "s.md", "r"))).not.toContain(secret);
  });

  it("reports an unclosed front matter block as front-matter", () => {
    const note = folderNote("u.md", "---\ntitle: never closed\n# Body");
    expect(deriveRow(note, "u.md", "r")).toEqual({
      key: "u.md",
      path: "u.md",
      reason: "front-matter",
      revision: "r",
      extractor: EXTRACTOR_VERSION,
    });
  });

  it("reports an extractor exception as derive-failed for that document only", () => {
    const spy = vi.spyOn(headings, "collectHeadings").mockImplementation(() => {
      throw new Error("boom");
    });
    try {
      const note = folderNote("f.md", "# x");
      const result = deriveRow(note, "f.md", "r");
      expect(isRow(result)).toBe(false);
      expect(result).toMatchObject({ reason: "derive-failed", revision: "r" });
    } finally {
      spy.mockRestore();
    }
  });

  it("marks a row past the heading bound as truncated, not as not indexed", () => {
    const body = Array.from(
      { length: headings.MAX_HEADINGS + 1 },
      (_, i) => `# H${i}`,
    ).join("\n");
    const row = deriveRow(newNote({ id: "t", body }), "record:t", "r") as Row;
    expect(row.headings).toHaveLength(headings.MAX_HEADINGS);
    expect(row.truncated).toBe(true);
  });
});

describe("revisions (D6, O3)", () => {
  it("uses the file revision for a folder document", () => {
    const note = folderNote("a.md", "# A");
    expect(revisionOf(note)).toBe(note.source?.revision);
    expect(revisionOf(note, "reported")).toBe("reported");
  });

  it("fingerprints a browser record's title, tags and body", () => {
    const note = newNote({ id: "b", title: "T", body: "body", tags: ["x"] });
    const base = recordRevision(note);
    expect(recordRevision({ ...note })).toBe(base);
    expect(recordRevision({ ...note, title: "U" })).not.toBe(base);
    expect(recordRevision({ ...note, tags: ["y"] })).not.toBe(base);
    expect(recordRevision({ ...note, body: "other" })).not.toBe(base);
    expect(recordRevision({ ...note, updatedAt: "later" })).toBe(base);
  });
});
