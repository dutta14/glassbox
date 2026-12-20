// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D5, D7, D8, D12, D15)
import { afterEach, describe, expect, it } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AppReady } from "./App";
import { createMemoryFs } from "./test/memoryFs";
import { createFileSystemStore } from "./storage/fileSystemStore";
import type { BookStore, ConversationStore } from "./storage/types";

/* The one editor against a real folder store over an in-memory folder, so
   what reaches the disk is what is asserted. */

const emptyBooks = (): BookStore => ({
  kind: "local",
  list: async () => ({ books: [], skipped: 0 }),
  put: async () => {},
  remove: async () => {},
});

const emptyChats = (): ConversationStore => ({
  kind: "local",
  list: async () => ({ conversations: [], skipped: 0 }),
  put: async () => {},
  remove: async () => {},
});

const renderFolder = (files: Record<string, string>, at: string = "/") => {
  const fs = createMemoryFs("field");
  for (const [path, text] of Object.entries(files)) fs.seed(path, text);
  const store = createFileSystemStore(fs.root);
  render(
    <MemoryRouter initialEntries={[at]}>
      <AppReady
        store={store}
        conversationStore={emptyChats()}
        bookStore={emptyBooks()}
        folderState="connected"
        folderName="field"
        connectError={null}
        onConnect={() => {}}
        onReconnect={() => {}}
        onDisconnect={() => {}}
      />
    </MemoryRouter>,
  );
  return fs;
};

const editorRegion = () => screen.findByRole("region", { name: "Note editor" });

const openEditorFor = async (
  user: ReturnType<typeof userEvent.setup>,
  title: string,
) => {
  await screen.findByRole("region", { name: "Posts" });
  await user.click(await screen.findByRole("link", { name: `Edit ${title}` }));
  return editorRegion();
};

const newDocument = async (user: ReturnType<typeof userEvent.setup>) => {
  await screen.findByRole("region", { name: "Posts" });
  await user.click(screen.getByRole("button", { name: "New document" }));
  return editorRegion();
};

afterEach(() => {
  localStorage.clear();
});

describe("the first save of a new document (D7)", () => {
  it("asks for a file name, suggests one from the first heading, and writes it", async () => {
    const user = userEvent.setup();
    const fs = renderFolder({ "notes/map.md": "# Map\n\nText\n" });
    const editor = await newDocument(user);

    await user.type(
      within(editor).getByLabelText("Note body"),
      "# Harbour walk{Enter}{Enter}Gulls.",
    );
    expect(fs.exists("notes/harbour-walk.md")).toBe(false);
    await user.keyboard("{Control>}s{/Control}");

    const dialog = await screen.findByRole("dialog", { name: "Save document" });
    const field = within(dialog).getByLabelText("File name");
    expect(field).toHaveValue("harbour-walk.md");
    expect(field).toHaveFocus();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(fs.read("notes/harbour-walk.md")).toBe(
        "# Harbour walk\n\nGulls.\n",
      ),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      await screen.findByRole("button", { name: /^Harbour walk/ }),
    ).toBeInTheDocument();
  });

  it("refuses a name that is taken, keeps the file, and offers another", async () => {
    const user = userEvent.setup();
    const fs = renderFolder({ "notes/map.md": "# Map\n\nText\n" });
    const editor = await newDocument(user);
    await user.type(within(editor).getByLabelText("Note body"), "Mine");
    await user.click(within(editor).getByRole("button", { name: "Save" }));

    const dialog = await screen.findByRole("dialog", { name: "Save document" });
    const field = within(dialog).getByLabelText("File name");
    await user.clear(field);
    await user.type(field, "map.md");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(
      await within(dialog).findByText(
        "A file named map.md already exists in notes/. Choose another name.",
      ),
    ).toBeInTheDocument();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(fs.read("notes/map.md")).toBe("# Map\n\nText\n");

    await user.click(
      within(dialog).getByRole("button", { name: "Use map-2.md" }),
    );
    await waitFor(() => expect(fs.read("notes/map-2.md")).toBe("Mine\n"));
    expect(fs.read("notes/map.md")).toBe("# Map\n\nText\n");
  });

  it("explains an invalid name without writing anything", async () => {
    const user = userEvent.setup();
    const fs = renderFolder({});
    const editor = await newDocument(user);
    await user.type(within(editor).getByLabelText("Note body"), "Text");
    await user.click(within(editor).getByRole("button", { name: "Save" }));
    const dialog = await screen.findByRole("dialog", { name: "Save document" });
    const field = within(dialog).getByLabelText("File name");
    fs.clearMutations();

    await user.clear(field);
    await user.type(field, "trip/day.md");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(field).toHaveAccessibleDescription(
      "File names can't contain / or \\. Folders inside notes/ aren't supported yet.",
    );
    expect(fs.writes()).toEqual([]);
  });

  it("asks before leaving a new document with text, and Cancel goes back to the text", async () => {
    const user = userEvent.setup();
    const fs = renderFolder({ "notes/map.md": "# Map\n\nText\n" });
    const editor = await newDocument(user);
    const body = within(editor).getByLabelText("Note body");
    await user.type(body, "Unsaved thought");

    await user.click(within(editor).getByRole("button", { name: "Done" }));
    const leave = await screen.findByRole("alertdialog", {
      name: "Save this new document?",
    });
    expect(leave).toHaveAccessibleDescription(
      "Your changes aren't saved to the folder yet.",
    );
    expect(within(leave).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.click(within(leave).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(body).toHaveFocus());
    expect(body).toHaveValue("Unsaved thought");
    expect(fs.paths().filter((p) => p.startsWith("notes/"))).toEqual([
      "notes/map.md",
    ]);
  });
});

