import { createMemoryFs } from "../test/memoryFs";
import {
  book,
  conversation,
  note,
  seedFolderBook,
  seedFolderChat,
  seedFolderNote,
  setBrowserBooks,
  setBrowserConversations,
  setBrowserNotes,
  writeForbiddenStorage,
} from "../test/workspaceFixtures";
import {
  BROWSER_KEYS,
  discoverAll,
  discoverBrowser,
  discoverFolder,
  inventoryChecksum,
} from "./discover";
import { parseNote } from "../storage/markdown";
import { noteToMarkdown } from "./records";
import { WorkspaceAccessError, type SourceInventory } from "./types";

const bySource = (inventories: SourceInventory[], id: string) =>
  inventories.find((inv) => inv.sourceId === id) as SourceInventory;

describe("discoverFolder", () => {
  it("lists notes, collections and conversations by name and path", async () => {
    const fs = createMemoryFs("Field notebook");
    const path = seedFolderNote(fs, note("n1", "The footbridge", "Planks."));
    seedFolderBook(fs, book("b1", "Walks", ["n1"]));
    seedFolderChat(
      fs,
      conversation("c1", "What about the footbridge?", ["n1"]),
    );

    const inv = await discoverFolder(fs.root);

    expect(inv.label).toBe("Field notebook");
    expect(inv.available).toBe(true);
    expect(inv.items.map((i) => [i.kind, i.id, i.title, i.path])).toEqual([
      ["note", "n1", "The footbridge", path],
      ["collection", "b1", "Walks", "books/b1.json"],
      ["conversation", "c1", "What about the footbridge?", "chats/c1.json"],
    ]);
    expect(inv.items[0].provenance).toBe(path);
    expect(inv.corrupt).toEqual([]);
    expect(inv.rawPayloads.map((p) => p.path).sort()).toEqual(
      [path, "books/b1.json", "chats/c1.json"].sort(),
    );
  });

  it("names every corrupt file and why, and still lists the good ones", async () => {
    const fs = createMemoryFs();
    seedFolderNote(fs, note("n1", "The footbridge"));
    // Notes 04: a plain Markdown file is a document; only bytes that are not
    // UTF-8 make a note file corrupt.
    fs.seed("notes/plain.md", "no frontmatter at all");
    fs.seed("notes/torn.md", new Uint8Array([0x61, 0xff, 0x62]));
    fs.seed("books/broken.json", "{oops");
    fs.seed("chats/list.json", "[]");

    const inv = await discoverFolder(fs.root);

    expect(inv.items).toHaveLength(2);
    expect(inv.items.map((i) => i.id)).toContain("n1");
    expect(inv.corrupt.map((c) => c.path).sort()).toEqual([
      "books/broken.json",
      "chats/list.json",
      "notes/torn.md",
    ]);
    expect(inv.corrupt.every((c) => c.reason.length > 0)).toBe(true);
    expect(inv.corrupt.find((c) => c.path === "notes/torn.md")?.reason).toMatch(
      /not supported UTF-8 Markdown/,
    );
    // Corrupt files are still backed up.
    expect(inv.rawPayloads.map((p) => p.path)).toContain("notes/torn.md");
  });

  it("reports a file that is not UTF-8 as corrupt and keeps its bytes", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/latin.md", new Uint8Array([0x2d, 0xff, 0xfe, 0x2d]));
    const inv = await discoverFolder(fs.root);
    expect(inv.corrupt).toEqual([
      expect.objectContaining({ path: "notes/latin.md" }),
    ]);
    expect(inv.rawPayloads).toEqual([
      expect.objectContaining({ path: "notes/latin.md", encoding: "base64" }),
    ]);
  });

  it("treats a folder with no notes, books or chats as empty without creating them", async () => {
    const fs = createMemoryFs();
    const inv = await discoverFolder(fs.root);
    expect(inv.items).toEqual([]);
    expect(inv.corrupt).toEqual([]);
    expect(fs.mutations).toEqual([]);
  });

  it("lists unresolved relationships with where they were found", async () => {
    const fs = createMemoryFs();
    seedFolderNote(fs, note("n1", "The footbridge"));
    seedFolderBook(
      fs,
      book("b1", "Walks", ["n1", "gone"], {
        stories: [{ startsAt: "lost", title: "Part two" }],
      }),
    );
    const inv = await discoverFolder(fs.root);
    expect(
      inv.unresolved.map((u) => [u.fromId, u.missingNoteId, u.where]),
    ).toEqual([
      ["b1", "gone", "chapterIds[1]"],
      ["b1", "lost", "stories[0].startsAt"],
    ]);
  });

  it("throws a named access error when permission is denied", async () => {
    const fs = createMemoryFs();
    seedFolderNote(fs, note("n1", "The footbridge"));
    fs.denyPermission("all");
    await expect(discoverFolder(fs.root)).rejects.toBeInstanceOf(
      WorkspaceAccessError,
    );
  });

  it("reports a file that cannot be read as corrupt rather than throwing", async () => {
    const fs = createMemoryFs();
    seedFolderNote(fs, note("n1", "The footbridge"));
    fs.seed("notes/locked.md", "x");
    fs.failReads("notes/locked.md");
    const inv = await discoverFolder(fs.root);
    expect(inv.items).toHaveLength(1);
    expect(inv.corrupt[0]).toMatchObject({ path: "notes/locked.md" });
    expect(inv.corrupt[0].reason).toMatch(/could not be read/);
  });
});

