// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, item 6)
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AdoptionReview, type AdoptionReviewProps } from "./AdoptionReview";
import {
  browserCollectionsInventory,
  browserNotesInventory,
  emptyBrowserInventory,
  folderInventory,
  reviewProps,
} from "../test/adoptionFixtures";

const handlersFor = () => ({
  onDecide: vi.fn(),
  onResolve: vi.fn(),
  onChooseBackup: vi.fn(),
  onConfirm: vi.fn(),
  onCancel: vi.fn(),
  onResume: vi.fn(),
  onDiscard: vi.fn(),
  onOpenWorkspace: vi.fn(),
});

const setup = (overrides: Partial<AdoptionReviewProps> = {}) => {
  const handlers = {
    onDecide: vi.fn(),
    onResolve: vi.fn(),
    onChooseBackup: vi.fn(),
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
    onResume: vi.fn(),
    onDiscard: vi.fn(),
    onOpenWorkspace: vi.fn(),
    onBlockedConfirm: vi.fn(),
  };
  const props: AdoptionReviewProps = {
    ...reviewProps(),
    ...handlers,
    ...overrides,
  };
  const utils = render(<AdoptionReview {...props} />);
  return { ...handlers, ...utils };
};

describe("AdoptionReview", () => {
  it("names the folder and says that opening the screen writes nothing", () => {
    setup();

    expect(
      screen.getByRole("heading", { level: 1, name: "Set up this workspace" }),
    ).toBeTruthy();
    expect(screen.getByText("Archive")).toBeTruthy();
    expect(
      screen.getByText(/Opening this screen writes no note files/),
    ).toBeTruthy();
    expect(screen.getByText("Not adopted")).toBeTruthy();
  });

  it("moves focus to the heading when it opens", () => {
    setup();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1 }),
    );
  });

  it("offers each browser source with data as a radio group of three choices, none preselected", () => {
    setup();

    const group = screen.getByRole("group", {
      name: "Where do the browser notes belong?",
    });
    const choices = within(group).getAllByRole("radio");

    expect(
      choices.map((c) => (c.parentElement as HTMLElement).textContent),
    ).toEqual(["This workspace", "Export for later", "Leave untouched"]);
    expect(choices.some((c) => (c as HTMLInputElement).checked)).toBe(false);
    expect(within(group).getByText("Needs your decision")).toBeTruthy();
  });

  it("reports a decision through onDecide", async () => {
    const { onDecide } = setup();

    await userEvent.click(
      within(
        screen.getByRole("group", {
          name: "Where do the browser notes belong?",
        }),
      ).getByRole("radio", { name: "Export for later" }),
    );

    expect(onDecide).toHaveBeenCalledWith("browser-notes", "export");
  });

  it("shows a source with nothing in it as having nothing to decide", () => {
    setup();

    expect(
      screen.queryByRole("group", {
        name: "Where do the browser conversations belong?",
      }),
    ).toBeNull();
    expect(screen.getByText("Nothing to decide")).toBeTruthy();
  });

  it("states the unresolved-decision warning in the mockup's words", () => {
    setup();

    expect(
      screen.getByText(/One ownership decision is unresolved\./),
    ).toBeTruthy();
    expect(
      screen.getByText(/Nothing will be combined automatically\./),
    ).toBeTruthy();
  });

  describe("the primary action", () => {
    it("is aria-disabled, not disabled, and explains why", () => {
      setup();

      const button = screen.getByRole("button", {
        name: "Create backup and adopt",
      });

      expect(button.hasAttribute("disabled")).toBe(false);
      expect(button.getAttribute("aria-disabled")).toBe("true");
      const reason = document.getElementById(
        button.getAttribute("aria-describedby") ?? "",
      );
      expect(reason?.textContent).toMatch(
        /unavailable until you choose what happens to each browser source that holds data, choose a backup location/,
      );
    });

    it("does not adopt when pressed while blocked, and tells the live region why", async () => {
      const { onConfirm, onBlockedConfirm } = setup();

      await userEvent.click(
        screen.getByRole("button", { name: "Create backup and adopt" }),
      );

      expect(onConfirm).not.toHaveBeenCalled();
      expect(onBlockedConfirm).toHaveBeenCalledOnce();
    });

    it("adopts once nothing blocks it", async () => {
      const { onConfirm } = setup({
        blocks: [],
        decisions: { "browser-notes": "adopt", "browser-collections": "leave" },
        backupLocation: "Backups",
      });

      const button = screen.getByRole("button", {
        name: "Create backup and adopt",
      });
      expect(button.getAttribute("aria-disabled")).toBe("false");
      await userEvent.click(button);

      expect(onConfirm).toHaveBeenCalledOnce();
    });
  });

  describe("backup", () => {
    it("starts with no backup selected and opens the chooser on request", async () => {
      const { onChooseBackup } = setup();

      expect(
        screen.getByText("No backup selected. Nothing verified yet."),
      ).toBeTruthy();
      await userEvent.click(
        screen.getByRole("button", { name: "Choose backup location" }),
      );

      expect(onChooseBackup).toHaveBeenCalledOnce();
    });

    it("shows a backup error as an alert, with its recovery sentence", () => {
      setup({
        backupError:
          "The backup folder is the workspace folder. Choose a different folder for the backup.",
      });

      expect(screen.getByRole("alert").textContent).toContain(
        "Choose a different folder for the backup.",
      );
    });
  });

  describe("conflicts", () => {
    const conflict = {
      id: "note:b1",
      noteId: "b1",
      kind: "note" as const,
      between: ["folder" as const, "browser-notes" as const],
    };

    it("asks only about records in a source that is being adopted", () => {
      setup({ conflicts: [conflict], decisions: { "browser-notes": "leave" } });

      expect(screen.queryByText("Records in both places")).toBeNull();
    });

    it("offers keep-the-folder's-copy and keep-both, and reports the choice", async () => {
      const { onResolve } = setup({
        conflicts: [conflict],
        decisions: { "browser-notes": "adopt" },
        inventories: [
          folderInventory(),
          browserNotesInventory(),
          emptyBrowserInventory("browser-collections", "Browser collections"),
          emptyBrowserInventory(
            "browser-conversations",
            "Browser conversations",
          ),
        ],
      });

      await userEvent.click(
        screen.getByRole("radio", {
          name: "Keep both (browser copy gets a new id)",
        }),
      );

      expect(
        screen.getByRole("radio", { name: "Keep the folder\u2019s copy" }),
      ).toBeTruthy();
      expect(onResolve).toHaveBeenCalledWith("note:b1", "keep-both");
    });
  });

  describe("source details", () => {
    it("lists records that cannot be read and unresolved references by name", () => {
      setup({
        inventories: [
          folderInventory(),
          browserNotesInventory({
            corrupt: [
              {
                sourceId: "browser-notes",
                path: "glassbox.notes.v1[2]",
                reason: "The record has no id.",
              },
            ],
          }),
          browserCollectionsInventory([
            {
              sourceId: "browser-collections",
              fromKind: "collection",
              fromId: "c1",
              missingNoteId: "gone",
              where: "chapterIds[1]",
            },
          ]),
          emptyBrowserInventory(
            "browser-conversations",
            "Browser conversations",
          ),
        ],
      });

      const details = screen
        .getByText("Review missing references & source details")
        .closest("details") as HTMLElement;

      expect(details.textContent).toContain(
        "glassbox.notes.v1[2]: The record has no id.",
      );
      expect(details.textContent).toContain(
        'collection "Essays" points at note gone (chapterIds[1])',
      );
    });
  });

  describe("while it runs", () => {
    it("keeps the button in place, announces progress politely and locks the choices", () => {
      setup({
        phase: "running",
        blocks: [],
        decisions: { "browser-notes": "adopt" },
        progress: "Creating the backup\u2026",
      });

      const button = screen.getByRole("button", { name: "Adopting\u2026" });
      expect(button.getAttribute("aria-disabled")).toBe("true");
      const statuses = screen.getAllByRole("status");
      expect(
        statuses.some((s) => s.textContent === "Creating the backup\u2026"),
      ).toBe(true);
    });
  });

  describe("when adoption pauses", () => {
    const failure = {
      message:
        "The folder stopped accepting writes. Check disk space, then resume.",
      remaining: [{ id: "op1", label: "note Reading list", error: "quota" }],
    };

    it("alerts with what happened, names what is left and says originals are kept", () => {
      setup({ phase: "paused", failure, blocks: [] });

      const alert = screen.getByRole("alert");
      expect(alert.textContent).toContain(
        "Adoption paused. Your original sources have not been removed.",
      );
      expect(alert.textContent).toContain("note Reading list (quota)");
      expect(document.activeElement).toBe(alert);
    });

    it("resumes and cancels through their own buttons", async () => {
      const { onResume, onCancel } = setup({
        phase: "paused",
        failure,
        blocks: [],
      });

      await userEvent.click(
        screen.getByRole("button", { name: "Resume adoption" }),
      );
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));

      expect(onResume).toHaveBeenCalledOnce();
      expect(onCancel).toHaveBeenCalledOnce();
    });
  });

  describe("when it is complete", () => {
    it("confirms the workspace is ready, with the accounting, and opens it", async () => {
      const { onOpenWorkspace } = setup({
        phase: "complete",
        blocks: [],
        accounting: { adopted: 3, deferred: 1, blocked: 0 },
      });

      const status = screen
        .getAllByRole("status")
        .find((s) => s.textContent?.includes("Workspace ready."));
      expect(status?.textContent).toContain("Original sources were kept.");
      expect(status?.textContent).toContain(
        "3 adopted, 1 left for later, 0 not adopted.",
      );
      expect(document.activeElement).toBe(status);
      await userEvent.click(
        screen.getByRole("button", { name: "Open workspace" }),
      );
      expect(onOpenWorkspace).toHaveBeenCalledOnce();
    });
  });

  describe("open-only mode", () => {
    it("asks for no backup and opens the workspace directly", async () => {
      const { onOpenWorkspace, onConfirm } = setup({
        mode: "open-only",
        blocks: [],
        decisions: { "browser-notes": "leave", "browser-collections": "leave" },
      });

      expect(
        screen.queryByRole("button", { name: "Choose backup location" }),
      ).toBeNull();
      await userEvent.click(
        screen.getByRole("button", { name: "Open workspace" }),
      );

      expect(onOpenWorkspace).toHaveBeenCalledOnce();
      expect(onConfirm).not.toHaveBeenCalled();
    });
  });
});

