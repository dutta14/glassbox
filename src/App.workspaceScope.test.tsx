// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, item 5)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import App from "./App";
import * as workspaceDbModule from "./storage/workspaceDb";
import {
  createMemoryWorkspaceDb,
  locationFor,
  type MemoryWorkspaceDb,
} from "./test/memoryWorkspaceDb";
import * as folderSupport from "./storage/folderSupport";
import { createMemoryFs, type MemoryFs } from "./test/memoryFs";
import {
  book,
  conversation,
  note,
  seedFolderBook,
  seedFolderChat,
  seedFolderNote,
} from "./test/workspaceFixtures";
import { createManifest } from "./workspace/manifestWrite";
import { createWorkspaceGuard } from "./workspace/scope";
import { AppReady } from "./App";
import type { BookStore, ConversationStore, NotesStore } from "./storage/types";

/* Two workspaces that use the same note id. Everything that could carry
   something across the switch is exercised through the screen: the feed, the
   rail, collections, saved conversations and Ask. */

const buildWorkspace = async (
  name: string,
  workspaceId: string,
  title: string,
  extras: { shelf?: string; chat?: string } = {},
): Promise<MemoryFs> => {
  const fs = createMemoryFs(name);
  await createManifest(fs.root, name, { workspaceId });
  seedFolderNote(
    fs,
    note("shared-id", title, `${title} and a long passage about ${title}.`),
  );
  if (extras.shelf) {
    seedFolderBook(fs, book("shared-book", extras.shelf, ["shared-id"]));
  }
  if (extras.chat) {
    seedFolderChat(fs, conversation("shared-chat", extras.chat, ["shared-id"]));
  }
  fs.clearMutations();
  return fs;
};

const grant = (fs: MemoryFs): void => {
  const handle = fs.root as unknown as {
    queryPermission: () => Promise<PermissionState>;
    requestPermission: () => Promise<PermissionState>;
  };
  handle.queryPermission = async () => "granted";
  handle.requestPermission = async () => "granted";
};

let db: MemoryWorkspaceDb;

describe("two workspaces that share a note id", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(folderSupport, "isFolderStoreSupported").mockReturnValue(true);
    db = createMemoryWorkspaceDb();
    vi.spyOn(workspaceDbModule, "openWorkspaceDb").mockResolvedValue(db);
    window.location.hash = "";
  });
  afterEach(() => {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  });

  it("shows nothing of the first workspace once the second is open", async () => {
    const alpha = await buildWorkspace("Alpha", "ws-alpha", "Harbour ledger", {
      shelf: "Shelf Alpha",
      chat: "Harbour question",
    });
    const beta = await buildWorkspace("Beta", "ws-beta", "Orchard ledger");
    grant(alpha);
    grant(beta);
    const alphaEntry = locationFor(alpha.root);
    db.locations.set(alphaEntry.entryId, alphaEntry);
    db.current = alphaEntry.entryId;
    (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = vi
      .fn()
      .mockResolvedValue(beta.root);
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <App />
      </MemoryRouter>,
    );

    // Alpha is open. Its note sits on Alpha's shelf, so it shows under Collections.
    await user.click(await screen.findByRole("tab", { name: "Collections" }));
    expect((await screen.findAllByText("Shelf Alpha")).length).toBeGreaterThan(
      0,
    );
    await user.click(screen.getByRole("tab", { name: "Posts" }));
    await user.click(screen.getByRole("button", { name: "Ask your notes" }));
    const composer = await screen.findByRole("textbox", { name: /ask/i });
    await user.type(composer, "what is the harbour ledger");
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(screen.getAllByText(/Harbour ledger/).length).toBeGreaterThan(1),
    );

    // Switch: disconnect Alpha, then choose Beta.
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(await screen.findByRole("button", { name: "Disconnect" }));
    await user.click(
      await screen.findByRole("button", { name: /Choose a folder/ }),
    );

    expect(
      (await screen.findAllByText(/Orchard ledger/)).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText(/Harbour/)).toBeNull();
    expect(screen.queryByText("Shelf Alpha")).toBeNull();

    // The same question now searches Beta's notes only.
    const opener = screen.queryByRole("button", { name: "Ask your notes" });
    if (opener) await user.click(opener);
    await user.type(
      await screen.findByRole("textbox", { name: /ask/i }),
      "what is the harbour ledger",
    );
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(screen.getAllByText(/harbour ledger/i).length).toBeGreaterThan(0),
    );
    expect(screen.queryByText(/Harbour ledger/)).toBeNull();
    expect(screen.queryByText("Harbour question")).toBeNull();
  });

  it("does not answer a question once its workspace has been replaced", async () => {
    const guard = createWorkspaceGuard("ws-alpha");
    const scope = guard.current();
    const notesStore: NotesStore = {
      kind: "local",
      label: "Test",
      isAvailable: () => true,
      list: async () => [note("shared-id", "Harbour ledger")],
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
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AppReady
          store={notesStore}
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
    const opener = await screen.findByRole("button", {
      name: "Ask your notes",
    });
    await user.click(opener);
    const composer = await screen.findByRole("textbox", { name: /ask/i });

    guard.advance("ws-beta");
    await user.type(composer, "what is the harbour ledger");
    await user.keyboard("{Enter}");

    const pane = screen.getByRole("complementary", { name: "Ask" });
    expect(within(pane).queryByText(/harbour ledger/i)).toBeNull();
  });
});
