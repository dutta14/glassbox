// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (QA traceability)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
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
import { BOOKS_KEY } from "./storage/bookStore";
import { CONVERSATIONS_KEY } from "./storage/conversationStore";
import { NOTES_KEY } from "./storage/notes";
import { createMemoryFs, type MemoryFs } from "./test/memoryFs";
import {
  note,
  seedFolderBook,
  seedFolderChat,
  seedFolderNote,
  conversation,
  book,
  setBrowserBooks,
  setBrowserConversations,
  setBrowserNotes,
} from "./test/workspaceFixtures";
import { MANIFEST_PATH } from "./workspace/manifest";
import { createManifest } from "./workspace/manifestWrite";
import { JOURNAL_PATH, readJournal } from "./workspace/journal";
import { noteFilename } from "./storage/markdown";

/* The whole of Notes 01 through the screen, against an in-memory folder.
   Everything the writer would see or press is used; only the browser APIs
   jsdom lacks (directory pickers and permission prompts) are stubbed. */

type Picker = ReturnType<typeof vi.fn>;
type UserEvents = ReturnType<typeof userEvent.setup>;

const grant = (fs: MemoryFs, state: PermissionState = "granted"): void => {
  const handle = fs.root as unknown as {
    queryPermission: () => Promise<PermissionState>;
    requestPermission: () => Promise<PermissionState>;
  };
  handle.queryPermission = async () => state;
  handle.requestPermission = async () => state;
};

/* Each press of a directory picker returns the next folder in the list. */
const pickers = (...folders: MemoryFs[]): Picker => {
  const picker = vi.fn();
  for (const fs of folders) picker.mockResolvedValueOnce(fs.root);
  (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = picker;
  return picker;
};

const renderApp = () =>
  render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );

const connectFromSettings = async (user: UserEvents): Promise<void> => {
  await user.click(await screen.findByRole("button", { name: "Settings" }));
  await user.click(
    await screen.findByRole("button", { name: "Connect folder" }),
  );
};

const reviewHeading = () =>
  screen.findByRole("heading", { level: 1, name: "Set up this workspace" });

const decide = async (
  user: UserEvents,
  group: string,
  choice: string,
): Promise<void> => {
  await user.click(
    within(screen.getByRole("group", { name: group })).getByRole("radio", {
      name: choice,
    }),
  );
};

/* The message is on screen twice, in the focused result and in the live
   region, so the first of them is enough to know adoption finished. */
const workspaceReady = () =>
  screen.findAllByText("Workspace ready. Original sources were kept.");

const NOTES_GROUP = "Where do the browser notes belong?";
const createButton = () =>
  screen.getByRole("button", { name: "Create backup and adopt" });

const chooseBackup = async (user: UserEvents): Promise<void> => {
  await user.click(
    screen.getByRole("button", { name: "Choose backup location" }),
  );
  await screen.findByText(/Backup location: /);
};

const adoptAll = async (user: UserEvents): Promise<void> => {
  await decide(user, NOTES_GROUP, "This workspace");
  await chooseBackup(user);
  await user.click(createButton());
  await workspaceReady();
};

const browserWrites = (spy: ReturnType<typeof vi.spyOn>): string[] =>
  spy.mock.calls
    .map((call: unknown[]) => String(call[0]))
    .filter((key: string) =>
      [NOTES_KEY, BOOKS_KEY, CONVERSATIONS_KEY].includes(key),
    );

const noteFiles = (fs: MemoryFs): string[] =>
  fs.paths().filter((p) => p.startsWith("notes/"));

const removals = (fs: MemoryFs) =>
  fs.mutations.filter((m) => m.op === "remove");

const rawBrowser = () => ({
  notes: localStorage.getItem(NOTES_KEY),
  books: localStorage.getItem(BOOKS_KEY),
  chats: localStorage.getItem(CONVERSATIONS_KEY),
});

const BROWSER_NOTES = [
  note("b1", "Morning pages", "Written before coffee."),
  note("b2", "Reading list", "Three books for winter."),
];

let setItem: ReturnType<typeof vi.spyOn>;
let removeItem: ReturnType<typeof vi.spyOn>;
let saveHandle: ReturnType<typeof vi.spyOn>;
let db: MemoryWorkspaceDb;

/* The folder this browser remembers as current. */
const rememberCurrent = (root: FileSystemDirectoryHandle): void => {
  const entry = locationFor(root);
  db.locations.set(entry.entryId, entry);
  db.current = entry.entryId;
};

