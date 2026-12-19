import { createMemoryFs } from "../test/memoryFs";
import {
  archiveJournal,
  JournalArchiveError,
  type AdoptionJournal,
  JOURNAL_PATH,
  parseJournal,
  readJournal,
  remainingOps,
  withOp,
  writeJournal,
} from "./journal";

const journal = (): AdoptionJournal => ({
  schema: 1,
  workspaceId: "ws-1",
  startedAt: "2026-03-01T10:00:00.000Z",
  updatedAt: "2026-03-01T10:00:00.000Z",
  status: "in-progress",
  plan: {
    destinationWorkspaceId: "ws-1",
    decisions: { "browser-notes": "adopt" },
    conflictResolutions: {},
  },
  inventory: [{ sourceId: "browser-notes", itemCount: 2, checksum: "abc" }],
  backup: {
    name: "glassbox-backup-x",
    verifiedAt: "2026-03-01T10:00:00.000Z",
    fileCount: 3,
  },
  operations: [
    {
      id: "manifest",
      sourceId: "folder",
      itemId: "manifest",
      kind: "manifest",
      targetPath: ".glassbox/workspace.json",
      checksum: "m",
      status: "done",
    },
    {
      id: "browser-notes:n1",
      sourceId: "browser-notes",
      itemId: "n1",
      kind: "note",
      targetPath: "notes/the-footbridge-n1.md",
      checksum: "c1",
      status: "pending",
    },
  ],
  accounting: { adopted: 1, deferred: 0, blocked: 1 },
});

describe("journal file", () => {
  it("round-trips through writeJournal and readJournal", async () => {
    const fs = createMemoryFs();
    await writeJournal(fs.root, journal());
    expect(fs.exists(JOURNAL_PATH)).toBe(true);
    expect(await readJournal(fs.root)).toEqual({
      kind: "ok",
      journal: journal(),
    });
  });

  it("reports no journal without creating one", async () => {
    const fs = createMemoryFs();
    expect(await readJournal(fs.root)).toEqual({ kind: "missing" });
    expect(fs.mutations).toEqual([]);
  });

  it("treats an empty journal file as no journal", async () => {
    const fs = createMemoryFs();
    fs.seed(JOURNAL_PATH, "");
    expect(await readJournal(fs.root)).toEqual({ kind: "missing" });
  });

  it("reports a journal that is not valid as malformed", async () => {
    const fs = createMemoryFs();
    fs.seed(JOURNAL_PATH, "{oops");
    expect((await readJournal(fs.root)).kind).toBe("malformed");
    fs.seed(JOURNAL_PATH, JSON.stringify({ ...journal(), schema: 2 }));
    expect((await readJournal(fs.root)).kind).toBe("malformed");
    fs.seed(
      JOURNAL_PATH,
      JSON.stringify({ ...journal(), operations: [{ id: 1 }] }),
    );
    expect((await readJournal(fs.root)).kind).toBe("malformed");
  });

  it("reports a journal that cannot be read as unreadable", async () => {
    const fs = createMemoryFs();
    await writeJournal(fs.root, journal());
    fs.failReads(JOURNAL_PATH);
    expect((await readJournal(fs.root)).kind).toBe("unreadable");
  });

  it("keeps the previous journal when a write fails", async () => {
    const fs = createMemoryFs();
    await writeJournal(fs.root, journal());
    fs.failNextWrite(new Error("disk on fire"));
    await expect(
      writeJournal(fs.root, { ...journal(), status: "paused" }),
    ).rejects.toThrow("disk on fire");
    const read = await readJournal(fs.root);
    expect(read).toMatchObject({
      kind: "ok",
      journal: { status: "in-progress" },
    });
  });

  it("parses only what it understands", () => {
    expect(parseJournal(JSON.stringify(journal())).kind).toBe("ok");
    expect(parseJournal("[]").kind).toBe("malformed");
  });
});

