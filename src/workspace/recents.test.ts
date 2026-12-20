import { createMemoryFs, domError } from "../test/memoryFs";
import {
  createMemoryWorkspaceDb,
  locationFor,
} from "../test/memoryWorkspaceDb";
import {
  forgetLocation,
  locationHint,
  matchLocation,
  priorLocation,
  queryAccess,
  sortLocations,
} from "./recents";

const MANIFEST = ".glassbox/workspace.json";
const manifest = (workspaceId: string) =>
  JSON.stringify({
    schema: 1,
    workspaceId,
    name: "Field notebook",
    createdAt: "2026-03-01T10:00:00.000Z",
  });

const goneHandle = (root: FileSystemDirectoryHandle) =>
  Object.assign(root, {
    values: () => {
      const gone = {
        next: () =>
          Promise.reject(domError("NotFoundError", "The folder was moved.")),
        [Symbol.asyncIterator]: () => gone,
      };
      return gone;
    },
  });

describe("matchLocation", () => {
  it("finds the remembered location when the same folder is picked again", async () => {
    const fs = createMemoryFs("field-notebook");
    const entry = locationFor(fs.root);
    expect(await matchLocation(fs.root, [entry])).toEqual({
      kind: "same",
      entry,
    });
  });

  it("treats two different folders with the same name as two locations", async () => {
    const first = createMemoryFs("field-notebook");
    const second = createMemoryFs("field-notebook");
    expect(await matchLocation(second.root, [locationFor(first.root)])).toEqual(
      { kind: "none" },
    );
  });

  it("reports unknown when the browser cannot compare a remembered handle", async () => {
    const fs = createMemoryFs("field-notebook");
    const other = createMemoryFs("reading-room");
    const entry = locationFor(
      Object.assign(other.root, {
        isSameEntry: async () => {
          throw domError("NotAllowedError", "No.");
        },
      }),
    );
    expect(await matchLocation(fs.root, [entry])).toEqual({
      kind: "unknown",
      entries: [entry],
    });
  });
});

describe("locationHint", () => {
  it("adds the id and date only to rows that share a display name", () => {
    const a = locationFor(createMemoryFs("field-notebook").root, {
      workspaceId: "a1b2c3d4-0000",
      lastOpenedAt: "2026-03-05T10:00:00.000Z",
    });
    const b = locationFor(createMemoryFs("field-notebook").root, {
      workspaceId: "ffee9988-0000",
    });
    const c = locationFor(createMemoryFs("reading-room").root, {
      name: "Reading room",
    });
    const all = [a, b, c];
    expect(locationHint(a, all)).toMatch(/^ID a1b2 · Last opened /);
    expect(locationHint(b, all)).toMatch(/^ID ffee · Added /);
    expect(locationHint(c, all)).toBe('Folder "reading-room"');
  });

  it("treats two blank names as the same display name and shows their folders", () => {
    const a = locationFor(createMemoryFs("archive-2027").root, {
      name: "",
      workspaceId: "a1b2c3d4-0000",
    });
    const b = locationFor(createMemoryFs("archive-2028").root, {
      name: "   ",
      workspaceId: "ffee9988-0000",
    });
    expect(locationHint(a, [a, b])).toMatch(
      /^Folder "archive-2027" · ID a1b2 · Added /,
    );
    expect(locationHint(b, [a, b])).toMatch(
      /^Folder "archive-2028" · ID ffee · Added /,
    );
  });

  it("names the folder of a renamed workspace", () => {
    const a = locationFor(createMemoryFs("archive-2027").root, {
      name: "Small observations",
    });
    expect(locationHint(a, [a])).toBe('Folder "archive-2027"');
  });
});

describe("sortLocations", () => {
  it("puts the current location first, then the most recently opened", () => {
    const old = locationFor(createMemoryFs("old").root, {
      lastOpenedAt: "2026-01-01T00:00:00.000Z",
    });
    const recent = locationFor(createMemoryFs("recent").root, {
      lastOpenedAt: "2026-03-01T00:00:00.000Z",
    });
    const current = locationFor(createMemoryFs("current").root);
    expect(
      sortLocations([old, current, recent], current.entryId).map((e) => e.name),
    ).toEqual(["current", "recent", "old"]);
  });

  it("orders never-opened locations by display name, with a blank name as Untitled workspace", () => {
    const blank = locationFor(createMemoryFs("z-folder").root, { name: "" });
    const v = locationFor(createMemoryFs("a-folder").root, { name: "Velvet" });
    const a = locationFor(createMemoryFs("m-folder").root, { name: "Atlas" });
    expect(sortLocations([v, blank, a], null).map((e) => e.name)).toEqual([
      "Atlas",
      "",
      "Velvet",
    ]);
  });
});

