import { createFolderBookStore } from "../storage/bookStore";
import { createFolderConversationStore } from "../storage/conversationStore";
import { createFileSystemStore } from "../storage/fileSystemStore";
import type { ProvenanceStore } from "../provenance/store";
import type {
  BookStore,
  ConversationStore,
  NotesStore,
} from "../storage/types";
import { createMemoryFs } from "../test/memoryFs";
import { book, conversation, note } from "../test/workspaceFixtures";
import {
  ReadOnlyWorkspaceError,
  readOnlyBookStore,
  readOnlyConversationStore,
  readOnlyNotesStore,
  readOnlyProvenanceStore,
} from "./readOnly";

describe("read-only wrappers", () => {
  it("refuse every write before the underlying store is called", async () => {
    const notes = {
      kind: "folder",
      label: "x",
      isAvailable: () => true,
      list: vi.fn(async () => []),
      put: vi.fn(),
      remove: vi.fn(),
    } satisfies NotesStore;
    const books = {
      kind: "folder",
      list: vi.fn(),
      put: vi.fn(),
      remove: vi.fn(),
    } satisfies BookStore;
    const chats = {
      kind: "folder",
      list: vi.fn(),
      put: vi.fn(),
      remove: vi.fn(),
    } satisfies ConversationStore;
    const provenance = {
      kind: "folder",
      load: vi.fn(),
      commit: vi.fn(),
    } satisfies ProvenanceStore;

    const attempts = [
      readOnlyNotesStore(notes).put(note("17", "Lichens")),
      readOnlyNotesStore(notes).remove("17"),
      readOnlyBookStore(books).put(book("b1", "Walks", [])),
      readOnlyBookStore(books).remove("b1"),
      readOnlyConversationStore(chats).put(conversation("c1", "Hi")),
      readOnlyConversationStore(chats).remove("c1"),
      readOnlyProvenanceStore<ProvenanceStore>(provenance).commit(
        0,
        (doc) => doc,
      ),
    ];
    for (const attempt of attempts)
      await expect(attempt).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
    for (const fn of [
      notes.put,
      notes.remove,
      books.put,
      books.remove,
      chats.put,
      chats.remove,
      provenance.commit,
    ])
      expect(fn).not.toHaveBeenCalled();
    await readOnlyNotesStore(notes).list();
    expect(notes.list).toHaveBeenCalled();
  });
});

describe("read-only folder stores", () => {
  it("list a folder without notes, books or chats as empty and create nothing", async () => {
    const fs = createMemoryFs();
    expect(
      await createFileSystemStore(fs.root, { readOnly: true }).list(),
    ).toEqual([]);
    expect(
      await createFolderBookStore(fs.root, { readOnly: true }).list(),
    ).toEqual({
      books: [],
      skipped: 0,
    });
    expect(
      await createFolderConversationStore(fs.root, { readOnly: true }).list(),
    ).toEqual({ conversations: [], skipped: 0 });
    expect(fs.mutations).toEqual([]);
  });

  it("never write the document registry while listing", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/lichens.md", "# Lichens\n\nGrey-green.\n");
    const notes = await createFileSystemStore(fs.root, {
      readOnly: true,
    }).list();
    expect(notes).toHaveLength(1);
    expect(fs.mutations).toEqual([]);
  });

  it("report a folder that cannot be listed as a load error, not as empty", async () => {
    const fs = createMemoryFs();
    fs.seed("notes/lichens.md", "# Lichens\n");
    fs.denyPermission("all");
    await expect(
      createFileSystemStore(fs.root, { readOnly: true }).list(),
    ).rejects.toMatchObject({ name: "NotAllowedError" });
    await expect(
      createFolderBookStore(fs.root, { readOnly: true }).list(),
    ).rejects.toMatchObject({ name: "NotAllowedError" });
  });
});