describe("discoverBrowser", () => {
  it("returns three inventories keyed by their localStorage keys", async () => {
    setBrowserNotes([note("n1", "The footbridge")]);
    setBrowserBooks([book("b1", "Walks", ["n1"])]);
    setBrowserConversations([conversation("c1", "Ask", ["n1"])]);

    const inventories = await discoverBrowser();

    expect(inventories.map((i) => i.sourceId)).toEqual([
      "browser-notes",
      "browser-collections",
      "browser-conversations",
    ]);
    expect(inventories[0].items[0]).toMatchObject({
      id: "n1",
      title: "The footbridge",
      path: `${BROWSER_KEYS["browser-notes"]}[0]`,
      provenance: `localStorage ${BROWSER_KEYS["browser-notes"]}[0]`,
    });
    expect(inventories[1].items[0].collection?.chapterIds).toEqual(["n1"]);
  });

  it("treats an absent key as available and empty", async () => {
    const [notes] = await discoverBrowser();
    expect(notes).toMatchObject({ available: true, items: [], corrupt: [] });
  });

  it("names each corrupt record by its index and a duplicate id as corrupt", async () => {
    setBrowserNotes([
      note("n1", "The footbridge"),
      { id: "n2", title: 4 },
      "text",
      note("n1", "A second footbridge"),
    ]);
    const [notes] = await discoverBrowser();
    expect(notes.items.map((i) => i.id)).toEqual(["n1"]);
    const key = BROWSER_KEYS["browser-notes"];
    expect(notes.corrupt.map((c) => c.path)).toEqual([
      `${key}[1]`,
      `${key}[2]`,
      `${key}[3]`,
    ]);
    expect(notes.corrupt[2].reason).toMatch(/repeats id n1/);
  });

  it.each(["a/b", "../x", "..", "a\\b"])(
    "reports a collection or conversation id of %s as corrupt by name, and keeps the safe ones",
    async (unsafe) => {
      setBrowserBooks([book("c1", "Walks", []), book(unsafe, "Odd", [])]);
      setBrowserConversations([
        conversation("q1", "Ask one"),
        conversation(unsafe, "Ask two"),
      ]);

      const inventories = await discoverBrowser();

      const collections = bySource(inventories, "browser-collections");
      const conversations = bySource(inventories, "browser-conversations");
      expect(collections.items.map((i) => i.id)).toEqual(["c1"]);
      expect(conversations.items.map((i) => i.id)).toEqual(["q1"]);
      expect(collections.corrupt).toEqual([
        expect.objectContaining({
          path: `${BROWSER_KEYS["browser-collections"]}[1]`,
          reason: expect.stringContaining(JSON.stringify(unsafe)),
        }),
      ]);
      expect(conversations.corrupt).toHaveLength(1);
      expect(bySource(inventories, "browser-notes").corrupt).toEqual([]);
    },
  );

  it("reports unparseable JSON in a key as one corrupt record for that key", async () => {
    localStorage.setItem(BROWSER_KEYS["browser-notes"], "{oops");
    const [notes] = await discoverBrowser();
    expect(notes.items).toEqual([]);
    expect(notes.corrupt).toEqual([
      expect.objectContaining({ path: BROWSER_KEYS["browser-notes"] }),
    ]);
    expect(notes.rawPayloads[0].contents).toBe("{oops");
  });

  it("reports unreadable browser storage as unavailable", async () => {
    const storage = {
      ...writeForbiddenStorage().storage,
      getItem: () => {
        throw new Error("storage disabled");
      },
    } as Storage;
    const [notes] = await discoverBrowser(storage);
    expect(notes.available).toBe(false);
    expect(notes.corrupt[0].reason).toMatch(/storage disabled/);
  });

  it("flags a collection pointing at a note that is not in the browser notes", async () => {
    setBrowserNotes([note("n1", "The footbridge")]);
    setBrowserBooks([book("b1", "Walks", ["n1", "elsewhere"])]);
    const [, collections] = await discoverBrowser();
    expect(collections.unresolved).toEqual([
      expect.objectContaining({
        fromId: "b1",
        missingNoteId: "elsewhere",
        where: "chapterIds[1]",
      }),
    ]);
    expect(collections.references.map((r) => r.noteId)).toEqual([
      "n1",
      "elsewhere",
    ]);
  });

  it("flags a conversation citing a missing note, with the message path", async () => {
    setBrowserNotes([note("n1", "The footbridge")]);
    setBrowserConversations([conversation("c1", "Ask", ["n1", "gone"])]);
    const [, , conversations] = await discoverBrowser();
    expect(conversations.unresolved).toEqual([
      expect.objectContaining({
        missingNoteId: "gone",
        where: "messages[1].answer.sources[1]",
      }),
    ]);
  });

  it("marks a conversation already stamped for a workspace", async () => {
    setBrowserNotes([note("n1", "The footbridge")]);
    setBrowserConversations([
      conversation("c1", "Ask", ["n1"], { workspaceId: "ws-other" }),
    ]);
    const [, , conversations] = await discoverBrowser();
    expect(conversations.items[0].claimedWorkspaceId).toBe("ws-other");
  });

  it("reports a note that cannot be written without loss as corrupt", async () => {
    setBrowserNotes([
      note("n1", "The footbridge"),
      note("bad/id", "Slashes in an id"),
      note("n3", "Odd metadata", "x", { "not a key": 1 }),
    ]);
    const [notes] = await discoverBrowser();
    expect(notes.items.map((i) => i.id)).toEqual(["n1"]);
    expect(notes.corrupt).toHaveLength(2);
  });
});