/* Criterion 12: everything below is done with the keyboard alone. */
describe("AdoptionReview by keyboard", () => {
  const labelOf = (el: Element | null): string => {
    if (!el) return "(nothing)";
    if (el instanceof HTMLInputElement && el.type === "radio") {
      return `radio: ${el.parentElement?.textContent ?? ""}`;
    }
    return el.textContent ?? "";
  };

  const tabStops = async (
    user: ReturnType<typeof userEvent.setup>,
    until: string,
  ): Promise<string[]> => {
    const stops: string[] = [];
    for (let i = 0; i < 30; i += 1) {
      await user.tab();
      const stop = labelOf(document.activeElement);
      stops.push(stop);
      if (stop === until) return stops;
    }
    throw new Error(`Never reached "${until}". Visited: ${stops.join(" | ")}`);
  };

  it("starts at the heading and tabs through decisions, details, backup, Cancel, then the primary action", async () => {
    const user = userEvent.setup();
    setup();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1 }),
    );

    const stops = await tabStops(user, "Create backup and adopt");

    expect(stops).toEqual([
      "radio: This workspace",
      "radio: This workspace",
      "Review missing references & source details",
      "Choose backup location",
      "Cancel",
      "Create backup and adopt",
    ]);
  });

  it("keeps the blocked primary action in the tab order", async () => {
    const user = userEvent.setup();
    setup();

    await tabStops(user, "Create backup and adopt");

    expect(document.activeElement?.getAttribute("aria-disabled")).toBe("true");
  });

  it("chooses a source's ownership with the arrow keys, one radio at a time", async () => {
    const user = userEvent.setup();
    const { onDecide } = setup();
    await user.tab();
    expect(labelOf(document.activeElement)).toBe("radio: This workspace");

    await user.keyboard("{ArrowDown}");
    expect(onDecide).toHaveBeenLastCalledWith("browser-notes", "export");
    expect(labelOf(document.activeElement)).toBe("radio: Export for later");

    await user.keyboard("{ArrowDown}");
    expect(onDecide).toHaveBeenLastCalledWith("browser-notes", "leave");

    await user.keyboard("{ArrowUp}");
    expect(onDecide).toHaveBeenLastCalledWith("browser-notes", "export");
    expect(onDecide).toHaveBeenCalledTimes(3);
  });

  it("chooses a focused radio with the space bar", async () => {
    const user = userEvent.setup();
    const { onDecide } = setup();
    await user.tab();

    await user.keyboard(" ");

    expect(onDecide).toHaveBeenCalledWith("browser-notes", "adopt");
  });

  it("does not adopt on Enter or Space while blocked, and asks the live region to say why", async () => {
    const user = userEvent.setup();
    const { onConfirm, onBlockedConfirm } = setup();
    await tabStops(user, "Create backup and adopt");

    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(onConfirm).not.toHaveBeenCalled();
    expect(onBlockedConfirm).toHaveBeenCalledTimes(2);
    const button = document.activeElement as HTMLElement;
    expect(
      document.getElementById(button.getAttribute("aria-describedby") ?? "")
        ?.textContent,
    ).toMatch(/is unavailable until you/);
  });

  it("adopts on Enter once nothing blocks it", async () => {
    const user = userEvent.setup();
    const { onConfirm } = setup({
      blocks: [],
      decisions: { "browser-notes": "adopt", "browser-collections": "leave" },
      backupLocation: "Backups",
    });
    await tabStops(user, "Create backup and adopt");

    await user.keyboard("{Enter}");

    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("cancels from the keyboard without adopting", async () => {
    const user = userEvent.setup();
    const { onCancel, onConfirm } = setup();
    await tabStops(user, "Cancel");

    await user.keyboard("{Enter}");

    expect(onCancel).toHaveBeenCalledOnce();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("opens the conflict choices to the keyboard, one radio group per conflict", async () => {
    const user = userEvent.setup();
    const { onResolve } = setup({
      decisions: { "browser-notes": "adopt" },
      conflicts: [
        {
          id: "note:f1",
          kind: "note",
          noteId: "f1",
          between: ["folder", "browser-notes"],
        },
      ],
    });
    const group = screen.getByRole("group", {
      name: /The folder already has note "On walking"/,
    });

    await tabStops(user, "radio: Keep the folder\u2019s copy");
    await user.keyboard("{ArrowDown}");

    expect(within(group).getAllByRole("radio")).toHaveLength(2);
    expect(onResolve).toHaveBeenCalledWith("note:f1", "keep-both");
  });

  describe("when a save or the adoption fails", () => {
    const failure = {
      message: "The folder stopped accepting writes. Check disk space.",
      remaining: [{ id: "op1", label: "note Reading list", error: "quota" }],
    };

    it("moves focus to the error summary when a running adoption pauses, and keeps it there", async () => {
      const user = userEvent.setup();
      const props: AdoptionReviewProps = {
        ...reviewProps({
          phase: "running",
          blocks: [],
          decisions: { "browser-notes": "adopt" },
          progress: "Adopting\u2026",
        }),
        onDecide: vi.fn(),
        onResolve: vi.fn(),
        onChooseBackup: vi.fn(),
        onConfirm: vi.fn(),
        onCancel: vi.fn(),
        onResume: vi.fn(),
        onDiscard: vi.fn(),
        onOpenWorkspace: vi.fn(),
      };
      const { rerender } = render(<AdoptionReview {...props} />);
      await tabStops(user, "Adopting\u2026");

      rerender(<AdoptionReview {...props} phase="paused" failure={failure} />);
      const alert = screen.getByRole("alert");
      expect(document.activeElement).toBe(alert);

      rerender(
        <AdoptionReview
          {...props}
          phase="paused"
          failure={failure}
          progress="Resume checked 3 files."
        />,
      );
      expect(document.activeElement).toBe(alert);
    });

    it("keeps keyboard focus on the same button when Resume is pressed and the run starts", async () => {
      const user = userEvent.setup();
      const Harness = () => {
        const [phase, setPhase] =
          useState<AdoptionReviewProps["phase"]>("paused");
        return (
          <AdoptionReview
            {...reviewProps()}
            {...handlersFor()}
            phase={phase}
            failure={phase === "paused" ? failure : null}
            blocks={[]}
            onResume={() => setPhase("running")}
          />
        );
      };
      render(<Harness />);
      const resume = screen.getByRole("button", { name: "Resume adoption" });
      resume.focus();

      await user.keyboard("{Enter}");

      expect(document.activeElement).not.toBe(document.body);
      expect(document.activeElement).toBe(resume);
      expect(resume.textContent).toBe("Adopting\u2026");
      expect(resume.getAttribute("aria-disabled")).toBe("true");
    });

    it("asks before discarding, moves focus into the question and returns it on Keep", async () => {
      const user = userEvent.setup();
      const { onDiscard } = setup({ phase: "paused", failure, blocks: [] });
      const trigger = screen.getByRole("button", {
        name: "Discard this unfinished adoption",
      });

      await user.click(trigger);

      const question = screen.getByRole("group", {
        name: "Discard this unfinished adoption?",
      });
      expect(question.textContent).toMatch(/saves a copy/i);
      expect(question.textContent).toMatch(/not touched/i);
      expect(document.activeElement).toBe(question);
      expect(onDiscard).not.toHaveBeenCalled();

      await user.click(
        screen.getByRole("button", { name: "Keep this adoption" }),
      );

      expect(screen.queryByRole("group", { name: /Discard/ })).toBeNull();
      expect(document.activeElement).toBe(trigger);
      expect(onDiscard).not.toHaveBeenCalled();
    });

    it("discards only after the writer confirms", async () => {
      const user = userEvent.setup();
      const { onDiscard } = setup({ phase: "paused", failure, blocks: [] });

      await user.click(
        screen.getByRole("button", {
          name: "Discard this unfinished adoption",
        }),
      );
      await user.click(
        screen.getByRole("button", { name: "Discard and review again" }),
      );

      expect(onDiscard).toHaveBeenCalledOnce();
    });

    it("does not let the heading take focus from a failure shown on arrival", () => {
      setup({ phase: "paused", failure, blocks: [] });

      expect(document.activeElement).toBe(screen.getByRole("alert"));
      expect(document.activeElement).not.toBe(
        screen.getByRole("heading", { level: 1 }),
      );
    });

    it("reaches Cancel, Review backup, Discard and Resume adoption in that order from the summary", async () => {
      const user = userEvent.setup();
      setup({ phase: "paused", failure, blocks: [] });

      const stops = await tabStops(user, "Resume adoption");

      expect(stops).toEqual([
        "Review backup",
        "Cancel",
        "Review backup",
        "Discard this unfinished adoption",
        "Resume adoption",
      ]);
    });

    it("shows the backup record when Review backup is pressed with Enter, and focuses it", async () => {
      const user = userEvent.setup();
      setup({
        phase: "paused",
        failure,
        blocks: [],
        backupSummary: {
          name: "glassbox-backup-2026-03-01",
          checkedAt: "2026-03-01T10:00:00.000Z",
          fileCount: 4,
        },
      });
      await user.tab();
      await user.tab();
      await user.tab();
      expect(labelOf(document.activeElement)).toBe("Review backup");

      await user.keyboard("{Enter}");

      expect(
        screen.getByText(/Backup glassbox-backup-2026-03-01, checked/),
      ).toBeTruthy();
      expect(document.activeElement?.tagName).toBe("SUMMARY");
    });

    it("resumes from the keyboard", async () => {
      const user = userEvent.setup();
      const { onResume } = setup({ phase: "paused", failure, blocks: [] });
      await tabStops(user, "Resume adoption");

      await user.keyboard("{Enter}");

      expect(onResume).toHaveBeenCalledOnce();
    });
  });
});

describe("AdoptionReview with unusual titles and empty sources", () => {
  const LONG = "L".repeat(400);
  const MARKUP = `<img src=x onerror="alert(1)"> "Quoted" & <b>bold</b>`;

  const withTitle = (title: string): Partial<AdoptionReviewProps> => {
    const folder = folderInventory();
    folder.items[0] = { ...folder.items[0], title };
    return {
      inventories: [folder, browserNotesInventory()],
      decisions: { "browser-notes": "adopt" },
      conflicts: [
        {
          id: "note:f1",
          kind: "note",
          noteId: "f1",
          between: ["folder", "browser-notes"],
        },
      ],
      blocks: [],
    };
  };

  it("names a 400-character title in full in the conflict question and the source details", () => {
    setup(withTitle(LONG));

    expect(
      screen.getByRole("group", {
        name: `The folder already has note "${LONG}"`,
      }),
    ).toBeTruthy();
    expect(
      screen.getAllByText(new RegExp(`"${LONG}", id f1`)).length,
    ).toBeGreaterThan(0);
  });

  it("shows markup in a title as text and creates no elements from it", () => {
    const { container } = setup(withTitle(MARKUP));

    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("b")).toBeNull();
    expect(
      screen.getByRole("group", {
        name: `The folder already has note "${MARKUP}"`,
      }),
    ).toBeTruthy();
  });

  it("falls back to the id when a title is empty", () => {
    setup(withTitle(""));

    expect(
      screen.getByRole("group", { name: "The folder already has note f1" }),
    ).toBeTruthy();
  });

  it("shows right-to-left and emoji titles as written", () => {
    const title =
      "\u05e9\u05dc\u05d5\u05dd \ud83c\udf0a \u0645\u0631\u062d\u0628\u0627";
    setup(withTitle(title));

    expect(
      screen.getByRole("group", {
        name: `The folder already has note "${title}"`,
      }),
    ).toBeTruthy();
  });

  it("asks for no decisions when every source is empty, and only the backup blocks adoption", () => {
    setup({
      inventories: [
        { ...folderInventory(), items: [] },
        browserNotesInventory({ items: [] }),
        emptyBrowserInventory("browser-collections", "Browser collections"),
        emptyBrowserInventory("browser-conversations", "Browser conversations"),
      ],
      blocks: [
        {
          code: "no-backup",
          message: "Choose a backup location before adopting.",
        },
      ],
    });

    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(screen.getAllByText("Nothing to decide")).toHaveLength(3);
    expect(screen.getAllByText("Nothing found")).toHaveLength(4);
    const button = screen.getByRole("button", {
      name: "Create backup and adopt",
    });
    expect(
      document.getElementById(button.getAttribute("aria-describedby") ?? "")
        ?.textContent,
    ).toBe(
      "Create backup and adopt is unavailable until you choose a backup location.",
    );
  });

  it("still asks about a source that has only unreadable records", () => {
    setup({
      inventories: [
        folderInventory(),
        browserNotesInventory({
          items: [],
          corrupt: [
            {
              sourceId: "browser-notes",
              path: "localStorage glassbox.notes.v1[0]",
              reason: "missing title",
            },
          ],
        }),
      ],
    });

    expect(
      screen.getByRole("group", {
        name: "Where do the browser notes belong?",
      }),
    ).toBeTruthy();
    expect(screen.getByText("1 record that cannot be read")).toBeTruthy();
    expect(
      screen.getByText("localStorage glassbox.notes.v1[0]: missing title"),
    ).toBeTruthy();
  });

  it("says a browser source could not be read, rather than empty", () => {
    setup({
      inventories: [
        folderInventory(),
        browserNotesInventory({ items: [], available: false }),
      ],
    });

    expect(screen.getByText("Could not be read")).toBeTruthy();
  });

  it("uses singular wording for one item and one record", () => {
    setup({
      inventories: [
        folderInventory(),
        browserNotesInventory({
          items: [browserNotesInventory().items[0]],
          corrupt: [{ sourceId: "browser-notes", path: "k[1]", reason: "bad" }],
        }),
      ],
    });

    expect(
      screen.getByText("1 note, 1 record that cannot be read"),
    ).toBeTruthy();
  });
});
