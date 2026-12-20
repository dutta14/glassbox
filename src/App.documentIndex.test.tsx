// Contract: specs/roadmap-architecture/editor-03-document-index.md (D7, D8, D14; P4)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { Note } from "./types";
import type { BookStore, ConversationStore, NotesStore } from "./storage/types";
import { createWorkspaceGuard, scopeNotesStore } from "./workspace/scope";

/**
 * The index is fed by saves, never by keystrokes. These tests count the
 * extractor runs instead of timing them, so they fail on the mistake rather
 * than on a slow machine.
 */
const spy = vi.hoisted(() => ({ derives: 0, links: 0 }));

vi.mock("./docindex/derive", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./docindex/derive")>();
  return {
    ...actual,
    deriveRow: (...args: Parameters<typeof actual.deriveRow>) => {
      spy.derives += 1;
      return actual.deriveRow(...args);
    },
  };
});

vi.mock("./document/linkExtract", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("./document/linkExtract")>();
  return {
    ...actual,
    extractLinks: (...args: Parameters<typeof actual.extractLinks>) => {
      spy.links += 1;
      return actual.extractLinks(...args);
    },
  };
});

const { AppReady } = await import("./App");
const { indexFeedStore } = await import("./docindex/feed");
const api = await import("./docindex/api");

const mkNote = (i: number): Note => ({
  id: `n${i}`,
  title: `Note ${i}`,
  body: `# Heading ${i}\n\nBody number ${i}.`,
  tags: [],
  createdAt: "2020-01-01T12:00:00.000Z",
  updatedAt: "2020-01-01T12:00:00.000Z",
});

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

const renderApp = (workspaceId: string, raw: NotesStore, at = "/") => {
  const guard = createWorkspaceGuard(workspaceId);
  const scope = guard.current();
  return render(
    <MemoryRouter initialEntries={[at]}>
      <AppReady
        store={indexFeedStore(scopeNotesStore(raw, scope, guard))}
        conversationStore={conversationStore}
        bookStore={bookStore}
        scope={scope}
        guard={guard}
        folderState="disconnected"
        folderName={null}
        connectError={null}
        onConnect={() => {}}
        onReconnect={() => {}}
        onDisconnect={() => {}}
      />
    </MemoryRouter>,
  );
};

const memoryStore = (notes: Note[]): NotesStore & { fail: boolean } => {
  const byId = new Map(notes.map((n) => [n.id, n]));
  const store = {
    fail: false,
    kind: "local" as const,
    label: "Test",
    isAvailable: () => true,
    list: async () => [...byId.values()],
    put: async (note: Note) => {
      if (store.fail) throw new Error("disk full");
      byId.set(note.id, note);
    },
    remove: async (id: string) => {
      byId.delete(id);
    },
  };
  return store;
};

const headingTexts = (key: string) => {
  const value = api.headingsOf(key);
  return Array.isArray(value) ? value.map((h) => h.text) : value;
};

const indexed = () =>
  waitFor(
    () => {
      const { state } = api.status();
      // jsdom has no IndexedDB, so a finished index is memory-only.
      expect(state === "ready" || state === "memory-only").toBe(true);
      expect(api.status().done).toBe(api.status().total);
    },
    { timeout: 5000 },
  );

describe("the document index follows saves, not keystrokes", () => {
  beforeEach(() => {
    localStorage.clear();
    spy.derives = 0;
    spy.links = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("indexes the workspace after it opens and does nothing per keystroke", async () => {
    const user = userEvent.setup();
    const raw = memoryStore([mkNote(0), mkNote(1)]);
    renderApp("ws-index-a", raw, "/note/n0?edit=1");
    const body = await screen.findByRole("textbox", { name: /body/i });
    await indexed();
    await waitFor(() =>
      expect(headingTexts("record:n0")).toEqual(["Heading 0"]),
    );

    spy.derives = 0;
    spy.links = 0;
    await user.type(body, "hello");
    await new Promise((r) => setTimeout(r, 400));
    expect(spy.derives).toBe(0);
    expect(spy.links).toBe(0);
  });

  it("re-derives a document once its save resolves, and not when the save fails", async () => {
    const user = userEvent.setup();
    const raw = memoryStore([mkNote(0)]);
    renderApp("ws-index-b", raw, "/note/n0?edit=1");
    const body = await screen.findByRole("textbox", { name: /body/i });
    await indexed();

    raw.fail = true;
    await user.clear(body);
    await user.type(body, "# Not saved");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await new Promise((r) => setTimeout(r, 400));
    expect(headingTexts("record:n0")).toEqual(["Heading 0"]);

    raw.fail = false;
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(
      () => expect(headingTexts("record:n0")).toEqual(["Not saved"]),
      {
        timeout: 5000,
      },
    );
  });
});