describe("queryAccess", () => {
  it("falls back to read when write is not granted, without prompting", async () => {
    const fs = createMemoryFs();
    const request = vi.fn();
    Object.assign(fs.root, {
      queryPermission: async ({ mode }: { mode: string }) =>
        mode === "read" ? "granted" : "prompt",
      requestPermission: request,
    });
    expect(await queryAccess(fs.root)).toBe("read");
    expect(request).not.toHaveBeenCalled();
  });

  it("counts a permission query that never answers as unavailable", async () => {
    const fs = createMemoryFs();
    Object.assign(fs.root, { queryPermission: () => new Promise(() => {}) });
    expect(await queryAccess(fs.root, 10)).toBe("unavailable");
  });
});

describe("priorLocation", () => {
  it("is missing when the previous folder is gone", async () => {
    const prev = createMemoryFs("field-notebook");
    const entry = locationFor(goneHandle(prev.root));
    expect(await priorLocation(entry, "ws-1", { kind: "none" })).toBe(
      "missing",
    );
  });

  it("is elsewhere when the previous folder now holds another workspace", async () => {
    const prev = createMemoryFs("field-notebook");
    prev.seed(MANIFEST, manifest("ws-other"));
    expect(
      await priorLocation(locationFor(prev.root), "ws-1", { kind: "none" }),
    ).toBe("elsewhere");
  });

  it("is present when the previous folder still holds the same workspace", async () => {
    const prev = createMemoryFs("field-notebook");
    prev.seed(MANIFEST, manifest("ws-1"));
    expect(
      await priorLocation(locationFor(prev.root), "ws-1", { kind: "none" }),
    ).toBe("present");
  });

  it("is unverified when the previous folder cannot be read without asking", async () => {
    const prev = createMemoryFs("field-notebook");
    prev.seed(MANIFEST, manifest("ws-1"));
    prev.denyPermission("all");
    expect(
      await priorLocation(locationFor(prev.root), "ws-1", { kind: "none" }),
    ).toBe("unverified");
  });

  it("is unverified when the handle comparison itself failed", async () => {
    const prev = createMemoryFs("field-notebook");
    prev.seed(MANIFEST, manifest("ws-1"));
    const entry = locationFor(prev.root);
    expect(
      await priorLocation(entry, "ws-1", { kind: "unknown", entries: [entry] }),
    ).toBe("unverified");
  });
});

describe("forgetLocation", () => {
  const draft = (workspaceId: string, noteId: string) => ({
    schema: 1 as const,
    workspaceId,
    noteId,
    workspaceName: "Reading room",
    title: "Document 17",
    body: "Unsaved words.",
    format: "prose" as const,
    baseRevision: null,
    baseUpdatedAt: 0,
    savedAt: "2026-03-02T10:00:00.000Z",
  });

  it("removes the row and keeps its drafts without touching the folder", async () => {
    const fs = createMemoryFs("reading-room");
    const before = fs.snapshot();
    const entry = locationFor(fs.root, { workspaceId: "ws-b" });
    const db = createMemoryWorkspaceDb({ locations: [entry] });
    await db.putDrafts([draft("ws-b", "17")]);

    await forgetLocation(db, entry, {
      currentEntryId: null,
      discardDrafts: false,
    });

    expect(db.locations.has(entry.entryId)).toBe(false);
    expect(await db.countDrafts("ws-b")).toBe(1);
    expect(fs.snapshot()).toEqual(before);
    expect(fs.mutations).toEqual([]);
  });

  it("discards the workspace's drafts when asked to", async () => {
    const entry = locationFor(createMemoryFs("reading-room").root, {
      workspaceId: "ws-b",
    });
    const db = createMemoryWorkspaceDb({ locations: [entry] });
    await db.putDrafts([draft("ws-b", "17")]);
    await db.putDrafts([draft("ws-other", "17")]);

    await forgetLocation(db, entry, {
      currentEntryId: null,
      discardDrafts: true,
    });

    expect(await db.countDrafts("ws-b")).toBe(0);
    expect(await db.countDrafts("ws-other")).toBe(1);
  });

  it("never forgets the open workspace's location", async () => {
    const entry = locationFor(createMemoryFs("field-notebook").root);
    const db = createMemoryWorkspaceDb({ locations: [entry] });

    await forgetLocation(db, entry, {
      currentEntryId: entry.entryId,
      discardDrafts: true,
    });

    expect(db.locations.has(entry.entryId)).toBe(true);
    expect(db.calls).toEqual([]);
  });
});
