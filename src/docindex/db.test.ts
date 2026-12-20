// Contract: specs/roadmap-architecture/editor-03-document-index.md (D9, D10, Validation)
import { IDBFactory, IDBKeyRange as FakeKeyRange } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newNote } from "../storage/notes";
import { folderNote } from "../test/indexFixtures";
import type { Note } from "../types";
import {
  deleteIndexDb,
  indexDbName,
  openIndexDb,
  sweepOrphanIndexes,
  type IndexMeta,
  type OpenResult,
} from "./db";
import { deriveRow } from "./derive";
import { createIndexer, type Indexer } from "./indexer";
import type { SchedulerHost } from "./scheduler";
import { EXTRACTOR_VERSION, type CommitEvent, type Row } from "./types";

let factory: IDBFactory;
const globals = globalThis as { IDBKeyRange?: unknown };
const originalKeyRange = globals.IDBKeyRange;

beforeEach(() => {
  factory = new IDBFactory();
  globals.IDBKeyRange = FakeKeyRange;
});
afterEach(() => {
  globals.IDBKeyRange = originalKeyRange;
});

const rowOf = (path: string, text = `# ${path}`): Row =>
  deriveRow(folderNote(path, text), path, `rev-${path}`) as Row;

const batch = (rows: Row[], state: IndexMeta["state"] = "complete") => ({
  rows,
  notIndexed: [],
  deletes: [],
  state,
  excluded: [],
});

const ok = (result: OpenResult) => {
  if (result.kind !== "ok") throw new Error(`expected ok, got ${result.kind}`);
  return result;
};

/** Rewrites the integrity record directly, as a damaged database would hold it. */
const tamper = async (workspaceId: string, patch: Partial<IndexMeta>) => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = factory.open(indexDbName(workspaceId));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("meta", "readwrite");
    const store = tx.objectStore("meta");
    const get = store.get("meta");
    get.onsuccess = () => store.put({ ...get.result, ...patch }, "meta");
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
};

