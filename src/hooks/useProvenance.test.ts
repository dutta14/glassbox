import { describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useProvenance } from "./useProvenance";
import { useNotes } from "./useNotes";
import type { Note } from "../types";
import type { NotesStore } from "../storage/types";
import type { ProvenanceStore } from "../provenance/store";
import { contentRevision } from "../provenance/evidence";
import {
  emptyProvenance,
  type ImportRecord,
  type ProvenanceDoc,
} from "../provenance/types";

/* AI 03 review: pending imports are settled against the whole library, and a
   settle that fails is tried again rather than left pending for good. */

const note: Note = {
  id: "a",
  title: "A",
  body: "Words.",
  tags: [],
  createdAt: "2020-01-01T12:00:00.000Z",
  updatedAt: "2020-01-01T12:00:00.000Z",
};

const pending: ImportRecord = {
  noteId: "a",
  state: "pending",
  source: {
    path: "a.md",
    name: "a.md",
    size: 6,
    bytesFingerprint: "f",
    fileModified: null,
  },
  importedAt: "2026-01-01T00:00:00.000Z",
  importedRevision: contentRevision(note),
  sourceDate: null,
  otherDates: [],
  titleOrigin: "file name",
  rawFrontMatter: null,
  metadataIssues: [],
  conversions: [],
  seenSourceFingerprints: [],
  authorship: {
    classification: "unknown",
    declaredAuthors: [],
    origin: "none",
    conflicts: [],
    quotation: null,
    metaRevision: 1,
  },
};

const fakeStore = (failCommits = 0) => {
  let doc: ProvenanceDoc = {
    ...emptyProvenance(),
    revision: 1,
    records: { a: pending },
  };
  let failures = failCommits;
  const commit = vi.fn(
    async (
      expected: number,
      mutate: (d: ProvenanceDoc) => ProvenanceDoc,
    ): Promise<ProvenanceDoc> => {
      if (failures > 0) {
        failures -= 1;
        throw new Error("disk full");
      }
      if (expected !== doc.revision) throw new Error("conflict");
      doc = { ...mutate(doc), revision: doc.revision + 1 };
      return doc;
    },
  );
  const store: ProvenanceStore = {
    kind: "local",
    load: async () => doc,
    commit,
  };
  return { store, commit, current: () => doc };
};

describe("useProvenance: settling pending imports", () => {
  it("waits until every note is loaded, not just the first batch", async () => {
    const { store, commit, current } = fakeStore();
    const { result, rerender } = renderHook(
      ({ loaded }) => useProvenance(store, [note], loaded),
      { initialProps: { loaded: false } },
    );
    await waitFor(() => expect(result.current.status).toBe("ready"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(commit).not.toHaveBeenCalled();

    rerender({ loaded: true });
    await waitFor(() => expect(current().records.a.state).toBe("saved"));
  });

  it("tries again after a settle that failed", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, commit, current } = fakeStore(1);
    const { rerender } = renderHook(
      ({ notes }) => useProvenance(store, notes, true),
      { initialProps: { notes: [note] } },
    );
    await waitFor(() => expect(commit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(quiet).toHaveBeenCalled());
    expect(current().records.a.state).toBe("pending");

    // Any later change to the notes gives it another go.
    rerender({ notes: [{ ...note }] });
    await waitFor(() => expect(current().records.a.state).toBe("saved"));
    quiet.mockRestore();
  });
});

describe("useNotes: loaded", () => {
  it("stays false after the first batch until the whole list is read", async () => {
    let finish: (notes: Note[]) => void = () => {};
    const store: NotesStore = {
      kind: "folder",
      label: "folder",
      isAvailable: () => true,
      list: (onBatch) => {
        onBatch?.([note]);
        return new Promise<Note[]>((resolve) => {
          finish = resolve;
        });
      },
      put: async () => {},
      remove: async () => {},
    };
    const { result } = renderHook(() => useNotes(store));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.loaded).toBe(false);

    await act(async () => {
      finish([note, { ...note, id: "b" }]);
    });
    await waitFor(() => expect(result.current.loaded).toBe(true));
  });
});
