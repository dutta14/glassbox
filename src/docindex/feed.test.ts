// Contract: specs/roadmap-architecture/editor-03-document-index.md (D8)
import { describe, expect, it, vi } from "vitest";
import type { MetaChange } from "../document/metaPatch";
import { newNote } from "../storage/notes";
import type { NotesStore } from "../storage/types";
import type { Note } from "../types";
import type { Scoped } from "../workspace/scope";
import { createIndexFeed, indexFeedStore, type FeedSink } from "./feed";
import type { CommitEvent } from "./types";
import { folderNote } from "../test/indexFixtures";

const SCOPE = { workspaceId: "w1", generation: 3 };
const KEY = "w1#3";
const CHANGE = { kind: "title", title: "x" } as unknown as MetaChange;

const fakeStore = (
  overrides: Partial<NotesStore> = {},
): Scoped<NotesStore> => ({
  kind: "folder",
  label: "Folder",
  scope: SCOPE,
  isAvailable: () => true,
  list: async () => [],
  put: async () => ({ revision: "rev-put" }),
  remove: async () => undefined,
  lastDiagnostics: () => [{ path: "bad.md", code: "not-utf8", message: "bad" }],
  ...overrides,
});

const recording = () => {
  const events: CommitEvent[] = [];
  const deltas: number[] = [];
  const sink: FeedSink = {
    emit: (e) => events.push(e),
    writing: (d) => deltas.push(d),
  };
  return { events, deltas, sink };
};

describe("indexFeedStore", () => {
  it("emits one snapshot with diagnostics after list resolves", async () => {
    const note = newNote({ id: "a" });
    const { events, sink } = recording();
    const store = indexFeedStore(fakeStore({ list: async () => [note] }), sink);
    expect(await store.list()).toEqual([note]);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "snapshot",
      scope: KEY,
      notes: [note],
      diagnostics: [{ path: "bad.md", code: "not-utf8" }],
    });
  });

  it("emits an upsert with the revision put reported, after it resolves", async () => {
    const note = folderNote("a.md", "# A");
    let resolve!: (v: { revision: string }) => void;
    const { events, deltas, sink } = recording();
    const store = indexFeedStore(
      fakeStore({ put: () => new Promise((r) => (resolve = r)) }),
      sink,
    );
    const pending = store.put(note);
    expect(events).toHaveLength(0);
    expect(deltas).toEqual([1]);
    resolve({ revision: "fresh" });
    await pending;
    expect(events).toEqual([
      expect.objectContaining({ type: "upsert", note, revision: "fresh" }),
    ]);
    expect(deltas).toEqual([1, -1]);
  });

  it("leaves the revision to the indexer when put reports none (browser store)", async () => {
    const { events, sink } = recording();
    const store = indexFeedStore(
      fakeStore({ put: async () => undefined }),
      sink,
    );
    await store.put(newNote({ id: "b" }));
    expect(events[0]).toMatchObject({ type: "upsert", revision: undefined });
  });

  it("emits nothing when a write rejects, and still settles the write counter", async () => {
    const { events, deltas, sink } = recording();
    const store = indexFeedStore(
      fakeStore({
        put: async () => {
          throw new Error("disk full");
        },
      }),
      sink,
    );
    await expect(store.put(newNote())).rejects.toThrow("disk full");
    expect(events).toEqual([]);
    expect(deltas).toEqual([1, -1]);
  });

  it("emits a remove by id", async () => {
    const { events, sink } = recording();
    await indexFeedStore(fakeStore(), sink).remove("gone");
    expect(events).toEqual([
      expect.objectContaining({ type: "remove", noteId: "gone" }),
    ]);
  });

  it("emits the created document with its own revision", async () => {
    const created = folderNote("new.md", "# New");
    const { events, sink } = recording();
    const store = indexFeedStore(
      fakeStore({ createDocument: async () => created }),
      sink,
    );
    await store.createDocument?.(newNote(), "new.md");
    expect(events).toEqual([
      expect.objectContaining({
        type: "upsert",
        note: created,
        revision: created.source?.revision,
      }),
    ]);
  });

  it("emits a metadata change only when it was applied and changed something", async () => {
    const changed = folderNote("m.md", "---\ntitle: x\n---\n");
    const results = [
      { ok: true as const, note: changed, changed: true },
      { ok: true as const, note: changed, changed: false },
      { ok: false as const, reason: "blocked" as const },
    ];
    const { events, sink } = recording();
    const store = indexFeedStore(
      fakeStore({ putMeta: async () => results.shift()! }),
      sink,
    );
    for (let i = 0; i < 3; i++) await store.putMeta?.(changed, CHANGE);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "upsert", note: changed });
  });

  it("removes the old key on a rename that took the old file away", async () => {
    const before = folderNote("old.md", "# x", "id");
    const after = folderNote("new.md", "# x", "id");
    const { events, sink } = recording();
    const store = indexFeedStore(
      fakeStore({
        renameDocument: async () => ({ note: after, oldRemoved: true }),
      }),
      sink,
    );
    await store.renameDocument?.(before, "new.md");
    expect(events.map((e) => e.type)).toEqual(["remove", "upsert"]);
    expect(events[0]).toMatchObject({ key: "old.md" });
  });

  it("keeps the old key on a rename that left the old file in place", async () => {
    const before = folderNote("old.md", "# x", "id");
    const after = folderNote("copy.md", "# x", "id");
    const { events, sink } = recording();
    const store = indexFeedStore(
      fakeStore({
        renameDocument: async () => ({ note: after, oldRemoved: false }),
      }),
      sink,
    );
    await store.renameDocument?.(before, "copy.md");
    expect(events.map((e) => e.type)).toEqual(["upsert"]);
  });

  it("returns the store's result unchanged when emit throws", async () => {
    const sink: FeedSink = {
      emit: () => {
        throw new Error("index broke");
      },
      writing: () => {
        throw new Error("index broke");
      },
    };
    const store = indexFeedStore(fakeStore(), sink);
    await expect(store.put(newNote())).resolves.toEqual({
      revision: "rev-put",
    });
    await expect(store.list()).resolves.toEqual([]);
  });

  it("stamps a listing when it starts and a write when it resolves", async () => {
    let finishList!: (notes: Note[]) => void;
    let finishPut!: (v: { revision: string }) => void;
    const { events, sink } = recording();
    const store = indexFeedStore(
      fakeStore({
        list: () => new Promise((r) => (finishList = r)),
        put: () => new Promise((r) => (finishPut = r)),
      }),
      sink,
    );
    // The put starts first but resolves after the listing started.
    const saving = store.put(newNote({ id: "x" }));
    const listing = store.list();
    finishList([]);
    await listing;
    finishPut({ revision: "r" });
    await saving;
    const [snapshot, upsert] = events;
    expect(snapshot.type).toBe("snapshot");
    expect(upsert.type).toBe("upsert");
    expect(upsert.seq).toBeGreaterThan(snapshot.seq);
  });
});

