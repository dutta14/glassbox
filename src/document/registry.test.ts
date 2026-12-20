// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D3, D4, D6, Validation)
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryFs } from "../test/memoryFs";
import { createFileSystemStore } from "../storage/fileSystemStore";
import { REGISTRY_FILE, REGISTRY_WRITE_FAILED } from "./registry";
import { DocumentChangedOnDisk, MarkdownDocumentNotReplaceable } from "./write";
import { MAX_DOCUMENT_BYTES } from "./envelope";
import type { Note } from "../types";

const REGISTRY = `.glassbox/${REGISTRY_FILE}`;

const registryIds = (
  fs: ReturnType<typeof createMemoryFs>,
): Record<string, string> => {
  const text = fs.read(REGISTRY);
  if (text === null) return {};
  const parsed = JSON.parse(text) as {
    documents: Record<string, { id: string }>;
  };
  return Object.fromEntries(
    Object.entries(parsed.documents).map(([path, entry]) => [path, entry.id]),
  );
};

const byPath = (notes: Note[], path: string): Note => {
  const note = notes.find((n) => n.source?.path === path);
  if (!note) throw new Error(`no note for ${path}`);
  return note;
};

afterEach(() => vi.restoreAllMocks());

describe("document registry (criterion 4)", () => {
  it("gives a plain document the same id on every load", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/plain.md", "Hello\n");

    const first = await createFileSystemStore(fs.root).list();
    const second = await createFileSystemStore(fs.root).list();

    expect(byPath(second, "plain.md").id).toBe(byPath(first, "plain.md").id);
    expect(registryIds(fs)).toEqual({
      "plain.md": byPath(first, "plain.md").id,
    });
    expect(byPath(first, "plain.md").source?.idOrigin).toBe("registry");
  });

  it("writes the registry only when a new path appears, and nothing else", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "A\n");
    const before = (await createFileSystemStore(fs.root).list())[0].id;

    fs.clearMutations();
    await createFileSystemStore(fs.root).list();
    expect(fs.writes()).toEqual([]);

    fs.seed("notes/b.md", "B\n");
    await createFileSystemStore(fs.root).list();
    expect(fs.writes()).toEqual([REGISTRY]);
    expect(registryIds(fs)["a.md"]).toBe(before);
    expect(Object.keys(registryIds(fs)).sort()).toEqual(["a.md", "b.md"]);
  });

  it("uses a declared id and records nothing for it", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/own.md", "---\nid: declared-1\n---\nBody\n");

    const [note] = await createFileSystemStore(fs.root).list();

    expect(note.id).toBe("declared-1");
    expect(note.source?.idOrigin).toBe("source");
    expect(fs.exists(REGISTRY)).toBe(false);
  });

  it("flags duplicate ids, shows both files and merges nothing", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/one.md", "---\nid: same\n---\nOne\n");
    fs.seed("notes/two.md", "---\nid: same\n---\nTwo\n");

    const notes = await createFileSystemStore(fs.root).list();

    expect(notes.map((n) => n.body).sort()).toEqual(["One", "Two"]);
    expect(new Set(notes.map((n) => n.id)).size).toBe(2);
    for (const note of notes)
      expect(note.source?.diagnostics.map((d) => d.code)).toContain(
        "duplicate-id",
      );
    expect(fs.read("notes/one.md")).toBe("---\nid: same\n---\nOne\n");
    expect(fs.read("notes/two.md")).toBe("---\nid: same\n---\nTwo\n");
  });

  it("allows the same id in two workspaces", async () => {
    const a = createMemoryFs();
    const b = createMemoryFs();
    a.seed("notes/x.md", "---\nid: shared\n---\nA\n");
    b.seed("notes/x.md", "---\nid: shared\n---\nB\n");

    const [inA] = await createFileSystemStore(a.root).list();
    const [inB] = await createFileSystemStore(b.root).list();

    expect(inA.id).toBe("shared");
    expect(inB.id).toBe("shared");
    expect(inA.source?.diagnostics).toEqual([]);
  });

  it("keeps in-memory ids and says so when the registry cannot be written", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/plain.md", "Hello\n");
    fs.failWrites({ match: REGISTRY });

    const store = createFileSystemStore(fs.root);
    const notes = await store.list();

    expect(notes).toHaveLength(1);
    expect(store.lastLoadReport?.().notice).toBe(REGISTRY_WRITE_FAILED);
    expect(fs.read("notes/plain.md")).toBe("Hello\n");
  });
});

