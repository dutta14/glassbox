// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (Validation, App-level)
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
import { note, seedFolderNote } from "./test/workspaceFixtures";
import { noteFilename } from "./storage/markdown";
import { createManifest } from "./workspace/manifestWrite";
import { NOTES_KEY } from "./storage/notes";
import type { LocationEntry, RecoveryDraft } from "./storage/workspaceDb";

/* Two folders, "Field notebook" and "Reading room", that both hold note 17
   with different text. Everything is driven through the screen: the masthead
   button, the panel, the switch dialog, banners and the editor. */

const FIELD_TITLE = "Tide tables";
const READING_TITLE = "Marginalia";

const buildWorkspace = async (
  name: string,
  workspaceId: string,
  title: string,
): Promise<MemoryFs> => {
  const fs = createMemoryFs(name);
  await createManifest(fs.root, name, { workspaceId });
  seedFolderNote(fs, note("17", title, `${title} first line.`));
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

const remember = (
  fs: MemoryFs,
  workspaceId: string | null,
  current = false,
): LocationEntry => {
  const entry = locationFor(fs.root, { workspaceId, name: fs.root.name });
  db.locations.set(entry.entryId, entry);
  if (current) db.current = entry.entryId;
  return entry;
};

const noteFile = (title: string) => `notes/${noteFilename(note("17", title))}`;

const renderApp = (at = "/") =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <App />
    </MemoryRouter>,
  );

const workspaceButton = () =>
  screen.findByRole("button", { name: /^Workspaces, |^Choose a workspace$/ });

const openPanel = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await workspaceButton());
  return screen.findByRole("dialog", { name: "Workspaces" });
};

const openEditor = async (
  user: ReturnType<typeof userEvent.setup>,
  title: string,
) => {
  await user.click(await screen.findByRole("link", { name: `Edit ${title}` }));
  return screen.findByRole("region", { name: "Note editor" });
};

let db: MemoryWorkspaceDb;
let field: MemoryFs;
let reading: MemoryFs;

const setup = async () => {
  field = await buildWorkspace("Field notebook", "ws-field", FIELD_TITLE);
  reading = await buildWorkspace("Reading room", "ws-reading", READING_TITLE);
  grant(field);
  grant(reading);
  remember(field, "ws-field", true);
  remember(reading, "ws-reading");
};

