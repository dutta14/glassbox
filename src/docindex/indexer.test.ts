// Contract: specs/roadmap-architecture/editor-03-document-index.md (D7, D8, D11, D12, D13, D15)
import { describe, expect, it } from "vitest";
import { newNote } from "../storage/notes";
import { folderNote } from "../test/indexFixtures";
import type { Note } from "../types";
import type { IndexDb, OpenResult, WriteBatch } from "./db";
import { deriveRow } from "./derive";
import type { NotesStore } from "../storage/types";
import { scopeKey, type Scoped } from "../workspace/scope";
import { createIndexFeed, indexFeedStore } from "./feed";
import { createIndexer, type IndexerOptions } from "./indexer";
import type { SchedulerHost } from "./scheduler";
import { EXTRACTOR_VERSION, type CommitEvent, type Row } from "./types";

/** One unit of work per slice; each slice waits for `step()`. */
const steppedHost = () => {
  let clock = 0;
  const waiting: (() => void)[] = [];
  const host: SchedulerHost = {
    now: () => (clock += 10),
    yieldToMain: () => new Promise<void>((r) => waiting.push(r)),
    inputPending: () => false,
    hidden: () => false,
    setTimer: (run, ms) => {
      const id = setTimeout(run, ms);
      return () => clearTimeout(id);
    },
    listen: () => () => {},
  };
  const flush = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return {
    host,
    step: async () => {
      waiting.shift()?.();
      await flush();
    },
    drain: async () => {
      for (let i = 0; i < 1000 && waiting.length > 0; i++) {
        waiting.shift()?.();
        await flush();
      }
      await flush();
    },
  };
};

const memoryDb = (seed: { rows?: Row[]; meta?: boolean } = {}) => {
  const batches: WriteBatch[] = [];
  const db: IndexDb = {
    write: async (batch) => {
      batches.push(batch);
    },
    close: () => {},
  };
  const open = async (): Promise<OpenResult> => ({
    kind: "ok",
    db,
    rows: seed.rows ?? [],
    notIndexed: [],
    meta: seed.meta
      ? {
          schema: 1,
          extractor: EXTRACTOR_VERSION,
          workspaceId: "w",
          state: "complete",
          rowCount: seed.rows?.length ?? 0,
          writtenAt: "",
          excluded: [],
        }
      : null,
  });
  return { open, batches };
};

const setup = (
  options: Partial<IndexerOptions> & {
    seed?: { rows?: Row[]; meta?: boolean };
  } = {},
) => {
  const stepped = steppedHost();
  const db = memoryDb(options.seed);
  const indexer = createIndexer({
    scope: "s",
    workspaceId: "w",
    open: db.open,
    remove: async () => true,
    host: stepped.host,
    ...options,
  });
  const loaded = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  return { indexer, ...stepped, db, loaded };
};

let seq = 0;
const snapshot = (notes: Note[], at = ++seq): CommitEvent => ({
  type: "snapshot",
  scope: "s",
  seq: at,
  at: 0,
  notes,
  diagnostics: [],
});
const upsert = (note: Note, at = ++seq, revision?: string): CommitEvent => ({
  type: "upsert",
  scope: "s",
  seq: at,
  at: 0,
  note,
  revision,
});

const doc = (path: string, body = `# ${path}`) =>
  folderNote(path, body, `id-${path}`);
const texts = (value: unknown) =>
  Array.isArray(value) ? value.map((h: { text: string }) => h.text) : value;

