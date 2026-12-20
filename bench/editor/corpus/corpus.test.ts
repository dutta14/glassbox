import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { corpusChecksum } from "./checksum.ts";
import {
  DEFAULT_CORPUS_OPTIONS,
  HUB_LINKS,
  corpusTitles,
  generateBenchCorpus,
  generateCorpus,
  generateHubNote,
  generateLongDocument,
  type CorpusOptions,
} from "./generate.ts";
import { mulberry32, streamFor } from "./prng.ts";
import { HOSTILE_SHAPES, SHAPE_IDS } from "./shapes.ts";
import { countWords } from "./text.ts";
import {
  CorpusMismatchError,
  CorpusMissingError,
  assertInsideTmp,
  readCorpus,
  removeCorpus,
  writeCorpus,
} from "./write.ts";

const small: CorpusOptions = {
  ...DEFAULT_CORPUS_OPTIONS,
  noteCount: 40,
  meanWords: 120,
};

describe("mulberry32", () => {
  it("repeats for one seed and differs for another", () => {
    const a = mulberry32(1);
    const b = mulberry32(1);
    const c = mulberry32(2);
    const first = Array.from({ length: 5 }, () => a.next());
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(first);
    expect(Array.from({ length: 5 }, () => c.next())).not.toEqual(first);
  });

  it("stays in range", () => {
    const rng = mulberry32(7);
    for (let i = 0; i < 1000; i++) {
      const n = rng.next();
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
      expect(rng.range(3, 5)).toBeGreaterThanOrEqual(3);
      expect(rng.range(3, 5)).toBeLessThanOrEqual(5);
    }
  });

  it("gives each stream label its own sequence", () => {
    expect(streamFor(1, "a").next()).not.toBe(streamFor(1, "b").next());
  });
});

