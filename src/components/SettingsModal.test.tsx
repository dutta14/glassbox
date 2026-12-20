import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SettingsModal } from "./SettingsModal";
import { createMemoryFs } from "../test/memoryFs";
import type { WorkspaceIdentityProps } from "./WorkspaceIdentityForm";

const setup = (overrides = {}) => {
  const props = {
    open: true,
    folderState: "connected" as const,
    folderName: "glassbox-notes",
    connectError: null,
    theme: "dark" as const,
    onConnectFolder: vi.fn(),
    onReconnectFolder: vi.fn(),
    onDisconnectFolder: vi.fn(),
    onToggleTheme: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  render(<SettingsModal {...props} />);
  return props;
};

describe("SettingsModal", () => {
  it("renders nothing while closed", () => {
    setup({ open: false });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("is a modal dialog named Settings", () => {
    setup();

    const dialog = screen.getByRole("dialog", { name: "Settings" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
  });

  it("holds both of the settings the rail used to keep loose in its foot", () => {
    setup();

    expect(screen.getByText("Where notes are kept")).toBeInTheDocument();
    expect(screen.getByText("Appearance")).toBeInTheDocument();
  });

  it("closes on the close button", async () => {
    const user = userEvent.setup();
    const props = setup();

    await user.click(screen.getByRole("button", { name: "Close settings" }));

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape", async () => {
    const user = userEvent.setup();
    const props = setup();

    await user.keyboard("{Escape}");

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  /**
   * Typing into a setting must not dismiss the dialog, and neither must any
   * key that is simply not Escape.
   */
  it("stays open on other keys", async () => {
    const user = userEvent.setup();
    const props = setup();

    await user.keyboard("a{ArrowDown}{ArrowUp}");

    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("closes when the backdrop is pressed", async () => {
    const user = userEvent.setup();
    const props = setup();

    const backdrop = document.querySelector(".settings-backdrop");
    await user.click(backdrop as Element);

    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  /**
   * A press that starts inside the dialog and drifts onto the backdrop, which
   * is what selecting text does, must not be read as dismissing it.
   */
  it("stays open when a press starts inside the dialog", async () => {
    const user = userEvent.setup();
    const props = setup();

    await user.click(screen.getByRole("dialog"));

    expect(props.onClose).not.toHaveBeenCalled();
  });

  it("moves focus into the dialog when it opens", () => {
    setup();

    expect(
      screen.getByRole("button", { name: "Close settings" }),
    ).toHaveFocus();
  });

  it("makes the rest of the app inert so focus cannot wander behind it", () => {
    const root = document.createElement("div");
    root.id = "root";
    document.body.appendChild(root);

    setup();

    expect(root).toHaveAttribute("inert");
    root.remove();
  });

  it("wraps focus from the last control back to the first", async () => {
    const user = userEvent.setup();
    setup();

    const close = screen.getByRole("button", { name: "Close settings" });
    // The index section loads lazily and holds the last control.
    const last = await screen.findByText("Edit excluded prefixes");
    last.focus();

    await user.tab();

    expect(close).toHaveFocus();
  });

  it("wraps focus backwards from the first control to the last", async () => {
    const user = userEvent.setup();
    setup();

    const last = await screen.findByText("Edit excluded prefixes");
    screen.getByRole("button", { name: "Close settings" }).focus();

    await user.tab({ shift: true });

    expect(last).toHaveFocus();
  });

  it("wraps focus from the last control of an opened disclosure", async () => {
    const user = userEvent.setup();
    setup();

    await user.click(await screen.findByText("Edit excluded prefixes"));
    screen.getByRole("button", { name: "Save" }).focus();
    await user.tab();

    expect(
      screen.getByRole("button", { name: "Close settings" }),
    ).toHaveFocus();
  });

  it("passes the theme through to the appearance control", () => {
    setup({ theme: "light" });

    expect(screen.getByRole("button", { name: "Light" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("passes folder actions through to the storage control", async () => {
    const user = userEvent.setup();
    const props = setup();

    await user.click(screen.getByRole("button", { name: "Disconnect" }));

    expect(props.onDisconnectFolder).toHaveBeenCalledTimes(1);
  });

  // Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (D8, D9)
  describe("workspace identity", () => {
    const identityFor = (): WorkspaceIdentityProps => {
      const fs = createMemoryFs("field-notebook");
      fs.seed(
        ".glassbox/workspace.json",
        JSON.stringify({
          schema: 1,
          workspaceId: "ws-field",
          name: "Field notebook",
          createdAt: "2026-03-01T10:00:00.000Z",
        }),
      );
      return {
        kind: "folder",
        target: {
          root: fs.root,
          scope: { workspaceId: "ws-field", generation: 1 },
          entryId: "entry-1",
          folderName: "field-notebook",
          isCurrent: () => true,
        },
        pending: null,
        access: "readwrite",
        readOnlyReason: "",
        workspaceName: "Field notebook",
        onSaved: vi.fn(),
        onAccessLost: vi.fn(),
        onReconnect: vi.fn(),
      };
    };

    const dirtySetup = async () => {
      const user = userEvent.setup();
      const props = setup({ identity: identityFor() });
      await user.type(
        await screen.findByRole("textbox", { name: "Tagline (optional)" }),
        "Kept daily",
      );
      return { user, props };
    };

    const decision = () =>
      screen.queryByRole("heading", { name: "Save your identity changes?" });

    it("asks before Reconnect in Where notes are kept with unsaved identity changes", async () => {
      const user = userEvent.setup();
      const props = setup({
        folderState: "needs-reconnect",
        identity: { ...identityFor(), access: "read" },
      });
      await user.type(
        await screen.findByRole("textbox", { name: "Tagline (optional)" }),
        "Kept daily",
      );

      await user.click(screen.getByRole("button", { name: "Reconnect" }));

      expect(props.onReconnectFolder).not.toHaveBeenCalled();
      expect(decision()).toHaveFocus();
      await user.click(screen.getByRole("button", { name: "Discard changes" }));
      expect(props.onReconnectFolder).toHaveBeenCalledTimes(1);
    });

    it("puts the identity first and About Glassbox last", async () => {
      setup({ identity: identityFor() });
      await screen.findByRole("textbox", { name: "Workspace name" });

      const headings = screen
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent);
      expect(headings).toEqual([
        "Workspace identity",
        "Where notes are kept",
        "Appearance",
        "Index",
        "About Glassbox",
      ]);
      expect(
        screen.getByText(/Glassbox is a local-first Markdown notebook\./),
      ).toBeInTheDocument();
    });

    it("closes at once while the identity is unchanged", async () => {
      const user = userEvent.setup();
      const props = setup({ identity: identityFor() });
      await screen.findByRole("textbox", { name: "Workspace name" });

      await user.click(screen.getByRole("button", { name: "Close settings" }));

      expect(props.onClose).toHaveBeenCalledTimes(1);
    });

    it("asks before closing with unsaved identity changes", async () => {
      const { user, props } = await dirtySetup();

      await user.click(screen.getByRole("button", { name: "Close settings" }));

      expect(decision()).toHaveFocus();
      expect(props.onClose).not.toHaveBeenCalled();
    });

    it("asks on Escape, and a second Escape keeps editing instead of closing", async () => {
      const { user, props } = await dirtySetup();

      await user.keyboard("{Escape}");
      expect(decision()).toBeInTheDocument();
      await user.keyboard("{Escape}");

      expect(decision()).not.toBeInTheDocument();
      expect(props.onClose).not.toHaveBeenCalled();
      expect(
        screen.getByRole("dialog", { name: "Settings" }),
      ).toBeInTheDocument();
    });

    it("asks on a backdrop press", async () => {
      const { user, props } = await dirtySetup();

      await user.pointer({
        keys: "[MouseLeft>]",
        target: document.querySelector(".settings-backdrop")!,
      });

      expect(decision()).toBeInTheDocument();
      expect(props.onClose).not.toHaveBeenCalled();
    });

    it("asks before Disconnect switches away, and discarding goes on with it", async () => {
      const { user, props } = await dirtySetup();

      await user.click(screen.getByRole("button", { name: "Disconnect" }));
      expect(props.onDisconnectFolder).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Discard changes" }));

      expect(props.onDisconnectFolder).toHaveBeenCalledTimes(1);
    });

    it("asks before Change opens another folder", async () => {
      const { user, props } = await dirtySetup();

      await user.click(screen.getByRole("button", { name: "Change" }));

      expect(decision()).toBeInTheDocument();
      expect(props.onConnectFolder).not.toHaveBeenCalled();
    });

    it("returns focus to Close after Keep editing", async () => {
      const { user } = await dirtySetup();
      await user.click(screen.getByRole("button", { name: "Close settings" }));

      await user.click(screen.getByRole("button", { name: "Keep editing" }));

      expect(
        screen.getByRole("button", { name: "Close settings" }),
      ).toHaveFocus();
    });
  });
});
