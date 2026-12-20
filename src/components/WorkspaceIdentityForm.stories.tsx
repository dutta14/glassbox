// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (Validation, Storybook)
import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import WorkspaceIdentityForm, {
  type WorkspaceIdentityProps,
} from "./WorkspaceIdentityForm";
import { createMemoryFs, type MemoryFs } from "../test/memoryFs";
import type { IdentityTarget } from "../hooks/useStorageBackend";
import "../styles/SettingsModal.css";
import "../styles/NotesRail.css";

const MANIFEST = ".glassbox/workspace.json";
const ID = "ws-field";

const manifestText = (extra: Record<string, unknown> = {}) =>
  `${JSON.stringify(
    {
      schema: 1,
      workspaceId: ID,
      name: "Field notebook",
      tagline: "Kept on the beach",
      createdAt: "2026-03-01T10:00:00.000Z",
      ...extra,
    },
    null,
    2,
  )}\n`;

/* The folder behind the story; play functions reach it to change the file
   "elsewhere" or take access away, as the real world would. */
let folder: MemoryFs = createMemoryFs("field-notebook");

type HarnessProps = Omit<WorkspaceIdentityProps, "target"> & {
  manifest?: Record<string, unknown>;
};

const Harness = ({ manifest, ...props }: HarnessProps) => {
  const [target] = useState<IdentityTarget>(() => {
    folder = createMemoryFs("field-notebook");
    folder.seed(MANIFEST, manifestText(manifest));
    return {
      root: folder.root,
      scope: { workspaceId: ID, generation: 1 },
      entryId: "entry-1",
      folderName: "field-notebook",
      isCurrent: () => true,
    };
  });
  return (
    <div className="settings-modal" style={{ maxWidth: 560, padding: 24 }}>
      <WorkspaceIdentityForm
        {...props}
        target={target}
        registerLeave={() => undefined}
      />
    </div>
  );
};

const meta = {
  title: "Workspace/WorkspaceIdentityForm",
  component: Harness,
  args: {
    kind: "folder",
    pending: null,
    access: "readwrite",
    readOnlyReason: "This folder is open read-only.",
    workspaceName: "Field notebook",
    onSaved: fn(),
    onAccessLost: fn(),
    onReconnect: fn(),
  },
} satisfies Meta<typeof Harness>;

export default meta;
type Story = StoryObj<typeof meta>;

const narrow = {
  decorators: [
    (Story: () => React.JSX.Element) => (
      <div style={{ width: 320 }}>
        <Story />
      </div>
    ),
  ],
};

const nameField = (el: HTMLElement) =>
  within(el).findByRole("textbox", { name: "Workspace name" });

const replaceName = async (el: HTMLElement, value: string) => {
  const field = await nameField(el);
  await userEvent.clear(field);
  if (value) {
    await userEvent.click(field);
    await userEvent.paste(value);
  }
  return field;
};

export const Filled: Story = {
  play: async ({ canvasElement }) => {
    await expect(await nameField(canvasElement)).toHaveValue("Field notebook");
  },
};

export const FilledDark: Story = { ...Filled, globals: { theme: "dark" } };

export const FilledNarrow: Story = { ...Filled, ...narrow };

export const BlankWithFallback: Story = {
  play: async ({ canvasElement }) => {
    await replaceName(canvasElement, "");
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Preview" }),
    );
    await expect(
      await within(canvasElement).findByText("Untitled workspace"),
    ).toBeVisible();
  },
};

export const PreviewShown: Story = {
  play: async ({ canvasElement }) => {
    await replaceName(canvasElement, "Small observations");
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Preview" }),
    );
    await expect(
      within(canvasElement).getByRole("region", {
        name: "Preview only · not applied",
      }),
    ).toHaveTextContent("Small observations");
  },
};

export const PreviewShownDark: Story = {
  ...PreviewShown,
  globals: { theme: "dark" },
};

export const NameTooLong: Story = {
  play: async ({ canvasElement }) => {
    const field = await replaceName(canvasElement, "n".repeat(121));
    // Validation runs on blur (D7).
    await userEvent.tab();
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(
      within(canvasElement).getByText(
        "Workspace name can be up to 120 characters. It has 121.",
      ),
    ).toBeVisible();
  },
};

export const NameTooLongNarrow: Story = { ...NameTooLong, ...narrow };

export const LegacyOverLimit: Story = {
  args: { manifest: { name: "l".repeat(130) } },
  play: async ({ canvasElement }) => {
    await nameField(canvasElement);
    await expect(
      within(canvasElement).getByText(
        "This name is longer than 120 characters. It is kept as it is unless you edit it.",
      ),
    ).toBeVisible();
  },
};

export const Failed: Story = {
  play: async ({ canvasElement }) => {
    await replaceName(canvasElement, "Small observations");
    folder.denyPermission("writes");
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Save identity" }),
    );
    await expect(
      await within(canvasElement).findByRole("alert"),
    ).toHaveTextContent("Glassbox no longer has access to this folder.");
    await expect(await nameField(canvasElement)).toHaveValue(
      "Small observations",
    );
  },
};

export const ChangedElsewhere: Story = {
  play: async ({ canvasElement }) => {
    await replaceName(canvasElement, "Mine");
    folder.seed(MANIFEST, manifestText({ name: "Theirs" }));
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Save identity" }),
    );
    await expect(
      await within(canvasElement).findByRole("heading", {
        name: "Workspace identity changed elsewhere",
      }),
    ).toHaveFocus();
  },
};

export const ChangedElsewhereDark: Story = {
  ...ChangedElsewhere,
  globals: { theme: "dark" },
};

export const OtherWorkspace: Story = {
  play: async ({ canvasElement }) => {
    await replaceName(canvasElement, "Mine");
    folder.seed(MANIFEST, manifestText({ workspaceId: "ws-other" }));
    await userEvent.click(
      within(canvasElement).getByRole("button", { name: "Save identity" }),
    );
    await expect(
      await within(canvasElement).findByText(/now holds a different workspace/),
    ).toBeVisible();
  },
};

export const ReadOnly: Story = {
  args: { access: "read" },
  play: async ({ canvasElement }) => {
    await nameField(canvasElement);
    await expect(
      within(canvasElement).getByText("This folder is open read-only."),
    ).toBeVisible();
    await expect(
      within(canvasElement).getByRole("button", { name: "Reconnect folder" }),
    ).toBeVisible();
  },
};

export const PendingSwitch: Story = {
  args: { pending: "Reading room" },
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(
        "Opening Reading room. Identity can be edited once it is open.",
      ),
    ).toBeVisible();
  },
};

export const BrowserOnly: Story = {
  args: { kind: "browser-only", workspaceName: "Browser-only workspace" },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole("textbox", { name: "Workspace name" }),
    ).toBeNull();
    await expect(
      within(canvasElement).getByText(
        /The Browser-only workspace keeps this name/,
      ),
    ).toBeVisible();
  },
};

export const BrowserOnlyDark: Story = {
  ...BrowserOnly,
  globals: { theme: "dark" },
};