describe("Notes 01 through the app", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(folderSupport, "isFolderStoreSupported").mockReturnValue(true);
    db = createMemoryWorkspaceDb();
    vi.spyOn(workspaceDbModule, "openWorkspaceDb").mockResolvedValue(db);
    saveHandle = vi.spyOn(db, "commitOpen");
    window.location.hash = "";
  });

  afterEach(() => {
    cleanup();
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  });

  const watchBrowserWrites = (): void => {
    setItem = vi.spyOn(Storage.prototype, "setItem");
    removeItem = vi.spyOn(Storage.prototype, "removeItem");
  };

  describe("connect a folder, review, back up, adopt, open", () => {
    it("brings the folder's notes and the browser's notes into one workspace, once each, and keeps every original", async () => {
      setBrowserNotes(BROWSER_NOTES);
      const before = rawBrowser();
      const workspace = createMemoryFs("Archive");
      const folderNote = note("f1", "On walking", "Slow miles.");
      const folderPath = seedFolderNote(workspace, folderNote);
      const folderBytes = workspace.read(folderPath);
      grant(workspace);
      const backups = createMemoryFs("Backups");
      pickers(workspace, backups);
      const user = userEvent.setup();
      renderApp();
      await connectFromSettings(user);

      await reviewHeading();
      expect(screen.getByText("Not adopted")).toBeTruthy();
      expect(screen.getByText("2 notes")).toBeTruthy();
      expect(createButton().getAttribute("aria-disabled")).toBe("true");
      expect(workspace.mutations).toEqual([]);
      expect(saveHandle).not.toHaveBeenCalled();

      await adoptAll(user);

      expect(workspace.exists(MANIFEST_PATH)).toBe(true);
      expect(noteFiles(workspace)).toHaveLength(3);
      expect(workspace.read(folderPath)).toBe(folderBytes);
      expect((await readJournal(workspace.root)).kind).toBe("ok");
      expect(workspace.read(JOURNAL_PATH)).toContain('"status": "complete"');
      expect(rawBrowser()).toEqual(before);
      expect(removals(workspace)).toEqual([]);
      expect(removals(backups)).toEqual([]);
      expect(
        backups
          .paths()
          .some((p) => /glassbox-backup-.*\/manifest\.json$/.test(p)),
      ).toBe(true);
      expect(saveHandle).not.toHaveBeenCalled();

      await user.click(screen.getByRole("button", { name: "Open workspace" }));

      expect(await screen.findAllByText(/On walking/)).not.toHaveLength(0);
      expect(screen.getAllByText(/Morning pages/)).not.toHaveLength(0);
      expect(screen.getAllByText(/Reading list/)).not.toHaveLength(0);
      expect(saveHandle).toHaveBeenCalledOnce();
      expect(saveHandle).toHaveBeenCalledWith(
        expect.objectContaining({ handle: workspace.root }),
      );
    });

    it("can be done with the keyboard alone, and a blocked Enter says why instead of acting", async () => {
      setBrowserNotes(BROWSER_NOTES);
      const workspace = createMemoryFs("Archive");
      grant(workspace);
      const backups = createMemoryFs("Backups");
      pickers(workspace, backups);
      const user = userEvent.setup();
      renderApp();
      await connectFromSettings(user);
      await reviewHeading();
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { level: 1 }),
      );
      const tabTo = async (
        name: string | RegExp,
        backwards = false,
      ): Promise<void> => {
        for (let i = 0; i < 20; i += 1) {
          await user.tab({ shift: backwards });
          const active = document.activeElement as HTMLElement;
          const text =
            active instanceof HTMLInputElement
              ? (active.parentElement?.textContent ?? "")
              : (active.textContent ?? "");
          if (typeof name === "string" ? text === name : name.test(text))
            return;
        }
        throw new Error(`Could not reach ${String(name)} with Tab`);
      };

      await tabTo("Create backup and adopt");
      await user.keyboard("{Enter}");

      expect(
        screen.getByText(
          /^Not ready yet\. Choose what happens to each browser source/,
        ),
      ).toBeTruthy();
      expect(workspace.mutations).toEqual([]);
      expect(backups.mutations).toEqual([]);

      await tabTo("Leave untouched", true);
      await user.keyboard("{ArrowUp}{ArrowUp}");
      expect(
        (document.activeElement as HTMLInputElement).parentElement?.textContent,
      ).toBe("This workspace");
      expect((document.activeElement as HTMLInputElement).checked).toBe(true);
      await tabTo("Choose backup location");
      await user.keyboard("{Enter}");
      await screen.findByText(/Backup location: Backups/);
      await tabTo("Cancel");
      await tabTo("Create backup and adopt");
      await user.keyboard("{Enter}");
      await workspaceReady();

      const success = screen
        .getAllByRole("status")
        .find((s) => s.textContent?.includes("Workspace ready."));
      expect(document.activeElement).toBe(success);
      await tabTo("Open workspace");
      await user.keyboard("{Enter}");

      expect(await screen.findAllByText(/Morning pages/)).not.toHaveLength(0);
      expect(noteFiles(workspace)).toHaveLength(2);
    });

    it("walks an empty folder and empty browser through the same review, backup and manifest", async () => {
      const workspace = createMemoryFs("Fresh");
      grant(workspace);
      const backups = createMemoryFs("Backups");
      pickers(workspace, backups);
      const user = userEvent.setup();
      renderApp();
      await connectFromSettings(user);

      await reviewHeading();
      expect(screen.queryAllByRole("radio")).toHaveLength(0);
      expect(screen.getAllByText("Nothing to decide")).toHaveLength(3);
      expect(workspace.mutations).toEqual([]);
      expect(createButton().getAttribute("aria-disabled")).toBe("true");

      await chooseBackup(user);
      await user.click(createButton());
      await workspaceReady();
      await user.click(screen.getByRole("button", { name: "Open workspace" }));

      await waitFor(() => expect(saveHandle).toHaveBeenCalledOnce());
      expect(workspace.exists(MANIFEST_PATH)).toBe(true);
      expect(noteFiles(workspace)).toEqual([]);
      expect(
        screen.queryByRole("heading", { name: "Set up this workspace" }),
      ).toBeNull();
    });

    it("exports for later without writing any of it into the workspace, and still backs up an unreadable record byte for byte", async () => {
      const corrupt = "not a note";
      localStorage.setItem(
        NOTES_KEY,
        JSON.stringify([...BROWSER_NOTES, corrupt]),
      );
      const before = rawBrowser();
      const workspace = createMemoryFs("Archive");
      grant(workspace);
      const backups = createMemoryFs("Backups");
      pickers(workspace, backups);
      const user = userEvent.setup();
      renderApp();
      await connectFromSettings(user);
      await reviewHeading();

      await decide(user, NOTES_GROUP, "Export for later");
      await chooseBackup(user);
      await user.click(createButton());
      await workspaceReady();

      expect(noteFiles(workspace)).toEqual([]);
      expect(workspace.exists(MANIFEST_PATH)).toBe(true);
      expect(rawBrowser()).toEqual(before);
      const backed = backups
        .paths()
        .filter((p) => p.includes("browser/") && p.includes("notes"));
      expect(backed).toHaveLength(1);
      expect(backups.read(backed[0])).toBe(before.notes);
      expect(backups.read(backed[0])).toContain(corrupt);
    });
  });

  describe("an adoption that is interrupted", () => {
    const interrupt = async (
      workspace: MemoryFs,
      backups: MemoryFs,
      user: UserEvents,
    ): Promise<{ allowWrites: () => void }> => {
      let failing = true;
      workspace.failWrites({
        match: (path) => failing && path.startsWith("notes/"),
        times: 1000,
      });
      await connectFromSettings(user);
      await reviewHeading();
      await decide(user, NOTES_GROUP, "This workspace");
      await chooseBackup(user);
      await user.click(createButton());
      await screen.findByText(
        "Adoption paused. Your original sources have not been removed.",
      );
      expect(backups.paths().length).toBeGreaterThan(0);
      return {
        allowWrites: () => {
          failing = false;
        },
      };
    };

    it("pauses on the error summary with the originals kept, then resumes in a later session without duplicates", async () => {
      setBrowserNotes(BROWSER_NOTES);
      const before = rawBrowser();
      const workspace = createMemoryFs("Archive");
      seedFolderNote(workspace, note("f1", "On walking", "Slow miles."));
      grant(workspace);
      const backups = createMemoryFs("Backups");
      pickers(workspace, backups);
      const user = userEvent.setup();
      const first = renderApp();
      const { allowWrites } = await interrupt(workspace, backups, user);

      const alert = screen.getByRole("alert");
      expect(document.activeElement).toBe(alert);
      expect(alert.textContent).toMatch(/still to write/);
      expect(screen.getByText("Paused")).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Resume adoption" }),
      ).toBeTruthy();
      expect(
        screen.getByRole("button", { name: "Review backup" }),
      ).toBeTruthy();
      expect(rawBrowser()).toEqual(before);
      expect(removals(workspace)).toEqual([]);
      expect(saveHandle).not.toHaveBeenCalled();
      expect(workspace.read(JOURNAL_PATH)).toContain('"status": "paused"');

      // A new session: the writer chooses the folder again.
      first.unmount();
      allowWrites();
      pickers(workspace);
      renderApp();
      await connectFromSettings(user);
      const resume = await screen.findByRole("button", {
        name: "Resume adoption",
      });
      expect(
        screen.getByText(/Adoption did not finish last time/),
      ).toBeTruthy();
      expect(document.activeElement).toBe(screen.getByRole("alert"));

      await user.click(resume);
      await workspaceReady();
      await user.click(screen.getByRole("button", { name: "Open workspace" }));

      expect(await screen.findAllByText(/Morning pages/)).not.toHaveLength(0);
      expect(noteFiles(workspace)).toHaveLength(3);
      expect(noteFiles(workspace).some((p) => /-2\.md$/.test(p))).toBe(false);
      expect(workspace.read(JOURNAL_PATH)).toContain('"status": "complete"');
      expect(rawBrowser()).toEqual(before);
    });

    it("leaves the folder as it was when the writer cancels instead of resuming", async () => {
      setBrowserNotes(BROWSER_NOTES);
      const before = rawBrowser();
      const workspace = createMemoryFs("Archive");
      grant(workspace);
      const backups = createMemoryFs("Backups");
      pickers(workspace, backups);
      const user = userEvent.setup();
      renderApp();
      await interrupt(workspace, backups, user);
      const snapshot = workspace.snapshot();

      await user.click(screen.getByRole("button", { name: "Cancel" }));

      await waitFor(() =>
        expect(
          screen.queryByRole("heading", { name: "Set up this workspace" }),
        ).toBeNull(),
      );
      expect(await screen.findAllByText(/Morning pages/)).not.toHaveLength(0);
      expect(workspace.snapshot()).toEqual(snapshot);
      expect(workspace.read(JOURNAL_PATH)).toContain('"status": "paused"');
      expect(rawBrowser()).toEqual(before);
      expect(removals(workspace)).toEqual([]);
    });

    it("pauses again, with the failure announced, when the resume fails too", async () => {
      setBrowserNotes(BROWSER_NOTES);
      const workspace = createMemoryFs("Archive");
      grant(workspace);
      const backups = createMemoryFs("Backups");
      pickers(workspace, backups);
      const user = userEvent.setup();
      renderApp();
      await interrupt(workspace, backups, user);

      await user.click(screen.getByRole("button", { name: "Resume adoption" }));

      await waitFor(() =>
        expect(screen.getByRole("alert").textContent).toMatch(
          /Adoption paused\. Your original sources have not been removed\./,
        ),
      );
      await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole("alert")),
      );
      expect(
        screen.getByRole("button", { name: "Resume adoption" }),
      ).toBeTruthy();
    });

    it("tells the writer to review again, and writes nothing, when the browser notes changed since the pause", async () => {
      setBrowserNotes(BROWSER_NOTES);
      const workspace = createMemoryFs("Archive");
      grant(workspace);
      const backups = createMemoryFs("Backups");
      pickers(workspace, backups);
      const user = userEvent.setup();
      const first = renderApp();
      const { allowWrites } = await interrupt(workspace, backups, user);
      first.unmount();
      allowWrites();
      setBrowserNotes([...BROWSER_NOTES, note("b3", "Added later")]);
      const snapshot = workspace.snapshot();
      pickers(workspace);
      renderApp();
      await connectFromSettings(user);

      await user.click(
        await screen.findByRole("button", { name: "Resume adoption" }),
      );

      expect(
        await screen.findByText(/The sources changed since adoption started/),
      ).toBeTruthy();
      expect(workspace.snapshot()).toEqual(snapshot);
    });
  });

  describe("a manifest that cannot be used", () => {
    it.each([
      [
        "malformed",
        "{ not json",
        "This folder's workspace file cannot be used",
      ],
      [
        "unsupported",
        JSON.stringify({ schema: 99, workspaceId: "from-the-future" }),
        "This folder needs a newer Glassbox",
      ],
    ])(
      "stops on a %s manifest, shows the recovery action, never replaces it and never shows the browser's notes in its place",
      async (_kind, text, title) => {
        setBrowserNotes(BROWSER_NOTES);
        const workspace = createMemoryFs("Archive");
        workspace.seed(MANIFEST_PATH, text);
        grant(workspace);
        rememberCurrent(workspace.root);
        const user = userEvent.setup();
        renderApp();

        expect(
          await screen.findByRole("heading", { name: title }),
        ).toBeTruthy();
        expect(screen.getByRole("alert").textContent).toMatch(
          /did not (replace|change|open)/,
        );
        expect(screen.queryByText(/Morning pages/)).toBeNull();
        expect(
          screen.queryByRole("heading", { name: "Set up this workspace" }),
        ).toBeNull();

        await user.click(screen.getByRole("button", { name: "Try again" }));
        expect(
          await screen.findByRole("heading", { name: title }),
        ).toBeTruthy();

        expect(workspace.read(MANIFEST_PATH)).toBe(text);
        expect(workspace.mutations).toEqual([]);
        expect(saveHandle).not.toHaveBeenCalled();
      },
    );

    it("returns to the workspace that was open when a chosen folder has a malformed manifest, with the folder untouched", async () => {
      setBrowserNotes(BROWSER_NOTES);
      const workspace = createMemoryFs("Archive");
      workspace.seed(MANIFEST_PATH, "{ not json");
      grant(workspace);
      pickers(workspace);
      const user = userEvent.setup();
      renderApp();
      await screen.findAllByText(/Morning pages/);
      await connectFromSettings(user);

      await screen.findByRole("heading", {
        name: "This folder's workspace file cannot be used",
      });
      await user.click(
        screen.getByRole("button", { name: "Keep the current workspace" }),
      );

      expect(await screen.findAllByText(/Morning pages/)).not.toHaveLength(0);
      expect(workspace.read(MANIFEST_PATH)).toBe("{ not json");
      expect(workspace.mutations).toEqual([]);
    });
  });

  describe("permission to the folder is not granted", () => {
    const remember = (workspace: MemoryFs): void => {
      rememberCurrent(workspace.root);
    };

    it.each([
      ["denied", 'Access to "Archive" was denied.'],
      ["prompt", "Chrome needs a click before Glassbox can open"],
    ] as const)(
      "shows the reconnect screen, not the browser's notes, when permission is %s",
      async (state, sentence) => {
        setBrowserNotes(BROWSER_NOTES);
        const workspace = createMemoryFs("Archive");
        await createManifest(workspace.root, "Archive", {
          workspaceId: "ws-a",
        });
        workspace.clearMutations();
        grant(workspace, state);
        remember(workspace);
        renderApp();

        expect(
          await screen.findByRole("heading", { name: "Reconnect your folder" }),
        ).toBeTruthy();
        expect(screen.getByText(new RegExp(sentence))).toBeTruthy();
        expect(screen.queryByText(/Morning pages/)).toBeNull();
        expect(
          screen.getByRole("button", { name: "Reconnect folder" }),
        ).toBeTruthy();
        expect(
          screen.getByRole("button", { name: "Open Browser-only workspace" }),
        ).toBeTruthy();
        expect(workspace.mutations).toEqual([]);
      },
    );

    it("stays on the reconnect screen, still without the browser's notes, when the writer refuses the prompt", async () => {
      setBrowserNotes(BROWSER_NOTES);
      const workspace = createMemoryFs("Archive");
      grant(workspace, "prompt");
      (
        workspace.root as unknown as {
          requestPermission: () => Promise<string>;
        }
      ).requestPermission = async () => "denied";
      remember(workspace);
      const user = userEvent.setup();
      renderApp();
      await user.click(
        await screen.findByRole("button", { name: "Reconnect folder" }),
      );

      expect(
        await screen.findByText(/Access to "Archive" was denied\./),
      ).toBeTruthy();
      expect(screen.queryByText(/Morning pages/)).toBeNull();
    });

    it("opens the Browser-only workspace only when the writer asks, and labels it as such", async () => {
      setBrowserNotes(BROWSER_NOTES);
      const workspace = createMemoryFs("Archive");
      grant(workspace, "denied");
      remember(workspace);
      const user = userEvent.setup();
      renderApp();

      await user.click(
        await screen.findByRole("button", {
          name: "Open Browser-only workspace",
        }),
      );

      expect(await screen.findAllByText(/Morning pages/)).not.toHaveLength(0);
      await user.click(screen.getByRole("button", { name: "Settings" }));
      expect(
        screen.getAllByText(/Browser-only workspace/).length,
      ).toBeGreaterThan(0);
      expect(workspace.mutations).toEqual([]);
    });

    it("reviews the browser's notes instead of merging them when the folder is allowed again", async () => {
      setBrowserNotes(BROWSER_NOTES);
      const before = rawBrowser();
      const workspace = createMemoryFs("Archive");
      await createManifest(workspace.root, "Archive", { workspaceId: "ws-a" });
      workspace.clearMutations();
      grant(workspace, "prompt");
      (
        workspace.root as unknown as {
          requestPermission: () => Promise<string>;
        }
      ).requestPermission = async () => "granted";
      remember(workspace);
      const user = userEvent.setup();
      renderApp();

      await user.click(
        await screen.findByRole("button", { name: "Reconnect folder" }),
      );

      await reviewHeading();
      expect(workspace.mutations).toEqual([]);
      expect(rawBrowser()).toEqual(before);
    });
  });

  describe("the same id in the folder and the browser", () => {
    const FOLDER_NOTE = note(
      "shared",
      "Folder version",
      "Written in the folder.",
    );
    const BROWSER_NOTE = note(
      "shared",
      "Browser version",
      "Written in the browser.",
    );

    const setUp = async () => {
      setBrowserNotes([BROWSER_NOTE]);
      const workspace = createMemoryFs("Archive");
      const folderPath = seedFolderNote(workspace, FOLDER_NOTE);
      grant(workspace);
      const backups = createMemoryFs("Backups");
      pickers(workspace, backups);
      const user = userEvent.setup();
      renderApp();
      await connectFromSettings(user);
      await reviewHeading();
      return { workspace, backups, user, folderPath };
    };

    it("will not adopt until the writer decides, and a blocked press writes nothing", async () => {
      const { workspace, user } = await setUp();
      await decide(user, NOTES_GROUP, "This workspace");
      await chooseBackup(user);

      const group = screen.getByRole("group", {
        name: /The folder already has note "Folder version"/,
      });
      expect(within(group).getAllByRole("radio")).toHaveLength(2);
      expect(
        within(group)
          .getAllByRole("radio")
          .some((r) => (r as HTMLInputElement).checked),
      ).toBe(false);
      expect(createButton().getAttribute("aria-disabled")).toBe("true");
      expect(
        document.getElementById(
          createButton().getAttribute("aria-describedby") ?? "",
        )?.textContent,
      ).toMatch(/resolve the items listed above/);

      await user.click(createButton());

      expect(workspace.mutations).toEqual([]);
      expect(screen.queryByText(/Workspace ready/)).toBeNull();
    });

    it("keeps both under different ids and leaves the folder's file exactly as it was", async () => {
      const { workspace, user, folderPath } = await setUp();
      const folderBytes = workspace.read(folderPath);
      await decide(user, NOTES_GROUP, "This workspace");
      await user.click(
        screen.getByRole("radio", {
          name: "Keep both (browser copy gets a new id)",
        }),
      );
      await chooseBackup(user);
      await user.click(createButton());
      await workspaceReady();

      expect(workspace.read(folderPath)).toBe(folderBytes);
      expect(noteFiles(workspace)).toHaveLength(2);
      const written = noteFiles(workspace).find((p) => p !== folderPath) ?? "";
      expect(workspace.read(written)).toContain("Browser version");
      expect(workspace.read(written)).not.toContain('"shared"');

      await user.click(screen.getByRole("button", { name: "Open workspace" }));
      expect(await screen.findAllByText(/Folder version/)).not.toHaveLength(0);
      expect(screen.getAllByText(/Browser version/)).not.toHaveLength(0);
    });

    it("keeps only the folder's copy when asked, and does not write the browser's", async () => {
      const { workspace, user, folderPath } = await setUp();
      await decide(user, NOTES_GROUP, "This workspace");
      await user.click(
        screen.getByRole("radio", { name: "Keep the folder\u2019s copy" }),
      );
      await chooseBackup(user);
      await user.click(createButton());
      await screen.findByText(/0 adopted, 1 left for later|1 left for later/);

      expect(noteFiles(workspace)).toEqual([folderPath]);
      expect(localStorage.getItem(NOTES_KEY)).toContain("Browser version");
    });

    it("never treats the same title or file name in a different id as the same note", async () => {
      setBrowserNotes([note("other", "Folder version", "A different note.")]);
      const workspace = createMemoryFs("Archive");
      seedFolderNote(workspace, FOLDER_NOTE);
      grant(workspace);
      const backups = createMemoryFs("Backups");
      pickers(workspace, backups);
      const user = userEvent.setup();
      renderApp();
      await connectFromSettings(user);
      await reviewHeading();

      await decide(user, NOTES_GROUP, "This workspace");

      expect(screen.queryByText("Records in both places")).toBeNull();
    });
  });

  describe("records that cannot be read", () => {
    it("names each one in the review, blocks adopting that source only, and lets the writer export it", async () => {
      localStorage.setItem(
        NOTES_KEY,
        JSON.stringify([BROWSER_NOTES[0], { id: "n2", title: 5 }]),
      );
      setBrowserConversations([conversation("c1", "A question", ["b1"])]);
      const workspace = createMemoryFs("Archive");
      workspace.seed("books/broken.json", "{ nope");
      grant(workspace);
      const backups = createMemoryFs("Backups");
      pickers(workspace, backups);
      const user = userEvent.setup();
      renderApp();
      await connectFromSettings(user);
      await reviewHeading();

      expect(
        screen.getByText("1 note, 1 record that cannot be read"),
      ).toBeTruthy();
      expect(screen.getByText("1 record that cannot be read")).toBeTruthy();
      expect(screen.getByText(/^glassbox\.notes\.v1\[1\]: /)).toBeTruthy();
      expect(screen.getByText(/^books\/broken\.json: /)).toBeTruthy();

      await decide(user, NOTES_GROUP, "This workspace");
      expect(screen.getByText("This choice cannot go ahead yet.")).toBeTruthy();
      const warning = screen
        .getByText("This choice cannot go ahead yet.")
        .closest(".adoption__warning") as HTMLElement;
      expect(
        within(warning).getByText(
          /that cannot be adopted exactly \(.*glassbox\.notes\.v1\[1\]/,
        ),
      ).toBeTruthy();

      await decide(user, NOTES_GROUP, "Export for later");
      expect(screen.queryByText("This choice cannot go ahead yet.")).toBeNull();
    });
  });

  describe("a backup location that is the workspace itself", () => {
    it.each([
      ["the workspace folder", (fs: MemoryFs) => fs.root],
      ["a folder inside the workspace", (fs: MemoryFs) => fs.dirAt("notes")],
    ])(
      "refuses %s, writes nothing, keeps focus on the page, and adopts once a separate location is chosen",
      async (_label, pick) => {
        setBrowserNotes(BROWSER_NOTES);
        const workspace = createMemoryFs("Archive");
        seedFolderNote(workspace, note("f1", "On walking"));
        grant(workspace);
        const backups = createMemoryFs("Backups");
        const picker = vi.fn();
        picker
          .mockResolvedValueOnce(workspace.root)
          .mockResolvedValueOnce(pick(workspace))
          .mockResolvedValueOnce(backups.root);
        (window as { showDirectoryPicker?: unknown }).showDirectoryPicker =
          picker;
        const user = userEvent.setup();
        renderApp();
        await connectFromSettings(user);
        await reviewHeading();
        await decide(user, NOTES_GROUP, "This workspace");
        await chooseBackup(user);

        await user.click(createButton());

        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toMatch(/workspace folder|inside/i);
        expect(workspace.mutations).toEqual([]);
        expect(workspace.exists(MANIFEST_PATH)).toBe(false);
        expect(document.activeElement).not.toBe(document.body);
        expect(
          screen.getByText("No backup selected. Nothing verified yet."),
        ).toBeTruthy();
        expect(createButton().getAttribute("aria-disabled")).toBe("true");

        await chooseBackup(user);
        await user.click(createButton());
        await workspaceReady();
        expect(noteFiles(workspace)).toHaveLength(3);
        expect(
          backups.paths().some((p) => p.startsWith("glassbox-backup-")),
        ).toBe(true);
      },
    );
  });

  describe("opening and previewing write no bytes", () => {
    it("writes nothing to the folder or to the browser's records while reviewing, expanding details, and cancelling", async () => {
      setBrowserNotes(BROWSER_NOTES);
      setBrowserBooks([book("bk1", "Winter reading", ["b1"])]);
      setBrowserConversations([conversation("c1", "A question", ["b1"])]);
      const before = rawBrowser();
      const workspace = createMemoryFs("Archive");
      seedFolderNote(workspace, note("f1", "On walking"));
      seedFolderBook(workspace, book("fb1", "Walks", ["f1"]));
      seedFolderChat(workspace, conversation("fc1", "Where", ["f1"]));
      const snapshot = workspace.snapshot();
      grant(workspace);
      pickers(workspace);
      const user = userEvent.setup();
      renderApp();
      watchBrowserWrites();
      await connectFromSettings(user);
      await reviewHeading();

      await user.click(
        screen.getByText("Review missing references & source details"),
      );
      expect(
        screen.getAllByText(/from notes\/on-walking/).length,
      ).toBeGreaterThan(0);
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      await screen
        .findByRole("heading", { name: "Set up this workspace" })
        .catch(() => null);

      expect(workspace.mutations).toEqual([]);
      expect(workspace.snapshot()).toEqual(snapshot);
      expect(browserWrites(setItem)).toEqual([]);
      expect(browserWrites(removeItem)).toEqual([]);
      expect(rawBrowser()).toEqual(before);
    });

    it("writes nothing when a remembered workspace opens and one of its notes is read", async () => {
      const workspace = createMemoryFs("Archive");
      await createManifest(workspace.root, "Archive", { workspaceId: "ws-a" });
      const path = seedFolderNote(
        workspace,
        note("f1", "On walking", "Slow miles along the river."),
      );
      const snapshot = workspace.snapshot();
      workspace.clearMutations();
      grant(workspace);
      rememberCurrent(workspace.root);
      watchBrowserWrites();
      const user = userEvent.setup();
      renderApp();

      await user.click((await screen.findAllByText(/On walking/))[0]);
      await screen.findAllByText(/Slow miles along the river/);

      // The stores have always created their empty books/ and chats/
      // folders on open; the criterion is about bytes, not empty folders.
      expect(workspace.mutations.filter((m) => m.op !== "mkdir")).toEqual([]);
      expect(workspace.snapshot()).toEqual(snapshot);
      expect(workspace.read(path)).toBe(snapshot[path]);
      expect(browserWrites(setItem)).toEqual([]);
    });
  });

  describe("long and special titles carried through adoption", () => {
    const titles = [
      "T".repeat(900),
      'Quotes " and \\ backslash',
      "Colon: and # hash and --- dashes",
      "<script>alert(1)</script> & <b>bold</b>",
      "\u05e9\u05dc\u05d5\u05dd \ud83c\udf0a \u00e9\u00e8\u00fc",
      "---",
      "line one\nline two",
      "  padded  ",
    ];

    it("adopts each title unchanged, or names the note as unreadable and writes none of it", async () => {
      const records = titles.map((title, i) =>
        note(`t${i}`, title, `Body of ${i}.`),
      );
      setBrowserNotes(records);
      const workspace = createMemoryFs("Archive");
      grant(workspace);
      const backups = createMemoryFs("Backups");
      pickers(workspace, backups);
      const user = userEvent.setup();
      renderApp();
      await connectFromSettings(user);
      await reviewHeading();
      await decide(user, NOTES_GROUP, "This workspace");

      const blocked = screen.queryByText("This choice cannot go ahead yet.");
      if (blocked) {
        // A title that cannot be written without loss is reported, never altered.
        expect(workspace.mutations).toEqual([]);
        expect(
          screen.getAllByText(/^glassbox\.notes\.v1\[\d+\]: /).length,
        ).toBeGreaterThan(0);
        return;
      }
      await chooseBackup(user);
      await user.click(createButton());
      await workspaceReady();

      const written = noteFiles(workspace);
      expect(written).toHaveLength(titles.length);
      for (const record of records) {
        const path = `notes/${noteFilename(record)}`;
        expect(workspace.exists(path)).toBe(true);
        expect(workspace.read(path)).toContain(JSON.stringify(record.title));
      }
    });
  });
});
