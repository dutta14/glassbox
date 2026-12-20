// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (Validation, App-level)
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
import { createManifest } from "./workspace/manifestWrite";
import { MANIFEST_PATH } from "./workspace/manifest";
import { COPY } from "./engine/copy";

/* Two folders, "field-notebook" and "reading-room". Everything is driven
   through the screen: the masthead, Settings, the Workspaces panel. */

const FIELD_TITLE = "Tide tables";
const READING_TITLE = "Marginalia";

type User = ReturnType<typeof userEvent.setup>;

const buildWorkspace = async (
  folder: string,
  name: string,
  workspaceId: string,
  title: string,
): Promise<MemoryFs> => {
  const fs = createMemoryFs(folder);
  await createManifest(fs.root, name, { workspaceId });
  seedFolderNote(fs, note("17", title, `${title} first line.`));
  fs.seed("books/b1.json", '{"id":"b1"}');
  fs.seed("chats/c1.json", '{"id":"c1"}');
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
let field: MemoryFs;
let reading: MemoryFs;

const remember = (
  fs: MemoryFs,
  workspaceId: string,
  name: string,
  current = false,
) => {
  const entry = locationFor(fs.root, { workspaceId, name });
  db.locations.set(entry.entryId, entry);
  if (current) db.current = entry.entryId;
};

const renderApp = () =>
  render(
    <MemoryRouter initialEntries={["/"]}>
      <App />
    </MemoryRouter>,
  );

const masthead = (name: string) =>
  screen.findByRole(
    "button",
    { name: `Workspaces, ${name} open` },
    { timeout: 5000 },
  );

const manifestOf = (fs: MemoryFs) =>
  JSON.parse(fs.read(MANIFEST_PATH) ?? "null");

const withoutManifest = (fs: MemoryFs) => {
  const files = fs.snapshot();
  delete files[MANIFEST_PATH];
  return files;
};

const openSettings = async (user: User) => {
  await user.click(await screen.findByRole("button", { name: "Settings" }));
  const dialog = await screen.findByRole("dialog", { name: "Settings" });
  await within(dialog).findByRole("textbox", { name: "Workspace name" });
  return dialog;
};

const rename = async (
  user: User,
  dialog: HTMLElement,
  name: string,
  tagline?: string,
) => {
  const nameField = within(dialog).getByRole("textbox", {
    name: "Workspace name",
  });
  await user.clear(nameField);
  if (name) {
    await user.click(nameField);
    await user.paste(name);
  }
  if (tagline !== undefined) {
    const taglineField = within(dialog).getByRole("textbox", {
      name: "Tagline (optional)",
    });
    await user.clear(taglineField);
    await user.click(taglineField);
    await user.paste(tagline);
  }
};

const save = async (user: User, dialog: HTMLElement) => {
  await user.click(
    within(dialog).getByRole("button", { name: "Save identity" }),
  );
  await within(dialog).findByText("Workspace identity saved.");
};

const closeSettings = async (user: User) => {
  await user.click(screen.getByRole("button", { name: "Close settings" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Settings" })).toBeNull(),
  );
};

describe("naming a workspace", () => {
  beforeEach(async () => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(folderSupport, "isFolderStoreSupported").mockReturnValue(true);
    db = createMemoryWorkspaceDb();
    vi.spyOn(workspaceDbModule, "openWorkspaceDb").mockResolvedValue(db);
    field = await buildWorkspace(
      "field-notebook",
      "field-notebook",
      "ws-field",
      FIELD_TITLE,
    );
    reading = await buildWorkspace(
      "reading-room",
      "Reading room",
      "ws-reading",
      READING_TITLE,
    );
    grant(field);
    grant(reading);
    remember(field, "ws-field", "field-notebook", true);
    remember(reading, "ws-reading", "Reading room");
  });
  afterEach(() => {
    delete (window as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  });

  it("renames in place: masthead, panel, Ask and the switch announcement follow, an open edit survives, and only workspace.json is written", async () => {
    const before = withoutManifest(field);
    const user = userEvent.setup();
    renderApp();
    await user.click(
      await screen.findByRole("link", { name: `Edit ${FIELD_TITLE}` }),
    );
    const editor = await screen.findByRole("region", { name: "Note editor" });
    const body = within(editor).getByLabelText("Note body");
    await user.type(body, " Ebb.");

    const dialog = await openSettings(user);
    await rename(user, dialog, "Small observations", "Kept on the beach");
    await save(user, dialog);
    await closeSettings(user);

    expect(await masthead("Small observations")).toBeInTheDocument();
    expect(screen.getByText("Kept on the beach")).toBeInTheDocument();
    // No remount: the same editor, with the unsaved text, is still there.
    expect(screen.getByLabelText("Note body")).toBe(body);
    expect(body).toHaveValue("Tide tables first line. Ebb.");
    expect(manifestOf(field)).toMatchObject({
      workspaceId: "ws-field",
      name: "Small observations",
      tagline: "Kept on the beach",
    });
    await waitFor(() =>
      expect(
        field.read(Object.keys(before).find((p) => p.startsWith("notes/"))!),
      ).toContain("Ebb."),
    );
    const after = withoutManifest(field);
    for (const path of Object.keys(before).filter(
      (p) => !p.startsWith("notes/"),
    )) {
      expect(after[path]).toBe(before[path]);
    }

    await user.click(await masthead("Small observations"));
    const panel = await screen.findByRole("dialog", { name: "Workspaces" });
    expect(
      within(panel).getByText("Small observations", {
        selector: ".workspaces__row-name",
      }),
    ).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.click(
      await screen.findByRole("button", { name: "Ask your notes" }),
    );
    expect(
      await screen.findByText("Small observations only"),
    ).toBeInTheDocument();
  });

  it("announces a switch back by the new name", async () => {
    const user = userEvent.setup();
    renderApp();
    const dialog = await openSettings(user);
    await rename(user, dialog, "Small observations");
    await save(user, dialog);
    await closeSettings(user);

    await user.click(await masthead("Small observations"));
    await user.click(
      within(
        await screen.findByRole("dialog", { name: "Workspaces" }),
      ).getByRole("button", {
        name: "Switch to Reading room",
      }),
    );
    await masthead("Reading room");
    await user.click(await masthead("Reading room"));
    await user.click(
      within(
        await screen.findByRole("dialog", { name: "Workspaces" }),
      ).getByRole("button", {
        name: "Switch to Small observations",
      }),
    );

    expect(
      await screen.findByText("Small observations is open."),
    ).toBeInTheDocument();
  });

  it("lists two workspaces with the same name apart, and switches between them", async () => {
    const user = userEvent.setup();
    renderApp();
    const dialog = await openSettings(user);
    await rename(user, dialog, "Reading room");
    await save(user, dialog);
    await closeSettings(user);

    await user.click(await masthead("Reading room"));
    const panel = await screen.findByRole("dialog", { name: "Workspaces" });
    const rows = within(panel)
      .getAllByRole("listitem")
      .filter((row) =>
        within(row).queryByText("Reading room", {
          selector: ".workspaces__row-name",
        }),
      );
    expect(rows).toHaveLength(2);
    const hints = rows.map(
      (row) => row.querySelector(".workspaces__row-hint")?.textContent,
    );
    expect(hints.every(Boolean)).toBe(true);
    expect(new Set(hints).size).toBe(2);

    await user.click(
      within(panel).getByRole("button", { name: "Switch to Reading room" }),
    );
    expect(await screen.findAllByText(READING_TITLE)).not.toHaveLength(0);
  });

  it("stops at a conflict when workspace.json changed on disk, and keeps the typed name", async () => {
    const user = userEvent.setup();
    renderApp();
    const dialog = await openSettings(user);
    await rename(user, dialog, "Mine");
    field.seed(
      MANIFEST_PATH,
      `${JSON.stringify({ ...manifestOf(field), name: "Theirs" }, null, 2)}\n`,
    );

    await user.click(
      within(dialog).getByRole("button", { name: "Save identity" }),
    );

    expect(
      await within(dialog).findByRole("heading", {
        name: "Workspace identity changed elsewhere",
      }),
    ).toHaveFocus();
    expect(
      within(dialog).getByRole("textbox", { name: "Workspace name" }),
    ).toHaveValue("Mine");
    expect(manifestOf(field).name).toBe("Theirs");

    await user.click(
      within(dialog).getByRole("button", { name: "Use the saved identity" }),
    );
    expect(
      within(dialog).getByRole("textbox", { name: "Workspace name" }),
    ).toHaveValue("Theirs");
    await closeSettings(user);
    expect(await masthead("Theirs")).toBeInTheDocument();
  });

  it("keeps both values when access is lost, shows the access banner, and saves after Reconnect", async () => {
    const user = userEvent.setup();
    renderApp();
    const dialog = await openSettings(user);
    await rename(user, dialog, "Small observations", "Kept daily");
    field.denyPermission("writes");

    await user.click(
      within(dialog).getByRole("button", { name: "Save identity" }),
    );

    expect(
      await within(dialog).findByText(
        "Glassbox no longer has access to this folder.",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("textbox", { name: "Workspace name" }),
    ).toHaveValue("Small observations");
    expect(
      within(dialog).getByRole("textbox", { name: "Tagline (optional)" }),
    ).toHaveValue("Kept daily");
    expect(manifestOf(field).name).toBe("field-notebook");
    expect(
      await screen.findByText(
        "Folder access is unavailable. Reconnect to continue.",
      ),
    ).toBeInTheDocument();

    field.restorePermission();
    await user.click(
      within(dialog).getByRole("button", { name: "Reconnect folder" }),
    );
    await waitFor(() =>
      expect(
        within(dialog).queryByRole("button", { name: "Reconnect folder" }),
      ).toBeNull(),
    );
    await save(user, dialog);
    expect(manifestOf(field)).toMatchObject({
      name: "Small observations",
      tagline: "Kept daily",
    });
  });

  it("asks before Disconnect with a dirty identity; Discard disconnects with workspace.json unchanged", async () => {
    const before = field.read(MANIFEST_PATH);
    const user = userEvent.setup();
    renderApp();
    const dialog = await openSettings(user);
    await rename(user, dialog, "Small observations");

    await user.click(
      within(dialog).getByRole("button", { name: "Disconnect" }),
    );
    expect(
      within(dialog).getByRole("heading", {
        name: "Save your identity changes?",
      }),
    ).toHaveFocus();
    await user.click(
      within(dialog).getByRole("button", { name: "Discard changes" }),
    );

    await waitFor(() => expect(db.current).toBeNull());
    expect(field.read(MANIFEST_PATH)).toBe(before);
  });

  it("saves first when Save identity is chosen at Disconnect, then disconnects", async () => {
    const user = userEvent.setup();
    renderApp();
    const dialog = await openSettings(user);
    await rename(user, dialog, "Small observations");

    await user.click(
      within(dialog).getByRole("button", { name: "Disconnect" }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Save identity" }),
    );

    await waitFor(() => expect(db.current).toBeNull());
    expect(manifestOf(field).name).toBe("Small observations");
  });

  it("never finds a note by the words of the tagline", async () => {
    const user = userEvent.setup();
    renderApp();
    const dialog = await openSettings(user);
    await rename(user, dialog, "field-notebook", "zephyrquokka");
    await save(user, dialog);
    await closeSettings(user);

    await user.click(
      screen.getAllByRole("button", { name: COPY.searchLabel })[0],
    );
    await user.type(await screen.findByRole("searchbox"), "zephyrquokka");

    expect(
      await screen.findAllByText(COPY.searchNone("zephyrquokka")),
    ).not.toHaveLength(0);
  });

  it("shows Untitled workspace for a blank name, stores it as an empty string, and reopens", async () => {
    const user = userEvent.setup();
    const { unmount } = renderApp();
    const dialog = await openSettings(user);
    await rename(user, dialog, "");
    await save(user, dialog);
    await closeSettings(user);

    expect(await masthead("Untitled workspace")).toBeInTheDocument();
    expect(manifestOf(field).name).toBe("");

    unmount();
    renderApp();
    expect(await masthead("Untitled workspace")).toBeInTheDocument();
    expect(await screen.findAllByText(FIELD_TITLE)).not.toHaveLength(0);
  });

  it("renders script tags, Markdown links and right-to-left text in a name as literal text", async () => {
    const hostile =
      "<script>alert(1)</script> [x](javascript:alert(1)) \u202eabc";
    const user = userEvent.setup();
    renderApp();
    const dialog = await openSettings(user);
    await rename(user, dialog, hostile, "<b>bold</b>");
    await save(user, dialog);
    await closeSettings(user);

    const button = await masthead(hostile);
    expect(
      button.querySelector(".notes-rail__workspace-name")?.textContent,
    ).toBe(hostile);
    expect(document.querySelector("script")).toBeNull();
    expect(document.querySelector('a[href^="javascript"]')).toBeNull();
    expect(document.querySelector(".notes-rail b")).toBeNull();
    expect(screen.getByText("<b>bold</b>")).toBeInTheDocument();
  });
});

describe("review fixes", () => {
  beforeEach(async () => {
    localStorage.clear();
    vi.restoreAllMocks();
    vi.spyOn(folderSupport, "isFolderStoreSupported").mockReturnValue(true);
    db = createMemoryWorkspaceDb();
    vi.spyOn(workspaceDbModule, "openWorkspaceDb").mockResolvedValue(db);
    field = await buildWorkspace(
      "field-notebook",
      "field-notebook",
      "ws-field",
      FIELD_TITLE,
    );
    reading = await buildWorkspace(
      "reading-room",
      "Reading room",
      "ws-reading",
      READING_TITLE,
    );
    grant(field);
    grant(reading);
  });

  it("asks before Reconnect folder reopens a read-only workspace with an unsaved identity, and keeps the draft on Keep editing", async () => {
    remember(field, "ws-field", "field-notebook", true);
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
    const before = field.read(MANIFEST_PATH);
    const user = userEvent.setup();
    renderApp();
    const dialog = await openSettings(user);
    await rename(user, dialog, "Small observations");

    await user.click(
      within(dialog).getByRole("button", { name: "Reconnect folder" }),
    );

    expect(
      within(dialog).getByRole("heading", {
        name: "Save your identity changes?",
      }),
    ).toHaveFocus();
    expect(writable).toBe(false);
    await user.click(
      within(dialog).getByRole("button", { name: "Keep editing" }),
    );
    expect(
      within(dialog).getByRole("textbox", { name: "Workspace name" }),
    ).toHaveValue("Small observations");

    await user.click(
      within(dialog).getByRole("button", { name: "Reconnect folder" }),
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Discard changes" }),
    );
    await waitFor(() => expect(writable).toBe(true));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "New document" }),
      ).toBeEnabled(),
    );
    expect(field.read(MANIFEST_PATH)).toBe(before);
  });

  it("announces a switch to a workspace with a blank cached name as Untitled workspace", async () => {
    remember(field, "ws-field", "field-notebook", true);
    remember(reading, "ws-reading", "");
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const handle = reading.root as unknown as {
      queryPermission: () => Promise<PermissionState>;
    };
    handle.queryPermission = async () => {
      await gate;
      return "granted";
    };
    const user = userEvent.setup();
    renderApp();

    await user.click(await masthead("field-notebook"));
    await user.click(
      within(
        await screen.findByRole("dialog", { name: "Workspaces" }),
      ).getByRole("button", { name: "Switch to Untitled workspace" }),
    );

    expect(
      await screen.findByText("Opening Untitled workspace…"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Opening …")).toBeNull();
    release();
    expect(await masthead("Reading room")).toBeInTheDocument();
  });
});