describe("openIndexDb", () => {
  it("round-trips rows, not-indexed entries and the integrity record", async () => {
    const first = ok(await openIndexDb("w1", factory));
    expect(first.meta).toBeNull();
    const rows = Array.from({ length: 600 }, (_, i) =>
      rowOf(`n${String(i).padStart(3, "0")}.md`),
    );
    await first.db.write({
      ...batch(rows),
      notIndexed: [{ key: "bad.md", path: "bad.md", reason: "not-utf8" }],
      excluded: ["drafts/"],
    });
    first.db.close();
    const again = ok(await openIndexDb("w1", factory));
    // Read in pages, every row back once.
    expect(again.rows).toHaveLength(600);
    expect(new Set(again.rows.map((r) => r.key)).size).toBe(600);
    expect(again.rows[0]).toEqual(rows[0]);
    expect(again.notIndexed).toEqual([
      { key: "bad.md", path: "bad.md", reason: "not-utf8" },
    ]);
    expect(again.meta).toMatchObject({
      state: "complete",
      rowCount: 600,
      workspaceId: "w1",
      extractor: EXTRACTOR_VERSION,
      excluded: ["drafts/"],
    });
    again.db.close();
  });

  it.each([
    ["state: building", { state: "building" as const }],
    ["a count mismatch", { rowCount: 99 }],
    ["an extractor mismatch", { extractor: EXTRACTOR_VERSION + 1 }],
    ["a schema mismatch", { schema: 0 }],
    ["another workspace's id", { workspaceId: "w2" }],
  ])("treats %s as corrupt: deleted, recreated empty", async (_, patch) => {
    const first = ok(await openIndexDb("w1", factory));
    await first.db.write({ ...batch([rowOf("a.md")]), excluded: ["x/"] });
    first.db.close();
    await tamper("w1", patch);
    const result = await openIndexDb("w1", factory);
    expect(result.kind).toBe("corrupt");
    if (result.kind !== "corrupt") return;
    // The user's prefixes survive a repair; they are not derived from files.
    expect(result.excluded).toEqual(["x/"]);
    result.db.close();
    const reopened = ok(await openIndexDb("w1", factory));
    expect(reopened.rows).toEqual([]);
    reopened.db.close();
  });

  it("treats an unreadable database as corrupt", async () => {
    await new Promise<void>((resolve) => {
      const req = factory.open(indexDbName("w1"), 1);
      req.onupgradeneeded = () => req.result.createObjectStore("unrelated");
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
    });
    const result = await openIndexDb("w1", factory);
    expect(result.kind).toBe("corrupt");
    if (result.kind === "corrupt") result.db.close();
  });

  it("is unavailable without IndexedDB", async () => {
    expect(await openIndexDb("w1", null)).toEqual({ kind: "unavailable" });
  });

  it("is unavailable when open is blocked", async () => {
    const blocked = {
      open: () => {
        const req = {} as IDBOpenDBRequest;
        queueMicrotask(() =>
          req.onblocked?.(new Event("blocked") as IDBVersionChangeEvent),
        );
        return req;
      },
    } as unknown as IDBFactory;
    expect(await openIndexDb("w1", blocked)).toEqual({ kind: "unavailable" });
  });

  it("is unavailable when open errors", async () => {
    await new Promise<void>((resolve) => {
      const req = factory.open(indexDbName("w1"), 5);
      req.onsuccess = () => {
        req.result.close();
        resolve();
      };
    });
    expect(await openIndexDb("w1", factory)).toEqual({ kind: "unavailable" });
  });

  it("keeps two workspaces with the same path apart", async () => {
    const a = ok(await openIndexDb("w1", factory));
    const b = ok(await openIndexDb("w2", factory));
    await a.db.write(batch([rowOf("same.md", "# In A")]));
    await b.db.write(batch([rowOf("same.md", "# In B")]));
    a.db.close();
    b.db.close();
    const titles = async (id: string) =>
      ok(await openIndexDb(id, factory)).rows.map((r) => r.title);
    expect(await titles("w1")).toEqual(["In A"]);
    expect(await titles("w2")).toEqual(["In B"]);
  });

  it("deletes one workspace's database and sweeps orphans", async () => {
    for (const id of ["keep", "forget", "orphan"])
      ok(await openIndexDb(id, factory)).db.close();
    expect(await deleteIndexDb("forget", factory)).toBe(true);
    expect(await sweepOrphanIndexes(new Set(["keep"]), factory)).toEqual([
      "orphan",
    ]);
    const names = (await factory.databases()).map((d) => d.name);
    expect(names).toEqual([indexDbName("keep")]);
  });
});

/* ---------- the indexer over a real (fake) IndexedDB ---------- */

const instantHost: SchedulerHost = {
  now: () => 0,
  yieldToMain: () => Promise.resolve(),
  inputPending: () => false,
  hidden: () => false,
  setTimer: (run, ms) => {
    const id = setTimeout(run, ms);
    return () => clearTimeout(id);
  },
  listen: () => () => {},
};

const settle = async (indexer: Indexer, state = "ready") => {
  for (let i = 0; i < 200; i++) {
    if (indexer.status().state === state) break;
    await new Promise((r) => setTimeout(r, 1));
  }
  await indexer.flushed();
};

const snapshot = (notes: Note[], seq: number): CommitEvent => ({
  type: "snapshot",
  scope: "s",
  seq,
  at: 0,
  notes,
  diagnostics: [],
});

const library = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    folderNote(`d${i}.md`, `# Doc ${i}\n[[d${i + 1}]]`),
  );

