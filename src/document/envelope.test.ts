// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D1, D2, D3, Validation)
import { describe, expect, it } from "vitest";
import {
  bytesFingerprint,
  decodeDocument,
  noteFromEnvelope,
  readEnvelope,
} from "./envelope";
import { serialiseDocument } from "./write";
import { serialiseNote } from "../storage/markdown";

const encoder = new TextEncoder();

const bytesOf = (input: string | Uint8Array): Uint8Array =>
  typeof input === "string" ? encoder.encode(input) : input;

const load = (path: string, input: string | Uint8Array) => {
  const bytes = bytesOf(input);
  const decoded = decodeDocument(bytes);
  if (!decoded.ok) throw new Error("not UTF-8");
  return readEnvelope(path, decoded.text, decoded.bom, bytesFingerprint(bytes));
};

/** Parse, then write back with the body unchanged. */
const roundTrip = (path: string, input: string | Uint8Array): Uint8Array => {
  const envelope = load(path, input);
  return encoder.encode(serialiseDocument(envelope, envelope.body));
};

const RIVER =
  "\ufeff---\r\n" +
  "# kept as a comment\r\n" +
  "mood: quiet\r\n" +
  "published: 2019-04-02\r\n" +
  "custom:\r\n" +
  "  nested: true\r\n" +
  "---\r\n" +
  "\r\n" +
  "# The river\r\n" +
  "\r\n" +
  "It ran *fast* that spring.\r\n";

describe("golden bytes: parse then serialise with the body unchanged", () => {
  const cases: [string, string, string | Uint8Array][] = [
    ["BOM, CRLF, an H1 and custom YAML", "river.md", RIVER],
    ["a single paragraph, no front matter", "one.md", "Just a line.\n"],
    ["no trailing newline", "bare.md", "No newline at the end"],
    ["several blank lines", "gaps.md", "A\n\n\n\nB\n\n\n"],
    [
      "comments, unknown keys and dates in the YAML",
      "yaml.md",
      "---\n# note to self\nweather: rain\ndate: 2020-01-05\ntags: [a, b]\n---\nBody #tag\n",
    ],
    [
      "a legacy Glassbox file",
      "legacy-slug.md",
      serialiseNote({
        id: "n1",
        title: "Old note",
        body: "Line one\n\nLine two",
        tags: ["walks"],
        createdAt: "2021-01-01T00:00:00.000Z",
        updatedAt: "2021-01-02T00:00:00.000Z",
        format: "verse",
      }),
    ],
    ["mixed newlines", "mixed.md", "one\r\ntwo\nthree\r\n"],
    ["an empty file", "empty.md", ""],
    ["front matter only", "fm.md", "---\ntitle: Only\n---\n"],
    ["unclosed front matter", "open.md", "---\ntitle: never closed\nbody"],
  ];

  it.each(cases)("%s", (_name, path, input) => {
    expect(roundTrip(path, input)).toEqual(bytesOf(input));
  });
});

describe("body edits change only the body bytes", () => {
  it("keeps the BOM, front matter, gap, CRLF and final newline", () => {
    const envelope = load("river.md", RIVER);
    const next = envelope.body.replace("fast", "slow");
    const written = serialiseDocument(envelope, next);
    expect(written).toBe(RIVER.replace("fast", "slow"));
  });

  it("writes LF for a mixed file once its body changes", () => {
    const envelope = load("mixed.md", "one\r\ntwo\nthree\r\n");
    expect(serialiseDocument(envelope, `${envelope.body}\nfour`)).toBe(
      "one\ntwo\nthree\nfour\n",
    );
  });

  it("does not add a final newline the file never had", () => {
    const envelope = load("bare.md", "No newline");
    expect(serialiseDocument(envelope, "Changed")).toBe("Changed");
  });
});

