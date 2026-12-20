import { describe, expect, it, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AppReady } from "../App";
import { ImportDialog, type ImportDialogProps } from "./ImportDialog";
import { readSource } from "../import/source";
import { UPDATE_LOCKED } from "../import/preview";
import type { ImportWriteResult } from "../hooks/useNotes";
import { emptyProvenance } from "../provenance/types";
import type { ProvenanceStore } from "../provenance/store";
import type { Note } from "../types";
import type {
  BookStore,
  ConversationStore,
  NotesStore,
} from "../storage/types";

const md = (name: string, text: string) => new File([text], name);
const src = (name: string, text: string | Uint8Array<ArrayBuffer>) =>
  readSource(new File([text], name), name);

const note = (id: string, body: string, extra: Partial<Note> = {}): Note => ({
  id,
  title: id,
  body,
  tags: [],
  createdAt: "2020-01-01T12:00:00.000Z",
  updatedAt: "2020-01-01T12:00:00.000Z",
  ...extra,
});

/** Deps that behave like the real stores, with every call visible. */
const harness = (library: Note[] = [], doc = emptyProvenance()) => {
  const state = { notes: [...library], doc };
  const failures = new Map<string, Extract<ImportWriteResult, { ok: false }>>();
  const commit = vi.fn<ImportDialogProps["commit"]>(async (mutate) => {
    state.doc = { ...mutate(state.doc), revision: state.doc.revision + 1 };
    return state.doc;
  });
  const importNotes = vi.fn<ImportDialogProps["importNotes"]>(
    async (notes, onResult) => {
      for (const n of notes) {
        const failure = failures.get(n.title);
        if (failure) onResult(n.id, failure);
        else {
          state.notes.push(n);
          onResult(n.id, { ok: true });
        }
      }
    },
  );
  return { state, failures, commit, importNotes };
};

let ids = 0;
const renderDialog = (
  h: ReturnType<typeof harness>,
  props: Partial<ImportDialogProps> = {},
) => {
  const onClose = vi.fn();
  render(
    <ImportDialog
      notes={h.state.notes}
      doc={h.state.doc}
      commit={h.commit}
      importNotes={h.importNotes}
      destination={{ label: "Synthetic essays", kind: "folder" }}
      onClose={onClose}
      createId={() => `id-${++ids}`}
      now={() => new Date("2026-03-01T10:00:00Z")}
      {...props}
    />,
  );
  return onClose;
};

const rowFor = (name: string) =>
  screen.getByText(name, { selector: ".import-table__name" }).closest("tr")!;

