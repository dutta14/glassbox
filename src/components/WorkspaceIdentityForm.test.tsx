// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (D7, D8, D9, D11, D12)
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createMemoryFs, domError, type MemoryFs } from "../test/memoryFs";
import type { IdentityTarget } from "../hooks/useStorageBackend";
import WorkspaceIdentityForm, {
  type IdentityLeaveApi,
  type WorkspaceIdentityProps,
} from "./WorkspaceIdentityForm";

const MANIFEST = ".glassbox/workspace.json";
const ID = "ws-field";

const seed = (fs: MemoryFs, extra: Record<string, unknown> = {}) =>
  fs.seed(
    MANIFEST,
    `${JSON.stringify(
      {
        schema: 1,
        workspaceId: ID,
        name: "Field notebook",
        createdAt: "2026-03-01T10:00:00.000Z",
        ...extra,
      },
      null,
      2,
    )}\n`,
  );

const onDisk = (fs: MemoryFs) => JSON.parse(fs.read(MANIFEST) ?? "null");

const setup = async (
  options: {
    manifest?: Record<string, unknown>;
    props?: Partial<WorkspaceIdentityProps>;
    wait?: boolean;
  } = {},
) => {
  const fs = createMemoryFs("field-notebook");
  seed(fs, options.manifest);
  fs.clearMutations();
  const target: IdentityTarget = {
    root: fs.root,
    scope: { workspaceId: ID, generation: 1 },
    entryId: "entry-1",
    folderName: "field-notebook",
    isCurrent: () => true,
  };
  let leave: IdentityLeaveApi | null = null;
  const props = {
    kind: "folder" as const,
    target,
    pending: null,
    access: "readwrite" as const,
    readOnlyReason: "This folder is open read-only.",
    workspaceName: "Field notebook",
    onSaved: vi.fn(),
    onAccessLost: vi.fn(),
    onReconnect: vi.fn(),
    ...options.props,
  };
  const user = userEvent.setup();
  render(
    <WorkspaceIdentityForm
      {...props}
      registerLeave={(api) => {
        leave = api;
      }}
    />,
  );
  if (options.wait !== false) {
    await screen.findByRole("textbox", { name: "Workspace name" });
  }
  return { fs, props, user, leave: () => leave };
};

const nameField = () => screen.getByRole("textbox", { name: "Workspace name" });
const taglineField = () =>
  screen.getByRole("textbox", { name: "Tagline (optional)" });
const saveButton = () => screen.getByRole("button", { name: "Save identity" });