describe("envelope fields", () => {
  it("reads a plain file as a markdown document with locked metadata", () => {
    const envelope = load("plain.md", "Hello\n");
    expect(envelope.kind).toBe("markdown");
    expect(envelope.declaredId).toBeNull();
    const note = noteFromEnvelope(envelope, "id-1", "registry", 0);
    expect(note.source?.metadataLocked).toBe(true);
    expect(note.source?.path).toBe("plain.md");
  });

  it("reads a strict legacy file as glassbox with its title, tags and format", () => {
    const text = serialiseNote({
      id: "n1",
      title: "Old",
      body: "a poem",
      tags: ["x"],
      createdAt: "2021-01-01T00:00:00.000Z",
      updatedAt: "2021-01-02T00:00:00.000Z",
      format: "verse",
    });
    const envelope = load("old.md", text);
    expect(envelope.kind).toBe("glassbox");
    const note = noteFromEnvelope(envelope, "n1", "source", 0);
    expect(note.title).toBe("Old");
    expect(note.format).toBe("verse");
    expect(note.tags).toEqual(["x"]);
    expect(note.source?.metadataLocked).toBe(false);
  });

  it("treats a BOM file as markdown even when it looks like a Glassbox note", () => {
    const text = serialiseNote({
      id: "n1",
      title: "Old",
      body: "b",
      tags: [],
      createdAt: "2021-01-01T00:00:00.000Z",
      updatedAt: "2021-01-02T00:00:00.000Z",
    });
    expect(load("bom.md", `\ufeff${text}`).kind).toBe("markdown");
  });

  it("carries front matter tags, body hashtags, exclusion and ai-generated", () => {
    const envelope = load(
      "t.md",
      "---\ntags: [walks]\nexclude: true\nai-generated: true\n---\nA #river note\n",
    );
    expect(envelope.meta.tags).toEqual(
      expect.arrayContaining(["walks", "river", "no-ask", "ai-generated"]),
    );
    expect(envelope.meta.authorship).toBe("other");
  });

  it("reads declared owner authorship and never assumes it", () => {
    expect(load("a.md", "---\nauthorship: owner\n---\nx").meta.authorship).toBe(
      "owner",
    );
    expect(load("b.md", "x").meta.authorship).toBeNull();
  });

  it("uses a source date and marks a dateless document as date unknown", () => {
    const dated = noteFromEnvelope(
      load("d.md", "---\npublished: 2019-04-02\n---\nx"),
      "d",
      "registry",
      Date.UTC(2024, 0, 1),
    );
    expect(dated.createdAt.startsWith("2019-04-02")).toBe(true);
    expect(dated.dateUnknown).toBeFalsy();

    const undated = noteFromEnvelope(
      load("u.md", "x"),
      "u",
      "registry",
      Date.UTC(2024, 0, 1),
    );
    expect(undated.dateUnknown).toBe(true);
    expect(undated.createdAt).toBe(
      new Date(Date.UTC(2024, 0, 1)).toISOString(),
    );
  });

  it("records each front-matter date by its declared kind, leaving createdAt as it was (AI 04)", () => {
    const note = noteFromEnvelope(
      load(
        "t.md",
        "---\npublished: 2019-04-02\ncreated: 2018-01-05T09:30:00Z\nupdated: nope\n---\nx",
      ),
      "t",
      "registry",
      Date.UTC(2024, 0, 1),
    );
    expect(
      note.source?.sourceDates?.map(({ type, precision }) => ({
        type,
        precision,
      })),
    ).toEqual([
      { type: "published", precision: "day" },
      { type: "created", precision: "instant" },
    ]);
    expect(note.createdAt.startsWith("2019-04-02")).toBe(true);
  });

  it("records no typed dates for a document without any", () => {
    const note = noteFromEnvelope(load("u.md", "x"), "u", "registry", 0);
    expect(note.source?.sourceDates).toBeUndefined();
  });

  it("uses a declared id and records where it came from", () => {
    const envelope = load("i.md", "---\nid: abc\n---\nx");
    expect(envelope.declaredId).toBe("abc");
  });
});

describe("decoding", () => {
  it("reports the byte offset of the first invalid UTF-8 byte", () => {
    const bytes = new Uint8Array([0x61, 0x62, 0xc3, 0x28, 0x63]);
    expect(decodeDocument(bytes)).toEqual({ ok: false, byteOffset: 2 });
  });

  it("strips the BOM from the text and remembers it", () => {
    const decoded = decodeDocument(encoder.encode("\ufeffhi"));
    expect(decoded).toEqual({ ok: true, text: "hi", bom: true });
  });

  it("fingerprints bytes so a one-byte change is seen", () => {
    expect(bytesFingerprint(encoder.encode("abc"))).not.toBe(
      bytesFingerprint(encoder.encode("abd")),
    );
  });
});