describe("indexer persistence", () => {
  const make = (open?: (id: string) => Promise<OpenResult>) =>
    createIndexer({
      scope: "s",
      workspaceId: "w1",
      open: open ?? ((id) => openIndexDb(id, factory)),
      remove: (id) => deleteIndexDb(id, factory),
      host: instantHost,
      batchMs: 5,
    });

  it("writes behind in batches and reuses unchanged rows on the next open", async () => {
    const writes: number[] = [];
    const counting = async (id: string) => {
      const result = await openIndexDb(id, factory);
      if (result.kind === "unavailable") return result;
      const write = result.db.write.bind(result.db);
      result.db.write = (b) => {
        writes.push(b.rows.length);
        return write(b);
      };
      return result;
    };
    const first = make(counting);
    first.receive(snapshot(library(450), 1));
    await settle(first);
    first.dispose();
    // 450 rows: two full batches of 200, then the rest.
    expect(writes.filter((n) => n > 0)).toEqual([200, 200, 50]);

    writes.length = 0;
    const second = make(counting);
    second.receive(snapshot(library(450), 2));
    await settle(second);
    expect(second.status()).toMatchObject({
      state: "ready",
      done: 450,
      total: 450,
    });
    expect(writes.every((n) => n === 0)).toBe(true);
    second.dispose();
  });

  it("rebuilds after a reload during a full build (O6)", async () => {
    const first = make();
    first.receive(snapshot(library(3), 1));
    await settle(first);
    first.dispose();
    await tamper("w1", { state: "building" });
    const second = make();
    second.receive(snapshot(library(3), 2));
    expect(["idle", "stale"]).toContain(second.status().state);
    await settle(second);
    expect(second.status()).toMatchObject({ state: "ready", total: 3 });
    second.dispose();
    const reopened = ok(await openIndexDb("w1", factory));
    expect(reopened.meta?.state).toBe("complete");
    expect(reopened.rows).toHaveLength(3);
    reopened.db.close();
  });

  it("falls back to memory and stops writing on QuotaExceededError", async () => {
    let attempts = 0;
    const full = async (id: string) => {
      const result = await openIndexDb(id, factory);
      if (result.kind === "unavailable") return result;
      result.db.write = () => {
        attempts++;
        return Promise.reject(new DOMException("full", "QuotaExceededError"));
      };
      return result;
    };
    const indexer = make(full);
    indexer.receive(snapshot(library(450), 1));
    await settle(indexer, "memory-only");
    await indexer.flushed();
    const after = attempts;
    expect(indexer.status()).toMatchObject({
      state: "memory-only",
      durable: false,
    });
    indexer.receive({
      type: "upsert",
      scope: "s",
      seq: 2,
      at: 0,
      note: folderNote("d1.md", "# Changed"),
    });
    await new Promise((r) => setTimeout(r, 20));
    await indexer.flushed();
    expect(attempts).toBe(after);
    // The in-memory index still answers.
    expect(indexer.headingsOf("d1.md")).toEqual([
      expect.objectContaining({ text: "Changed" }),
    ]);
    indexer.dispose();
  });

  it("works in memory when the database is blocked", async () => {
    const indexer = make(async () => ({ kind: "unavailable" }));
    indexer.receive(snapshot([newNote({ id: "b", body: "# Hi" })], 1));
    await settle(indexer, "memory-only");
    await new Promise((r) => setTimeout(r, 5));
    expect(indexer.status()).toMatchObject({
      state: "memory-only",
      done: 1,
      total: 1,
    });
    expect(indexer.headingsOf("record:b")).toEqual([
      expect.objectContaining({ text: "Hi" }),
    ]);
    indexer.dispose();
  });

  it("rebuild deletes and recreates the database without touching the documents", async () => {
    const notes = library(5);
    const before = JSON.stringify(notes);
    const indexer = make();
    indexer.receive(snapshot(notes, 1));
    await settle(indexer);
    await indexer.rebuild();
    await settle(indexer);
    expect(indexer.status()).toMatchObject({
      state: "ready",
      done: 5,
      rebuilding: false,
    });
    indexer.dispose();
    expect(JSON.stringify(notes)).toBe(before);
    const reopened = ok(await openIndexDb("w1", factory));
    expect(reopened.rows).toHaveLength(5);
    expect(reopened.meta?.state).toBe("complete");
    reopened.db.close();
  });
});