describe("indexer: full build and snapshot diffs", () => {
  it("builds every document, then reports ready with counts", async () => {
    const { indexer, drain, loaded } = setup();
    await loaded();
    indexer.receive(snapshot([doc("a.md"), doc("b.md")]));
    expect(indexer.status()).toMatchObject({
      state: "building",
      done: 0,
      total: 2,
    });
    await drain();
    expect(indexer.status()).toMatchObject({
      state: "ready",
      done: 2,
      total: 2,
    });
    expect(texts(indexer.headingsOf("a.md"))).toEqual(["a.md"]);
  });

  it("applies a later snapshot's adds, changes and removals", async () => {
    const { indexer, drain, loaded } = setup();
    await loaded();
    indexer.receive(snapshot([doc("a.md"), doc("b.md")]));
    await drain();
    indexer.receive(snapshot([doc("a.md", "# A changed"), doc("c.md")]));
    expect(indexer.status().state).toBe("stale");
    expect(indexer.headingsOf("a.md")).toEqual({ state: "pending" });
    await drain();
    expect(texts(indexer.headingsOf("a.md"))).toEqual(["A changed"]);
    expect(texts(indexer.headingsOf("c.md"))).toEqual(["c.md"]);
    expect(indexer.headingsOf("b.md")).toEqual({ state: "pending" });
    expect(indexer.status()).toMatchObject({ state: "ready", total: 2 });
  });

  it("reuses stored rows whose revision matches and re-derives an extractor bump", async () => {
    const a = doc("a.md");
    const b = doc("b.md");
    const current = deriveRow(a, "a.md", a.source!.revision) as Row;
    const old = {
      ...(deriveRow(b, "b.md", b.source!.revision) as Row),
      extractor: 0,
      title: "old",
    };
    const { indexer, drain, loaded } = setup({
      seed: { rows: [current, old], meta: true },
    });
    await loaded();
    indexer.receive(snapshot([a, b]));
    expect(indexer.status()).toMatchObject({
      state: "stale",
      done: 1,
      total: 2,
    });
    expect(indexer.headingsOf("b.md")).toEqual({ state: "pending" });
    await drain();
    expect(indexer.findByTitleOrAlias("b.md")).toEqual([
      { key: "b.md", match: "title" },
    ]);
    expect(indexer.findByTitleOrAlias("old")).toEqual([]);
  });

  it("records files the store could not load as not indexed", async () => {
    const { indexer, drain, loaded } = setup();
    await loaded();
    indexer.receive({
      ...snapshot([doc("ok.md"), doc("fm.md", "---\ntitle: open")]),
      diagnostics: [{ path: "big.md", code: "too-large", message: "" }],
    } as CommitEvent);
    await drain();
    expect(indexer.notIndexed().map((n) => [n.key, n.reason])).toEqual([
      ["big.md", "too-large"],
      ["fm.md", "front-matter"],
    ]);
    expect(indexer.status()).toMatchObject({ state: "ready", notIndexed: 2 });
  });
});

describe("indexer: commits", () => {
  it("puts a save at the front of the queue", async () => {
    const { indexer, step, loaded } = setup();
    await loaded();
    const notes = Array.from({ length: 20 }, (_, i) => doc(`d${i}.md`));
    indexer.receive(snapshot(notes));
    await step();
    indexer.receive(upsert(doc("d19.md", "# Saved"), undefined, "new-rev"));
    expect(indexer.headingsOf("d19.md")).toEqual({ state: "pending" });
    await step();
    expect(texts(indexer.headingsOf("d19.md"))).toEqual(["Saved"]);
    expect(indexer.headingsOf("d10.md")).toEqual({ state: "pending" });
  });

  it("does not let an older snapshot roll back a newer save", async () => {
    const { indexer, drain, loaded } = setup();
    await loaded();
    const listStarted = ++seq;
    indexer.receive(upsert(doc("a.md", "# New"), ++seq, "rev-new"));
    indexer.receive(snapshot([doc("a.md", "# Old")], listStarted));
    await drain();
    expect(texts(indexer.headingsOf("a.md"))).toEqual(["New"]);
  });

  it("keeps an upsert from the snapshot that started after it", async () => {
    const { indexer, drain, loaded } = setup();
    await loaded();
    indexer.receive(upsert(doc("a.md", "# Saved"), ++seq, "r1"));
    indexer.receive(snapshot([doc("a.md", "# Saved")]));
    await drain();
    expect(texts(indexer.headingsOf("a.md"))).toEqual(["Saved"]);
  });

  it("removes a browser record by id", async () => {
    const { indexer, drain, loaded } = setup();
    await loaded();
    const note = newNote({ id: "r1", title: "Kept", body: "# H" });
    indexer.receive(snapshot([note]));
    await drain();
    indexer.receive({
      type: "remove",
      scope: "s",
      seq: ++seq,
      at: 0,
      noteId: "r1",
    });
    expect(indexer.headingsOf("record:r1")).toEqual({ state: "pending" });
    expect(indexer.findByTitleOrAlias("kept")).toEqual([]);
    expect(indexer.status().total).toBe(0);
  });

  it("moves a renamed document and drops the old key when the old file went", async () => {
    const { indexer, drain, loaded } = setup();
    await loaded();
    indexer.receive(snapshot([folderNote("old.md", "# T", "id")]));
    await drain();
    indexer.receive({
      type: "remove",
      scope: "s",
      seq: ++seq,
      at: 0,
      key: "old.md",
    });
    indexer.receive(upsert(folderNote("new.md", "# T", "id")));
    await drain();
    expect(indexer.headingsOf("old.md")).toEqual({ state: "pending" });
    expect(texts(indexer.headingsOf("new.md"))).toEqual(["T"]);
    expect(indexer.status().total).toBe(1);
  });

  it("keeps both keys when a rename left the old file under the same note id", async () => {
    const { indexer, drain, loaded } = setup();
    await loaded();
    indexer.receive(snapshot([folderNote("old.md", "# T", "id")]));
    await drain();
    indexer.receive(upsert(folderNote("copy.md", "# T", "id")));
    await drain();
    expect(texts(indexer.headingsOf("old.md"))).toEqual(["T"]);
    expect(texts(indexer.headingsOf("copy.md"))).toEqual(["T"]);
    expect(indexer.status().total).toBe(2);
  });

  it("drops events from another workspace scope", async () => {
    const { indexer, drain, loaded } = setup();
    await loaded();
    indexer.receive({
      ...snapshot([doc("theirs.md")]),
      scope: "other",
    } as CommitEvent);
    indexer.receive({
      ...upsert(doc("theirs.md")),
      scope: "other",
    } as CommitEvent);
    indexer.receive(snapshot([doc("mine.md")]));
    await drain();
    expect(indexer.headingsOf("theirs.md")).toEqual({ state: "pending" });
    expect(indexer.status().total).toBe(1);
  });

  it("fingerprints browser records lazily and skips unchanged ones on a rescan", async () => {
    const { indexer, drain, loaded } = setup();
    await loaded();
    const note = newNote({
      id: "b",
      title: "Rec",
      body: "# Body",
      tags: ["t"],
    });
    indexer.receive(snapshot([note]));
    await drain();
    indexer.receive(snapshot([{ ...note }]));
    expect(indexer.status().state).toBe("ready");
    expect(texts(indexer.headingsOf("record:b"))).toEqual(["Body"]);
  });
});

