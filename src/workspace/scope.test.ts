import { createFileSystemStore } from "../storage/fileSystemStore";
import { createFolderBookStore } from "../storage/bookStore";
import { createFolderConversationStore } from "../storage/conversationStore";
import { createIndex, route } from "../engine/router";
import type { NotesStore } from "../storage/types";
import { createMemoryFs } from "../test/memoryFs";
import {
  book,
  conversation,
  note,
  seedFolderBook,
  seedFolderChat,
  seedFolderNote,
} from "../test/workspaceFixtures";
import {
  createWorkspaceGuard,
  scopeBookStore,
  scopeConversationStore,
  scopeKey,
  scopeNotesStore,
  StaleWorkspaceError,
} from "./scope";

// Two workspaces whose records share the same ids on purpose.
const twoWorkspaces = () => {
  const a = createMemoryFs("Workspace A");
  const b = createMemoryFs("Workspace B");
  seedFolderNote(
    a,
    note("n1", "The footbridge", "In A the footbridge has oak planks."),
  );
  seedFolderNote(
    b,
    note("n1", "The footbridge", "In B the footbridge is a rope bridge."),
  );
  return { a, b };
};

describe("workspace guard", () => {
  it("makes a scope stale as soon as the workspace changes", () => {
    const guard = createWorkspaceGuard("ws-a");
    const first = guard.current();
    expect(guard.isCurrent(first)).toBe(true);
    const second = guard.advance("ws-b");
    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);
  });

  it("makes the old scope stale even when the same workspace is opened again", () => {
    const guard = createWorkspaceGuard("ws-a");
    const first = guard.current();
    const again = guard.advance("ws-a");
    expect(guard.isCurrent(first)).toBe(false);
    expect(scopeKey(first)).not.toBe(scopeKey(again));
  });
});

describe("scoped notes store", () => {
  it("lists only its own workspace's notes when two workspaces share a note id", async () => {
    const { a, b } = twoWorkspaces();
    const guard = createWorkspaceGuard("ws-a");
    const scopeA = guard.current();
    const storeA = scopeNotesStore(
      createFileSystemStore(a.root),
      scopeA,
      guard,
    );

    expect((await storeA.list())[0].body).toContain("oak planks");

    const scopeB = guard.advance("ws-b");
    const storeB = scopeNotesStore(
      createFileSystemStore(b.root),
      scopeB,
      guard,
    );
    const listed = await storeB.list();
    expect(listed).toHaveLength(1);
    expect(listed[0].body).toContain("rope bridge");
    expect(storeB.scope).toEqual(scopeB);
  });

  it("throws instead of returning a list that resolved after the workspace changed", async () => {
    const { a } = twoWorkspaces();
    const guard = createWorkspaceGuard("ws-a");
    const storeA = scopeNotesStore(
      createFileSystemStore(a.root),
      guard.current(),
      guard,
    );
    const pending = storeA.list();
    guard.advance("ws-b");
    await expect(pending).rejects.toBeInstanceOf(StaleWorkspaceError);
  });

  it("stops delivering batches once its scope is stale", async () => {
    const guard = createWorkspaceGuard("ws-a");
    const scope = guard.current();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const inner: NotesStore = {
      kind: "folder",
      label: "A",
      isAvailable: () => true,
      list: async (onBatch) => {
        onBatch?.([note("n1", "First")]);
        await gate;
        onBatch?.([note("n2", "Second")]);
        return [note("n1", "First"), note("n2", "Second")];
      },
      put: async () => undefined,
      remove: async () => undefined,
    };
    const seen: string[][] = [];
    const pending = scopeNotesStore(inner, scope, guard).list((batch) =>
      seen.push(batch.map((n) => n.id)),
    );
    guard.advance("ws-b");
    release();
    await expect(pending).rejects.toBeInstanceOf(StaleWorkspaceError);
    expect(seen).toEqual([["n1"]]);
  });

  it("sends a write queued under A to A, even after B is open", async () => {
    const { a, b } = twoWorkspaces();
    const guard = createWorkspaceGuard("ws-a");
    const storeA = scopeNotesStore(
      createFileSystemStore(a.root),
      guard.current(),
      guard,
    );
    guard.advance("ws-b");
    await storeA.put(note("n7", "Late save", "Queued while A was open."));
    expect(a.paths().some((p) => p.includes("n7"))).toBe(true);
    expect(b.paths().some((p) => p.includes("n7"))).toBe(false);
  });

  it("keeps Ask and search on one workspace's notes when ids collide", async () => {
    const { a, b } = twoWorkspaces();
    const notesA = await createFileSystemStore(a.root).list();
    const notesB = await createFileSystemStore(b.root).list();
    const answerA = route("oak planks footbridge", notesA, createIndex(notesA));
    const answerB = route("oak planks footbridge", notesB, createIndex(notesB));
    const textsA = answerA.sources.map((s) => s.text).join(" ");
    expect(textsA).toContain("oak planks");
    const textsB = answerB.sources.map((s) => s.text).join(" ");
    expect(textsB).not.toContain("oak planks");
    expect(textsB).not.toContain("In A");
  });
});