describe("lossless preservation", () => {
  it("keeps names, bodies, dates, tags, format and unknown metadata in the Markdown it would write", async () => {
    const record = note(
      "n1",
      "The footbridge: a field note",
      "Line one.\n\nLine two — é",
      {
        tags: ["ai-generated", "walks"],
        format: "verse",
        createdAt: "2025-11-03T07:30:00.000Z",
        updatedAt: "2025-12-04T08:45:00.000Z",
        mood: "calm",
        sizes: { a: 1 },
      },
    );
    const built = noteToMarkdown(record);
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.text).toContain('title: "The footbridge: a field note"');
    expect(built.text).toContain("createdAt: 2025-11-03T07:30:00.000Z");
    expect(built.text).toContain("updatedAt: 2025-12-04T08:45:00.000Z");
    expect(built.text).toContain("mood");
    expect(built.text).toContain("Line one.\n\nLine two — é");
    expect(built.text).toContain("ai-generated");
    expect(built.text).toContain('format: "verse"');
    const parsed = parseNote(built.text);
    expect(parsed.ok && parsed.note).toMatchObject({
      id: "n1",
      title: "The footbridge: a field note",
      body: "Line one.\n\nLine two — é",
      tags: ["ai-generated", "walks"],
      format: "verse",
      createdAt: "2025-11-03T07:30:00.000Z",
      updatedAt: "2025-12-04T08:45:00.000Z",
    });
    setBrowserNotes([record]);
    const [notes] = await discoverBrowser();
    expect(notes.items[0].annotations).toEqual(
      expect.arrayContaining(["tag: ai-generated"]),
    );
    expect(notes.items[0].annotations.join(" ")).toMatch(/mood/);
  });

  it("shows a collection's chapters, unnumbered notes and stories in order", async () => {
    setBrowserNotes([note("a", "A"), note("b", "B"), note("c", "C")]);
    setBrowserBooks([
      book("b1", "Walks", ["c", "a", "b"], {
        unnumberedIds: ["b"],
        stories: [
          { startsAt: "c", title: "First" },
          { startsAt: "b", title: "Second" },
        ],
        theme: "moss",
      }),
    ]);
    const [, collections] = await discoverBrowser();
    expect(collections.items[0].collection).toEqual({
      chapterIds: ["c", "a", "b"],
      unnumberedIds: ["b"],
      stories: [
        { startsAt: "c", title: "First" },
        { startsAt: "b", title: "Second" },
      ],
    });
    expect(collections.unresolved).toEqual([]);
    // The raw record is held verbatim for adoption.
    const raw = JSON.parse(collections.rawPayloads[0].contents) as {
      theme: string;
    }[];
    expect(raw[0].theme).toBe("moss");
  });
});