describe("indexer: excluded prefixes, lookups, rebuild", () => {
  it("leaves no trace of excluded paths", async () => {
    const { indexer, drain, loaded } = setup();
    await loaded();
    indexer.receive({
      ...snapshot([
        doc("drafts-one.md"),
        doc("keep.md"),
        newNote({ id: "r", body: "# R" }),
      ]),
      diagnostics: [{ path: "drafts-bad.md", code: "not-utf8", message: "" }],
    } as CommitEvent);
    await drain();
    indexer.setExcluded(["drafts-", " "]);
    await drain();
    expect(indexer.excluded()).toEqual(["drafts-"]);
    expect(indexer.headingsOf("drafts-one.md")).toEqual({ state: "pending" });
    expect(indexer.findByTitleOrAlias("drafts-one.md")).toEqual([]);
    expect(indexer.notIndexed()).toEqual([]);
    expect(indexer.status()).toMatchObject({
      total: 2,
      done: 2,
      notIndexed: 0,
    });
    indexer.setExcluded([]);
    await drain();
    expect(texts(indexer.headingsOf("drafts-one.md"))).toEqual([
      "drafts-one.md",
    ]);
  });

  it("finds documents by title or alias, case-insensitively after NFC", async () => {
    const { indexer, drain, loaded } = setup();
    await loaded();
    indexer.receive(
      snapshot([
        doc("a.md", "---\ntitle: Café\naliases: [Coffee]\n---\n"),
        doc("b.md", "---\ntitle: coffee\n---\n"),
      ]),
    );
    await drain();
    expect(indexer.findByTitleOrAlias("CAFE\u0301")).toEqual([
      { key: "a.md", match: "title" },
    ]);
    expect(indexer.findByTitleOrAlias("coffee")).toEqual([
      { key: "b.md", match: "title" },
      { key: "a.md", match: "alias" },
    ]);
  });

  it("cancels a rebuild at a slice boundary and keeps the rows done so far", async () => {
    const { indexer, step, drain, loaded } = setup();
    await loaded();
    indexer.receive(
      snapshot(Array.from({ length: 10 }, (_, i) => doc(`d${i}.md`))),
    );
    await drain();
    const rebuilding = indexer.rebuild();
    expect(indexer.status()).toMatchObject({
      state: "building",
      done: 0,
      rebuilding: true,
    });
    await rebuilding;
    await step();
    await step();
    const doneBefore = indexer.status().done;
    indexer.cancel();
    await drain();
    expect(indexer.status()).toMatchObject({
      state: "building",
      rebuilding: false,
    });
    expect(indexer.status().done).toBe(doneBefore);
    // A save still goes through while the rest waits.
    indexer.receive(upsert(doc("d9.md", "# Saved"), undefined, "r9"));
    await drain();
    expect(texts(indexer.headingsOf("d9.md"))).toEqual(["Saved"]);
  });

  it("marks glassbox:index-ready once and measures each save", async () => {
    performance.clearMarks("glassbox:index-ready");
    performance.clearMeasures("glassbox:index-update");
    const { indexer, drain, loaded } = setup();
    await loaded();
    indexer.receive(snapshot([doc("a.md")]));
    await drain();
    indexer.receive({
      ...upsert(doc("a.md", "# x"), undefined, "r2"),
      at: performance.now(),
    } as CommitEvent);
    await drain();
    expect(performance.getEntriesByName("glassbox:index-ready")).toHaveLength(
      1,
    );
    expect(performance.getEntriesByName("glassbox:index-update")).toHaveLength(
      1,
    );
  });
});