describe("title precedence (criterion 3)", () => {
  const title = (text: string, path = "stem-name.md") => {
    const envelope = load(path, text);
    return [envelope.title, envelope.titleSource] as const;
  };

  it("uses a non-blank front matter title", () => {
    expect(title("---\ntitle: Declared\n---\n# Heading")).toEqual([
      "Declared",
      "front matter",
    ]);
  });

  it('falls through an empty title: ""', () => {
    expect(title('---\ntitle: ""\n---\n# Heading')).toEqual([
      "Heading",
      "first heading",
    ]);
  });

  it("falls through title: null with a diagnostic", () => {
    const envelope = load("n.md", "---\ntitle: null\n---\n# Heading");
    expect(envelope.title).toBe("Heading");
    expect(envelope.diagnostics.map((d) => d.code)).toContain("title-not-text");
  });

  it("falls through title: 3 with a diagnostic", () => {
    const envelope = load("n.md", "---\ntitle: 3\n---\nno heading");
    expect(envelope.title).toBe("n");
    expect(envelope.titleSource).toBe("file name");
    expect(envelope.diagnostics.map((d) => d.code)).toContain("title-not-text");
  });

  it("takes the first of two H1s", () => {
    expect(title("# First\n\n# Second")).toEqual(["First", "first heading"]);
  });

  it("ignores a heading inside a fence", () => {
    expect(title("```\n# not a title\n```\n\n# Real")).toEqual([
      "Real",
      "first heading",
    ]);
  });

  it("reads a setext H1", () => {
    expect(title("Setext title\n===\n\nBody")).toEqual([
      "Setext title",
      "first heading",
    ]);
  });

  it("flattens inline markup in the heading", () => {
    expect(title("# A *quiet* [river](x.md) &amp; `code`")).toEqual([
      "A quiet river & code",
      "first heading",
    ]);
  });

  it("falls back to the file name stem, then Untitled document", () => {
    expect(title("No headings here", "Field Notes.MD")).toEqual([
      "Field Notes",
      "file name",
    ]);
    expect(title("No headings here", ".md")).toEqual([
      "Untitled document",
      "untitled",
    ]);
  });

  it("never writes the title into the body", () => {
    const envelope = load("x.md", "# Heading\n\nBody\n");
    expect(serialiseDocument(envelope, envelope.body)).toBe(
      "# Heading\n\nBody\n",
    );
  });
});

describe("YAML that cannot be read safely (criterion 6)", () => {
  const codes = (text: string) =>
    load("y.md", text).diagnostics.map((d) => d.code);

  it.each([
    [
      "duplicate keys",
      "---\na: 1\na: 2\n---\nbody",
      "front-matter-duplicate-key",
    ],
    ["anchors", "---\na: &x 1\nb: *x\n---\nbody", "front-matter-partial"],
    ["tags", "---\na: !!str 1\n---\nbody", "front-matter-partial"],
    ["nested maps", "---\na:\n  b: 1\n---\nbody", "front-matter-partial"],
    ["block scalars", "---\na: |\n  line\n---\nbody", "front-matter-partial"],
    ["an unclosed block", "---\na: 1\nbody", "front-matter-unclosed"],
  ])("%s give a diagnostic", (_name, text, code) => {
    expect(codes(text)).toContain(code);
  });

  it("bounds the size of the block", () => {
    const big = `---\n${"k: v\n".repeat(20_000)}---\nbody`;
    expect(codes(big)).toContain("front-matter-too-large");
  });

  it("keeps the body readable and the source unchanged", () => {
    const text = "---\na: 1\na: 2\n---\nStill here\n";
    const envelope = load("y.md", text);
    expect(envelope.body).toBe("Still here");
    expect(serialiseDocument(envelope, envelope.body)).toBe(text);
  });
});
