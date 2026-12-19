// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, item 4)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useNotes } from "./useNotes";
import type { Note } from "../types";
import type { NotesStore } from "../storage/types";

const AUTOSAVE_MS = 500;

const mk = (id: string): Note => ({
  id,
  title: `Title ${id}`,
  body: "body",
  tags: [],
  createdAt: "2026-02-01T09:00:00.000Z",
  updatedAt: "2026-02-02T09:00:00.000Z",
});

interface Pending {
  note: Note;
  resolve: () => void;
  reject: (error: Error) => void;
}

/* put() stays pending until the test settles it, so "saved only after the
   write resolves" is observed rather than assumed. */
class ControlledStore implements NotesStore {
  readonly kind = "local" as const;
  readonly label = "controlled";
  pending: Pending[] = [];
  puts: Note[] = [];
  private readonly seed: Note[];
  constructor(seed: Note[]) {
    this.seed = seed;
  }
  isAvailable(): boolean {
    return true;
  }
  async list(): Promise<Note[]> {
    return this.seed.map((n) => ({ ...n }));
  }
  put(note: Note): Promise<void> {
    this.puts.push({ ...note });
    return new Promise<void>((resolve, reject) => {
      this.pending.push({ note, resolve, reject });
    });
  }
  async remove(): Promise<void> {}
}

const ready = async (store: NotesStore) => {
  const hook = renderHook(({ s }) => useNotes(s), {
    initialProps: { s: store },
  });
  await vi.waitFor(() => expect(hook.result.current.status).toBe("ready"));
  return hook;
};

const settle = async (
  store: ControlledStore,
  how: "resolve" | "reject",
): Promise<void> => {
  const next = store.pending.shift();
  if (!next) throw new Error("No write is pending");
  await act(async () => {
    if (how === "resolve") next.resolve();
    else next.reject(new Error("Disk full"));
  });
};

describe("useNotes save status", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports nothing for a note that has not been edited", async () => {
    const { result } = await ready(new ControlledStore([mk("a")]));

    expect(result.current.saveStatusFor("a")).toBeNull();
  });

  it("goes unsaved, saving, then saved only after the write resolves", async () => {
    const store = new ControlledStore([mk("a")]);
    const { result } = await ready(store);

    act(() => result.current.updateNote("a", { body: "edited" }));
    expect(result.current.saveStatusFor("a")).toBe("unsaved");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_MS);
    });
    expect(result.current.saveStatusFor("a")).toBe("saving");

    await settle(store, "resolve");
    expect(result.current.saveStatusFor("a")).toBe("saved");
  });

  it("reports failure when the write rejects, and keeps it when another note is saved", async () => {
    const store = new ControlledStore([mk("a"), mk("b")]);
    const { result } = await ready(store);
    act(() => result.current.updateNote("a", { body: "edited" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_MS);
    });
    await settle(store, "reject");
    expect(result.current.saveStatusFor("a")).toBe("failed");

    act(() => result.current.updateNote("b", { body: "other" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_MS);
    });
    await settle(store, "resolve");

    expect(result.current.saveStatusFor("b")).toBe("saved");
    expect(result.current.saveStatusFor("a")).toBe("failed");
  });

  it("writes the note again on retry and then reports saved", async () => {
    const store = new ControlledStore([mk("a")]);
    const { result } = await ready(store);
    act(() => result.current.updateNote("a", { body: "edited" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_MS);
    });
    await settle(store, "reject");

    act(() => result.current.retrySave("a"));
    await settle(store, "resolve");

    expect(store.puts).toHaveLength(2);
    expect(store.puts[1].body).toBe("edited");
    expect(result.current.saveStatusFor("a")).toBe("saved");
  });

  it("reports saved, and stays saved, once the write that carried a mid-flight edit lands", async () => {
    const store = new ControlledStore([mk("a")]);
    const { result } = await ready(store);
    act(() => result.current.updateNote("a", { body: "first" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_MS);
    });
    expect(result.current.saveStatusFor("a")).toBe("saving");

    act(() => result.current.updateNote("a", { body: "second" }));
    expect(result.current.saveStatusFor("a")).toBe("unsaved");
    await settle(store, "resolve");
    expect(result.current.saveStatusFor("a")).toBe("saving");
    await settle(store, "resolve");
    expect(result.current.saveStatusFor("a")).toBe("saved");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_MS * 2);
    });
    expect(store.puts.map((n) => n.body)).toEqual(["first", "second"]);
    expect(result.current.saveStatusFor("a")).toBe("saved");
  });

  it("goes back to unsaved when the writer edits again after a save", async () => {
    const store = new ControlledStore([mk("a")]);
    const { result } = await ready(store);
    act(() => result.current.updateNote("a", { body: "first" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_MS);
    });
    await settle(store, "resolve");
    expect(result.current.saveStatusFor("a")).toBe("saved");

    act(() => result.current.updateNote("a", { body: "again" }));

    expect(result.current.saveStatusFor("a")).toBe("unsaved");
  });

  it("clears a failure as soon as the writer edits the note again", async () => {
    const store = new ControlledStore([mk("a")]);
    const { result } = await ready(store);
    act(() => result.current.updateNote("a", { body: "first" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_MS);
    });
    await settle(store, "reject");
    expect(result.current.saveStatusFor("a")).toBe("failed");

    act(() => result.current.updateNote("a", { body: "second" }));

    expect(result.current.saveStatusFor("a")).toBe("unsaved");
  });

  it("keeps failed when the retry fails too, and the text is still only on screen", async () => {
    const store = new ControlledStore([mk("a")]);
    const { result } = await ready(store);
    act(() => result.current.updateNote("a", { body: "edited" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_MS);
    });
    await settle(store, "reject");

    act(() => result.current.retrySave("a"));
    expect(result.current.saveStatusFor("a")).toBe("saving");
    await settle(store, "reject");

    expect(result.current.saveStatusFor("a")).toBe("failed");
    expect(result.current.notes.find((n) => n.id === "a")?.body).toBe("edited");
  });

  it("does not show a failure from the first workspace in the second", async () => {
    const first = new ControlledStore([mk("a")]);
    const second = new ControlledStore([mk("a")]);
    const { result, rerender } = await ready(first);
    act(() => result.current.updateNote("a", { body: "edited in first" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_MS);
    });

    rerender({ s: second });
    await vi.waitFor(() => expect(result.current.status).toBe("ready"));
    await settle(first, "reject");

    expect(result.current.saveStatusFor("a")).toBeNull();
  });

  it("sends a queued write to the store it was made in, not the one opened since", async () => {
    const first = new ControlledStore([mk("a")]);
    const second = new ControlledStore([mk("a")]);
    const { result, rerender } = await ready(first);
    act(() => result.current.updateNote("a", { body: "edited in first" }));

    rerender({ s: second });
    await vi.waitFor(() => expect(result.current.status).toBe("ready"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(AUTOSAVE_MS);
    });

    expect(first.puts.map((n) => n.body)).toEqual(["edited in first"]);
    expect(second.puts).toEqual([]);
    expect(result.current.saveStatusFor("a")).toBeNull();
  });
});
