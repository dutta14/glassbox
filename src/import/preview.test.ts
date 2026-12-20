import { describe, it, expect } from "vitest";
import { serialiseNote } from "../storage/markdown";
import { contentRevision } from "../provenance/evidence";
import {
  emptyProvenance,
  type ImportRecord,
  type ProvenanceDoc,
} from "../provenance/types";
import type { Note } from "../types";
import { buildPreview } from "./preview";
import { readSource } from "./source";
import type { SourceRecord } from "./types";

const src = (
  text: string | Uint8Array<ArrayBuffer>,
  path = "a.md",
): Promise<SourceRecord> =>
  readSource(new File([text], path.split("/").pop()!), path);

const note = (id: string, body: string, extra: Partial<Note> = {}): Note => ({
  id,
  title: id,
  body,
  tags: [],
  createdAt: "2020-01-01T12:00:00.000Z",
  updatedAt: "2020-01-01T12:00:00.000Z",
  ...extra,
});

const savedRecord = (
  n: Note,
  source: SourceRecord,
  extra: Partial<ImportRecord> = {},
): ImportRecord => ({
  noteId: n.id,
  state: "saved",
  source: {
    path: source.path,
    name: source.name,
    size: source.size,
    bytesFingerprint: source.bytesFingerprint,
    fileModified: source.fileModified,
  },
  importedAt: "2026-01-01T00:00:00.000Z",
  importedRevision: contentRevision(n),
  sourceDate: null,
  otherDates: [],
  titleOrigin: "file name",
  rawFrontMatter: null,
  metadataIssues: [],
  conversions: [],
  seenSourceFingerprints: [],
  authorship: {
    classification: "unknown",
    declaredAuthors: [],
    origin: "none",
    conflicts: [],
    quotation: null,
    metaRevision: 1,
  },
  ...extra,
});

const docWith = (...records: ImportRecord[]): ProvenanceDoc => ({
  ...emptyProvenance(),
  records: Object.fromEntries(records.map((r) => [r.noteId, r])),
});

const one = async (
  source: SourceRecord,
  library: Note[] = [],
  doc = emptyProvenance(),
) => buildPreview([source], library, doc)[0];