describe("createIndexFeed", () => {
  const snapshot = (seq: number, scope = "s"): CommitEvent => ({
    type: "snapshot",
    scope,
    seq,
    at: 0,
    notes: [],
    diagnostics: [],
  });
  const upsert = (seq: number, scope = "s"): CommitEvent => ({
    type: "upsert",
    scope,
    seq,
    at: 0,
    note: newNote(),
  });

  it("replays only the newest snapshot and what followed it", () => {
    const feed = createIndexFeed();
    feed.emit(snapshot(1));
    feed.emit(upsert(2));
    feed.emit(snapshot(3));
    feed.emit(upsert(4));
    const got: number[] = [];
    feed.attach("s", (e) => got.push(e.seq));
    expect(got).toEqual([3, 4]);
  });

  it("keeps a buffered write stamped after a snapshot that arrives later", () => {
    const feed = createIndexFeed();
    feed.emit(upsert(5));
    feed.emit(snapshot(4));
    feed.emit(snapshot(2));
    const got: number[] = [];
    feed.attach("s", (e) => got.push(e.seq));
    expect(got).toEqual([5, 4]);
  });

  it("delivers live events only for the attached scope", () => {
    const feed = createIndexFeed();
    const got: string[] = [];
    feed.attach("s", (e) => got.push(e.scope));
    feed.emit(upsert(1, "other"));
    feed.emit(upsert(2, "s"));
    expect(got).toEqual(["s"]);
  });

  it("drops buffered events of a workspace that is no longer active", () => {
    const feed = createIndexFeed();
    feed.emit(snapshot(1, "old"));
    feed.activate("new");
    feed.emit(snapshot(2, "old"));
    feed.emit(snapshot(3, "new"));
    const got: string[] = [];
    feed.attach("old", (e) => got.push(e.scope));
    expect(got).toEqual([]);
    feed.attach("new", (e) => got.push(e.scope));
    expect(got).toEqual(["new"]);
  });

  it("buffers again after detach", () => {
    const feed = createIndexFeed();
    const first = vi.fn();
    const detach = feed.attach("s", first);
    detach();
    feed.emit(upsert(1));
    expect(first).not.toHaveBeenCalled();
    const second = vi.fn();
    feed.attach("s", second);
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("tells observers when writes in flight drop to zero", () => {
    const feed = createIndexFeed();
    const seen = vi.fn();
    feed.observe(seen);
    feed.writing(1);
    feed.writing(1);
    feed.writing(-1);
    expect(seen).not.toHaveBeenCalled();
    expect(feed.inFlight()).toBe(1);
    feed.writing(-1);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
