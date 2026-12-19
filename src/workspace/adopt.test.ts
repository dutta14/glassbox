import { noteFilename, parseNote } from "../storage/markdown";
import { createMemoryFs, type MemoryFs } from "../test/memoryFs";
import {
  book,
  conversation,
  note,
  seedFolderNote,
  setBrowserBooks,
  setBrowserConversations,
  setBrowserNotes,
} from "../test/workspaceFixtures";
import {
  AdoptionError,
  computeAccounting,
  resumeAdoption,
  runAdoption,
  type AdoptionOutcome,
} from "./adopt";
import { createBackup } from "./backup";
import { discoverAll } from "./discover";
import { JOURNAL_PATH, readJournal, remainingOps } from "./journal";
import { MANIFEST_PATH, readManifest } from "./manifest";
import { conflictId } from "./plan";
import type { AdoptionPlan } from "./types";

const WS = "ws-field-notebook";
const now = () => new Date("2026-03-01T10:00:00.000Z");

const notePath = (id: string, title: string): string =>
  `notes/${noteFilename({ id, title, body: "", tags: [], createdAt: "", updatedAt: "" })}`;

const seedManifest = (fs: MemoryFs, workspaceId = WS): void => {
  fs.seed(
    MANIFEST_PATH,
    JSON.stringify({
      schema: 1,
      workspaceId,
      name: "Field notebook",
      createdAt: "2026-01-01T00:00:00.000Z",
    }),
  );
};

const planOf = (over: Partial<AdoptionPlan> = {}): AdoptionPlan => ({
  destinationWorkspaceId: WS,
  decisions: { "browser-notes": "adopt" },
  conflictResolutions: {},
  ...over,
});

const prepare = async (workspace: MemoryFs, plan: AdoptionPlan = planOf()) => {
  const backups = createMemoryFs("Backups");
  const inventories = await discoverAll(workspace.root);
  const { dir } = await createBackup(
    backups.root,
    workspace.root,
    inventories,
    {
      now,
    },
  );
  return {
    backups,
    input: { root: workspace.root, inventories, plan, backupDir: dir, now },
  };
};

const removals = (fs: MemoryFs) =>
  fs.mutations.filter((m) => m.op === "remove");

const run = async (
  workspace: MemoryFs,
  plan?: AdoptionPlan,
): Promise<AdoptionOutcome> =>
  runAdoption((await prepare(workspace, plan)).input);

const threeNotes = () =>
  setBrowserNotes([
    note("n1", "The footbridge", "Planks and rope."),
    note("n2", "Heron count", "Four at dawn."),
    note("n3", "Tide table", "High at six."),
  ]);

