// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, items 1 and 3)
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FolderUnavailable } from "./FolderUnavailable";
import { FolderProblemPanel } from "./FolderProblemPanel";
import type { FolderProblem } from "../workspace/flow";

describe("FolderUnavailable", () => {
  const setup = (
    overrides: Partial<Parameters<typeof FolderUnavailable>[0]> = {},
  ) => {
    const handlers = {
      onReconnect: vi.fn(),
      onChooseAnother: vi.fn(),
      onOpenBrowserOnly: vi.fn(),
    };
    render(
      <FolderUnavailable
        reason="needs-reconnect"
        folderName="Archive"
        canChooseFolder
        error={null}
        {...handlers}
        {...overrides}
      />,
    );
    return handlers;
  };

  it("offers the three ways forward and focuses the heading", async () => {
    const { onReconnect, onChooseAnother, onOpenBrowserOnly } = setup();

    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: "Reconnect your folder" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Reconnect folder" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Choose another folder" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Open Browser-only workspace" }),
    );

    expect(onReconnect).toHaveBeenCalledOnce();
    expect(onChooseAnother).toHaveBeenCalledOnce();
    expect(onOpenBrowserOnly).toHaveBeenCalledOnce();
  });

  it("says the folder is missing, not merely locked, when it was deleted", () => {
    setup({ reason: "missing" });

    expect(
      screen.getByRole("heading", { name: "Reconnect your folder" }),
    ).toBeTruthy();
    expect(screen.getByText(/was moved or deleted/)).toBeTruthy();
  });

  it("shows a reconnect error as an alert", () => {
    setup({ error: "Write access to the folder was not granted." });

    expect(screen.getByRole("alert").textContent).toContain(
      "Write access to the folder was not granted.",
    );
  });

  it("offers no folder buttons where the browser cannot open folders", () => {
    setup({ canChooseFolder: false, reason: "disconnected", folderName: null });

    expect(screen.queryByRole("button", { name: /folder/i })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Open Browser-only workspace" }),
    ).toBeTruthy();
  });
});

describe("FolderProblemPanel", () => {
  const problem: FolderProblem = {
    subject: "manifest",
    kind: "malformed",
    folderName: "Archive",
    message:
      'The workspace file in "Archive" could not be read. Glassbox did not open the folder and did not change it. Restore the file from a backup or choose another folder.',
    detail: ".glassbox/workspace.json is not valid JSON.",
  };

  it("leads with the recovery sentence as an alert and keeps technical detail behind a disclosure", () => {
    render(
      <FolderProblemPanel
        problem={problem}
        canChooseFolder
        onKeepCurrent={null}
        onTryAgain={() => {}}
        onChooseAnother={() => {}}
        onOpenBrowserOnly={() => {}}
      />,
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "Restore the file from a backup or choose another folder.",
    );
    const disclosure = screen
      .getByText("Show technical details")
      .closest("details");
    expect(disclosure?.open).toBe(false);
    expect(disclosure?.textContent).toContain("is not valid JSON");
  });

  it("returns to the open workspace only when there is one", async () => {
    const onKeepCurrent = vi.fn();
    render(
      <FolderProblemPanel
        problem={problem}
        canChooseFolder
        onKeepCurrent={onKeepCurrent}
        onTryAgain={() => {}}
        onChooseAnother={() => {}}
        onOpenBrowserOnly={null}
      />,
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Keep the current workspace" }),
    );

    expect(onKeepCurrent).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole("button", { name: "Open Browser-only workspace" }),
    ).toBeNull();
  });
});