describe("discovery writes nothing", () => {
  it("makes no mutation on the folder and no write to browser storage", async () => {
    const fs = createMemoryFs("Field notebook");
    seedFolderNote(fs, note("n1", "The footbridge"));
    seedFolderBook(fs, book("b1", "Walks", ["n1"]));
    seedFolderChat(fs, conversation("c1", "Ask", ["n1"]));
    fs.seed("notes/torn.md", "no frontmatter");
    const notes = JSON.stringify([note("n2", "Second")]);
    const { storage, calls } = writeForbiddenStorage({
      [BROWSER_KEYS["browser-notes"]]: notes,
      [BROWSER_KEYS["browser-collections"]]: "{oops",
    });
    const before = fs.snapshot();

    const inventories = await discoverAll(fs.root, storage);

    expect(inventories).toHaveLength(4);
    expect(fs.mutations).toEqual([]);
    expect(fs.snapshot()).toEqual(before);
    expect(calls).toEqual([]);
  });

  it("does not touch jsdom localStorage either", async () => {
    setBrowserNotes([note("n1", "The footbridge")]);
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const removeItem = vi.spyOn(Storage.prototype, "removeItem");
    await discoverAll(createMemoryFs().root);
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe("inventoryChecksum", () => {
  it("is stable, and changes when any payload — even a corrupt one — changes", async () => {
    const fs = createMemoryFs();
    seedFolderNote(fs, note("n1", "The footbridge"));
    fs.seed("notes/torn.md", "bad");
    const first = await discoverFolder(fs.root);
    expect((await discoverFolder(fs.root)).checksum).toBe(first.checksum);
    fs.seed("notes/torn.md", "bad, edited");
    expect((await discoverFolder(fs.root)).checksum).not.toBe(first.checksum);
  });

  it("leaves out excluded paths", async () => {
    const fs = createMemoryFs();
    const path = seedFolderNote(fs, note("n1", "The footbridge"));
    const inv = await discoverFolder(fs.root);
    const without = await inventoryChecksum(inv.rawPayloads, new Set([path]));
    expect(without).toBe(await inventoryChecksum([]));
  });
});

describe("discoverAll", () => {
  it("returns the folder first, then the three browser sources", async () => {
    const inventories = await discoverAll(createMemoryFs().root);
    expect(inventories.map((i) => i.sourceId)).toEqual([
      "folder",
      "browser-notes",
      "browser-collections",
      "browser-conversations",
    ]);
    expect(bySource(inventories, "folder").items).toEqual([]);
  });
});