describe("Rename file (D8)", () => {
  it("renames the open document in its folder and keeps it open", async () => {
    const user = userEvent.setup();
    const fs = renderFolder({ "notes/map.md": "# Map\n\nText\n" });
    const editor = await openEditorFor(user, "Map");

    await user.click(
      within(editor).getByRole("button", { name: "Rename file" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Rename file" });
    const field = within(dialog).getByLabelText("File name");
    expect(field).toHaveValue("map.md");
    await user.clear(field);
    await user.type(field, "harbour-map.md");
    await user.click(within(dialog).getByRole("button", { name: "Rename" }));

    await waitFor(() => expect(fs.exists("notes/map.md")).toBe(false));
    expect(fs.read("notes/harbour-map.md")).toBe("# Map\n\nText\n");
    expect(
      await screen.findByText(/harbour-map\.md/, {
        selector: ".editor-footer__line",
      }),
    ).toBeInTheDocument();
  });

  it("explains a case-only rename and changes nothing on disk", async () => {
    const user = userEvent.setup();
    const fs = renderFolder({ "notes/Map.md": "# Map\n\nText\n" });
    const editor = await openEditorFor(user, "Map");
    const before = fs.snapshot();
    fs.clearMutations();

    await user.click(
      within(editor).getByRole("button", { name: "Rename file" }),
    );
    const dialog = await screen.findByRole("dialog", { name: "Rename file" });
    const field = within(dialog).getByLabelText("File name");
    await user.clear(field);
    await user.type(field, "map.md");
    await user.click(within(dialog).getByRole("button", { name: "Rename" }));

    expect(
      await within(dialog).findByText(/only the capitalisation/),
    ).toBeInTheDocument();
    expect(field).toHaveFocus();
    expect(fs.mutations).toEqual([]);
    expect(fs.snapshot()).toEqual(before);
  });
});

describe("a file changed outside Glassbox (D12)", () => {
  it("keeps the text on screen, says so, and replaces it only after asking", async () => {
    const user = userEvent.setup();
    const fs = renderFolder({ "notes/map.md": "# Map\n\nText\n" });
    const editor = await openEditorFor(user, "Map");
    const body = within(editor).getByLabelText("Note body");

    fs.seed("notes/map.md", "# Map\n\nTheirs\n");
    await user.type(body, " mine");
    await user.keyboard("{Control>}s{/Control}");

    expect(
      await within(editor).findByText("File changed outside Glassbox"),
    ).toBeInTheDocument();
    expect(body).toHaveValue("# Map\n\nText mine");
    expect(fs.read("notes/map.md")).toBe("# Map\n\nTheirs\n");

    await user.click(
      within(editor).getByRole("button", { name: "Reload file" }),
    );
    const ask = await screen.findByRole("alertdialog", {
      name: "Replace your text with the file on disk?",
    });
    await user.click(
      within(ask).getByRole("button", { name: "Reload without a draft" }),
    );

    await waitFor(() =>
      expect(
        within(editor).getByLabelText<HTMLTextAreaElement>("Note body").value,
      ).toBe("# Map\n\nTheirs"),
    );
    expect(
      within(editor).queryByText("File changed outside Glassbox"),
    ).toBeNull();
  });
});

describe("input methods (D5)", () => {
  it("lets Escape cancel a composition instead of closing the editor", async () => {
    const user = userEvent.setup();
    renderFolder({ "notes/map.md": "# Map\n\nText\n" });
    const editor = await openEditorFor(user, "Map");
    const body = within(editor).getByLabelText("Note body");

    fireEvent.compositionStart(body);
    fireEvent.keyDown(body, { key: "Escape", isComposing: true });
    fireEvent.keyDown(window, { key: "Escape", keyCode: 229 });

    expect(screen.getByRole("region", { name: "Note editor" })).toBe(editor);
    fireEvent.compositionEnd(body);
  });
});
