// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (criterion 10, save status)
import { afterEach, describe, expect, it } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AppReady } from "./App";
import { note } from "./test/workspaceFixtures";
import type { Note } from "./types";
import type { BookStore, ConversationStore, NotesStore } from "./storage/types";

/* The status line in the editor has to report what the store actually
   acknowledged: pending, in flight, stored, or refused. */

interface Controlled {
  store: NotesStore;
  puts: Note[];
  releaseWrite: () => void;
  holdWrites: () => void;
  failWrites: (failing: boolean) => void;
}

const controlledStore = (initial: Note[]): Controlled => {
  const disk = new Map(initial.map((n) => [n.id, n]));
  const puts: Note[] = [];
  let failing = false;
  let hold = false;
  let waiting: Array<() => void> = [];
  return {
    puts,
    releaseWrite: () => {
      hold = false;
      waiting.forEach((resolve) => resolve());
      waiting = [];
    },
    holdWrites: () => {
      hold = true;
    },
    failWrites: (value) => {
      failing = value;
    },
    store: {
      kind: "local",
      label: "test",
      isAvailable: () => true,
      list: async () => [...disk.values()],
      async put(next) {
        puts.push(next);
        if (hold) await new Promise<void>((resolve) => waiting.push(resolve));
        if (failing) throw new Error("The disk is full");
        disk.set(next.id, next);
      },
      async remove(id) {
        disk.delete(id);
      },
    },
  };
};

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

const renderEditor = (controlled: Controlled, at = "/note/n1") =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <AppReady
        store={controlled.store}
        conversationStore={emptyChats()}
        bookStore={emptyBooks()}
        folderState="disconnected"
        folderName={null}
        connectError={null}
        onConnect={() => {}}
        onReconnect={() => {}}
        onDisconnect={() => {}}
      />
    </MemoryRouter>,
  );

const openEditorFor = async (
  user: ReturnType<typeof userEvent.setup>,
  title: string,
): Promise<HTMLElement> => {
  await screen.findByRole("region", { name: "Posts" });
  await user.click(screen.getByRole("link", { name: `Edit ${title}` }));
  return screen.findByRole("region", { name: "Note editor" });
};

const status = (editor: HTMLElement): string =>
  within(editor).getByRole("status").textContent ?? "";

const posts = () => [
  note("n1", "First post", "A first line."),
  note("n2", "Second post", "A second line."),
];

describe("the save status in the editor", () => {
  afterEach(() => {
    localStorage.clear();
  });

  it("moves from Unsaved changes to Saving… to Saved as the store acknowledges the write", async () => {
    const controlled = controlledStore(posts());
    const user = userEvent.setup();
    renderEditor(controlled);
    const editor = await openEditorFor(user, "First post");

    controlled.holdWrites();
    await user.type(within(editor).getByLabelText("Note body"), " More.");
    expect(status(editor)).toBe("Unsaved changes");

    await waitFor(() => expect(status(editor)).toBe("Saving…"), {
      timeout: 3000,
    });
    expect(controlled.puts).toHaveLength(1);

    controlled.releaseWrite();
    await waitFor(() => expect(status(editor)).toBe("Saved"), {
      timeout: 3000,
    });
    expect(controlled.puts.at(-1)?.body).toBe("A first line. More.");
  });

  it("says Save failed with a retry when the store refuses, keeps the text on screen, and says Saved after a successful retry", async () => {
    const controlled = controlledStore(posts());
    controlled.failWrites(true);
    const user = userEvent.setup();
    renderEditor(controlled);
    const editor = await openEditorFor(user, "First post");

    await user.type(within(editor).getByLabelText("Note body"), " Kept.");
    await waitFor(() => expect(status(editor)).toBe("Save failed"), {
      timeout: 3000,
    });
    expect(within(editor).getByLabelText("Note body")).toHaveValue(
      "A first line. Kept.",
    );

    controlled.failWrites(false);
    await user.click(
      within(editor).getByRole("button", { name: "Try saving again" }),
    );
    await waitFor(() => expect(status(editor)).toBe("Saved"), {
      timeout: 3000,
    });
    expect(
      within(editor).queryByRole("button", { name: "Try saving again" }),
    ).toBeNull();
    expect(controlled.puts.at(-1)?.body).toBe("A first line. Kept.");
  });

  it("still says Save failed on a note after the writer opens another note and comes back", async () => {
    const controlled = controlledStore(posts());
    controlled.failWrites(true);
    const user = userEvent.setup();
    renderEditor(controlled);
    const editor = await openEditorFor(user, "First post");

    await user.type(within(editor).getByLabelText("Note body"), " Lost.");
    await waitFor(() => expect(status(editor)).toBe("Save failed"), {
      timeout: 3000,
    });

    await user.keyboard("{Escape}");
    await screen.findByRole("region", { name: "Posts" });
    await user.click(screen.getByRole("link", { name: "Edit Second post" }));
    const second = await screen.findByRole("region", { name: "Note editor" });
    expect(within(second).getByLabelText("Note title")).toHaveValue(
      "Second post",
    );
    expect(status(second)).not.toBe("Save failed");

    await user.keyboard("{Escape}");
    await screen.findByRole("region", { name: "Posts" });
    await user.click(screen.getByRole("link", { name: "Edit First post" }));
    const back = await screen.findByRole("region", { name: "Note editor" });

    expect(within(back).getByLabelText("Note body")).toHaveValue(
      "A first line. Lost.",
    );
    expect(status(back)).toBe("Save failed");
    expect(
      within(back).getByRole("button", { name: "Try saving again" }),
    ).toBeInTheDocument();
  });
});