describe("generateCorpus", () => {
  it("is byte-identical for the same seed, with the same checksum", () => {
    const one = generateCorpus(small);
    const two = generateCorpus(small);
    expect(two).toEqual(one);
    expect(corpusChecksum(two)).toBe(corpusChecksum(one));
    expect(corpusChecksum(one)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("differs for a different seed", () => {
    expect(corpusChecksum(generateCorpus({ ...small, seed: 99 }))).not.toBe(
      corpusChecksum(generateCorpus(small)),
    );
  });

  it("makes the requested number of ordinary notes", () => {
    const ordinary = generateCorpus(small).filter((f) => f.shape === undefined);
    expect(ordinary).toHaveLength(40);
    expect(new Set(ordinary.map((f) => f.path)).size).toBe(40);
  });

  it("follows the mean word count", () => {
    const ordinary = generateCorpus({
      ...small,
      noteCount: 200,
      meanWords: 300,
    }).filter((f) => f.shape === undefined);
    const mean =
      ordinary.reduce((sum, f) => sum + countWords(f.content), 0) /
      ordinary.length;
    expect(mean).toBeGreaterThan(240);
    expect(mean).toBeLessThan(380);
  });

  it("changes link density and heading depth when asked", () => {
    const links = (o: Partial<CorpusOptions>) =>
      generateCorpus(
        { ...small, noteCount: 60, ...o },
        { includeShapes: false },
      )
        .map((f) => f.content)
        .join("\n")
        .match(/\[\[|\]\(\.\.\//g)?.length ?? 0;
    expect(links({ linkDensity: 0 })).toBe(0);
    expect(links({ linkDensity: 6 })).toBeGreaterThan(
      links({ linkDensity: 1 }),
    );

    const text = (depth: number) =>
      generateCorpus(
        { ...small, noteCount: 60, meanWords: 400, headingDepth: depth },
        { includeShapes: false },
      )
        .map((f) => f.content)
        .join("\n");
    expect(text(1)).not.toMatch(/^##+ /m);
    expect(text(4)).toMatch(/^#### /m);
  });

  it("uses only the front matter variants asked for", () => {
    const only = generateCorpus(
      { ...small, frontmatterVariety: 1 },
      { includeShapes: false },
    );
    expect(only.every((f) => !f.content.startsWith("---"))).toBe(true);
    const varied = generateCorpus(small, { includeShapes: false });
    expect(varied.some((f) => f.content.startsWith("---"))).toBe(true);
    expect(varied.some((f) => !f.content.startsWith("---"))).toBe(true);
  });

  it("builds titles without generating bodies", () => {
    expect(corpusTitles(small)).toHaveLength(40);
    expect(corpusTitles(small)).toEqual(corpusTitles(small));
  });
});

describe("hostile shapes", () => {
  const files = generateCorpus(small);

  it.each(HOSTILE_SHAPES.map((s) => s.id))("includes the %s shape", (id) => {
    expect(files.some((f) => f.shape === id)).toBe(true);
  });

  it("labels every shape id exactly once in the registry", () => {
    expect(new Set(SHAPE_IDS).size).toBe(13);
  });

  it("has the content each label promises", () => {
    const by = (id: string) => files.filter((f) => f.shape === id);
    expect(by("crlf")[0]?.content).toContain("\r\n");
    expect(by("crlf")[0]?.content.replace(/\r\n/g, "")).not.toContain("\n");
    expect(by("bom")[0]?.content.startsWith("\uFEFF")).toBe(true);
    expect(by("yaml-comment")[0]?.content).toMatch(/^# a comment/m);
    expect(
      Math.max(
        ...(by("long-line")[0]?.content.split("\n") ?? []).map((l) => l.length),
      ),
    ).toBeGreaterThanOrEqual(50000);
    expect(by("deep-nesting")[0]?.content).toContain(`${"  ".repeat(31)}- `);
    expect(
      (by("table-1000-rows")[0]?.content.match(/^\| \d+ \|/gm) ?? []).length,
    ).toBe(1000);
    const dup = by("duplicate-filename").map((f) => path.basename(f.path));
    expect(dup).toHaveLength(2);
    expect(new Set(dup).size).toBe(1);
    expect(new Set(by("duplicate-filename").map((f) => f.path)).size).toBe(2);
    expect(by("near-duplicate-title").length).toBeGreaterThanOrEqual(2);
    expect(by("cjk-ja")[0]?.content).toMatch(/[\u3040-\u30ff]/);
    expect(by("cjk-zh")[0]?.content).toMatch(/[\u4e00-\u9fff]/);
    expect(by("cjk-ko")[0]?.content).toMatch(/[\uac00-\ud7af]/);
    expect(by("arabic")[0]?.content).toMatch(/[\u0600-\u06ff]/);
    expect(by("emoji-heavy")[0]?.content).toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe("named documents", () => {
  it("makes a long document of exactly the requested words", () => {
    const doc = generateLongDocument({ seed: 1, words: 20000 });
    expect(countWords(doc.content)).toBe(20000);
    expect(doc.content).toMatch(/[\u3040-\u30ff]/);
    expect(doc.content).toContain("| --- |");
    expect(doc.content).toContain("```");
    expect(generateLongDocument({ seed: 1, words: 20000 })).toEqual(doc);
  });

  it("makes a hub note with exactly 500 links", () => {
    const hub = generateHubNote({
      seed: 1,
      titles: corpusTitles(DEFAULT_CORPUS_OPTIONS),
    });
    expect(hub.content.match(/\[\[/g)).toHaveLength(HUB_LINKS);
  });

  it("assembles the whole bench corpus deterministically", () => {
    const a = generateBenchCorpus(small);
    const b = generateBenchCorpus(small);
    expect(corpusChecksum(a.files)).toBe(corpusChecksum(b.files));
    const paths = a.files.map((f) => f.path);
    expect(paths).toContain(a.longDocumentPath);
    expect(paths).toContain(a.openNotePath);
    expect(paths).toContain(a.hubPath);
    expect(
      countWords(a.files.find((f) => f.path === a.openNotePath)?.content ?? ""),
    ).toBe(5000);
  });
});

describe("corpus on disk", () => {
  const made: string[] = [];
  afterEach(async () => {
    while (made.length > 0) {
      const dir = made.pop();
      if (dir) await removeCorpus(dir);
    }
  });

  it("round-trips bytes under the temp dir, BOM and CRLF included", async () => {
    const files = generateCorpus(small);
    const written = await writeCorpus(files, small);
    made.push(written.dir);
    const read = await readCorpus(written.dir);
    expect(read.files.map((f) => f.content)).toEqual(
      files.map((f) => f.content),
    );
    expect(read.manifest.checksum).toBe(corpusChecksum(files));
    expect(read.files.find((f) => f.shape === "bom")?.shape).toBe("bom");
  });

  it("reports a missing corpus, not an empty one", async () => {
    const missing = path.join(os.tmpdir(), "glassbox-bench-corpus-absent");
    await expect(readCorpus(missing)).rejects.toBeInstanceOf(
      CorpusMissingError,
    );
  });

  it("reports a corpus whose bytes changed", async () => {
    const files = generateCorpus(small);
    const written = await writeCorpus(files, small);
    made.push(written.dir);
    const first = files[0];
    if (!first) throw new Error("no files");
    await fs.appendFile(path.join(written.dir, "files", first.path), "x");
    await expect(readCorpus(written.dir)).rejects.toBeInstanceOf(
      CorpusMismatchError,
    );
  });

  it("refuses any directory outside the temp dir", async () => {
    expect(() => assertInsideTmp(path.join(process.cwd(), "corpus"))).toThrow(
      /only lives under/,
    );
    expect(() => assertInsideTmp(os.homedir())).toThrow();
    expect(() => assertInsideTmp(path.join(os.tmpdir(), "..", "x"))).toThrow();
    await expect(
      writeCorpus([], small, path.join(process.cwd(), "nope")),
    ).rejects.toThrow(/only lives under/);
  });

  it("refuses a file path that climbs out of its directory", async () => {
    await expect(
      writeCorpus([{ path: "../escape.md", content: "x" }], small),
    ).rejects.toThrow(/escapes/);
  });
});