describe("indexer: a save that lands while a listing is in flight", () => {
  type Order = "upsert-first" | "snapshot-first" | "buffered";

  /* Through the real decorator and feed: the put starts, the list starts,
     the put resolves, and the list resolves with bytes read before the save. */
  const race = async (order: Order) => {
    let finishPut!: (v: { revision: string }) => void;
    let finishList!: (notes: Note[]) => void;
    const feed = createIndexFeed();
    const store = indexFeedStore(
      {
        kind: "folder",
        label: "Folder",
        scope: { workspaceId: "w", generation: 1 },
        isAvailable: () => true,
        list: () => new Promise<Note[]>((r) => (finishList = r)),
        put: () => new Promise<{ revision: string }>((r) => (finishPut = r)),
        remove: async () => undefined,
      } as Scoped<NotesStore>,
      feed,
    );
    const scope = scopeKey(store.scope);
    const stepped = steppedHost();
    const indexer = createIndexer({
      scope,
      workspaceId: "w",
      open: memoryDb().open,
      remove: async () => true,
      host: stepped.host,
    });
    if (order !== "buffered") feed.attach(scope, indexer.receive);
    for (let i = 0; i < 10; i++) await Promise.resolve();

    const before = folderNote("a.md", "# Old", "id-a");
    const opening = store.list();
    finishList([before]);
    await opening;
    const saving = store.put(folderNote("a.md", "# New", "id-a"));
    const listing = store.list();
    if (order === "snapshot-first") {
      finishList([before]);
      await listing;
      finishPut({ revision: "rev-new" });
      await saving;
    } else {
      finishPut({ revision: "rev-new" });
      await saving;
      finishList([before]);
      await listing;
    }
    if (order === "buffered") feed.attach(scope, indexer.receive);
    await stepped.drain();
    return indexer;
  };

  it.each(["upsert-first", "snapshot-first", "buffered"] as const)(
    "keeps the saved headings when the stale listing arrives %s",
    async (order) => {
      const indexer = await race(order);
      expect(texts(indexer.headingsOf("a.md"))).toEqual(["New"]);
    },
  );

  it("ignores a stale listing's read failure for a file saved since", async () => {
    const { indexer, drain, loaded } = setup();
    await loaded();
    indexer.receive(snapshot([doc("a.md", "# Old")], 1990));
    indexer.receive(upsert(doc("a.md", "# Saved"), 2000));
    await drain();
    indexer.receive({
      ...snapshot([], 1999),
      diagnostics: [{ path: "a.md", code: "not-utf8", message: "bad" }],
    } as CommitEvent);
    expect(texts(indexer.headingsOf("a.md"))).toEqual(["Saved"]);
    expect(indexer.notIndexed()).toEqual([]);
  });

  it("lets a listing that started after the save resolved win", async () => {
    const { indexer, drain, loaded } = setup();
    await loaded();
    indexer.receive(upsert(doc("a.md", "# Saved"), 1000));
    indexer.receive(snapshot([doc("a.md", "# Edited elsewhere")], 1001));
    await drain();
    expect(texts(indexer.headingsOf("a.md"))).toEqual(["Edited elsewhere"]);
  });
});