describe("runAdoption", () => {
  it("adopts every decided source into an empty folder and writes the manifest", async () => {
    const workspace = createMemoryFs("Field notebook");
    setBrowserNotes([
      note("n1", "The footbridge", "Planks and rope."),
      note("n2", "Heron count"),
    ]);
    setBrowserBooks([book("b1", "Walks", ["n2", "n1"], { theme: "moss" })]);
    setBrowserConversations([
      conversation("c1", "Where is the footbridge?", ["n1"]),
    ]);

    const outcome = await run(
      workspace,
      planOf({
        decisions: {
          "browser-notes": "adopt",
          "browser-collections": "adopt",
          "browser-conversations": "adopt",
        },
      }),
    );

    expect(outcome.kind).toBe("complete");
    expect(workspace.paths()).toEqual(
      [
        JOURNAL_PATH,
        MANIFEST_PATH,
        "books/b1.json",
        "chats/c1.json",
        notePath("n1", "The footbridge"),
        notePath("n2", "Heron count"),
      ].sort(),
    );
    const manifest = await readManifest(workspace.root);
    expect(manifest).toMatchObject({
      kind: "ok",
      manifest: { workspaceId: WS, name: "Field notebook" },
    });
    const parsed = parseNote(
      workspace.read(notePath("n1", "The footbridge")) as string,
    );
    expect(parsed.ok && parsed.note.body).toBe("Planks and rope.");
    expect(JSON.parse(workspace.read("books/b1.json") as string)).toMatchObject(
      {
        id: "b1",
        chapterIds: ["n2", "n1"],
        theme: "moss",
      },
    );
    expect(JSON.parse(workspace.read("chats/c1.json") as string)).toMatchObject(
      {
        id: "c1",
        workspaceId: WS,
      },
    );
    expect(removals(workspace)).toEqual([]);
  });

  it("records the plan, backup, inventory, every operation and the accounting in the journal", async () => {
    const workspace = createMemoryFs("Field notebook");
    seedFolderNote(workspace, note("f1", "Existing page"));
    threeNotes();
    setBrowserBooks([book("b1", "Walks", ["n1"])]);
    const plan = planOf({
      decisions: {
        "browser-notes": "adopt",
        "browser-collections": "export",
      },
    });
    const outcome = await run(workspace, plan);

    const read = await readJournal(workspace.root);
    expect(read.kind).toBe("ok");
    if (read.kind !== "ok") return;
    const journal = read.journal;
    expect(journal).toEqual(outcome.journal);
    expect(journal).toMatchObject({
      schema: 1,
      workspaceId: WS,
      status: "complete",
      startedAt: "2026-03-01T10:00:00.000Z",
      plan,
    });
    expect(journal.backup).toMatchObject({ fileCount: 3 });
    expect(journal.backup?.name).toMatch(/^glassbox-backup-/);
    expect(journal.inventory.map((i) => i.sourceId)).toEqual([
      "folder",
      "browser-notes",
      "browser-collections",
      "browser-conversations",
    ]);
    expect(journal.operations.map((o) => [o.id, o.kind, o.status])).toEqual([
      ["manifest", "manifest", "done"],
      ["browser-notes:n1", "note", "done"],
      ["browser-notes:n2", "note", "done"],
      ["browser-notes:n3", "note", "done"],
    ]);
    // One folder note adopted by being in place, three browser notes written,
    // and the undecided-for-adoption collection deferred.
    expect(journal.accounting).toEqual({ adopted: 4, deferred: 1, blocked: 0 });
  });

  it("writes the journal before any other file", async () => {
    const workspace = createMemoryFs();
    threeNotes();
    await run(workspace);
    expect(workspace.writes()[0]).toBe(JOURNAL_PATH);
  });

  it("never changes, removes or rewrites what is in browser storage", async () => {
    const workspace = createMemoryFs();
    threeNotes();
    const before = localStorage.getItem("glassbox.notes.v1");
    const { input } = await prepare(workspace);
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const removeItem = vi.spyOn(Storage.prototype, "removeItem");
    await runAdoption(input);
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    expect(localStorage.getItem("glassbox.notes.v1")).toBe(before);
    vi.restoreAllMocks();
  });

  it("keeps names, bodies, dates, tags, format, unknown metadata and order", async () => {
    const workspace = createMemoryFs();
    setBrowserBooks([
      book("b1", "Walks", ["n3", "n1"], {
        unnumberedIds: ["n1"],
        stories: [{ startsAt: "n3", title: "First" }],
      }),
    ]);
    setBrowserNotes([
      note("n1", "Marsh walk: day two", "Line one.\n\n  Indented — é", {
        tags: ["ai-generated", "walks"],
        format: "verse",
        createdAt: "2025-11-03T07:30:00.000Z",
        updatedAt: "2025-12-04T08:45:00.000Z",
        mood: "calm",
      }),
      note("n3", "Reeds"),
    ]);
    await run(
      workspace,
      planOf({
        decisions: {
          "browser-notes": "adopt",
          "browser-collections": "adopt",
        },
      }),
    );

    const text = workspace.read(
      notePath("n1", "Marsh walk: day two"),
    ) as string;
    expect(text).toContain('mood: "calm"');
    const parsed = parseNote(text);
    expect(parsed.ok && parsed.note).toMatchObject({
      id: "n1",
      title: "Marsh walk: day two",
      body: "Line one.\n\n  Indented — é",
      tags: ["ai-generated", "walks"],
      format: "verse",
      createdAt: "2025-11-03T07:30:00.000Z",
      updatedAt: "2025-12-04T08:45:00.000Z",
    });
    expect(JSON.parse(workspace.read("books/b1.json") as string)).toMatchObject(
      {
        chapterIds: ["n3", "n1"],
        unnumberedIds: ["n1"],
        stories: [{ startsAt: "n3", title: "First" }],
      },
    );
  });

  it("does not adopt a source decided as export or leave, and counts it as deferred", async () => {
    const workspace = createMemoryFs();
    threeNotes();
    setBrowserBooks([book("b1", "Walks", ["n1"])]);
    const outcome = await run(
      workspace,
      planOf({
        decisions: {
          "browser-notes": "adopt",
          "browser-collections": "export",
        },
      }),
    );
    expect(workspace.exists("books/b1.json")).toBe(false);
    expect(outcome.journal.accounting).toEqual({
      adopted: 3,
      deferred: 1,
      blocked: 0,
    });
  });

  it("keeps the folder's note when the writer chose keep-existing", async () => {
    const workspace = createMemoryFs();
    seedManifest(workspace);
    const folderNote = note("n1", "The footbridge", "Folder version.");
    const path = seedFolderNote(workspace, folderNote);
    const original = workspace.read(path);
    setBrowserNotes([
      note("n1", "The footbridge", "Browser version."),
      note("n2", "Heron count"),
    ]);
    const outcome = await run(
      workspace,
      planOf({
        conflictResolutions: { [conflictId("note", "n1")]: "keep-existing" },
      }),
    );
    expect(workspace.read(path)).toBe(original);
    expect(
      workspace.paths().filter((p) => p.startsWith("notes/")),
    ).toHaveLength(2);
    expect(outcome.journal.operations.map((o) => o.id)).toEqual([
      "browser-notes:n2",
    ]);
    expect(outcome.journal.accounting).toEqual({
      adopted: 2,
      deferred: 1,
      blocked: 0,
    });
  });

  it("keeps both under a new id without touching the folder's note", async () => {
    const workspace = createMemoryFs();
    seedManifest(workspace);
    const path = seedFolderNote(
      workspace,
      note("n1", "The footbridge", "Folder version."),
    );
    const original = workspace.read(path);
    setBrowserNotes([note("n1", "The footbridge", "Browser version.")]);
    const outcome = await run(
      workspace,
      planOf({
        conflictResolutions: { [conflictId("note", "n1")]: "keep-both" },
      }),
    );
    expect(workspace.read(path)).toBe(original);
    const [op] = outcome.journal.operations;
    expect(op.reidFrom).toBe("n1");
    expect(op.itemId).not.toBe("n1");
    expect(op.targetPath).not.toBe(path);
    const copy = parseNote(workspace.read(op.targetPath) as string);
    expect(copy.ok && copy.note).toMatchObject({
      id: op.itemId,
      title: "The footbridge",
      body: "Browser version.",
    });
  });

  it("never overwrites a file that appeared at the target, and uses the next free name", async () => {
    const workspace = createMemoryFs();
    setBrowserNotes([note("n1", "The footbridge", "Mine.")]);
    const { input } = await prepare(workspace);
    const path = notePath("n1", "The footbridge");
    workspace.seed(path, "someone else's file");

    const outcome = await runAdoption(input);

    expect(outcome.kind).toBe("complete");
    expect(workspace.read(path)).toBe("someone else's file");
    const op = outcome.journal.operations.find((o) => o.kind === "note");
    expect(op?.targetPath).toBe(path.replace(/\.md$/, "-2.md"));
    expect(workspace.read(op?.targetPath as string)).toContain("Mine.");
    expect(removals(workspace)).toEqual([]);
  });

  describe("refuses before changing anything", () => {
    const untouched = (workspace: MemoryFs, before: Record<string, string>) => {
      expect(workspace.snapshot()).toEqual(before);
      expect(workspace.writes()).toEqual([]);
    };

    it("throws the plan's blocks when it is not ready", async () => {
      const workspace = createMemoryFs();
      threeNotes();
      const { input } = await prepare(workspace, planOf({ decisions: {} }));
      const before = workspace.snapshot();
      const error = await runAdoption(input).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(AdoptionError);
      expect(error).toMatchObject({ code: "blocked" });
      expect((error as AdoptionError).blocks?.[0].code).toBe(
        "undecided-source",
      );
      untouched(workspace, before);
    });

    it("throws when the backup no longer matches the sources", async () => {
      const workspace = createMemoryFs();
      threeNotes();
      const { input, backups } = await prepare(workspace);
      const [name] = backups.paths();
      backups.seed(name, "tampered");
      const before = workspace.snapshot();
      const error = await runAdoption(input).catch((e: unknown) => e);
      expect((error as AdoptionError).blocks?.map((b) => b.code)).toContain(
        "backup-unverified",
      );
      untouched(workspace, before);
    });

    it("throws when the folder denies access", async () => {
      const workspace = createMemoryFs();
      threeNotes();
      const { input } = await prepare(workspace);
      workspace.denyPermission("all");
      await expect(runAdoption(input)).rejects.toMatchObject({
        code: "denied",
      });
      expect(workspace.mutations).toEqual([]);
    });

    it("throws when only writing is denied, with nothing left behind but an empty file", async () => {
      const workspace = createMemoryFs();
      threeNotes();
      const { input } = await prepare(workspace);
      workspace.denyPermission("writes");
      await expect(runAdoption(input)).rejects.toMatchObject({
        code: "denied",
      });
      expect(workspace.paths()).toEqual([]);
    });

    it.each([
      ["malformed", "{oops", "manifest-malformed"],
      [
        "unsupported",
        JSON.stringify({ schema: 9, workspaceId: WS }),
        "manifest-unsupported",
      ],
    ])("never replaces a %s manifest", async (_label, text, code) => {
      const workspace = createMemoryFs();
      workspace.seed(MANIFEST_PATH, text);
      threeNotes();
      const { input } = await prepare(workspace);
      const before = workspace.snapshot();
      await expect(runAdoption(input)).rejects.toMatchObject({ code });
      untouched(workspace, before);
    });

    it("never replaces a manifest it cannot read", async () => {
      const workspace = createMemoryFs();
      seedManifest(workspace);
      threeNotes();
      const { input } = await prepare(workspace);
      workspace.failReads(MANIFEST_PATH);
      const before = workspace.snapshot();
      await expect(runAdoption(input)).rejects.toMatchObject({
        code: "manifest-unreadable",
      });
      untouched(workspace, before);
    });

    it("throws when the folder already belongs to another workspace", async () => {
      const workspace = createMemoryFs();
      seedManifest(workspace, "ws-someone-else");
      threeNotes();
      const { input } = await prepare(workspace);
      const before = workspace.snapshot();
      await expect(runAdoption(input)).rejects.toMatchObject({
        code: "destination-mismatch",
      });
      untouched(workspace, before);
    });

    it("will not start over an unfinished adoption or a journal it cannot read", async () => {
      const workspace = createMemoryFs();
      threeNotes();
      const { input } = await prepare(workspace);
      // A paused adoption: fail the first note write.
      workspace.failWrites({ match: /-n1\.md$/ });
      const paused = await runAdoption(input);
      expect(paused.kind).toBe("paused");
      await expect(runAdoption(input)).rejects.toMatchObject({
        code: "journal-in-progress",
      });

      workspace.seed(JOURNAL_PATH, "{oops");
      const before = workspace.snapshot();
      await expect(runAdoption(input)).rejects.toMatchObject({
        code: "journal-malformed",
      });
      expect(workspace.snapshot()).toEqual(before);
    });

    it("stops when the journal cannot be written, having written nothing else", async () => {
      const workspace = createMemoryFs();
      threeNotes();
      const { input } = await prepare(workspace);
      workspace.failWrites({ match: JOURNAL_PATH });
      await expect(runAdoption(input)).rejects.toMatchObject({
        code: "journal-unwritable",
      });
      expect(workspace.paths().filter((p) => p !== JOURNAL_PATH)).toEqual([]);
      expect(workspace.read(MANIFEST_PATH)).toBeNull();
      // The empty file the failed write left counts as no journal, so a retry starts clean.
      expect((await readJournal(workspace.root)).kind).toBe("missing");
      const retry = await runAdoption(input);
      expect(retry.kind).toBe("complete");
    });
  });
});