describe("withOp and remainingOps", () => {
  it("changes one operation and stamps the time, without mutating the original", () => {
    const original = journal();
    const next = withOp(original, "browser-notes:n1", { status: "done" }, "T");
    expect(next.operations[1].status).toBe("done");
    expect(next.updatedAt).toBe("T");
    expect(original.operations[1].status).toBe("pending");
  });

  it("keeps an error only while the operation is failed", () => {
    const failed = withOp(
      journal(),
      "browser-notes:n1",
      { status: "failed", error: "full" },
      "T",
    );
    expect(failed.operations[1].error).toBe("full");
    const retried = withOp(
      failed,
      "browser-notes:n1",
      { status: "pending" },
      "T",
    );
    expect(retried.operations[1]).not.toHaveProperty("error");
  });

  it("lists pending and failed operations in order", () => {
    const failed = withOp(
      journal(),
      "browser-notes:n1",
      { status: "failed", error: "x" },
      "T",
    );
    expect(remainingOps(failed).map((o) => o.id)).toEqual(["browser-notes:n1"]);
    const done = withOp(failed, "browser-notes:n1", { status: "done" }, "T");
    expect(remainingOps(done)).toEqual([]);
  });
});

describe("archiveJournal", () => {
  const at = () => new Date("2026-12-19T22:10:37.009Z");
  const ARCHIVE =
    ".glassbox/adoption-journal.discarded-2026-12-19T22-10-37-009Z.json";

  it("copies the journal byte for byte to a timestamped file, then sets the journal aside", async () => {
    const fs = createMemoryFs();
    await writeJournal(fs.root, { ...journal(), status: "paused" });
    const original = fs.read(JOURNAL_PATH);

    const result = await archiveJournal(fs.root, at);

    expect(result).toEqual({ archivePath: ARCHIVE });
    expect(fs.read(ARCHIVE)).toBe(original);
    expect(await readJournal(fs.root)).toEqual({ kind: "missing" });
  });

  it("deletes nothing and touches nothing but the two journal files", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a-n1.md", "note");
    fs.seed(".glassbox/workspace.json", "{}");
    await writeJournal(fs.root, journal());
    fs.clearMutations();

    await archiveJournal(fs.root, at);

    expect(fs.mutations.filter((m) => m.op === "remove")).toEqual([]);
    expect(fs.read("notes/a-n1.md")).toBe("note");
    expect(fs.read(".glassbox/workspace.json")).toBe("{}");
    expect(
      fs.mutations
        .filter((m) => m.op !== "mkdir")
        .every((m) => m.path === JOURNAL_PATH || m.path === ARCHIVE),
    ).toBe(true);
  });

  it("archives a journal that is damaged, so it can be set aside too", async () => {
    const fs = createMemoryFs();
    fs.seed(JOURNAL_PATH, "{ broken");

    await archiveJournal(fs.root, at);

    expect(fs.read(ARCHIVE)).toBe("{ broken");
    expect(await readJournal(fs.root)).toEqual({ kind: "missing" });
  });

  it("never overwrites an earlier archive made in the same millisecond", async () => {
    const fs = createMemoryFs();
    fs.seed(ARCHIVE, "earlier");
    await writeJournal(fs.root, journal());

    const result = await archiveJournal(fs.root, at);

    expect(result?.archivePath).toBe(ARCHIVE.replace(".json", "-2.json"));
    expect(fs.read(ARCHIVE)).toBe("earlier");
  });

  it("does nothing when there is no journal, or it is empty", async () => {
    const fs = createMemoryFs();
    expect(await archiveJournal(fs.root, at)).toBeNull();
    fs.seed(JOURNAL_PATH, "");
    fs.clearMutations();
    expect(await archiveJournal(fs.root, at)).toBeNull();
    expect(fs.mutations).toEqual([]);
  });

  it("leaves the journal as it was when the copy cannot be written", async () => {
    const fs = createMemoryFs();
    await writeJournal(fs.root, journal());
    const before = fs.read(JOURNAL_PATH);
    fs.failWrites({ match: /discarded/ });

    await expect(archiveJournal(fs.root, at)).rejects.toBeInstanceOf(
      JournalArchiveError,
    );

    expect(fs.read(JOURNAL_PATH)).toBe(before);
    expect((await readJournal(fs.root)).kind).toBe("ok");
  });

  it("keeps the copy and says so when the journal cannot be set aside", async () => {
    const fs = createMemoryFs();
    await writeJournal(fs.root, journal());
    fs.failWrites({ match: JOURNAL_PATH });

    await expect(archiveJournal(fs.root, at)).rejects.toThrow(
      /copy of the adoption record was saved as/i,
    );

    expect(fs.read(ARCHIVE)).toContain('"workspaceId": "ws-1"');
  });
});
