// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, item 6)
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

const setup = (overrides: Partial<AdoptionReviewProps> = {}) => {
  const handlers = {
    onDecide: vi.fn(),
    onResolve: vi.fn(),
    onChooseBackup: vi.fn(),
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
    onResume: vi.fn(),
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