describe("ImportDialog: cancel", () => {
  it("writes nothing to any store when the owner cancels after previewing", async () => {
    const notesStore: NotesStore = {
      kind: "local",
      label: "spy",
      isAvailable: () => true,
      list: vi.fn(async () => [note("a", "Existing.")]),
      put: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
    };
    const conversationStore: ConversationStore = {
      kind: "local",
      list: vi.fn(async () => ({ conversations: [], skipped: 0 })),
      put: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
    };
    const bookStore: BookStore = {
      kind: "local",
      list: vi.fn(async () => ({ books: [], skipped: 0 })),
      put: vi.fn(async () => {}),
      remove: vi.fn(async () => {}),
    };
    const provenanceStore: ProvenanceStore = {
      kind: "local",
      load: vi.fn(async () => emptyProvenance()),
      commit: vi.fn(async () => emptyProvenance()),
    };
    render(
      <MemoryRouter>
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
    const user = userEvent.setup();
    await user.click(
      await screen.findByRole("button", { name: "New document options" }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Import Markdown" }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.upload(
      within(dialog).getByLabelText("Choose files"),
      md("essay.md", "---\ndate: 2019-11-06\n---\nWords."),
    );
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(notesStore.put).not.toHaveBeenCalled();
    expect(notesStore.remove).not.toHaveBeenCalled();
    expect(conversationStore.put).not.toHaveBeenCalled();
    expect(conversationStore.remove).not.toHaveBeenCalled();
    expect(bookStore.put).not.toHaveBeenCalled();
    expect(bookStore.remove).not.toHaveBeenCalled();
    expect(provenanceStore.commit).not.toHaveBeenCalled();
    expect(
      document.activeElement?.classList.contains("new-note__disclosure"),
    ).toBe(true);
  });

  it("Escape cancels without writing", async () => {
    const h = harness();
    const onClose = renderDialog(h, {
      initialSources: [await src("a.md", "Words")],
    });
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
    expect(h.commit).not.toHaveBeenCalled();
    expect(h.importNotes).not.toHaveBeenCalled();
  });
});

describe("ImportDialog: preview", () => {
  it("renders every status with its reason, and names the destination", async () => {
    const h = harness([note("existing", "Already here.", { title: "copy" })]);
    renderDialog(h, {
      initialSources: [
        await src("dated.md", "---\ndate: 2019-11-06\n---\nAn essay."),
        await src("broken.md", "---\ntitle: X\ndraft: |\n---\nText"),
        await src("private.md", "---\ntags: [no-ask]\n---\nPrivate."),
        await src("copy.md", "Already here."),
        await src("binary.md", new Uint8Array([0xff, 0xfe, 0x00])),
      ],
    });
    const status = (name: string) =>
      within(rowFor(name)).getByText(
        /^(Ready|Needs review|Excluded|Already imported|Cannot read)$/,
      ).textContent;
    expect(status("dated.md")).toBe("Ready");
    expect(status("broken.md")).toBe("Needs review");
    expect(status("private.md")).toBe("Excluded");
    expect(status("copy.md")).toBe("Already imported");
    expect(status("binary.md")).toBe("Cannot read");
    expect(
      within(rowFor("broken.md")).getByText("Metadata needs review"),
    ).toBeTruthy();
    expect(screen.getByText(/destination:/).textContent).toBe(
      "5 selected files → destination: Synthetic essays (local folder)",
    );
    expect(
      screen.getByText(
        "Original files will not be changed. Nothing has been saved yet.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("columnheader", { name: "Source date" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "1 ready and selected · 1 need review · 1 excluded · 1 already imported · 1 cannot read",
      ),
    ).toBeTruthy();
  });

  it("shows an undated source's date as unknown, apart from import time", async () => {
    renderDialog(harness(), {
      initialSources: [await src("fragment.md", "Words")],
    });
    const dateCell = rowFor("fragment.md").cells[2];
    expect(dateCell.textContent).toBe("UnknownImport time kept separately");
  });

  it("selects and deselects rows, and disables Import selected at zero", async () => {
    renderDialog(harness(), {
      initialSources: [await src("a.md", "One"), await src("b.md", "Two")],
    });
    const user = userEvent.setup();
    expect(
      screen.getByRole("button", { name: "Import selected (2)" }),
    ).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: "a.md" }));
    await user.click(screen.getByRole("checkbox", { name: "b.md" }));
    expect(
      (
        screen.getByRole("button", {
          name: "Import selected (0)",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    await user.click(screen.getByRole("checkbox", { name: "b.md" }));
    expect(
      screen.getByRole("button", { name: "Import selected (1)" }),
    ).toBeTruthy();
  });

  it("warns about remote images only when there are some", async () => {
    renderDialog(harness(), {
      initialSources: [await src("a.md", "![x](https://x.test/a.png)")],
    });
    expect(
      screen.getByText(/HTTP\(S\) images may contact external hosts/),
    ).toBeTruthy();
  });

  it("records an owner declaration as such", async () => {
    const h = harness();
    renderDialog(h, { initialSources: [await src("a.md", "Words")] });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Review a.md" }));
    const group = screen.getByRole("group", { name: "Authorship" });
    await user.click(
      within(group).getByRole("radio", { name: "Owner-authored" }),
    );
    expect(within(rowFor("a.md")).getByText("Owner declaration")).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Import selected (1)" }),
    );
    await screen.findByRole("heading", { name: "Import finished" });
    const record = Object.values(h.state.doc.records)[0];
    expect(record.authorship).toMatchObject({
      classification: "owner",
      origin: "owner declaration",
    });
  });

  it("offers Update note, Keep current and Skip for a changed source, defaulting to Skip", async () => {
    const h = harness();
    // Import once, so the next selection is a changed source.
    renderDialog(h, { initialSources: [await src("a.md", "First version")] });
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Import selected (1)" }),
    );
    await screen.findByRole("heading", { name: "Import finished" });
    cleanup();

    renderDialog(h, { initialSources: [await src("a.md", "Second version")] });
    await user.click(screen.getByRole("button", { name: "Review a.md" }));
    const group = screen.getByRole("group", {
      name: "This file changed since you imported it",
    });
    expect(
      (within(group).getByRole("radio", { name: "Skip" }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "Import selected (0)" }),
    ).toBeTruthy();
    await user.click(within(group).getByRole("radio", { name: "Update note" }));
    await user.click(
      screen.getByRole("button", { name: "Import selected (1)" }),
    );
    await screen.findByRole("heading", { name: "Import finished" });
    const updated = h.importNotes.mock.calls[1][0][0];
    expect(updated.id).toBe(h.importNotes.mock.calls[0][0][0].id);
    expect(updated.body).toBe("Second version");
  });

  it("offers only Keep current and Skip when the note is a Markdown file in the folder, and says why", async () => {
    const h = harness();
    renderDialog(h, { initialSources: [await src("a.md", "First version")] });
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Import selected (1)" }),
    );
    await screen.findByRole("heading", { name: "Import finished" });
    cleanup();
    h.state.notes = h.state.notes.map((n) => ({
      ...n,
      source: {
        path: "a.md",
        kind: "markdown",
        titleSource: "file name",
        diagnostics: [],
        metadataLocked: true,
        rawFrontMatter: null,
        revision: "r",
        idOrigin: "registry",
        newline: "lf",
        declaredAuthorship: null,
        text: n.body,
      },
    }));

    renderDialog(h, { initialSources: [await src("a.md", "Second version")] });
    const box = within(rowFor("a.md")).getByRole("checkbox", { name: "a.md" });
    expect((box as HTMLInputElement).disabled).toBe(true);
    expect(box.getAttribute("aria-describedby")).toBeTruthy();
    expect(
      document.getElementById(box.getAttribute("aria-describedby")!)
        ?.textContent,
    ).toBe(UPDATE_LOCKED);
    await user.click(screen.getByRole("button", { name: "Review a.md" }));
    const group = screen.getByRole("group", {
      name: "This file changed since you imported it",
      description: UPDATE_LOCKED,
    });
    expect(
      within(group)
        .getAllByRole("radio")
        .map((r) => r.closest("label")?.textContent),
    ).toEqual(["Keep current", "Skip"]);
  });

  it("shows the raw metadata block behind Inspect original", async () => {
    renderDialog(harness(), {
      initialSources: [
        await src("a.md", "---\ntitle: T\nseries: kept raw\n---\nx"),
      ],
    });
    expect(screen.getByText("Inspect original")).toBeTruthy();
    expect(screen.getByText(/series: kept raw/).tagName).toBe("PRE");
  });
});