describe("ids that would become paths", () => {
  it("adopts the safe records and writes nothing for an unsafe collection id", async () => {
    const workspace = createMemoryFs();
    threeNotes();
    setBrowserBooks([book("c1", "Walks", ["n1"]), book("../x", "Odd", [])]);
    const { input } = await prepare(
      workspace,
      planOf({
        decisions: { "browser-notes": "adopt", "browser-collections": "leave" },
      }),
    );

    const outcome = await runAdoption(input);

    expect(outcome.kind).toBe("complete");
    expect(workspace.paths().filter((p) => p.startsWith("books/"))).toEqual([]);
    expect(workspace.paths().some((p) => p.includes(".."))).toBe(false);
  });

  it.each(["a/b", "../x", ".."])(
    "refuses to build an operation for the id %s, before writing anything",
    async (unsafe) => {
      const workspace = createMemoryFs();
      threeNotes();
      setBrowserBooks([book("c1", "Walks", ["n1"])]);
      const { input } = await prepare(
        workspace,
        planOf({
          decisions: {
            "browser-notes": "adopt",
            "browser-collections": "adopt",
          },
        }),
      );
      const inventories = input.inventories.map((inv) =>
        inv.sourceId === "browser-collections"
          ? {
              ...inv,
              items: inv.items.map((item) => ({ ...item, id: unsafe })),
            }
          : inv,
      );
      const before = workspace.snapshot();

      const error = await runAdoption({ ...input, inventories }).catch(
        (e: unknown) => e,
      );

      expect(error).toBeInstanceOf(AdoptionError);
      expect(error).toMatchObject({ code: "blocked" });
      expect(workspace.snapshot()).toEqual(before);
    },
  );
});