/* Review fix: the store keeps one registry for its session, so an id that
   could not be saved does not change on the next load, and overlapping loads
   agree with each other and with the file. */
describe("one registry per store session", () => {
  const idsOf = (notes: Note[]) =>
    Object.fromEntries(notes.map((n) => [n.source?.path ?? "", n.id]));

  it("keeps the same ids across loads when the registry cannot be written", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "A\n");
    fs.seed("notes/b.md", "B\n");
    fs.failWrites({ match: REGISTRY, times: 3 });
    const store = createFileSystemStore(fs.root);

    const first = await store.list();
    const second = await store.list();

    expect(idsOf(second)).toEqual(idsOf(first));
    expect(store.lastLoadReport?.().notice).toBe(REGISTRY_WRITE_FAILED);
  });

  it("keeps the same ids across loads when the registry is not valid JSON, and leaves it alone", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "A\n");
    fs.seed(REGISTRY, "{ not json");
    const store = createFileSystemStore(fs.root);

    const first = await store.list();
    const second = await store.list();

    expect(idsOf(second)).toEqual(idsOf(first));
    expect(fs.read(REGISTRY)).toBe("{ not json");
  });

  it("saves the ids it kept once the registry can be written again", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "A\n");
    fs.failWrites({ match: REGISTRY });
    const store = createFileSystemStore(fs.root);

    const [first] = await store.list();
    await store.list();

    expect(registryIds(fs)).toEqual({ "a.md": first.id });
    expect(store.lastLoadReport?.().notice).toBeNull();
  });

  it("gives two overlapping loads the same ids, and those are the ids saved", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "A\n");
    fs.seed("notes/b.md", "B\n");
    const store = createFileSystemStore(fs.root);

    const [one, two] = await Promise.all([store.list(), store.list()]);

    expect(idsOf(two)).toEqual(idsOf(one));
    expect(registryIds(fs)).toEqual(idsOf(one));
  });

  it("keeps entries another window saved meanwhile, and unknown keys", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "A\n");
    const store = createFileSystemStore(fs.root);
    const [a] = await store.list();

    fs.seed(
      REGISTRY,
      JSON.stringify({
        schema: 1,
        extra: true,
        documents: {
          "a.md": { id: a.id, firstSeen: "" },
          "other.md": { id: "from-elsewhere", firstSeen: "" },
        },
      }),
    );
    fs.seed("notes/b.md", "B\n");
    const notes = await store.list();

    expect(registryIds(fs)).toEqual({
      "a.md": a.id,
      "other.md": "from-elsewhere",
      "b.md": byPath(notes, "b.md").id,
    });
    expect(JSON.parse(fs.read(REGISTRY) ?? "{}")).toMatchObject({
      extra: true,
    });
  });
});

/* Review fix: a note that lost its source (an import Update) must never be
   written over a Markdown file: the legacy path would write a new file and
   delete the original. */
describe("a Markdown file is never replaced by a Glassbox note", () => {
  it("refuses, writing and removing nothing", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/river.md", "# River\n\nText\n");
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();
    fs.clearMutations();

    const { source: _dropped, ...withoutSource } = note;
    await expect(
      store.put({ ...withoutSource, title: "River", body: "Imported" }),
    ).rejects.toBeInstanceOf(MarkdownDocumentNotReplaceable);

    expect(fs.mutations).toEqual([]);
    expect(fs.paths().filter((p) => p.startsWith("notes/"))).toEqual([
      "notes/river.md",
    ]);
    expect(fs.read("notes/river.md")).toBe("# River\n\nText\n");
  });
});