describe("ImportDialog: report", () => {
  const partial = async () => {
    const h = harness();
    h.failures.set("b", { ok: false, failure: "quota", message: "full" });
    renderDialog(h, {
      initialSources: [await src("a.md", "One"), await src("b.md", "Two")],
    });
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "Import selected (2)" }),
    );
    await screen.findByRole("heading", { name: "Some notes were not saved" });
    return { h, user };
  };

  it("reports saved, skipped and failed per file, never a blanket success", async () => {
    await partial();
    expect(screen.getByText("Saved 1 · Skipped 0 · Failed 1")).toBeTruthy();
    expect(
      screen.getByText(
        "Some notes were not saved. Review failures before retrying.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText("Not saved: there's no storage space left"),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Some notes were not saved" }),
    ).toBe(document.activeElement);
  });

  it("Retry failed files retries only the failures, with the same ids", async () => {
    const { h, user } = await partial();
    const failedId = h.importNotes.mock.calls[0][0][1].id;
    h.failures.clear();
    await user.click(
      screen.getByRole("button", { name: "Retry failed files" }),
    );
    await screen.findByRole("heading", { name: "Import finished" });
    expect(h.importNotes.mock.calls[1][0].map((n) => n.id)).toEqual([failedId]);
    expect(h.state.notes).toHaveLength(2);
    expect(
      screen.queryByRole("button", { name: "Retry failed files" }),
    ).toBeNull();
  });

  it("Close import dismisses the report and keeps what was saved", async () => {
    const { h, user } = await partial();
    await user.click(screen.getByRole("button", { name: "Close import" }));
    expect(h.state.notes.map((n) => n.body)).toEqual(["One"]);
  });

  it("announces the result politely", async () => {
    await partial();
    expect(screen.getByRole("status").textContent).toBe(
      "Some notes were not saved. Saved 1, skipped 0, failed 1.",
    );
  });
});

describe("ImportDialog: choosing files", () => {
  it("counts files in a folder that aren't Markdown instead of reading them", async () => {
    renderDialog(harness());
    const user = userEvent.setup({ applyAccept: false });
    await user.upload(screen.getByLabelText("Choose a folder"), [
      new File(["x"], "photo.jpg"),
      new File([".DS"], ".DS_Store"),
    ]);
    expect(
      await screen.findByText(
        "No Markdown files found. 2 other files ignored.",
        { selector: "p.import-dialog__muted" },
      ),
    ).toBeTruthy();
  });

  it("reads picked files into a preview", async () => {
    renderDialog(harness());
    await userEvent.upload(screen.getByLabelText("Choose files"), [
      md("one.md", "One"),
      md("two.md", "Two"),
    ]);
    expect(await screen.findByRole("table")).toBeTruthy();
    expect(rowFor("two.md")).toBeTruthy();
  });
});