describe("buildPreview", () => {
  it("1. cannot read: not selectable, with the reason", async () => {
    const row = await one(await src(new Uint8Array([0xff, 0xfe])));
    expect(row).toMatchObject({
      status: "Cannot read",
      reason: "Not UTF-8 text, so it can't be read without guessing",
      selectable: false,
    });
  });

  it("2. a Glassbox file already in the library, unchanged", async () => {
    const n = note("gb", "Words.", { title: "Kept" });
    const row = await one(await src(serialiseNote(n)), [n]);
    expect(row).toMatchObject({
      status: "Already imported",
      selectable: false,
    });
    expect(row.existingNote).toEqual({ id: "gb", title: "Kept" });
  });

  it("2. a Glassbox file whose note was edited since is a changed source", async () => {
    const n = note("gb", "Words.");
    const row = await one(await src(serialiseNote(n)), [
      { ...n, body: "Edited." },
    ]);
    expect(row.status).toBe("Needs review");
    expect(row.changed).toMatchObject({ editedSinceImport: true });
    expect(row.noteId).toBe("gb");
  });

  it("3. two Glassbox files with one id, not in the library: the second waits", async () => {
    const first = note("shared", "First words.", { title: "One" });
    const second = note("shared", "Other words.", { title: "Two" });
    const rows = buildPreview(
      [
        await src(serialiseNote(first), "one/x.md"),
        await src(serialiseNote(second), "two/x.md"),
      ],
      [],
      emptyProvenance(),
    );
    expect(rows[0]).toMatchObject({ noteId: "shared", selectable: true });
    expect(rows[1]).toMatchObject({
      status: "Needs review",
      reason: "Same Glassbox id as one/x.md",
      selectable: false,
      selectedByDefault: false,
    });
  });

  it("3. an exact duplicate in the same selection is not importable", async () => {
    const rows = buildPreview(
      [
        await src("Same words", "one/a.md"),
        await src("Same words", "two/a.md"),
      ],
      [],
      emptyProvenance(),
    );
    expect(rows[0].status).toBe("Ready");
    expect(rows[1]).toMatchObject({
      status: "Needs review",
      reason: "Exact duplicate of one/a.md in this selection",
      selectable: false,
    });
  });

  it("4. the same words already in the library are already imported, whatever the path", async () => {
    const source = await src("Some words", "elsewhere.md");
    const existing = note("x", "Some words", { title: "elsewhere" });
    expect((await one(source, [existing])).status).toBe("Already imported");
  });

  it("4. the same bytes as a saved record are already imported", async () => {
    const source = await src("Some words");
    const n = note("x", "Some words, edited later");
    const row = await one(source, [n], docWith(savedRecord(n, source)));
    expect(row.status).toBe("Already imported");
    expect(row.existingNote?.id).toBe("x");
  });

  it("5. a file whose imported note was deleted needs review", async () => {
    const source = await src("Gone");
    const n = note("x", "Gone");
    const doc = {
      ...docWith(savedRecord(n, source)),
      tombstones: [
        {
          noteId: "x",
          revision: "r",
          metaRevision: 1,
          deletedAt: "2026-02-01T00:00:00.000Z",
        },
      ],
    };
    const row = await one(source, [], doc);
    expect(row.status).toBe("Needs review");
    expect(row.reason).toBe("You deleted the note imported from this file");
    expect(row.selectedByDefault).toBe(false);
    expect(row.noteId).toBeNull();
  });

  it("6. a changed source defaults to skip, says whether the note was edited, and ignores newer file dates", async () => {
    const old = await src("First version");
    const n = note("x", "First version");
    const changed = await readSource(
      new File(["Second version"], "a.md", {
        lastModified: Date.UTC(2030, 0, 1),
      }),
      "a.md",
    );
    const row = await one(changed, [n], docWith(savedRecord(n, old)));
    expect(row).toMatchObject({
      status: "Needs review",
      reason: "Source changed since import",
      selectedByDefault: false,
      changed: { editedSinceImport: false },
      noteId: "x",
    });
    const edited = await one(
      changed,
      [{ ...n, body: "Edited here" }],
      docWith(savedRecord(n, old)),
    );
    expect(edited.changed).toMatchObject({ editedSinceImport: true });
    expect(edited.reviewReasons).toContain(
      "Edited in Glassbox since import. Updating replaces those edits.",
    );
  });

  it("6. a source revision the owner kept current for is not asked about again", async () => {
    const old = await src("First version");
    const changed = await src("Second version");
    const n = note("x", "First version");
    const doc = docWith(
      savedRecord(n, old, {
        seenSourceFingerprints: [changed.bytesFingerprint],
      }),
    );
    const row = await one(changed, [n], doc);
    expect(row).toMatchObject({
      status: "Already imported",
      reason: "You kept the current version of this note",
    });
  });

  it("7. reuses a pending record's id so a retry never doubles a note", async () => {
    const source = await src("Never landed");
    const n = note("pending-id", "Never landed");
    const row = await one(
      source,
      [],
      docWith(savedRecord(n, source, { state: "pending" })),
    );
    expect(row.status).toBe("Ready");
    expect(row.noteId).toBe("pending-id");
    expect(row.pending?.noteId).toBe("pending-id");
  });

  it("8. metadata problems, conflicts, title clashes and empty bodies need review", async () => {
    const partial = await one(await src("---\ntitle: T\ndraft: |\n---\nx"));
    expect(partial.reviewReasons).toEqual(["Metadata needs review"]);
    const conflict = await one(
      await src("---\nauthorship: owner\ntags: [ai-generated]\n---\nx"),
    );
    expect(conflict.reviewReasons).toContain("Conflicting authorship");
    const clash = await one(await src("---\ntitle: Rain\n---\nnew"), [
      note("r", "old", { title: "Rain" }),
    ]);
    expect(clash.reviewReasons).toEqual([
      "Same title as Rain. Imported as a separate note",
    ]);
    expect(clash.selectable).toBe(true);
    const empty = await one(await src("---\ntitle: Nothing\n---\n"));
    expect(empty.reviewReasons).toEqual(["Empty note"]);
  });

  it("8. a title is never identity: two sources with one title stay two rows", async () => {
    const rows = buildPreview(
      [
        await src("---\ntitle: Rain\n---\nOne", "a.md"),
        await src("---\ntitle: Rain\n---\nTwo", "b.md"),
      ],
      [],
      emptyProvenance(),
    );
    expect(rows.map((r) => r.status)).toEqual(["Ready", "Needs review"]);
    expect(rows[1].reason).toBe(
      "Same title as a.md. Imported as a separate note",
    );
  });

  it("9. an excluded source is importable but not selected", async () => {
    const row = await one(await src("---\ntags: [no-ask]\n---\nPrivate"));
    expect(row).toMatchObject({
      status: "Excluded",
      selectable: true,
      selectedByDefault: false,
    });
  });

  it("10. a clean source is ready and selected; an undated one says the import time is kept apart", async () => {
    const dated = await one(await src("---\ndate: 2019-11-06\n---\nWords"));
    expect(dated).toMatchObject({
      status: "Ready",
      reason: "Metadata read",
      selectedByDefault: true,
    });
    const undated = await one(await src("Words"));
    expect(undated.reason).toBe("No source date. Import time kept separately");
  });

  it("records the source's declared authorship without guessing from names", async () => {
    const row = await one(await src("---\nauthor: Ana\n---\nx"));
    expect(row.authorship).toMatchObject({
      classification: "unknown",
      declaredAuthors: ["Ana"],
      origin: "source metadata",
    });
  });

  it("is deterministic", async () => {
    const sources = [await src("A", "a.md"), await src("B", "b.md")];
    expect(buildPreview(sources, [], emptyProvenance())).toEqual(
      buildPreview(sources, [], emptyProvenance()),
    );
  });
});
