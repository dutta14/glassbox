// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D7, D8, D9, D10)
import { describe, expect, it } from "vitest";
import { createMemoryFs } from "../test/memoryFs";
import { createFileSystemStore } from "./fileSystemStore";
import { serialiseNote } from "./markdown";
import { EDITOR_COPY } from "../engine/editorCopy";
import { DocumentChangedOnDisk, DocumentExists } from "../document/write";
import type { Note } from "../types";

const byPath = (notes: Note[], path: string): Note => {
  const note = notes.find((n) => n.source?.path === path);
  if (!note) throw new Error(`no note for ${path}`);
  return note;
};

const registryIds = (
  fs: ReturnType<typeof createMemoryFs>,
): Record<string, string> => {
  const text = fs.read(".glassbox/documents.json");
  if (text === null) return {};
  const parsed = JSON.parse(text) as {
    documents: Record<string, { id: string }>;
  };
  return Object.fromEntries(
    Object.entries(parsed.documents).map(([path, entry]) => [path, entry.id]),
  );
};

/* What a case-insensitive disk (macOS, Windows) does: any spelling of an
   existing name opens that file. */
const caseInsensitive = (fs: ReturnType<typeof createMemoryFs>): void => {
  const getDir = fs.root.getDirectoryHandle.bind(fs.root);
  fs.root.getDirectoryHandle = async (name, options) => {
    const handle = await getDir(name, options);
    if (name !== "notes") return handle;
    const actual = async (wanted: string): Promise<string> => {
      for await (const entry of handle.values())
        if (entry.name.toLowerCase() === wanted.toLowerCase())
          return entry.name;
      return wanted;
    };
    return Object.assign(Object.create(handle) as FileSystemDirectoryHandle, {
      values: () => handle.values(),
      getFileHandle: async (n: string, o?: FileSystemGetFileOptions) =>
        handle.getFileHandle(await actual(n), o),
      removeEntry: async (n: string, o?: FileSystemRemoveOptions) =>
        handle.removeEntry(await actual(n), o),
    });
  };
};

const raw = (fs: ReturnType<typeof createMemoryFs>, path: string): string =>
  new TextDecoder("utf-8", { ignoreBOM: true }).decode(fs.readBytes(path)!);

const fresh = (over: Partial<Note> = {}): Note => ({
  id: "new-1",
  title: "",
  body: "Hello #idea",
  tags: ["idea"],
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
  ...over,
});

describe("no-op saves (D10.2)", () => {
  it.each([
    ["LF with comments", "---\n# c\nb: 2\na: 1\n---\n\nBody\n"],
    ["CRLF", "---\r\ntitle: T\r\n---\r\n\r\nOne\r\nTwo\r\n"],
    ["BOM", "\uFEFFBody without final newline"],
    ["mixed", "One\r\nTwo\nThree\r\n"],
  ])("writes nothing for an unchanged %s file", async (_, text) => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", text);
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();
    fs.clearMutations();
    await store.put(note);
    expect(fs.writes()).toEqual([]);
    expect(raw(fs, "notes/a.md")).toBe(text);
  });

  it("keeps CRLF and the absent final newline when the body changes", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "---\r\ntitle: T\r\n---\r\n\r\nOne\r\nTwo");
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();
    await store.put({ ...note, body: "One\nTwo\nThree" });
    expect(fs.read("notes/a.md")).toBe(
      "---\r\ntitle: T\r\n---\r\n\r\nOne\r\nTwo\r\nThree",
    );
  });
});

describe("legacy notes keep their file name (D8.1)", () => {
  it("writes a title change to the same file and removes nothing", async () => {
    const fs = createMemoryFs();
    const legacy = fresh({ id: "abc123", title: "Old title", body: "Text" });
    fs.seed("notes/old-title-abc123.md", serialiseNote(legacy));
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();
    fs.clearMutations();
    await store.put({
      ...note,
      title: "New title",
      updatedAt: "2025-01-01T00:00:00.000Z",
    });
    expect(fs.paths()).toEqual(["notes/old-title-abc123.md"]);
    expect(fs.read("notes/old-title-abc123.md")).toContain("New title");
    expect(fs.mutations.some((m) => m.op === "remove")).toBe(false);
  });
});