describe("a write that fails part-way", () => {
  const pauseAtSecondNote = async (workspace: MemoryFs) => {
    threeNotes();
    const prepared = await prepare(workspace);
    workspace.failWrites({
      match: /-n2\.md$/,
      error: new DOMException(
        "The quota has been exceeded.",
        "QuotaExceededError",
      ),
    });
    const outcome = await runAdoption(prepared.input);
    return { ...prepared, outcome };
  };

  it("pauses with the destination incomplete and every remaining operation listed", async () => {
    const workspace = createMemoryFs();
    const { outcome } = await pauseAtSecondNote(workspace);

    expect(outcome.kind).toBe("paused");
    expect(outcome.journal.status).toBe("paused");
    expect(remainingOps(outcome.journal).map((o) => [o.id, o.status])).toEqual([
      ["browser-notes:n2", "failed"],
      ["browser-notes:n3", "pending"],
    ]);
    const failed = outcome.journal.operations.find(
      (o) => o.status === "failed",
    );
    expect(failed?.error).toMatch(/not enough space/i);
    expect(workspace.read(notePath("n1", "The footbridge"))).toContain(
      "Planks",
    );
    // The failed file holds no half-written content, and n3 was never started.
    expect(workspace.read(notePath("n2", "Heron count")) ?? "").toBe("");
    expect(workspace.exists(notePath("n3", "Tide table"))).toBe(false);
    expect(outcome.journal.accounting).toEqual({
      adopted: 1,
      deferred: 0,
      blocked: 2,
    });
    const onDisk = await readJournal(workspace.root);
    expect(onDisk).toEqual({ kind: "ok", journal: outcome.journal });
  });

  it("keeps every source and deletes nothing", async () => {
    const workspace = createMemoryFs();
    await pauseAtSecondNote(workspace);
    const notes = JSON.parse(
      localStorage.getItem("glassbox.notes.v1") as string,
    ) as { id: string }[];
    expect(notes.map((n) => n.id)).toEqual(["n1", "n2", "n3"]);
    expect(removals(workspace)).toEqual([]);
  });

  it("resumes the remaining operations without duplicating or rewriting finished ones", async () => {
    const workspace = createMemoryFs();
    await pauseAtSecondNote(workspace);
    workspace.clearMutations();

    const outcome = await resumeAdoption({ root: workspace.root, now });

    expect(outcome.kind).toBe("complete");
    if (outcome.kind === "sources-changed") return;
    expect(outcome.changedOps).toEqual([]);
    expect(workspace.writes()).not.toContain(notePath("n1", "The footbridge"));
    expect(
      workspace
        .paths()
        .filter((p) => p.startsWith("notes/"))
        .sort(),
    ).toEqual(
      [
        notePath("n1", "The footbridge"),
        notePath("n2", "Heron count"),
        notePath("n3", "Tide table"),
      ].sort(),
    );
    const n2 = parseNote(
      workspace.read(notePath("n2", "Heron count")) as string,
    );
    expect(n2.ok && n2.note.body).toBe("Four at dawn.");
    expect(outcome.journal.status).toBe("complete");
    expect(outcome.journal.accounting).toEqual({
      adopted: 3,
      deferred: 0,
      blocked: 0,
    });
    expect(removals(workspace)).toEqual([]);
  });

  it("can pause again on a second failure and still finish on the next resume", async () => {
    const workspace = createMemoryFs();
    await pauseAtSecondNote(workspace);
    workspace.failWrites({ match: /-n3\.md$/ });
    const second = await resumeAdoption({ root: workspace.root, now });
    expect(second.kind).toBe("paused");
    const third = await resumeAdoption({ root: workspace.root, now });
    expect(third.kind).toBe("complete");
    expect(
      workspace.paths().filter((p) => p.startsWith("notes/")),
    ).toHaveLength(3);
  });

  it("records a write that landed but whose progress could not be saved, instead of writing it twice", async () => {
    const workspace = createMemoryFs();
    seedManifest(workspace);
    setBrowserNotes([note("n1", "The footbridge", "Planks and rope.")]);
    const { input } = await prepare(workspace);
    let journalWrites = 0;
    // The first journal write is the start; the second records n1 as done.
    workspace.failWrites({
      match: (path) => path === JOURNAL_PATH && ++journalWrites === 2,
      error: new Error("disk on fire"),
    });

    const error = await runAdoption(input).catch((e: unknown) => e);

    expect(error).toMatchObject({ code: "journal-unwritable" });
    const path = notePath("n1", "The footbridge");
    expect(workspace.read(path)).toContain("Planks");
    const onDisk = await readJournal(workspace.root);
    expect(onDisk).toMatchObject({
      kind: "ok",
      journal: { operations: [{ status: "pending" }] },
    });
    workspace.clearMutations();

    const outcome = await resumeAdoption({ root: workspace.root, now });

    expect(outcome.kind).toBe("complete");
    expect(workspace.writes()).not.toContain(path);
    expect(workspace.paths().filter((p) => p.startsWith("notes/"))).toEqual([
      path,
    ]);
  });
});

