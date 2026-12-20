import { describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { COPY } from "./engine/copy";
import type { Note } from "./types";
import type { BookStore, ConversationStore, NotesStore } from "./storage/types";
import type { ProvenanceStore } from "./provenance/store";
import type { AuthorshipInfo, ProvenanceDoc } from "./provenance/types";
import { emptyProvenance } from "./provenance/types";
import { contentRevision } from "./provenance/evidence";

/**
 * AI 03 review: a question asked before the import record has loaded waits
 * for it. Answered at once, its chunks would carry a metaRevision of 0 and
 * read as "changed" for good once the record arrived.
 */
const spy = vi.hoisted(() => ({
  asked: [] as (ReadonlyMap<string, AuthorshipInfo> | undefined)[],
}));

vi.mock("./engine/router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./engine/router")>();
  return {
    ...actual,
    route: (...args: Parameters<typeof actual.route>) => {
      spy.asked.push(args[5]);
      return actual.route(...args);
    },
  };
});

const { AppReady } = await import("./App");

const note: Note = {
  id: "n1",
  title: "Postgres tuning",
  body: "Shared buffers at a quarter of memory for postgres.",
  tags: [],
  createdAt: "2020-01-01T12:00:00.000Z",
  updatedAt: "2020-01-01T12:00:00.000Z",
};

const notesStore: NotesStore = {
  kind: "local",
  label: "Test",
  isAvailable: () => true,
  list: async () => [note],
  put: async () => {},
  remove: async () => {},
};

const conversationStore: ConversationStore = {
  kind: "local",
  list: async () => ({ conversations: [], skipped: 0 }),
  put: async () => {},
  remove: async () => {},
};

const bookStore: BookStore = {
  kind: "local",
  list: async () => ({ books: [], skipped: 0 }),
  put: async () => {},
  remove: async () => {},
};

const doc: ProvenanceDoc = {
  ...emptyProvenance(),
  revision: 1,
  records: {
    n1: {
      noteId: "n1",
      state: "saved",
      source: {
        path: "a.md",
        name: "a.md",
        size: 1,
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
        classification: "owner",
        declaredAuthors: [],
        origin: "owner declaration",
        conflicts: [],
        quotation: null,
        metaRevision: 3,
      },
    },
  },
};

describe("a question asked while the import record loads", () => {
  it("is answered once the record is in, with the note's authorship", async () => {
    localStorage.clear();
    let finish: (d: ProvenanceDoc) => void = () => {};
    const provenanceStore: ProvenanceStore = {
      kind: "local",
      load: () =>
        new Promise<ProvenanceDoc>((resolve) => {
          finish = resolve;
        }),
      commit: async () => doc,
    };
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/"]}>
        <AppReady
          store={notesStore}
          conversationStore={conversationStore}
          bookStore={bookStore}
          provenanceStore={provenanceStore}
          folderState="disconnected"
          folderName={null}
          connectError={null}
          onConnect={() => {}}
          onReconnect={() => {}}
          onDisconnect={() => {}}
        />
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole("button", { name: COPY.askOpen }));
    await user.type(
      await screen.findByRole("textbox", { name: /ask/i }),
      "postgres{Enter}",
    );
    expect(spy.asked).toHaveLength(0);

    await act(async () => finish(doc));
    await waitFor(() => expect(spy.asked).toHaveLength(1));
    expect(spy.asked[0]?.get("n1")?.metaRevision).toBe(3);
  });
});