describe("createDocument (D7.5)", () => {
  it("writes the body only, registers an id and reads it back", async () => {
    const fs = createMemoryFs();
    const store = createFileSystemStore(fs.root);
    await store.list();
    const note = await store.createDocument!(fresh(), "idea");
    expect(fs.read("notes/idea.md")).toBe("Hello #idea\n");
    expect(note.source?.path).toBe("idea.md");
    expect(note.body).toBe("Hello #idea");
    expect(note.id).not.toBe("new-1");
    expect(
      JSON.parse(fs.read(".glassbox/documents.json")!).documents["idea.md"].id,
    ).toBe(note.id);
  });

  it("keeps a typed title in a new front matter block", async () => {
    const fs = createMemoryFs();
    const store = createFileSystemStore(fs.root);
    await store.list();
    const note = await store.createDocument!(
      fresh({ title: "My idea" }),
      "idea.md",
    );
    expect(fs.read("notes/idea.md")).toBe(
      "---\ntitle: My idea\n---\n\nHello #idea\n",
    );
    expect(note.title).toBe("My idea");
  });

  it.each(["map.md", "MAP.md"])(
    "refuses %s when map.md exists, writing nothing",
    async (name) => {
      const fs = createMemoryFs();
      fs.seed("notes/map.md", "Original");
      const store = createFileSystemStore(fs.root);
      await store.list();
      fs.clearMutations();
      await expect(store.createDocument!(fresh(), name)).rejects.toBeInstanceOf(
        DocumentExists,
      );
      expect(fs.read("notes/map.md")).toBe("Original");
      expect(fs.writes()).toEqual([]);
    },
  );

  it("refuses a name that appeared on disk after the last listing", async () => {
    const fs = createMemoryFs();
    const store = createFileSystemStore(fs.root);
    await store.list();
    fs.seed("notes/Late.md", "Someone else");
    await expect(store.createDocument!(fresh(), "late")).rejects.toBeInstanceOf(
      DocumentExists,
    );
    expect(fs.read("notes/Late.md")).toBe("Someone else");
  });
});

describe("renameDocument (D8.3)", () => {
  it("keeps the id across a reload and removes the old file", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/plain.md", "Text\n");
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();
    const { note: renamed, oldRemoved } = await store.renameDocument!(
      note,
      "better",
    );
    expect(oldRemoved).toBe(true);
    expect(renamed.id).toBe(note.id);
    expect(fs.paths().filter((p) => p.startsWith("notes/"))).toEqual([
      "notes/better.md",
    ]);
    const [reloaded] = await createFileSystemStore(fs.root).list();
    expect(reloaded.id).toBe(note.id);
    expect(fs.read("notes/better.md")).toBe("Text\n");
  });

  it("never renames over an existing file", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "A");
    fs.seed("notes/b.md", "B");
    const store = createFileSystemStore(fs.root);
    const notes = await store.list();
    await expect(
      store.renameDocument!(byPath(notes, "a.md"), "B.md"),
    ).rejects.toBeInstanceOf(DocumentExists);
    expect(fs.read("notes/b.md")).toBe("B");
    expect(fs.read("notes/a.md")).toBe("A");
  });

  it("reports a failed remove and loses nothing", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "A");
    const getDir = fs.root.getDirectoryHandle.bind(fs.root);
    fs.root.getDirectoryHandle = async (name, options) => {
      const handle = await getDir(name, options);
      if (name !== "notes") return handle;
      return Object.assign(Object.create(handle) as FileSystemDirectoryHandle, {
        removeEntry: async () => {
          throw new DOMException("busy", "NoModificationAllowedError");
        },
      });
    };
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();
    const result = await store.renameDocument!(note, "c.md");
    expect(result.oldRemoved).toBe(false);
    expect(fs.read("notes/a.md")).toBe("A");
    expect(fs.read("notes/c.md")).toBe("A");
  });
});

describe("case-only renames (review fix)", () => {
  it.each([
    ["case-sensitive", false],
    ["case-insensitive", true],
  ])(
    "refuses Map.md to map.md on a %s disk, writing and removing nothing",
    async (_, insensitive) => {
      const fs = createMemoryFs();
      fs.seed("notes/Map.md", "Mine\n");
      if (insensitive) caseInsensitive(fs);
      const store = createFileSystemStore(fs.root);
      const [note] = await store.list();
      const before = registryIds(fs);
      fs.clearMutations();
      await expect(store.renameDocument!(note, "map.md")).rejects.toThrow(
        EDITOR_COPY.fileNameErrors.caseOnly,
      );
      expect(fs.mutations).toEqual([]);
      expect(fs.paths().filter((p) => p.startsWith("notes/"))).toEqual([
        "notes/Map.md",
      ]);
      expect(fs.read("notes/Map.md")).toBe("Mine\n");
      expect(registryIds(fs)).toEqual(before);
      const [reloaded] = await createFileSystemStore(fs.root).list();
      expect(reloaded.id).toBe(note.id);
    },
  );

  it("refuses with DocumentExists when an unrelated map.md sits beside Map.md", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/Map.md", "Mine\n");
    fs.seed("notes/map.md", "Someone else's\n");
    const store = createFileSystemStore(fs.root);
    const notes = await store.list();
    fs.clearMutations();
    await expect(
      store.renameDocument!(byPath(notes, "Map.md"), "map.md"),
    ).rejects.toBeInstanceOf(DocumentExists);
    expect(fs.mutations).toEqual([]);
    expect(fs.read("notes/Map.md")).toBe("Mine\n");
    expect(fs.read("notes/map.md")).toBe("Someone else's\n");
  });

  it("refuses a name that differs only in case from a file added after listing", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "A");
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();
    fs.seed("notes/Late.md", "Late");
    fs.clearMutations();
    await expect(store.renameDocument!(note, "late.md")).rejects.toBeInstanceOf(
      DocumentExists,
    );
    expect(fs.mutations).toEqual([]);
    expect(fs.read("notes/Late.md")).toBe("Late");
  });
});