describe("resumeAdoption", () => {
  const paused = async (workspace: MemoryFs) => {
    threeNotes();
    const { input } = await prepare(workspace);
    workspace.failWrites({ match: /-n2\.md$/ });
    return runAdoption(input);
  };

  it("has nothing to resume without a journal", async () => {
    const workspace = createMemoryFs();
    await expect(
      resumeAdoption({ root: workspace.root }),
    ).rejects.toMatchObject({
      code: "no-journal",
    });
    expect(workspace.mutations).toEqual([]);
  });

  it("leaves a malformed journal untouched", async () => {
    const workspace = createMemoryFs();
    workspace.seed(JOURNAL_PATH, "{oops");
    await expect(
      resumeAdoption({ root: workspace.root }),
    ).rejects.toMatchObject({
      code: "journal-malformed",
    });
    expect(workspace.read(JOURNAL_PATH)).toBe("{oops");
    expect(workspace.writes()).toEqual([]);
  });

  it("reports the changed browser source and writes nothing when a source changed", async () => {
    const workspace = createMemoryFs();
    await paused(workspace);
    setBrowserNotes([
      note("n1", "The footbridge", "Planks and rope."),
      note("n2", "Heron count", "Five at dawn, edited."),
      note("n3", "Tide table", "High at six."),
    ]);
    workspace.clearMutations();

    const outcome = await resumeAdoption({ root: workspace.root, now });

    expect(outcome).toEqual({
      kind: "sources-changed",
      changed: ["browser-notes"],
    });
    expect(workspace.mutations).toEqual([]);
  });

  it("reports the folder as changed when something new appeared in it", async () => {
    const workspace = createMemoryFs();
    await paused(workspace);
    workspace.seed("notes/arrived-later.md", "text");
    workspace.clearMutations();
    const outcome = await resumeAdoption({ root: workspace.root, now });
    expect(outcome).toEqual({ kind: "sources-changed", changed: ["folder"] });
    expect(workspace.mutations).toEqual([]);
  });

  it("reports finished writes that were edited or deleted since, and does not touch them", async () => {
    const workspace = createMemoryFs();
    await paused(workspace);
    const n1 = notePath("n1", "The footbridge");
    workspace.seed(n1, "edited by hand");
    workspace.seed(
      MANIFEST_PATH,
      JSON.stringify({
        schema: 1,
        workspaceId: WS,
        name: "Renamed",
        createdAt: "2026-03-01T10:00:00.000Z",
      }),
    );
    workspace.clearMutations();

    const outcome = await resumeAdoption({ root: workspace.root, now });

    expect(outcome.kind).toBe("complete");
    if (outcome.kind === "sources-changed") return;
    expect(outcome.changedOps.map((c) => [c.path, c.reason]).sort()).toEqual(
      [
        [MANIFEST_PATH, "changed"],
        [n1, "changed"],
      ].sort(),
    );
    expect(workspace.read(n1)).toBe("edited by hand");
    expect(workspace.writes()).not.toContain(n1);
  });

  it("reports a finished write that is now missing without recreating it", async () => {
    const workspace = createMemoryFs();
    await paused(workspace);
    const n1 = notePath("n1", "The footbridge");
    await (
      await workspace.root.getDirectoryHandle("notes")
    ).removeEntry(n1.replace("notes/", ""));
    const outcome = await resumeAdoption({ root: workspace.root, now });
    expect(outcome.kind === "sources-changed").toBe(false);
    if (outcome.kind === "sources-changed") return;
    expect(outcome.changedOps).toEqual([
      expect.objectContaining({ path: n1, reason: "missing" }),
    ]);
    expect(workspace.exists(n1)).toBe(false);
  });

  it("returns a finished adoption as it is without writing", async () => {
    const workspace = createMemoryFs();
    threeNotes();
    await run(workspace);
    workspace.clearMutations();
    const outcome = await resumeAdoption({ root: workspace.root, now });
    expect(outcome.kind).toBe("complete");
    expect(workspace.writes()).toEqual([]);
  });

  it("does not complete a manifest that someone else wrote in the meantime", async () => {
    const workspace = createMemoryFs();
    threeNotes();
    const { input } = await prepare(workspace);
    workspace.failWrites({ match: MANIFEST_PATH });
    const first = await runAdoption(input);
    expect(first.kind).toBe("paused");
    workspace.seed(
      MANIFEST_PATH,
      JSON.stringify({
        schema: 1,
        workspaceId: "ws-other",
        name: "Other",
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    );
    const before = workspace.snapshot();
    await expect(
      resumeAdoption({ root: workspace.root, now }),
    ).rejects.toMatchObject({
      code: "destination-mismatch",
    });
    expect(workspace.snapshot()).toEqual(before);
  });

  it("completes a manifest that an interrupted attempt left empty", async () => {
    const workspace = createMemoryFs();
    threeNotes();
    const { input } = await prepare(workspace);
    workspace.failWrites({ match: MANIFEST_PATH });
    expect((await runAdoption(input)).kind).toBe("paused");
    const outcome = await resumeAdoption({ root: workspace.root, now });
    expect(outcome.kind).toBe("complete");
    expect((await readManifest(workspace.root)).kind).toBe("ok");
  });
});

describe("computeAccounting", () => {
  it("counts every item exactly once", async () => {
    const workspace = createMemoryFs();
    seedFolderNote(workspace, note("f1", "Existing page"));
    threeNotes();
    setBrowserBooks([book("b1", "Walks", ["n1"])]);
    const inventories = await discoverAll(workspace.root);
    const total = inventories.reduce((sum, inv) => sum + inv.items.length, 0);
    const plan = planOf();
    const accounting = computeAccounting(inventories, plan, []);
    expect(accounting.adopted + accounting.deferred + accounting.blocked).toBe(
      total,
    );
  });
});