describe("switching between two independent workspaces", () => {
  beforeEach(async () => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(folderSupport, "isFolderStoreSupported").mockReturnValue(true);
    db = createMemoryWorkspaceDb();
    vi.spyOn(workspaceDbModule, "openWorkspaceDb").mockResolvedValue(db);
    await setup();
  });
  afterEach(() => {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  });

  it("saves a pending edit to Field notebook through Save and switch, leaves Reading room's note 17 byte-unchanged, and shows Reading room's own note 17", async () => {
    const readingBefore = reading.read(noteFile(READING_TITLE));
    const user = userEvent.setup();
    renderApp();
    const editor = await openEditor(user, FIELD_TITLE);
    await user.type(within(editor).getByLabelText("Note body"), " Ebb.");

    const panel = await openPanel(user);
    await user.click(
      within(panel).getByRole("button", { name: "Switch to Reading room" }),
    );
    const ask = await screen.findByRole("alertdialog");
    await user.click(
      within(ask).getByRole("button", { name: "Save and switch" }),
    );

    expect(
      await screen.findByRole("button", {
        name: "Workspaces, Reading room open",
      }),
    ).toBeInTheDocument();
    expect(field.read(noteFile(FIELD_TITLE))).toContain(
      "Tide tables first line. Ebb.",
    );
    expect(reading.read(noteFile(READING_TITLE))).toBe(readingBefore);
    expect(reading.writes()).toEqual([]);
    expect((await screen.findAllByText(READING_TITLE)).length).toBeGreaterThan(
      0,
    );
    expect(screen.queryByText(FIELD_TITLE)).toBeNull();
  });

  it("keeps the dialog open and Field notebook current when Save and switch cannot write the note", async () => {
    const user = userEvent.setup();
    renderApp();
    const editor = await openEditor(user, FIELD_TITLE);
    await user.type(within(editor).getByLabelText("Note body"), " Ebb.");
    field.failWrites({ match: /^notes\//, times: 10 });

    const panel = await openPanel(user);
    await user.click(
      within(panel).getByRole("button", { name: "Switch to Reading room" }),
    );
    const ask = await screen.findByRole("alertdialog");
    await user.click(
      within(ask).getByRole("button", { name: "Save and switch" }),
    );

    const alert = await within(ask).findByRole("alert");
    expect(alert.textContent).toMatch(
      /could not be saved, so Field notebook is still open\./,
    );
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Workspaces, Field notebook open" }),
    ).toBeInTheDocument();
    expect(reading.writes()).toEqual([]);
  });

  it("records a recovery draft with Keep draft and switch, leaves the file unwritten, and offers Restore draft on returning to Field notebook", async () => {
    const fieldBefore = field.read(noteFile(FIELD_TITLE));
    const user = userEvent.setup();
    renderApp();
    const editor = await openEditor(user, FIELD_TITLE);
    await user.type(within(editor).getByLabelText("Note body"), " Ebb.");

    let panel = await openPanel(user);
    await user.click(
      within(panel).getByRole("button", { name: "Switch to Reading room" }),
    );
    const ask = await screen.findByRole("alertdialog");
    await user.click(
      within(ask).getByRole("button", { name: "Keep draft and switch" }),
    );
    expect(
      await screen.findByRole("button", {
        name: "Workspaces, Reading room open",
      }),
    ).toBeInTheDocument();

    const drafts = [...db.drafts.values()];
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ workspaceId: "ws-field", noteId: "17" });
    expect(drafts[0].body).toBe("Tide tables first line. Ebb.");
    expect(field.read(noteFile(FIELD_TITLE))).toBe(fieldBefore);

    panel = await openPanel(user);
    await user.click(
      within(panel).getByRole("button", { name: "Switch to Field notebook" }),
    );
    const region = await screen.findByRole("region", {
      name: "Recovery drafts",
    });
    expect(
      within(region).getByRole("button", { name: /Restore draft/ }),
    ).toBeInTheDocument();
  });

  it("does not switch when the browser cannot keep a recovery copy", async () => {
    db.failDrafts("QuotaExceededError");
    const user = userEvent.setup();
    renderApp();
    const editor = await openEditor(user, FIELD_TITLE);
    await user.type(within(editor).getByLabelText("Note body"), " Ebb.");

    const panel = await openPanel(user);
    await user.click(
      within(panel).getByRole("button", { name: "Switch to Reading room" }),
    );
    const ask = await screen.findByRole("alertdialog");
    await user.click(
      within(ask).getByRole("button", { name: "Keep draft and switch" }),
    );

    expect((await within(ask).findByRole("alert")).textContent).toMatch(
      /could not keep a recovery copy, so Field notebook is still open/,
    );
    expect(
      within(ask).getByRole("button", { name: "Keep draft and switch" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Workspaces, Field notebook open" }),
    ).toBeInTheDocument();
  });

  it("keeps a question asked in Field notebook, and its conversation, out of Reading room", async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(
      await screen.findByRole("button", { name: "Ask your notes" }),
    );
    await user.type(
      await screen.findByRole("textbox", { name: /ask/i }),
      "what are the tide tables",
    );
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(
        Object.keys(field.snapshot()).some((p) => p.startsWith("chats/")),
      ).toBe(true),
    );

    const panel = await openPanel(user);
    await user.click(
      within(panel).getByRole("button", { name: "Switch to Reading room" }),
    );
    expect(
      await screen.findByRole("button", {
        name: "Workspaces, Reading room open",
      }),
    ).toBeInTheDocument();

    expect(screen.queryByText(/tide tables/i)).toBeNull();
    expect(
      Object.keys(reading.snapshot()).some((p) => p.startsWith("chats/")),
    ).toBe(false);
  });

  /* Contract: specs/roadmap-architecture/ai-04-evidence-across-time.md (D6).
     A scope names tags, collections and notes of one workspace, so a switch
     leaves Explore rather than carrying it into the next folder. */
  it("leaves Explore, with its topic, when switching to another workspace", async () => {
    const user = userEvent.setup();
    renderApp("/explore?topic=tide+tables&basis=created&tz=UTC");
    expect(
      await screen.findByRole("heading", {
        name: "Tide tables, across time",
        level: 1,
      }),
    ).toBeInTheDocument();

    const panel = await openPanel(user);
    await user.click(
      within(panel).getByRole("button", { name: "Switch to Reading room" }),
    );
    expect(
      await screen.findByRole("button", {
        name: "Workspaces, Reading room open",
      }),
    ).toBeInTheDocument();

    await waitFor(() =>
      expect(
        screen.queryByRole("heading", { name: /across time/i, level: 1 }),
      ).toBeNull(),
    );
    expect(screen.queryByRole("textbox", { name: "Topic" })).toBeNull();
  });

  it("lists a folder once when it is opened again, and tells two same-name folders apart with a hint", async () => {
    const twin = await buildWorkspace("Field notebook", "ws-twin", "Ledger");
    grant(twin);
    const picker = vi.fn().mockResolvedValue(reading.root);
    (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = picker;
    const user = userEvent.setup();
    renderApp();

    let panel = await openPanel(user);
    await user.click(
      within(panel).getByRole("button", { name: "Open folder" }),
    );
    expect(
      await screen.findByRole("button", {
        name: "Workspaces, Reading room open",
      }),
    ).toBeInTheDocument();
    expect(db.locations.size).toBe(2);

    picker.mockResolvedValue(twin.root);
    panel = await openPanel(user);
    await user.click(
      within(panel).getByRole("button", { name: "Open folder" }),
    );
    await waitFor(() => expect(db.locations.size).toBe(3));
    await screen.findByRole("button", {
      name: "Workspaces, Field notebook open",
    });

    panel = await openPanel(user);
    const rows = within(panel).getAllByRole("listitem");
    const named = rows.filter((row) =>
      within(row).queryByText("Field notebook", {
        selector: ".workspaces__row-name",
      }),
    );
    expect(named).toHaveLength(2);
    for (const row of named) {
      expect(
        row.querySelector(".workspaces__row-hint")?.textContent,
      ).toBeTruthy();
    }
  });

  it("asks whether a folder with a known workspace id is a copy, and gives an independent copy its own id", async () => {
    const copy = await buildWorkspace("Field copy", "ws-field", FIELD_TITLE);
    grant(copy);
    (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = vi
      .fn()
      .mockResolvedValue(copy.root);
    const user = userEvent.setup();
    renderApp();

    const panel = await openPanel(user);
    await user.click(
      within(panel).getByRole("button", { name: "Open folder" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "This workspace is already in your list",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Open as independent copy" }),
    );

    expect(
      await screen.findByRole("button", {
        name: "Workspaces, Field copy open",
      }),
    ).toBeInTheDocument();
    const manifest = JSON.parse(copy.read(".glassbox/workspace.json") ?? "{}");
    expect(manifest.workspaceId).not.toBe("ws-field");
    expect(manifest.copiedFrom).toBe("ws-field");
    const ids = [...db.locations.values()].map((e) => e.workspaceId);
    expect(ids.filter((id) => id === "ws-field")).toHaveLength(1);
    expect(field.writes()).toEqual([]);
  });

  it("relocates a known workspace to the picked folder, keeping its id and replacing its location", async () => {
    const moved = await buildWorkspace("Field moved", "ws-field", FIELD_TITLE);
    grant(moved);
    (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = vi
      .fn()
      .mockResolvedValue(moved.root);
    const user = userEvent.setup();
    renderApp();

    const panel = await openPanel(user);
    await user.click(
      within(panel).getByRole("button", { name: "Open folder" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "This workspace is already in your list",
    });
    await user.click(
      within(dialog).getByRole("button", { name: "Relocate this workspace" }),
    );
    await user.click(
      within(
        await screen.findByRole("dialog", { name: /^Move Field notebook to/ }),
      ).getByRole("button", { name: "Relocate" }),
    );

    await waitFor(() => {
      const entries = [...db.locations.values()].filter(
        (e) => e.workspaceId === "ws-field",
      );
      expect(entries).toHaveLength(1);
      expect(entries[0].handle).toBe(moved.root);
    });
    expect(moved.writes()).toEqual([]);
    expect(field.writes()).toEqual([]);
  });

  it("shows the access-lost banner, keeps the text on screen and writes nothing to browser storage when permission is revoked mid-session", async () => {
    const user = userEvent.setup();
    renderApp();
    const editor = await openEditor(user, FIELD_TITLE);
    field.denyPermission("all");
    await user.type(within(editor).getByLabelText("Note body"), " Ebb.");

    expect(
      await screen.findByText(
        "Folder access is unavailable. Reconnect to continue.",
        {},
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
    expect(within(editor).getByLabelText("Note body")).toHaveValue(
      "Tide tables first line. Ebb.",
    );
    expect(localStorage.getItem(NOTES_KEY)).toBeNull();
  });

  it("shows a read-only folder's notes but disables New note and the editor with the reason", async () => {
    const handle = field.root as unknown as {
      queryPermission: (d: { mode: string }) => Promise<PermissionState>;
      requestPermission: (d: { mode: string }) => Promise<PermissionState>;
    };
    handle.queryPermission = async ({ mode }) =>
      mode === "read" ? "granted" : "prompt";
    handle.requestPermission = handle.queryPermission;
    const user = userEvent.setup();
    renderApp();

    const editor = await openEditor(user, FIELD_TITLE);
    const body = within(editor).getByLabelText("Note body");
    expect(body).toHaveAttribute("readonly");
    const reasonId = body.getAttribute("aria-describedby");
    expect(reasonId).toBeTruthy();
    expect(document.getElementById(reasonId ?? "")?.textContent).toContain(
      "This folder is open read-only.",
    );
    expect(screen.getByRole("button", { name: "New document" })).toBeDisabled();
    expect(field.writes()).toEqual([]);
  });

  it("says a missing folder was not found and offers no way to switch to it", async () => {
    const root = reading.root as unknown as {
      values: () => AsyncIterator<unknown>;
    };
    root.values = () => ({
      next: () => Promise.reject(new DOMException("Gone", "NotFoundError")),
    });
    const user = userEvent.setup();
    renderApp();

    const panel = await openPanel(user);
    expect(
      await within(panel).findByText(
        "Folder not found. It may have been moved or deleted.",
      ),
    ).toBeInTheDocument();
    expect(
      within(panel).queryByRole("button", { name: "Switch to Reading room" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Workspaces, Field notebook open" }),
    ).toBeInTheDocument();
  });

  it("offers to keep or discard recovery drafts when forgetting a location, and leaves its files untouched", async () => {
    db.drafts.set("ws-reading\u000017", {
      schema: 1,
      workspaceId: "ws-reading",
      noteId: "17",
      workspaceName: "Reading room",
      title: READING_TITLE,
      body: "Kept.",
      format: "prose",
      baseRevision: null,
      baseUpdatedAt: 0,
      savedAt: "2026-03-02T10:00:00.000Z",
    });
    const before = reading.snapshot();
    const user = userEvent.setup();
    renderApp();

    const panel = await openPanel(user);
    const forgetButtons = await within(panel).findAllByRole("button", {
      name: "Forget location",
    });
    await user.click(forgetButtons[0]);
    const confirm = await within(panel).findByRole("group", {
      name: "Forget Reading room?",
    });
    expect(
      within(confirm).getByText(/Files are not deleted\./),
    ).toBeInTheDocument();
    expect(
      within(confirm).getByRole("button", { name: "Forget and keep drafts" }),
    ).toBeInTheDocument();
    await user.click(
      within(confirm).getByRole("button", {
        name: "Forget and discard drafts",
      }),
    );

    await waitFor(() =>
      expect(
        [...db.locations.values()].some((e) => e.workspaceId === "ws-reading"),
      ).toBe(false),
    );
    expect(db.drafts.size).toBe(0);
    expect(reading.snapshot()).toEqual(before);
    expect(reading.writes()).toEqual([]);
  });

  it("returns focus to the masthead button on Escape, and announces the switch by workspace name without any note title", async () => {
    const user = userEvent.setup();
    renderApp();
    const button = await workspaceButton();
    button.focus();
    await user.keyboard("{Enter}");
    const panel = await screen.findByRole("dialog", { name: "Workspaces" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(panel).not.toBeInTheDocument());
    expect(document.activeElement).toBe(await workspaceButton());

    await user.click(await workspaceButton());
    await user.click(
      within(
        await screen.findByRole("dialog", { name: "Workspaces" }),
      ).getByRole("button", { name: "Switch to Reading room" }),
    );
    await screen.findByText("Reading room is open.");
    const statuses = screen
      .getAllByRole("status")
      .map((s) => s.textContent ?? "")
      .join(" ");
    expect(statuses).not.toContain(READING_TITLE);
    expect(statuses).not.toContain(FIELD_TITLE);
  });
});

describe("review fixes at the switch boundary", () => {
  beforeEach(async () => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(folderSupport, "isFolderStoreSupported").mockReturnValue(true);
    db = createMemoryWorkspaceDb();
    vi.spyOn(workspaceDbModule, "openWorkspaceDb").mockResolvedValue(db);
    await setup();
  });
  afterEach(() => {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  });

  const keepDraftAndSwitch = async (
    user: ReturnType<typeof userEvent.setup>,
  ) => {
    const panel = await openPanel(user);
    await user.click(
      within(panel).getByRole("button", { name: "Switch to Reading room" }),
    );
    const ask = await screen.findByRole("alertdialog");
    await user.click(
      within(ask).getByRole("button", { name: "Keep draft and switch" }),
    );
    return ask;
  };

  const fieldDraft = (body: string): RecoveryDraft => ({
    schema: 1,
    workspaceId: "ws-field",
    noteId: "17",
    workspaceName: "Field notebook",
    title: FIELD_TITLE,
    body,
    format: "prose",
    baseRevision: null,
    baseUpdatedAt: 0,
    savedAt: "2026-03-02T10:00:00.000Z",
  });

  it("restores a draft whose note moved on as a new recovered note written to the folder, and then removes the draft", async () => {
    db.drafts.set("ws-field\u000017", fieldDraft("Kept while away."));
    const fieldBefore = field.read(noteFile(FIELD_TITLE));
    const user = userEvent.setup();
    renderApp();

    const region = await screen.findByRole("region", {
      name: "Recovery drafts",
    });
    await user.click(
      within(region).getByRole("button", { name: "Restore as new note" }),
    );

    await waitFor(
      () => {
        const recovered = Object.entries(field.snapshot()).find(
          ([path, text]) =>
            path.startsWith("notes/") && text.includes("(recovered)"),
        );
        expect(recovered?.[1]).toContain("Kept while away.");
      },
      { timeout: 5000 },
    );
    await waitFor(() => expect(db.drafts.size).toBe(0));
    expect(field.read(noteFile(FIELD_TITLE))).toBe(fieldBefore);
  });

  it("offers an in-place Restore draft for a Markdown document that autosaved before Keep draft and switch", async () => {
    field.seed("notes/lichens.md", "# Lichens\n\nGrey-green on the wall.\n");
    const user = userEvent.setup();
    renderApp();
    const editor = await openEditor(user, "Lichens");
    const body = within(editor).getByLabelText("Note body");
    await user.type(body, " North.");
    await waitFor(
      () => expect(field.read("notes/lichens.md")).toContain("North."),
      { timeout: 5000 },
    );
    await user.type(body, " South.");

    await keepDraftAndSwitch(user);
    await screen.findByRole("button", {
      name: "Workspaces, Reading room open",
    });
    const panel = await openPanel(user);
    await user.click(
      within(panel).getByRole("button", { name: "Switch to Field notebook" }),
    );

    const region = await screen.findByRole("region", {
      name: "Recovery drafts",
    });
    expect(
      within(region).getByRole("button", { name: "Restore draft" }),
    ).toBeInTheDocument();
    expect(
      within(region).queryByRole("button", { name: "Restore as new note" }),
    ).toBeNull();
  });

  it("keeps an earlier recovery draft for the note when a later Keep draft and switch is refused", async () => {
    db.drafts.set("ws-field\u000017", fieldDraft("Older draft."));
    db.failDrafts("QuotaExceededError");
    const user = userEvent.setup();
    renderApp();
    const editor = await openEditor(user, FIELD_TITLE);
    await user.type(within(editor).getByLabelText("Note body"), " Ebb.");

    const ask = await keepDraftAndSwitch(user);

    await within(ask).findByRole("alert");
    expect(db.drafts.get("ws-field\u000017")?.body).toBe("Older draft.");
  });

  it("still saves the edit to Field notebook when Keep draft and switch keeps the draft but the switch fails", async () => {
    const user = userEvent.setup();
    renderApp();
    const editor = await openEditor(user, FIELD_TITLE);
    await user.type(within(editor).getByLabelText("Note body"), " Ebb.");
    const panel = await openPanel(user);
    (
      reading.root as unknown as {
        queryPermission: () => Promise<PermissionState>;
      }
    ).queryPermission = async () => "prompt";
    await user.click(
      within(panel).getByRole("button", { name: "Switch to Reading room" }),
    );
    const ask = await screen.findByRole("alertdialog");
    await user.click(
      within(ask).getByRole("button", { name: "Keep draft and switch" }),
    );

    await waitFor(
      () =>
        expect(field.read(noteFile(FIELD_TITLE))).toContain(
          "Tide tables first line. Ebb.",
        ),
      { timeout: 5000 },
    );
    expect(
      screen.getByRole("button", { name: "Workspaces, Field notebook open" }),
    ).toBeInTheDocument();
    expect(reading.writes()).toEqual([]);
  });

  it("makes a read-only workspace writable without a reload once write access is granted from Reconnect folder", async () => {
    let writable = false;
    const handle = field.root as unknown as {
      queryPermission: (d: { mode: string }) => Promise<PermissionState>;
      requestPermission: (d: { mode: string }) => Promise<PermissionState>;
    };
    handle.queryPermission = async ({ mode }) =>
      mode === "read" || writable ? "granted" : "prompt";
    handle.requestPermission = async () => {
      writable = true;
      return "granted";
    };
    const user = userEvent.setup();
    renderApp();
    expect(
      await screen.findByRole("button", { name: "New document" }),
    ).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Reconnect folder" }));

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "New document" }),
      ).toBeEnabled(),
    );
    // The notes list is read again from the new generation, so the link the
    // first render showed may be replaced before it is clicked.
    const editor = await waitFor(async () => {
      await user.click(
        screen.getByRole("link", { name: `Edit ${FIELD_TITLE}` }),
      );
      return screen.getByRole("region", { name: "Note editor" });
    });
    const body = within(editor).getByLabelText("Note body");
    expect(body).not.toHaveAttribute("readonly");
    await user.type(body, " Ebb.");
    await waitFor(
      () =>
        expect(field.read(noteFile(FIELD_TITLE))).toContain(
          "Tide tables first line. Ebb.",
        ),
      { timeout: 5000 },
    );
  });

  it("finishes a half-made independent copy as a new workspace instead of offering to relocate Field notebook", async () => {
    const copy = await buildWorkspace("Field copy", "ws-field", FIELD_TITLE);
    copy.seed(
      ".glassbox/identity-journal.json",
      JSON.stringify({
        schema: 1,
        kind: "independent-copy",
        fromId: "ws-field",
        toId: "ws-field-copy",
        startedAt: "2026-03-02T10:00:00.000Z",
        done: { conversations: true, provenance: true, manifest: false },
      }),
    );
    grant(copy);
    (window as { showDirectoryPicker?: unknown }).showDirectoryPicker = vi
      .fn()
      .mockResolvedValue(copy.root);
    const user = userEvent.setup();
    renderApp();

    const panel = await openPanel(user);
    await user.click(
      within(panel).getByRole("button", { name: "Open folder" }),
    );

    expect(
      await screen.findByRole("button", {
        name: "Workspaces, Field copy open",
      }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", {
        name: "This workspace is already in your list",
      }),
    ).toBeNull();
    const manifest = JSON.parse(copy.read(".glassbox/workspace.json") ?? "{}");
    expect(manifest.workspaceId).toBe("ws-field-copy");
    const fieldEntries = [...db.locations.values()].filter(
      (e) => e.workspaceId === "ws-field",
    );
    expect(fieldEntries).toHaveLength(1);
    expect(fieldEntries[0].handle).toBe(field.root);
  });
});

describe("a browser that cannot open folders", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(folderSupport, "isFolderStoreSupported").mockReturnValue(false);
    db = createMemoryWorkspaceDb();
    vi.spyOn(workspaceDbModule, "openWorkspaceDb").mockResolvedValue(db);
  });

  it("explains the limit and lists only the Browser-only workspace", async () => {
    const user = userEvent.setup();
    renderApp();
    const panel = await openPanel(user);

    expect(
      within(panel).getByText(/This browser cannot open folders/),
    ).toBeInTheDocument();
    expect(within(panel).getAllByRole("listitem")).toHaveLength(1);
    expect(
      within(panel).getByText("Stored in this browser only"),
    ).toBeInTheDocument();
    expect(
      within(panel).queryByRole("button", { name: "Open folder" }),
    ).toBeNull();
  });
});
