import { describe, expect, it } from "vitest";
import { loadCorpus, loadPartition, parseNoteFile } from "./corpus.ts";
import { checkLicences } from "./licence.ts";
import {
  checkLeakage,
  familyLeaks,
  jaccard,
  labelProblems,
  membershipProblems,
  nearDuplicateLeaks,
} from "./partition.ts";
import { CATEGORIES, type QueryCase } from "./schema.ts";
import { memoryHarness } from "./validation/support.ts";

const q = (id: string, text: string, family: string): QueryCase => ({
  id,
  text,
  family,
  category: "answerable",
  answerability: "answerable",
  relevance: {},
  dateSemantics: null,
});

describe("partition leakage", () => {
  it("fails a family that appears in both partitions, naming both sides", () => {
    const issues = checkLeakage(
      [q("d1", "Who fixed the boiler?", "f-boiler")],
      [q("h1", "When did the engineer come back?", "f-boiler")],
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: "family", ids: ["d1", "h1"] });
  });

  it("fails a near-duplicate pair across partitions even in different families", () => {
    const dev = [q("d1", "What did the vet find in Juno's ear?", "f-a")];
    const heldout = [q("h1", "what did the vet find in Juno's ear", "f-b")];
    expect(jaccard(dev[0]?.text ?? "", heldout[0]?.text ?? "")).toBe(1);
    expect(nearDuplicateLeaks(dev, heldout)).toEqual([
      expect.objectContaining({ kind: "near-duplicate", ids: ["d1", "h1"] }),
    ]);
  });

  it("allows related but distinct wording below the 0.8 threshold", () => {
    expect(
      nearDuplicateLeaks(
        [q("d1", "What did the vet find in Juno's ear?", "f-a")],
        [q("h1", "Why did Juno sulk under the table?", "f-b")],
      ),
    ).toEqual([]);
  });

  it("checks families from the manifest index alone, without question text", () => {
    expect(
      familyLeaks([
        { id: "d1", family: "f-x", partition: "dev" },
        { id: "h1", family: "f-x", partition: "heldout" },
      ]),
    ).toHaveLength(1);
  });
});

describe("licence checks", () => {
  it("fails a note with no licence, naming the file and the fix", async () => {
    const corpus = await loadCorpus(memoryHarness().deps.reader);
    const first = corpus.noteFixtures[0];
    if (!first) throw new Error("no notes");
    const problems = checkLicences({
      manifest: corpus.manifest,
      notes: [{ ...first, attribution: { ...first.attribution, licence: "" } }],
      documents: [],
    });
    expect(problems).toEqual([
      expect.objectContaining({
        path: first.path,
        message: expect.stringContaining(
          `${first.path}: missing licence. To fix, declare "licence: Synthetic"`,
        ),
      }),
    ]);
  });

  it("fails a note the manifest does not declare", async () => {
    const { manifest } = await loadCorpus(memoryHarness().deps.reader);
    const stray = parseNoteFile(
      '---\nid: n-stray\ntitle: "Stray"\ncreatedAt: 2026-01-01T12:00:00.000Z\nupdatedAt: 2026-01-01T12:00:00.000Z\nlicence: Synthetic\nauthor: "Someone"\ndate: 2026-12-19\n---\nA stray note.\n',
      "fixtures/notes/n-stray.md",
    );
    const problems = checkLicences({
      manifest: { ...manifest, fixtures: [] },
      notes: [stray],
      documents: [],
    });
    expect(problems.map((p) => p.message)).toEqual([
      expect.stringContaining("not declared in manifest.json fixtures"),
    ]);
  });
});

describe("the committed fixtures", async () => {
  const reader = memoryHarness().deps.reader;
  const corpus = await loadCorpus(reader);
  const dev = (await loadPartition(reader, corpus.manifest, "dev")).file;
  const heldout = (await loadPartition(reader, corpus.manifest, "heldout"))
    .file;
  const all = [...dev.queries, ...heldout.queries];

  it("hold at least 120 queries split 80 development and 40 held-out", () => {
    expect([dev.queries.length, heldout.queries.length]).toEqual([80, 40]);
  });

  it.each(CATEGORIES)(
    "have at least 15 %s queries, at least 10 in development and 5 held out",
    (category) => {
      const d = dev.queries.filter((c) => c.category === category).length;
      const h = heldout.queries.filter((c) => c.category === category).length;
      expect(d).toBeGreaterThanOrEqual(10);
      expect(h).toBeGreaterThanOrEqual(5);
      expect(d + h).toBeGreaterThanOrEqual(15);
    },
  );

  it("never let a family or a near-duplicate straddle the partitions", () => {
    expect(checkLeakage(dev.queries, heldout.queries)).toEqual([]);
    expect(familyLeaks(corpus.manifest.queries)).toEqual([]);
  });

  it("agree with the manifest's membership index", () => {
    expect(membershipProblems(corpus.manifest, dev)).toEqual([]);
    expect(membershipProblems(corpus.manifest, heldout)).toEqual([]);
  });

  it("label only notes that exist, and give every answerable query a grade-2 note", () => {
    const ids = new Set(corpus.notes.map((n) => n.id));
    expect(labelProblems(dev, ids, "dev")).toEqual([]);
    expect(labelProblems(heldout, ids, "heldout")).toEqual([]);
    const unanchored = all
      .filter((c) => c.answerability === "answerable")
      .filter((c) => !Object.values(c.relevance).includes(2))
      .map((c) => c.id);
    expect(unanchored).toEqual([]);
  });

  it("declare a licence, author and date for every fixture", () => {
    expect(
      checkLicences({
        manifest: corpus.manifest,
        notes: corpus.noteFixtures,
        documents: [
          { path: "fixtures/dev.json", attribution: dev },
          { path: "fixtures/heldout.json", attribution: heldout },
        ],
      }),
    ).toEqual([]);
  });
});
