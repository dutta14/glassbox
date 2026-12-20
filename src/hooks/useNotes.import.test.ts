import { describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useNotes, type ImportWriteResult } from "./useNotes";
import type { Note } from "../types";
import type { NotesStore } from "../storage/types";
import { createLocalStorageStore } from "../storage/localStorageStore";
import { domError } from "../test/memoryFs";

/* AI 03: imported notes are written through the same per-note pipeline as
   edits, and keep the tags that came from their source. */

class InMemoryStore implements NotesStore {
  readonly kind = "local" as const;
  readonly label = "inmem";
  disk = new Map<string, Note>();
  puts: string[] = [];
  removes: string[] = [];
  failFor = new Map<string, Error>();
  isAvailable(): boolean {
    return true;
  }
  async list(): Promise<Note[]> {
    return [...this.disk.values()];
  }
  async put(note: Note): Promise<void> {
    this.puts.push(note.id);
    const error = this.failFor.get(note.id);
    if (error) throw error;
    this.disk.set(note.id, note);
  }
  async remove(id: string): Promise<void> {
    this.removes.push(id);
    this.disk.delete(id);
  }
}

const mk = (id: string, body: string, extra: Partial<Note> = {}): Note => ({
  id,
  title: id,
  body,
  tags: [],
  createdAt: "2019-11-06T12:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...extra,
});

const ready = async (store: NotesStore) => {
  const rendered = renderHook(() => useNotes(store));
  await waitFor(() => expect(rendered.result.current.status).toBe("ready"));
  return rendered;
};

describe("criterion 7: imported tags survive editing", () => {
  it("keeps front-matter-only tags and no-ask after a body edit", async () => {
    const store = new InMemoryStore();
    store.disk.set(
      "a",
      mk("a", "Plain prose with no hashtags.", { tags: ["essays", "no-ask"] }),
    );
    const { result } = await ready(store);
    await act(async () => {
      result.current.updateNote("a", {
        body: "Edited prose, still no hashtags.",
      });
    });
    expect(result.current.notes[0].tags).toEqual(["essays", "no-ask"]);
  });

  it("keeps no-ask even when the body once spelled it as a hashtag", async () => {
    const store = new InMemoryStore();
    store.disk.set("a", mk("a", "Private #no-ask", { tags: ["no-ask"] }));
    const { result } = await ready(store);
    await act(async () => {
      result.current.updateNote("a", { body: "Private" });
    });
    expect(result.current.notes[0].tags).toContain("no-ask");
  });
});

describe("importNotes", () => {
  it("adds a note to the library only after its write resolved", async () => {
    const store = new InMemoryStore();
    store.failFor.set("bad", domError("QuotaExceededError", "full"));
    const { result } = await ready(store);
    const results: [string, ImportWriteResult][] = [];
    await act(async () => {
      await result.current.importNotes(
        [mk("good", "Kept."), mk("bad", "Lost.")],
        (id, r) => results.push([id, r]),
      );
    });
    expect(result.current.notes.map((n) => n.id)).toEqual(["good"]);
    expect(results).toEqual([
      ["good", { ok: true }],
      ["bad", { ok: false, failure: "quota", message: "full" }],
    ]);
  });

  it("classifies a revoked permission", async () => {
    const store = new InMemoryStore();
    store.failFor.set("a", domError("NotAllowedError", "denied"));
    const { result } = await ready(store);
    let outcome: ImportWriteResult | null = null;
    await act(async () => {
      await result.current.importNotes([mk("a", "x")], (_id, r) => {
        outcome = r;
      });
    });
    expect(outcome).toMatchObject({ ok: false, failure: "permission" });
  });

  it("writes a queued edit first, then overwrites it with the update the owner chose", async () => {
    const store = new InMemoryStore();
    store.disk.set("a", mk("a", "Original."));
    const { result } = await ready(store);
    act(() => {
      result.current.updateNote("a", { body: "Typed just now." });
    });
    await act(async () => {
      await result.current.importNotes(
        [mk("a", "From the source.")],
        () => undefined,
      );
    });
    expect(store.puts).toEqual(["a", "a"]);
    expect(store.disk.get("a")?.body).toBe("From the source.");
    expect(result.current.notes[0].body).toBe("From the source.");
  });

  it("reports quota from the browser store instead of swallowing it", async () => {
    localStorage.clear();
    const store = createLocalStorageStore();
    const { result } = await ready(store);
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw domError("QuotaExceededError", "full");
    };
    let outcome: ImportWriteResult | null = null;
    try {
      await act(async () => {
        await result.current.importNotes([mk("a", "x")], (_id, r) => {
          outcome = r;
        });
      });
    } finally {
      Storage.prototype.setItem = original;
    }
    expect(outcome).toMatchObject({ ok: false, failure: "quota" });
    expect(result.current.notes).toEqual([]);
  });
});

describe("deleteNote beforeRemove", () => {
  it("runs before the store removes the note", async () => {
    const store = new InMemoryStore();
    store.disk.set("a", mk("a", "x"));
    const { result } = await ready(store);
    const order: string[] = [];
    act(() => {
      result.current.deleteNote("a", {
        beforeRemove: async () => {
          order.push(`before:${store.disk.has("a")}`);
        },
      });
    });
    await waitFor(() => expect(store.removes).toEqual(["a"]));
    expect(order).toEqual(["before:true"]);
  });

  it("still deletes when recording the deletion fails", async () => {
    const store = new InMemoryStore();
    store.disk.set("a", mk("a", "x"));
    const { result } = await ready(store);
    const error = console.error;
    console.error = () => undefined;
    try {
      act(() => {
        result.current.deleteNote("a", {
          beforeRemove: async () => {
            throw new Error("no");
          },
        });
      });
      await waitFor(() => expect(store.removes).toEqual(["a"]));
    } finally {
      console.error = error;
    }
  });
});
