import { describe, it, expect } from "vitest";
import type { Note } from "../types";
import { chunkNote } from "../engine/tfidf";
import {
  authorshipMapOf,
  contentRevision,
  evidenceStatus,
  fingerprint,
} from "./evidence";
import {
  emptyProvenance,
  type ImportRecord,
  type ProvenanceDoc,
} from "./types";
import { withTombstone } from "./store";

const mk = (overrides: Partial<Note> = {}): Note => ({
  id: "n1",
  title: "Harbour",
  body: "The boats came in at dawn.\n\nNobody waved.",
  tags: [],
  createdAt: "2019-11-06T12:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const record = (
  noteId: string,
  metaRevision = 1,
  overrides: Partial<ImportRecord> = {},
): ImportRecord => ({
  noteId,
  state: "saved",
  source: {
    path: "archive/harbour.md",
    name: "harbour.md",
    size: 10,
    bytesFingerprint: "bytes",
    fileModified: null,
  },
  importedAt: "2026-01-01T00:00:00.000Z",
  importedRevision: "rev",
  sourceDate: null,
  otherDates: [],
  titleOrigin: "front matter",
  rawFrontMatter: null,
  metadataIssues: [],
  conversions: [],
  seenSourceFingerprints: [],
  authorship: {
    classification: "owner",
    declaredAuthors: [],
    origin: "owner declaration",
    conflicts: [],
    quotation: null,
    metaRevision,
  },
  ...overrides,
});

const docWith = (...records: ImportRecord[]): ProvenanceDoc => ({
  ...emptyProvenance(),
  records: Object.fromEntries(records.map((r) => [r.noteId, r])),
});

const byId = (...notes: Note[]) => new Map(notes.map((n) => [n.id, n]));

describe("fingerprint", () => {
  it("matches the published FNV-1a 64 test vectors", () => {
    expect(fingerprint("")).toBe("cbf29ce484222325");
    expect(fingerprint("a")).toBe("af63dc4c8601ec8c");
    expect(fingerprint("foobar")).toBe("85944171f73967e8");
  });

  it("gives NFC and NFD spellings of the same words the same fingerprint", () => {
    const nfc = "caf\u00e9";
    const nfd = "cafe\u0301";
    expect(nfc).not.toBe(nfd);
    expect(fingerprint(nfc)).toBe(fingerprint(nfd));
  });

  it("gives CRLF, lone CR and LF text the same fingerprint", () => {
    expect(fingerprint("a\r\nb")).toBe(fingerprint("a\nb"));
    expect(fingerprint("a\rb")).toBe(fingerprint("a\nb"));
  });

  it("changes when a single character changes", () => {
    expect(fingerprint("dawn")).not.toBe(fingerprint("down"));
  });
});

describe("evidenceStatus", () => {
  it("is current for a passage indexed from the note as it stands", () => {
    const note = mk();
    const [chunk] = chunkNote(note);
    expect(evidenceStatus(chunk, byId(note), null)).toBe("current");
  });

  it("is legacy for a chunk saved before revisions were recorded", () => {
    const note = mk();
    const { revision: _r, ...legacy } = chunkNote(note)[0];
    expect(evidenceStatus(legacy, byId(note), null)).toBe("legacy");
  });

  it("is changed after the note was edited", () => {
    const note = mk();
    const [chunk] = chunkNote(note);
    const edited = { ...note, body: note.body.replace("dawn", "dusk") };
    expect(evidenceStatus(chunk, byId(edited), null)).toBe("changed");
  });

  it("is changed when only the title was edited", () => {
    const note = mk();
    const [chunk] = chunkNote(note);
    expect(evidenceStatus(chunk, byId({ ...note, title: "Port" }), null)).toBe(
      "changed",
    );
  });

  it("is deleted when the note is gone", () => {
    const note = mk();
    const [chunk] = chunkNote(note);
    expect(evidenceStatus(chunk, byId(), null)).toBe("deleted");
  });

  it("is excluded once the note is tagged no-ask or ai-generated", () => {
    const note = mk();
    const [chunk] = chunkNote(note);
    expect(
      evidenceStatus(chunk, byId({ ...note, tags: ["no-ask"] }), null),
    ).toBe("excluded");
    expect(
      evidenceStatus(chunk, byId({ ...note, tags: ["ai-generated"] }), null),
    ).toBe("excluded");
  });

  it("is changed after an authorship change even though the body is unchanged", () => {
    const note = mk();
    const before = docWith(record("n1", 1));
    const [chunk] = chunkNote(note, 1);
    expect(evidenceStatus(chunk, byId(note), before)).toBe("current");
    const after = docWith(record("n1", 2));
    expect(evidenceStatus(chunk, byId(note), after)).toBe("changed");
  });

  it("stays deleted when a tombstoned note reappears at the same revision", () => {
    const note = mk();
    const [chunk] = chunkNote(note);
    const doc = withTombstone(
      emptyProvenance(),
      note,
      "2026-03-01T00:00:00.000Z",
    );
    expect(evidenceStatus(chunk, byId(note), doc)).toBe("deleted");
  });

  it("does not invalidate when the body only changed from LF to CRLF", () => {
    const note = mk();
    const [, second] = chunkNote(note);
    const crlf = { ...note, body: note.body.replace(/\n/g, "\r\n") };
    expect(evidenceStatus(second, byId(crlf), null)).toBe("current");
  });

  it("never re-targets: a passage moved to another paragraph reads as changed", () => {
    const note = mk();
    const [chunk] = chunkNote(note);
    const moved = {
      ...note,
      body: "Nobody waved.\n\nThe boats came in at dawn.",
    };
    expect(evidenceStatus(chunk, byId(moved), null)).toBe("changed");
  });

  it("is changed when the located passage no longer matches its hash", () => {
    const note = mk();
    const [chunk] = chunkNote(note);
    const tampered = { ...chunk, spanHash: fingerprint("something else") };
    expect(evidenceStatus(tampered, byId(note), null)).toBe("changed");
  });
});

describe("contentRevision", () => {
  it("ignores tags, which exclusion checks separately", () => {
    expect(contentRevision(mk())).toBe(contentRevision(mk({ tags: ["x"] })));
  });
});

describe("authorshipMapOf", () => {
  it("describes a pending update by the record it replaces, and leaves pending new notes out", () => {
    const saved = record("a", 3);
    const update = record("b", 5, {
      state: "pending",
      previous: record("b", 2),
    });
    const fresh = record("c", 1, { state: "pending" });
    const map = authorshipMapOf(docWith(saved, update, fresh));
    expect(map.get("a")).toEqual({ classification: "owner", metaRevision: 3 });
    expect(map.get("b")?.metaRevision).toBe(2);
    expect(map.has("c")).toBe(false);
  });
});
