import { describe, it, expect, afterEach, vi } from "vitest";
import { serialiseNote } from "../storage/markdown";
import { MAX_SOURCE_BYTES, parseSourceDate, readSource } from "./source";

const file = (
  name: string,
  contents: string | Uint8Array<ArrayBuffer>,
  lastModified = Date.UTC(2026, 0, 1),
) => new File([contents], name, { lastModified });

const read = (
  contents: string | Uint8Array<ArrayBuffer>,
  name = "essay.md",
  path?: string,
) => readSource(file(name, contents), path);

describe("readSource: decoding", () => {
  it("removes a byte-order mark and lists it as a conversion", async () => {
    const source = await read("\uFEFF# Title\n\nBody");
    expect(source.body.startsWith("#")).toBe(true);
    expect(source.conversions).toContain("Byte-order mark removed");
  });

  it("converts CRLF and lone CR to LF and lists it", async () => {
    const crlf = await read("---\r\ntitle: A\r\n---\r\n\r\nOne\r\n\r\nTwo");
    expect(crlf.body).toBe("One\n\nTwo");
    expect(crlf.title).toBe("A");
    expect(crlf.conversions).toEqual(["Line endings converted to LF"]);
    const cr = await read("One\rTwo");
    expect(cr.body).toBe("One\nTwo");
  });

  it("never NFC-normalises the body", async () => {
    const nfd = "cafe\u0301";
    const source = await read(nfd);
    expect(source.body).toBe(nfd);
    expect(source.conversions).toEqual([]);
  });

  it("cannot read bytes that are not UTF-8", async () => {
    const source = await read(new Uint8Array([0x23, 0x20, 0xff, 0xfe, 0x41]));
    expect(source.readable).toEqual({ ok: false, reason: "not-utf8" });
    expect(source.bytesFingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it("does not read a file over 5 MB", async () => {
    const big = new File(["x"], "big.md");
    Object.defineProperty(big, "size", { value: MAX_SOURCE_BYTES + 1 });
    const spy = vi.spyOn(big, "arrayBuffer");
    const source = await readSource(big);
    expect(source.readable).toEqual({ ok: false, reason: "too-large" });
    expect(spy).not.toHaveBeenCalled();
  });

  it("reports a file the browser could not read", async () => {
    const broken = file("broken.md", "x");
    broken.arrayBuffer = () => Promise.reject(new Error("gone"));
    expect((await readSource(broken)).readable).toEqual({
      ok: false,
      reason: "unreadable",
    });
  });

  it("does not read a file that is not Markdown", async () => {
    expect((await read("x", "photo.jpg")).readable).toEqual({
      ok: false,
      reason: "not-markdown",
    });
  });

  it("uses the folder-relative path when there is one", async () => {
    expect((await read("x", "a.md", "Archive/2019/a.md")).path).toBe(
      "Archive/2019/a.md",
    );
    expect((await read("x", "a.md")).path).toBe("a.md");
  });

  it("keeps the file date but never uses it as the source date", async () => {
    const source = await read("# Undated\n\nText");
    expect(source.fileModified).toBe("2026-01-01T00:00:00.000Z");
    expect(source.sourceDate).toBeNull();
  });
});

describe("readSource: front matter", () => {
  it("reads title, dates, tags, authors, authorship and quotation", async () => {
    const source = await read(
      [
        "---",
        "title: The harbour",
        "date: 2019-11-06",
        "updated: 2020-01-02",
        "tags: [essays, Sea]",
        "author: Anindya Dutta",
        "authorship: owner",
        "source: Letters, vol. 2",
        "series: unknown keys stay raw",
        "---",
        "",
        "Body.",
      ].join("\n"),
    );
    expect(source.frontMatterState).toBe("parsed");
    expect(source.title).toBe("The harbour");
    expect(source.titleOrigin).toBe("front matter");
    expect(source.sourceDate).toMatchObject({
      type: "published",
      origin: "front matter",
      precision: "day",
    });
    expect(source.otherDates).toHaveLength(1);
    expect(source.otherDates[0].type).toBe("modified");
    expect(source.tags).toEqual(["essays", "sea"]);
    expect(source.declaredAuthors).toEqual(["Anindya Dutta"]);
    expect(source.sourceClassification).toBe("owner");
    expect(source.quotation).toBe("Letters, vol. 2");
    expect(source.rawFrontMatter).toContain("series: unknown keys stay raw");
    expect(source.body).toBe("Body.");
  });

  it("prefers published over date over created", async () => {
    const source = await read(
      "---\ncreated: 2018-01-01\ndate: 2019-01-01\npublished: 2020-01-01\n---\nx",
    );
    expect(new Date(source.sourceDate!.value).getFullYear()).toBe(2020);
    expect(source.otherDates.map((d) => d.type)).toEqual([
      "published",
      "created",
    ]);
  });

  it("treats an unclosed block as text and says so", async () => {
    const text = "---\ntitle: Never closed\n\nBody";
    const source = await read(text);
    expect(source.frontMatterState).toBe("unclosed");
    expect(source.body).toBe(text);
    expect(source.rawFrontMatter).toBeNull();
    expect(source.metadataIssues).toEqual([
      "Unclosed metadata block, imported as text",
    ]);
  });

  it("marks a block with lines it could not read as partial, keeping the rest", async () => {
    const source = await read("---\ntitle: Kept\ndraft: |\n  gone\n---\nBody");
    expect(source.frontMatterState).toBe("partial");
    expect(source.title).toBe("Kept");
    expect(source.metadataIssues).toEqual([
      'Line 3 not understood: "draft: |"',
    ]);
    expect(source.rawFrontMatter).toBe("title: Kept\ndraft: |\n  gone");
  });

  it("leaves an unreadable date unknown and reports it", async () => {
    const source = await read("---\ndate: last spring\n---\nx");
    expect(source.sourceDate).toBeNull();
    expect(source.metadataIssues[0]).toMatch(/Line 2: "date" is not a date/);
  });

  it("marks ai-generated as excluded and other-authored", async () => {
    const source = await read("---\ntags: [ai-generated]\n---\nx");
    expect(source.excluded).toBe(true);
    expect(source.sourceClassification).toBe("other");
  });

  it("records a conflict when authorship: owner meets ai-generated", async () => {
    const source = await read(
      "---\nauthorship: owner\ntags: [ai-generated]\n---\nx",
    );
    expect(source.sourceClassification).toBeNull();
    expect(source.authorshipConflicts).toEqual([
      "authorship: owner, but tagged ai-generated",
    ]);
  });

  it("excludes on exclude: true or glassbox-exclude: true", async () => {
    expect((await read("---\nexclude: true\n---\nx")).excluded).toBe(true);
    expect((await read("---\nglassbox-exclude: yes\n---\nx")).excluded).toBe(
      true,
    );
    expect((await read("---\nexclude: false\n---\nx")).excluded).toBe(false);
  });

  it("never sets authorship from author names alone", async () => {
    const source = await read("---\nauthor: Someone\n---\nx");
    expect(source.sourceClassification).toBeNull();
  });
});

describe("readSource: titles", () => {
  it("falls back to the first heading, left in the body", async () => {
    const source = await read("Intro line\n\n# The heading\n\nText");
    expect(source.title).toBe("The heading");
    expect(source.titleOrigin).toBe("first heading");
    expect(source.body).toContain("# The heading");
  });

  it("falls back to the file name without its extension", async () => {
    const source = await read("Just text", "notes-on-rain.markdown");
    expect(source.title).toBe("notes-on-rain");
    expect(source.titleOrigin).toBe("file name");
  });
});

describe("readSource: Glassbox files", () => {
  it("reads a file Glassbox wrote as that note", async () => {
    const note = {
      id: "gb-1",
      title: "Kept",
      body: "Words.",
      tags: ["x"],
      createdAt: "2020-02-02T10:00:00.000Z",
      updatedAt: "2021-02-02T10:00:00.000Z",
    };
    const source = await read(serialiseNote(note));
    expect(source.kind).toBe("glassbox");
    expect(source.glassboxNote).toEqual(note);
    expect(source.titleOrigin).toBe("glassbox");
    expect(source.sourceDate).toMatchObject({
      value: note.createdAt,
      origin: "Glassbox file",
    });
  });
});

describe("readSource: remote images", () => {
  it("counts HTTP(S) images without fetching them", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const source = await read(
      '![a](https://x.test/a.png) ![b](local.png) <img src="http://x.test/b.png">',
    );
    expect(source.remoteImages).toBe(2);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("parseSourceDate across time zones", () => {
  const original = process.env.TZ;
  afterEach(() => {
    process.env.TZ = original;
  });

  it.each(["Pacific/Kiritimati", "Pacific/Pago_Pago", "UTC", "Asia/Kolkata"])(
    "keeps 2019-11-06 on the sixth in %s",
    (tz) => {
      process.env.TZ = tz;
      const parsed = parseSourceDate("2019-11-06")!;
      const d = new Date(parsed.value);
      expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([
        2019, 10, 6,
      ]);
      expect(parsed.precision).toBe("day");
    },
  );

  it("rejects an impossible calendar date and words", () => {
    expect(parseSourceDate("2019-02-30")).toBeNull();
    expect(parseSourceDate("yesterday")).toBeNull();
  });

  it("reads a full timestamp as an instant", () => {
    expect(parseSourceDate("2019-11-06T08:30:00Z")).toEqual({
      value: "2019-11-06T08:30:00.000Z",
      precision: "instant",
    });
  });
});
