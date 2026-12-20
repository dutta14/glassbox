// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D3, D4, D5, D7, D8, D9, D12)
import { describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useNotes } from "./useNotes";
import { createMemoryFs } from "../test/memoryFs";
import { createFileSystemStore } from "../storage/fileSystemStore";
import type { NotesStore } from "../storage/types";
import type { Note } from "../types";

const AUTOSAVE_WAIT_MS = 800;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const ready = async (store: NotesStore) => {
  const rendered = renderHook(() => useNotes(store));
  await waitFor(() => expect(rendered.result.current.status).toBe("ready"));
  return rendered;
};

const folder = (files: Record<string, string> = {}) => {
  const fs = createMemoryFs();
  for (const [path, text] of Object.entries(files)) fs.seed(path, text);
  return { fs, store: createFileSystemStore(fs.root) };
};

/* A document's source path is relative to the notes folder. */
const byPath = (notes: Note[], path: string): Note => {
  const note = notes.find((n) => n.source?.path === path);
  if (!note) throw new Error(`no note for ${path}`);
  return note;
};

describe("new documents (D7)", () => {
  it("are never autosaved, and stay out of the notes list until saved", async () => {
    const { fs, store } = folder();
    const { result } = await ready(store);
    fs.clearMutations();

    let id = "";
    act(() => {
      id = result.current.createDraft().id;
    });
    act(() => result.current.updateNote(id, { body: "First words" }));
    await act(() => sleep(AUTOSAVE_WAIT_MS));

    expect(fs.writes()).toEqual([]);
    expect(result.current.notes.some((n) => n.id === id)).toBe(false);
    expect(result.current.newDocuments.map((n) => n.body)).toEqual([
      "First words",
    ]);
    expect(result.current.needsSaving(id)).toBe(true);
  });

  it("is written under the chosen name on first save, and joins the list", async () => {
    const { fs, store } = folder();
    const { result } = await ready(store);
    let id = "";
    act(() => {
      id = result.current.createDraft().id;
    });
    act(() => result.current.updateNote(id, { body: "Hello" }));

    let saved: Awaited<ReturnType<typeof result.current.saveNew>> | null = null;
    await act(async () => {
      saved = await result.current.saveNew(id, "hello.md");
    });

    expect(saved).toMatchObject({ ok: true });
    expect(fs.read("notes/hello.md")).toBe("Hello\n");
    expect(result.current.newDocuments).toEqual([]);
    expect(byPath(result.current.notes, "hello.md").body).toBe("Hello");
  });

  it("never overwrites an existing file, and keeps the buffer", async () => {
    const { fs, store } = folder({ "notes/hello.md": "Already here\n" });
    const { result } = await ready(store);
    let id = "";
    act(() => {
      id = result.current.createDraft().id;
    });
    act(() => result.current.updateNote(id, { body: "Mine" }));
    fs.clearMutations();

    let saved: Awaited<ReturnType<typeof result.current.saveNew>> | null = null;
    await act(async () => {
      saved = await result.current.saveNew(id, "hello.md");
    });

    expect(saved).toEqual({ ok: false, exists: "hello.md" });
    expect(fs.read("notes/hello.md")).toBe("Already here\n");
    expect(fs.writes()).toEqual([]);
    expect(result.current.newDocuments.map((n) => n.body)).toEqual(["Mine"]);
  });
});

describe("saving an existing document (D3, D4, D10)", () => {
  it("writes nothing when Save is pressed with no changes", async () => {
    const text = "---\r\n# kept\r\ntitle: A\r\n---\r\n\r\nBody";
    const { fs, store } = folder({ "notes/a.md": text });
    const { result } = await ready(store);
    const note = byPath(result.current.notes, "a.md");
    fs.clearMutations();

    let outcome = "";
    await act(async () => {
      outcome = await result.current.saveNow(note.id);
    });

    expect(outcome).toBe("noop");
    expect(fs.writes()).toEqual([]);
    expect(fs.read("notes/a.md")).toBe(text);
  });

  it("saves now, keeping the front matter, CRLF and the absent final newline", async () => {
    const { fs, store } = folder({
      "notes/a.md": "---\r\ntitle: A\r\n---\r\n\r\nOne",
    });
    const { result } = await ready(store);
    const note = byPath(result.current.notes, "a.md");

    act(() => result.current.updateNote(note.id, { body: "One\nTwo" }));
    await act(async () => {
      await result.current.saveNow(note.id);
    });

    expect(fs.read("notes/a.md")).toBe(
      "---\r\ntitle: A\r\n---\r\n\r\nOne\r\nTwo",
    );
    expect(result.current.saveStatusFor(note.id)).toBe("saved");
  });

  it("holds the autosave while an input method composes, then writes the composed text", async () => {
    const { fs, store } = folder({ "notes/a.md": "Body\n" });
    const { result } = await ready(store);
    const note = byPath(result.current.notes, "a.md");
    fs.clearMutations();

    act(() => result.current.setComposing(note.id, true));
    act(() => result.current.updateNote(note.id, { body: "Body か" }));
    await act(() => sleep(AUTOSAVE_WAIT_MS));
    expect(fs.writes()).toEqual([]);

    act(() => result.current.updateNote(note.id, { body: "Body 家" }));
    act(() => result.current.setComposing(note.id, false));
    await waitFor(() => expect(fs.read("notes/a.md")).toBe("Body 家\n"));
  });
});