describe("a deleted file's id is not reused (review fix)", () => {
  it("vacates the registry entry when a document is deleted", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/map.md", "Old\n");
    fs.seed("notes/keep.md", "Keep\n");
    const store = createFileSystemStore(fs.root);
    const notes = await store.list();
    const old = byPath(notes, "map.md");
    const keep = byPath(notes, "keep.md");
    await store.remove(old.id);
    expect(registryIds(fs)).toEqual({ "keep.md": keep.id });
  });

  it("gives a document created at a deleted file's path a fresh id, across reloads", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/map.md", "Old\n");
    const store = createFileSystemStore(fs.root);
    const [old] = await store.list();
    await store.remove(old.id);
    const created = await store.createDocument!(fresh(), "map.md");
    expect(created.id).not.toBe(old.id);
    expect(registryIds(fs)).toEqual({ "map.md": created.id });
    const [reloaded] = await createFileSystemStore(fs.root).list();
    expect(reloaded.id).toBe(created.id);
  });

  it("does not reuse a stale entry left by a file deleted outside Glassbox", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/map.md", "Old\n");
    const [old] = await createFileSystemStore(fs.root).list();
    await fs.dirAt("notes").removeEntry("map.md");
    const store = createFileSystemStore(fs.root);
    await store.list();
    const created = await store.createDocument!(fresh(), "map.md");
    expect(created.id).not.toBe(old.id);
    expect(registryIds(fs)).toEqual({ "map.md": created.id });
  });

  it("gives a file that reappears at a deleted path one new id, and saves it", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/map.md", "Old\n");
    const store = createFileSystemStore(fs.root);
    const [old] = await store.list();
    await store.remove(old.id);
    fs.seed("notes/map.md", "Back from a sync\n");
    const [first] = await store.list();
    const [second] = await store.list();
    expect(first.id).not.toBe(old.id);
    expect(second.id).toBe(first.id);
    expect(registryIds(fs)).toEqual({ "map.md": first.id });
  });

  it("keeps the entry when the file could not be removed", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/map.md", "Old\n");
    const getDir = fs.root.getDirectoryHandle.bind(fs.root);
    fs.root.getDirectoryHandle = async (name, options) => {
      const handle = await getDir(name, options);
      if (name !== "notes") return handle;
      return Object.assign(Object.create(handle) as FileSystemDirectoryHandle, {
        removeEntry: async () => {
          throw new DOMException("busy", "NoModificationAllowedError");
        },
      });
    };
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();
    await store.remove(note.id);
    expect(registryIds(fs)).toEqual({ "map.md": note.id });
    const [reloaded] = await createFileSystemStore(fs.root).list();
    expect(reloaded.id).toBe(note.id);
  });
});

describe("putMeta (D9)", () => {
  it("changes a tag in a CRLF file with comments and keeps every other byte", async () => {
    const fs = createMemoryFs();
    const text =
      "\uFEFF---\r\n# keep\r\nzeta: 1\r\ntags: [a, b]\r\n---\r\n\r\nBody #x\r\n";
    fs.seed("notes/a.md", text);
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();
    const result = await store.putMeta!(
      { ...note, body: "unsaved buffer" },
      { kind: "addTag", tag: "c" },
    );
    expect(result.ok).toBe(true);
    expect(raw(fs, "notes/a.md")).toBe(text.replace("[a, b]", "[a, b, c]"));
    if (result.ok) {
      expect(result.note.source?.storedTags).toEqual(["a", "b", "c"]);
      expect(result.note.body).toBe("Body #x");
    }
  });

  it("writes nothing for a change that changes nothing", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "---\ntags: [a]\n---\nBody\n");
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();
    fs.clearMutations();
    expect(
      await store.putMeta!(note, { kind: "addTag", tag: "a" }),
    ).toMatchObject({ ok: true, changed: false });
    expect(fs.writes()).toEqual([]);
  });

  it("runs the write guard", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "---\ntitle: A\n---\nBody\n");
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();
    fs.seed("notes/a.md", "---\ntitle: Changed elsewhere\n---\nBody\n");
    await expect(
      store.putMeta!(note, { kind: "title", value: "B" }),
    ).rejects.toBeInstanceOf(DocumentChangedOnDisk);
    expect(fs.read("notes/a.md")).toBe(
      "---\ntitle: Changed elsewhere\n---\nBody\n",
    );
  });

  it("lets a text save follow a metadata commit without a false conflict", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "---\ntitle: A\n---\nBody\n");
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();
    await store.putMeta!(note, { kind: "title", value: "B" });
    await store.put({ ...note, body: "Body two" });
    expect(fs.read("notes/a.md")).toBe("---\ntitle: B\n---\nBody two\n");
  });

  it("blocks a partial block and writes nothing", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "---\ntitle: A\nnested:\n  key: v\n---\nBody\n");
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();
    fs.clearMutations();
    expect(await store.putMeta!(note, { kind: "title", value: "B" })).toEqual({
      ok: false,
      reason: "blocked",
    });
    expect(fs.writes()).toEqual([]);
  });
});