describe("WorkspaceIdentityForm", () => {
  describe("loading", () => {
    it("starts from the identity on disk and tells the masthead about it", async () => {
      const { props, fs } = await setup({
        manifest: { name: "Renamed in another tab", tagline: "Kept daily" },
      });

      expect(nameField()).toHaveValue("Renamed in another tab");
      expect(taglineField()).toHaveValue("Kept daily");
      expect(props.onSaved).toHaveBeenCalledWith(
        { workspaceId: ID, generation: 1 },
        { name: "Renamed in another tab", tagline: "Kept daily" },
      );
      expect(fs.mutations).toEqual([]);
    });

    it("says the file could not be read, and offers no fields, when the manifest is unreadable", async () => {
      const fs = createMemoryFs("field-notebook");
      fs.seed(MANIFEST, "{ not json");
      render(
        <WorkspaceIdentityForm
          kind="folder"
          target={{
            root: fs.root,
            scope: { workspaceId: ID, generation: 1 },
            entryId: null,
            folderName: "field-notebook",
            isCurrent: () => true,
          }}
          pending={null}
          access="readwrite"
          readOnlyReason=""
          workspaceName="Field notebook"
          onSaved={vi.fn()}
          onAccessLost={vi.fn()}
          onReconnect={vi.fn()}
          registerLeave={vi.fn()}
        />,
      );

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The workspace file could not be read, so nothing was written.",
      );
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    });

    it("shows the folder name as the unchanged location", async () => {
      await setup();

      expect(
        screen.getByText("Folder location · unchanged"),
      ).toBeInTheDocument();
      expect(screen.getByText("field-notebook")).toBeInTheDocument();
    });
  });

  describe("fields", () => {
    it("describes the name with its counter, then the helper", async () => {
      await setup();

      const described = nameField()
        .getAttribute("aria-describedby")!
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent);
      expect(described).toEqual([
        "14 / 120 characters",
        "Changes the name shown in Glassbox. Your folder name stays the same.",
      ]);
    });

    it("counts a family emoji as one character", async () => {
      const { user } = await setup();

      await user.clear(nameField());
      await user.type(nameField(), "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}");

      expect(screen.getByText("1 / 120 characters")).toBeInTheDocument();
    });

    it("gives the name and tagline dir=auto so a right-to-left name cannot reorder the form", async () => {
      await setup();

      expect(nameField()).toHaveAttribute("dir", "auto");
      expect(taglineField()).toHaveAttribute("dir", "auto");
    });

    it("explains a legacy over-limit name instead of flagging it, and saves a tagline edit around it", async () => {
      const long = "n".repeat(130);
      const { user, fs } = await setup({ manifest: { name: long } });

      expect(
        screen.getByText(
          "This name is longer than 120 characters. It is kept as it is unless you edit it.",
        ),
      ).toBeInTheDocument();
      expect(nameField()).not.toHaveAttribute("aria-invalid");
      await user.type(taglineField(), "Kept daily");
      await user.click(saveButton());

      await screen.findByText("Workspace identity saved.");
      expect(onDisk(fs)).toMatchObject({ name: long, tagline: "Kept daily" });
    });
  });

  describe("saving", () => {
    it("is aria-disabled, and writes nothing, until a field changes", async () => {
      const { user, fs } = await setup();

      expect(saveButton()).toHaveAttribute("aria-disabled", "true");
      await user.click(saveButton());

      expect(fs.mutations).toEqual([]);
      expect(saveButton()).toHaveFocus();
    });

    it("saves the trimmed name with Enter, keeps unknown keys, and says so once", async () => {
      const { user, fs, props } = await setup({
        manifest: { addedLater: { keep: true } },
      });

      await user.clear(nameField());
      await user.type(nameField(), "  Small observations  {Enter}");

      expect(await screen.findByRole("status")).toHaveTextContent(
        "Workspace identity saved.",
      );
      expect(onDisk(fs)).toEqual({
        schema: 1,
        workspaceId: ID,
        name: "Small observations",
        createdAt: "2026-03-01T10:00:00.000Z",
        addedLater: { keep: true },
      });
      expect(nameField()).toHaveValue("Small observations");
      expect(props.onSaved).toHaveBeenLastCalledWith(
        { workspaceId: ID, generation: 1 },
        { name: "Small observations", tagline: undefined },
      );
      expect(nameField()).toHaveFocus();
    });

    it("keeps focus on Save through the save", async () => {
      const { user } = await setup();

      await user.type(taglineField(), "Kept daily");
      await user.click(saveButton());

      await screen.findByText("Workspace identity saved.");
      expect(saveButton()).toHaveFocus();
    });

    it("clears the saved message on the next edit", async () => {
      const { user } = await setup();
      await user.type(taglineField(), "Kept daily");
      await user.click(saveButton());
      await screen.findByText("Workspace identity saved.");

      await user.type(taglineField(), "!");

      expect(screen.getByRole("status")).toHaveTextContent("");
    });

    it("stores a blank name as an empty string", async () => {
      const { user, fs } = await setup();

      await user.clear(nameField());
      await user.click(saveButton());

      await screen.findByText("Workspace identity saved.");
      expect(onDisk(fs).name).toBe("");
    });

    it("removes the tagline key when the tagline is cleared", async () => {
      const { user, fs } = await setup({ manifest: { tagline: "Old line" } });

      await user.clear(taglineField());
      await user.click(saveButton());

      await screen.findByText("Workspace identity saved.");
      expect(onDisk(fs)).not.toHaveProperty("tagline");
    });

    it("reports a tagline with a line break when the field is left, without taking focus back", async () => {
      const { user } = await setup();

      await user.type(taglineField(), "Kept{Enter}daily");
      expect(taglineField()).not.toHaveAttribute("aria-invalid");
      await user.tab();

      expect(taglineField()).toHaveAttribute("aria-invalid", "true");
      expect(
        screen.getByText(
          "Remove line breaks and control characters from the tagline.",
        ),
      ).toBeInTheDocument();
      expect(taglineField()).not.toHaveFocus();
    });

    it("moves focus to a name over 120 characters, names the limit, and writes nothing", async () => {
      const { user, fs } = await setup();

      await user.clear(nameField());
      await user.click(nameField());
      await user.paste("x".repeat(121));
      await user.click(saveButton());

      expect(nameField()).toHaveAttribute("aria-invalid", "true");
      expect(nameField()).toHaveFocus();
      expect(
        screen.getByText(
          "Workspace name can be up to 120 characters. It has 121.",
        ),
      ).toBeInTheDocument();
      expect(nameField().getAttribute("aria-describedby")!.split(" ")[0]).toBe(
        screen.getByText(/can be up to 120/).id,
      );
      expect(fs.mutations).toEqual([]);
    });

    it("refuses a line break in the tagline", async () => {
      const { user, fs } = await setup();

      await user.type(taglineField(), "one{Enter}two");
      await user.click(saveButton());

      expect(
        screen.getByText(
          "Remove line breaks and control characters from the tagline.",
        ),
      ).toBeInTheDocument();
      expect(taglineField()).toHaveFocus();
      expect(fs.mutations).toEqual([]);
    });

    it("keeps the typed values and reports a lost permission", async () => {
      const { user, fs, props } = await setup();
      await user.clear(nameField());
      await user.type(nameField(), "Small observations");
      fs.denyPermission("writes");

      await user.click(saveButton());

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent(
        "Could not save workspace identity. Reconnect or try again.",
      );
      expect(alert).toHaveTextContent(
        "Glassbox no longer has access to this folder.",
      );
      expect(nameField()).toHaveValue("Small observations");
      expect(props.onAccessLost).toHaveBeenCalledTimes(1);
      expect(props.onSaved).not.toHaveBeenCalledWith(expect.anything(), {
        name: "Small observations",
        tagline: undefined,
      });
    });

    it("keeps the previous identity when the disk is full", async () => {
      const { user, fs } = await setup();
      await user.type(taglineField(), "Kept daily");
      fs.failQuota();

      await user.click(saveButton());

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "There is no space left to save the change.",
      );
      expect(onDisk(fs)).not.toHaveProperty("tagline");
      expect(taglineField()).toHaveValue("Kept daily");
    });

    it("refuses to save once the workspace is no longer the open one", async () => {
      let current = true;
      const { user, fs, props } = await setup();
      (props.target as IdentityTarget).isCurrent = () => current;
      await user.type(taglineField(), "Kept daily");
      // A switch commits while the form is up.
      current = false;

      await user.click(saveButton());

      expect(fs.mutations).toEqual([]);
      expect(taglineField()).toHaveValue("Kept daily");
    });
  });

  describe("preview and cancel", () => {
    it("shows nothing until Preview is pressed, then follows the fields without applying them", async () => {
      const { user, props } = await setup();
      vi.mocked(props.onSaved).mockClear();

      expect(
        screen.queryByRole("region", { name: "Preview only · not applied" }),
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Preview" }));
      await user.clear(nameField());
      await user.type(taglineField(), "Kept daily");

      const preview = screen.getByRole("region", {
        name: "Preview only · not applied",
      });
      expect(preview).toHaveTextContent("Untitled workspace");
      expect(preview).toHaveTextContent("Kept daily");
      expect(props.onSaved).not.toHaveBeenCalled();
    });

    it("leaves no tagline line in the preview when the tagline is blank", async () => {
      const { user } = await setup();

      await user.click(screen.getByRole("button", { name: "Preview" }));

      const preview = screen.getByRole("region", {
        name: "Preview only · not applied",
      });
      expect(preview.querySelector(".notes-rail__tagline")).toBeNull();
    });

    it("restores the saved values, clears the preview and keeps focus on Cancel", async () => {
      const { user, fs } = await setup();
      await user.clear(nameField());
      await user.type(nameField(), "Something else");
      await user.click(screen.getByRole("button", { name: "Preview" }));
      expect(
        screen.getByText("Unsaved identity changes · only this workspace"),
      ).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Cancel" }));

      expect(nameField()).toHaveValue("Field notebook");
      expect(
        screen.queryByRole("region", { name: "Preview only · not applied" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText("Unsaved identity changes · only this workspace"),
      ).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
      expect(fs.mutations).toEqual([]);
    });
  });

  describe("conflicts", () => {
    it("keeps the typed values and moves focus to the conflict when the identity changed elsewhere", async () => {
      const { user, fs } = await setup();
      await user.clear(nameField());
      await user.type(nameField(), "Mine");
      seed(fs, { name: "Theirs", tagline: "Their line" });
      fs.clearMutations();

      await user.click(saveButton());

      const heading = await screen.findByRole("heading", {
        name: "Workspace identity changed elsewhere",
      });
      expect(heading).toHaveFocus();
      expect(screen.getByRole("alert")).toHaveTextContent(
        "The folder now says: Theirs, “Their line”. Your changes are still in the form.",
      );
      expect(nameField()).toHaveValue("Mine");
      expect(fs.mutations).toEqual([]);
    });

    it("loads the saved identity on request and moves focus to the name", async () => {
      const { user, fs, props } = await setup();
      await user.clear(nameField());
      await user.type(nameField(), "Mine");
      seed(fs, { name: "Theirs" });
      await user.click(saveButton());
      await screen.findByRole("heading", {
        name: "Workspace identity changed elsewhere",
      });

      await user.click(
        screen.getByRole("button", { name: "Use the saved identity" }),
      );

      expect(nameField()).toHaveValue("Theirs");
      expect(nameField()).toHaveFocus();
      expect(props.onSaved).toHaveBeenLastCalledWith(
        { workspaceId: ID, generation: 1 },
        { name: "Theirs", tagline: undefined },
      );
    });

    it("overwrites on purpose after Keep my changes", async () => {
      const { user, fs } = await setup();
      await user.clear(nameField());
      await user.type(nameField(), "Mine");
      seed(fs, { name: "Theirs" });
      await user.click(saveButton());
      await screen.findByRole("heading", {
        name: "Workspace identity changed elsewhere",
      });

      await user.click(screen.getByRole("button", { name: "Keep my changes" }));
      expect(saveButton()).toHaveFocus();
      await user.click(saveButton());

      await screen.findByText("Workspace identity saved.");
      expect(onDisk(fs).name).toBe("Mine");
    });

    it("never saves into a folder that now holds another workspace", async () => {
      const { user, fs } = await setup();
      await user.clear(nameField());
      await user.type(nameField(), "Mine");
      seed(fs, { workspaceId: "ws-other" });
      fs.clearMutations();

      await user.click(saveButton());

      expect(
        await screen.findByText(
          "This folder now holds a different workspace, so nothing was saved. Your changes are still in the form. Open the folder again from Workspaces.",
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Use the saved identity" }),
      ).not.toBeInTheDocument();
      expect(saveButton()).toHaveAttribute("aria-disabled", "true");
      await user.click(saveButton());
      expect(fs.mutations).toEqual([]);
      expect(nameField()).toHaveValue("Mine");
    });
  });

  describe("access", () => {
    it("lets a read-only folder edit and preview, but not save, and points at the reason", async () => {
      const { user } = await setup({ props: { access: "read" } });

      await user.type(taglineField(), "Kept daily");

      expect(saveButton()).toHaveAttribute("aria-disabled", "true");
      const reason = document.getElementById(
        saveButton().getAttribute("aria-describedby")!,
      );
      expect(reason).toHaveTextContent("This folder is open read-only.");
    });

    it("reconnects a clean read-only folder at once", async () => {
      const { user, props } = await setup({ props: { access: "read" } });

      await user.click(
        screen.getByRole("button", { name: "Reconnect folder" }),
      );

      expect(props.onReconnect).toHaveBeenCalledTimes(1);
    });

    it("asks before Reconnect reopens a read-only folder with unsaved changes", async () => {
      const { user, props } = await setup({ props: { access: "read" } });
      await user.type(taglineField(), "Kept daily");

      await user.click(
        screen.getByRole("button", { name: "Reconnect folder" }),
      );

      expect(props.onReconnect).not.toHaveBeenCalled();
      expect(
        screen.getByRole("heading", { name: "Save your identity changes?" }),
      ).toHaveFocus();
      await user.click(screen.getByRole("button", { name: "Discard changes" }));
      expect(props.onReconnect).toHaveBeenCalledTimes(1);
    });

    it("reconnects lost access without asking, because the workspace stays open", async () => {
      const { user, props } = await setup({ props: { access: "lost" } });
      await user.type(taglineField(), "Kept daily");

      await user.click(
        screen.getByRole("button", { name: "Reconnect folder" }),
      );

      expect(props.onReconnect).toHaveBeenCalledTimes(1);
      expect(taglineField()).toHaveValue("Kept daily");
    });

    it("shows the values read-only while another workspace is opening", async () => {
      await setup({ props: { pending: "Archive" } });

      expect(
        screen.getByText(
          "Opening Archive. Identity can be edited once it is open.",
        ),
      ).toBeInTheDocument();
      expect(nameField()).toHaveAttribute("readonly");
      expect(saveButton()).toHaveAttribute("aria-disabled", "true");
    });

    it("shows the Browser-only workspace's fixed name with no fields", async () => {
      render(
        <WorkspaceIdentityForm
          kind="browser-only"
          target={null}
          pending={null}
          access="readwrite"
          readOnlyReason=""
          workspaceName="Browser-only workspace"
          onSaved={vi.fn()}
          onAccessLost={vi.fn()}
          onReconnect={vi.fn()}
          registerLeave={vi.fn()}
        />,
      );

      expect(screen.getByText("Browser-only workspace")).toBeInTheDocument();
      expect(
        screen.getByText(
          "The Browser-only workspace keeps this name, so it is never mistaken for a folder. Open a folder workspace to give it a name of its own.",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    });
  });

  describe("leaving", () => {
    it("lets Settings leave at once while the form is clean", async () => {
      const { leave } = await setup();
      const action = vi.fn();

      act(() => leave()!.leave(action));

      expect(action).toHaveBeenCalledTimes(1);
    });

    it("asks first while dirty, and Keep editing returns focus without leaving", async () => {
      const { user, leave } = await setup();
      await user.type(taglineField(), "Kept daily");
      const action = vi.fn();

      act(() => leave()!.leave(action));

      expect(
        screen.getByRole("heading", { name: "Save your identity changes?" }),
      ).toHaveFocus();
      expect(
        screen.getByText(
          "The name and tagline you edited for Field notebook have not been saved.",
        ),
      ).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Keep editing" }));
      expect(action).not.toHaveBeenCalled();
      expect(taglineField()).toHaveFocus();
      expect(taglineField()).toHaveValue("Kept daily");
    });

    it("puts focus on Save identity when saving from the decision fails", async () => {
      const { user, leave, fs } = await setup();
      await user.type(taglineField(), "Kept daily");
      const action = vi.fn();
      act(() => leave()!.leave(action));
      fs.denyPermission("writes");

      await user.click(screen.getByRole("button", { name: "Save identity" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Glassbox no longer has access to this folder.",
      );
      expect(action).not.toHaveBeenCalled();
      expect(saveButton()).toHaveFocus();
      expect(taglineField()).toHaveValue("Kept daily");
    });

    it("closes the decision on Escape", async () => {
      const { user, leave } = await setup();
      await user.type(taglineField(), "Kept daily");
      act(() => leave()!.leave(vi.fn()));

      let handled = false;
      act(() => {
        handled = leave()!.escape();
      });

      expect(handled).toBe(true);
      expect(
        screen.queryByRole("heading", { name: "Save your identity changes?" }),
      ).not.toBeInTheDocument();
    });

    it("discards the draft and leaves", async () => {
      const { user, leave, fs } = await setup();
      await user.type(taglineField(), "Kept daily");
      const action = vi.fn();
      act(() => leave()!.leave(action));

      await user.click(screen.getByRole("button", { name: "Discard changes" }));

      expect(action).toHaveBeenCalledTimes(1);
      expect(fs.mutations).toEqual([]);
    });

    it("saves, then leaves, from the decision", async () => {
      const { user, leave, fs } = await setup();
      await user.type(taglineField(), "Kept daily");
      const action = vi.fn();
      act(() => leave()!.leave(action));

      await user.click(screen.getByRole("button", { name: "Save identity" }));

      await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
      expect(onDisk(fs).tagline).toBe("Kept daily");
    });

    it("stays when the save from the decision fails", async () => {
      const { user, leave, fs } = await setup();
      await user.type(taglineField(), "Kept daily");
      fs.failNextWrite(domError("InvalidStateError", "interrupted"));
      const action = vi.fn();
      act(() => leave()!.leave(action));

      await user.click(screen.getByRole("button", { name: "Save identity" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The change could not be confirmed on disk, so the previous identity is kept.",
      );
      expect(action).not.toHaveBeenCalled();
      expect(taglineField()).toHaveValue("Kept daily");
    });

    it("asks the browser to confirm a tab close while dirty", async () => {
      const { user } = await setup();
      const clean = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(clean);
      expect(clean.defaultPrevented).toBe(false);

      await user.type(taglineField(), "Kept daily");
      const dirty = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(dirty);

      expect(dirty.defaultPrevented).toBe(true);
    });
  });
});