describe("typing while a save is in flight (D4)", () => {
  it("does not call the buffer saved when it changed after the capture", async () => {
    const releases: (() => void)[] = [];
    const puts: string[] = [];
    const disk = new Map<string, Note>([
      [
        "a",
        {
          id: "a",
          title: "A",
          body: "one",
          tags: [],
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    ]);
    const store: NotesStore = {
      kind: "local",
      label: "held",
      isAvailable: () => true,
      list: async () => [...disk.values()],
      put: (n) => {
        puts.push(n.body);
        return new Promise<void>((resolve) => releases.push(resolve));
      },
      remove: async () => {},
    };
    const { result } = await ready(store);

    act(() => result.current.updateNote("a", { body: "one two" }));
    let first: Promise<string> = Promise.resolve("");
    act(() => {
      first = result.current.saveNow("a");
    });
    await waitFor(() => expect(puts).toEqual(["one two"]));

    act(() => result.current.updateNote("a", { body: "one two three" }));
    await act(async () => {
      releases.shift()?.();
    });

    /* The write that landed held "one two"; the buffer moved on, so it is
       written again rather than called saved. */
    await waitFor(() => expect(puts).toEqual(["one two", "one two three"]));
    expect(result.current.saveStatusFor("a")).not.toBe("saved");
    expect(result.current.needsSaving("a")).toBe(true);

    await act(async () => {
      releases.shift()?.();
      await first;
    });
    await waitFor(() =>
      expect(result.current.saveStatusFor("a")).toBe("saved"),
    );
    expect(result.current.needsSaving("a")).toBe(false);
  });
});

describe("a file changed outside Glassbox (D12)", () => {
  it("keeps the buffer, stops writing, and reloads only when asked", async () => {
    const { fs, store } = folder({ "notes/a.md": "Original\n" });
    const { result } = await ready(store);
    const note = byPath(result.current.notes, "a.md");

    fs.seed("notes/a.md", "Changed elsewhere\n");
    act(() => result.current.updateNote(note.id, { body: "Mine" }));
    await act(async () => {
      await result.current.saveNow(note.id);
    });

    expect(result.current.changedOnDisk(note.id)).toBe(true);
    expect(fs.read("notes/a.md")).toBe("Changed elsewhere\n");
    expect(result.current.notes.find((n) => n.id === note.id)?.body).toBe(
      "Mine",
    );

    fs.clearMutations();
    act(() => result.current.updateNote(note.id, { body: "Mine, more" }));
    await act(() => sleep(AUTOSAVE_WAIT_MS));
    expect(fs.writes()).toEqual([]);

    const before = result.current.remountKeyFor(note.id);
    await act(async () => {
      await result.current.reloadFromDisk(note.id);
    });
    expect(result.current.changedOnDisk(note.id)).toBe(false);
    expect(result.current.notes.find((n) => n.id === note.id)?.body).toBe(
      "Changed elsewhere",
    );
    expect(result.current.remountKeyFor(note.id)).toBe(before + 1);
  });
});

describe("Rename file (D8)", () => {
  it("renames in the same folder and keeps the id", async () => {
    const { fs, store } = folder({ "notes/a.md": "# A\n\nText\n" });
    const { result } = await ready(store);
    const note = byPath(result.current.notes, "a.md");

    await act(async () => {
      await result.current.renameNote(note.id, "b.md");
    });

    expect(fs.exists("notes/a.md")).toBe(false);
    expect(fs.read("notes/b.md")).toBe("# A\n\nText\n");
    expect(byPath(result.current.notes, "b.md").id).toBe(note.id);
  });

  it("never renames over an existing file", async () => {
    const { fs, store } = folder({
      "notes/a.md": "A\n",
      "notes/b.md": "B\n",
    });
    const { result } = await ready(store);
    const note = byPath(result.current.notes, "a.md");
    fs.clearMutations();

    let outcome: unknown = null;
    await act(async () => {
      outcome = await result.current.renameNote(note.id, "b.md");
    });

    expect(outcome).toEqual({ ok: false, exists: "b.md" });
    expect(fs.read("notes/a.md")).toBe("A\n");
    expect(fs.read("notes/b.md")).toBe("B\n");
  });
});

describe("tags as metadata (D9)", () => {
  it("keeps a stored tag when its hashtag leaves the body", async () => {
    const { fs, store } = folder({
      "notes/a.md": "---\ntags: [kept]\n---\n\nText #kept\n",
    });
    const { result } = await ready(store);
    const note = byPath(result.current.notes, "a.md");

    act(() => result.current.updateNote(note.id, { body: "Text" }));
    await act(async () => {
      await result.current.saveNow(note.id);
    });

    expect(fs.read("notes/a.md")).toBe("---\ntags: [kept]\n---\n\nText\n");
    expect(result.current.notes.find((n) => n.id === note.id)?.tags).toContain(
      "kept",
    );
  });

  it("adds a tag through a metadata patch, leaving the body alone", async () => {
    const { fs, store } = folder({
      "notes/a.md": "---\n# c\ntitle: A\n---\n\nBody\n",
    });
    const { result } = await ready(store);
    const note = byPath(result.current.notes, "a.md");

    await act(async () => {
      await result.current.patchMeta(note.id, { kind: "addTag", tag: "new" });
    });

    expect(fs.read("notes/a.md")).toBe(
      "---\n# c\ntitle: A\ntags: [new]\n---\n\nBody\n",
    );
  });
});
