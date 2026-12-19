import { createMemoryFs } from "./memoryFs";

const text = async (handle: FileSystemFileHandle): Promise<string> =>
  (await handle.getFile()).text();

describe("memoryFs", () => {
  it("reads nested files back as text and bytes", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "héllo");
    const notes = await fs.root.getDirectoryHandle("notes");
    const file = await notes.getFileHandle("a.md");
    expect(await text(file)).toBe("héllo");
    expect((await (await file.getFile()).arrayBuffer()).byteLength).toBe(6);
  });

  it("lists entries with values() and reports their kind", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "a");
    fs.seedDir("notes/images");
    const kinds: string[] = [];
    for await (const entry of (
      await fs.root.getDirectoryHandle("notes")
    ).values()) {
      kinds.push(`${entry.kind}:${entry.name}`);
    }
    expect(kinds).toEqual(["file:a.md", "directory:images"]);
  });

  it("only commits a write on close, and abort leaves the old bytes", async () => {
    const fs = createMemoryFs();
    fs.seed("a.txt", "old");
    const handle = await fs.root.getFileHandle("a.txt");
    const aborted = await handle.createWritable();
    await aborted.write("new");
    await aborted.abort();
    expect(fs.read("a.txt")).toBe("old");
    const closed = await handle.createWritable();
    await closed.write("new");
    await closed.close();
    expect(fs.read("a.txt")).toBe("new");
  });

  it("records mutations but not reads or seeding", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/a.md", "a");
    await (await fs.root.getDirectoryHandle("notes")).getFileHandle("a.md");
    expect(fs.mutations).toEqual([]);
    await fs.root.getDirectoryHandle("books", { create: true });
    expect(fs.mutations).toEqual([{ op: "mkdir", path: "books" }]);
  });

  it("removes entries and throws NotFoundError for a missing one", async () => {
    const fs = createMemoryFs();
    fs.seed("a.txt", "a");
    await fs.root.removeEntry("a.txt");
    expect(fs.exists("a.txt")).toBe(false);
    await expect(fs.root.removeEntry("a.txt")).rejects.toMatchObject({
      name: "NotFoundError",
    });
  });

  it("compares entries with isSameEntry and finds descendants with resolve", async () => {
    const fs = createMemoryFs();
    fs.seedDir("a/b");
    const a = await fs.root.getDirectoryHandle("a");
    const b = await a.getDirectoryHandle("b");
    expect(await a.isSameEntry(await fs.root.getDirectoryHandle("a"))).toBe(
      true,
    );
    expect(await a.isSameEntry(b)).toBe(false);
    expect(await fs.root.resolve(b)).toEqual(["a", "b"]);
    expect(await b.resolve(a)).toBeNull();
    expect(await a.resolve(createMemoryFs().root)).toBeNull();
  });

  it("fails the next write once, then recovers", async () => {
    const fs = createMemoryFs();
    const handle = await fs.root.getFileHandle("a.txt", { create: true });
    fs.failNextWrite(new Error("disk on fire"));
    const first = await handle.createWritable();
    await expect(first.write("x")).rejects.toThrow("disk on fire");
    const second = await handle.createWritable();
    await second.write("ok");
    await second.close();
    expect(fs.read("a.txt")).toBe("ok");
  });

  it("raises a quota error on a matching path only", async () => {
    const fs = createMemoryFs();
    fs.failQuota({ match: "big/" });
    const small = await fs.root.getFileHandle("small.txt", { create: true });
    const w = await small.createWritable();
    await w.write("fine");
    await w.close();
    const dir = await fs.root.getDirectoryHandle("big", { create: true });
    const big = await (
      await dir.getFileHandle("x.txt", { create: true })
    ).createWritable();
    await expect(big.write("x")).rejects.toMatchObject({
      name: "QuotaExceededError",
    });
  });

  it("denies every operation, or only writes", async () => {
    const fs = createMemoryFs();
    fs.seed("a.txt", "a");
    fs.denyPermission("writes");
    await expect(
      (await fs.root.getFileHandle("a.txt")).createWritable(),
    ).rejects.toMatchObject({ name: "NotAllowedError" });
    expect(await text(await fs.root.getFileHandle("a.txt"))).toBe("a");
    fs.denyPermission("all");
    await expect(fs.root.getFileHandle("a.txt")).rejects.toMatchObject({
      name: "NotAllowedError",
    });
    fs.restorePermission();
    expect(await text(await fs.root.getFileHandle("a.txt"))).toBe("a");
  });

  it("makes a named file unreadable", async () => {
    const fs = createMemoryFs();
    fs.seed("a.txt", "a");
    fs.failReads("a.txt");
    await expect(
      (await fs.root.getFileHandle("a.txt")).getFile(),
    ).rejects.toMatchObject({ name: "NotReadableError" });
  });
});