describe("files that cannot be loaded (criterion 11)", () => {
  it("does not read a file over 5 MiB and reports it", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/huge.md", new Uint8Array(MAX_DOCUMENT_BYTES + 1).fill(0x61));
    fs.seed("notes/fine.md", "Fine\n");
    const readNames: string[] = [];
    const original = Blob.prototype.arrayBuffer;
    vi.spyOn(Blob.prototype, "arrayBuffer").mockImplementation(function (
      this: Blob,
    ) {
      if (this instanceof File) readNames.push(this.name);
      return original.call(this);
    });

    const store = createFileSystemStore(fs.root);
    const notes = await store.list();

    expect(readNames).not.toContain("huge.md");
    expect(notes.map((n) => n.source?.path)).toEqual(["fine.md"]);
    expect(store.lastDiagnostics?.()).toEqual([
      {
        path: "huge.md",
        code: "too-large",
        message: "File exceeds the current editor limit",
      },
    ]);
  });

  it("reports the byte offset of a file that is not UTF-8", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/latin.md", new Uint8Array([0x63, 0x61, 0x66, 0xe9, 0x0a]));

    const store = createFileSystemStore(fs.root);
    await store.list();

    expect(store.lastDiagnostics?.()).toEqual([
      {
        path: "latin.md",
        code: "not-utf8",
        message: "This file is not supported UTF-8 Markdown",
        byteOffset: 3,
      },
    ]);
  });

  it("keeps loading the other files when one cannot be read", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "A\n");
    fs.seed("notes/broken.md", "B\n");
    fs.seed("notes/c.md", "C\n");
    fs.failReads("notes/broken.md");

    const store = createFileSystemStore(fs.root);
    const notes = await store.list();

    expect(notes.map((n) => n.source?.path).sort()).toEqual(["a.md", "c.md"]);
    expect(store.lastDiagnostics?.()).toEqual([
      expect.objectContaining({
        path: "broken.md",
        code: "unreadable",
        message: "This file could not be read",
      }),
    ]);
  });

  it("counts .markdown files as ignored rather than opening them", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "A\n");
    fs.seed("notes/b.markdown", "B\n");

    const store = createFileSystemStore(fs.root);
    const notes = await store.list();

    expect(notes).toHaveLength(1);
    expect(store.lastLoadReport?.().otherIgnored).toBe(1);
  });
});

describe("writing a markdown document (criteria 1, 2)", () => {
  it("opening a document writes nothing but the registry", async () => {
    const fs = createMemoryFs();
    const original =
      "\ufeff---\r\nmood: quiet\r\n---\r\n\r\n# River\r\n\r\nText\r\n";
    fs.seed("notes/river.md", original);
    const bytes = fs.readBytes("notes/river.md");

    await createFileSystemStore(fs.root).list();

    expect(fs.writes()).toEqual([REGISTRY]);
    expect(fs.readBytes("notes/river.md")).toEqual(bytes);
  });

  it("writes a body edit to the same file, changing only the body", async () => {
    const fs = createMemoryFs();
    fs.seed(
      "notes/river.md",
      "\ufeff---\r\nmood: quiet\r\n---\r\n\r\n# River\r\n\r\nText\r\n",
    );
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();

    await store.put({ ...note, body: note.body.replace("Text", "New text") });

    expect(fs.paths()).toContain("notes/river.md");
    expect(fs.paths().filter((p) => p.startsWith("notes/"))).toHaveLength(1);
    // Read as bytes: fs.read decodes and would drop the BOM it is checking.
    expect(Array.from(fs.readBytes("notes/river.md") ?? [])).toEqual(
      Array.from(
        new TextEncoder().encode(
          "\ufeff---\r\nmood: quiet\r\n---\r\n\r\n# River\r\n\r\nNew text\r\n",
        ),
      ),
    );
  });

  it("refuses to save over a file that changed on disk", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/plain.md", "Before\n");
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();

    fs.seed("notes/plain.md", "Changed elsewhere\n");

    await expect(
      store.put({ ...note, body: "My edit" }),
    ).rejects.toBeInstanceOf(DocumentChangedOnDisk);
    expect(fs.read("notes/plain.md")).toBe("Changed elsewhere\n");
  });

  it("saves again after a save, against the bytes it wrote", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/plain.md", "One\n");
    const store = createFileSystemStore(fs.root);
    const [note] = await store.list();

    await store.put({ ...note, body: "Two" });
    await store.put({ ...note, body: "Three" });

    expect(fs.read("notes/plain.md")).toBe("Three\n");
  });
});