describe("scoped book store", () => {
  it("stamps its list with its scope and refuses a stale one", async () => {
    const { a } = twoWorkspaces();
    seedFolderBook(a, book("b1", "Walks", ["n1"]));
    const guard = createWorkspaceGuard("ws-a");
    const scope = guard.current();
    const store = scopeBookStore(createFolderBookStore(a.root), scope, guard);
    const result = await store.list();
    expect(result.scope).toEqual(scope);
    expect(result.books.map((x) => x.id)).toEqual(["b1"]);
    guard.advance("ws-b");
    await expect(store.list()).rejects.toBeInstanceOf(StaleWorkspaceError);
  });

  it("writes to its own folder after the workspace changed", async () => {
    const { a, b } = twoWorkspaces();
    const guard = createWorkspaceGuard("ws-a");
    const store = scopeBookStore(
      createFolderBookStore(a.root),
      guard.current(),
      guard,
    );
    guard.advance("ws-b");
    await store.put(book("b9", "Late collection", []));
    expect(a.exists("books/b9.json")).toBe(true);
    expect(b.paths().some((p) => p.startsWith("books/"))).toBe(false);
  });
});

describe("scoped conversation store", () => {
  it("lists conversations for its workspace and those with no stamp", async () => {
    const { a } = twoWorkspaces();
    seedFolderChat(a, conversation("c1", "Unstamped"));
    seedFolderChat(a, conversation("c2", "Mine", [], { workspaceId: "ws-a" }));
    const guard = createWorkspaceGuard("ws-a");
    const store = scopeConversationStore(
      createFolderConversationStore(a.root),
      guard.current(),
      guard,
    );
    const result = await store.list();
    expect(result.conversations.map((c) => c.id).sort()).toEqual(["c1", "c2"]);
    expect(result.skipped).toBe(0);
    expect(result.scope).toEqual(guard.current());
  });

  it("counts a thread stamped for another workspace as skipped, not listed", async () => {
    const { a } = twoWorkspaces();
    seedFolderChat(a, conversation("c1", "Mine", [], { workspaceId: "ws-a" }));
    seedFolderChat(
      a,
      conversation("c2", "Copied in by hand", ["n1"], { workspaceId: "ws-b" }),
    );
    a.seed("chats/broken.json", "{oops");
    const guard = createWorkspaceGuard("ws-a");
    const store = scopeConversationStore(
      createFolderConversationStore(a.root),
      guard.current(),
      guard,
    );
    const result = await store.list();
    expect(result.conversations.map((c) => c.id)).toEqual(["c1"]);
    expect(result.skipped).toBe(2);
  });

  it("stamps what it saves with its workspace and refuses a stale list", async () => {
    const { a } = twoWorkspaces();
    const guard = createWorkspaceGuard("ws-a");
    const store = scopeConversationStore(
      createFolderConversationStore(a.root),
      guard.current(),
      guard,
    );
    await store.put(conversation("c5", "New thread"));
    expect(
      (JSON.parse(a.read("chats/c5.json") as string) as { workspaceId: string })
        .workspaceId,
    ).toBe("ws-a");
    guard.advance("ws-b");
    await expect(store.list()).rejects.toBeInstanceOf(StaleWorkspaceError);
  });
});
