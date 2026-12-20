// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D2, D5, D12, D13)
import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { ChangedOnDiskNotice } from "./ChangedOnDiskNotice";
import { EditorFooter } from "./EditorFooter";
import { FormatToolbar, type ToolbarAction } from "./FormatToolbar";
import { ModeTabs } from "./ModeTabs";
import { modePanelId, modeTabId } from "./session";
import type { EditorMode } from "./session";
import "../../styles/EditorChrome.css";

interface ChromeProps {
  readOnly: boolean;
  conflict: boolean;
  onAction: (action: ToolbarAction) => void;
  onReview: () => void;
  onRename: () => void;
}

/* The pieces around the text, without the text: what each state looks like is
   the point here, and NoteEditor's own tests cover how they behave together. */
const Chrome = ({
  readOnly,
  conflict,
  onAction,
  onReview,
  onRename,
}: ChromeProps) => {
  const [mode, setMode] = useState<EditorMode>("write");
  return (
    <div style={{ maxWidth: 728, padding: 24 }}>
      <div className="editor-controls">
        <ModeTabs idBase="story" mode={mode} onChange={setMode} />
        {mode !== "read" && (
          <FormatToolbar mac disabled={readOnly} onAction={onAction} />
        )}
      </div>
      <div
        id={modePanelId("story", mode)}
        role="tabpanel"
        aria-labelledby={modeTabId("story", mode)}
      >
        <p>The path behind the station ends at the river.</p>
      </div>
      {conflict && (
        <ChangedOnDiskNotice
          onReview={onReview}
          onCopy={fn()}
          onReload={fn()}
        />
      )}
      <EditorFooter
        source={{
          path: "map.md",
          kind: "markdown",
          titleSource: "front matter",
          diagnostics: [],
          metadataLocked: true,
          rawFrontMatter: "---\ntitle: A smaller map\n---",
          revision: "r1",
          idOrigin: "registry",
          newline: "lf",
          declaredAuthorship: null,
          text: "",
        }}
        isNew={false}
        onRename={onRename}
        onShortcuts={fn()}
      />
    </div>
  );
};

const meta = {
  title: "Editor/Chrome",
  component: Chrome,
  args: {
    readOnly: false,
    conflict: false,
    onAction: fn(),
    onReview: fn(),
    onRename: fn(),
  },
} satisfies Meta<typeof Chrome>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Write: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Bold" }));
    await expect(args.onAction).toHaveBeenCalledWith("bold");
    await userEvent.click(canvas.getByRole("button", { name: "Rename file" }));
    await expect(args.onRename).toHaveBeenCalledTimes(1);
  },
};

export const ModesMoveWithArrowKeys: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    canvas.getByRole("tab", { name: "Write" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    const preview = canvas.getByRole("tab", { name: "Preview" });
    await expect(preview).toHaveFocus();
    await expect(preview).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Home}");
    await expect(canvas.getByRole("tab", { name: "Read" })).toHaveFocus();
    await expect(canvas.queryByRole("toolbar")).toBeNull();
  },
};

export const ReadOnly: Story = {
  args: { readOnly: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("button", { name: "Bold" }),
    ).toBeDisabled();
  },
};

export const ChangedOnDisk: Story = {
  args: { conflict: true },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText("File changed outside Glassbox"),
    ).toBeInTheDocument();
    await userEvent.click(
      canvas.getByRole("button", { name: "Review versions" }),
    );
    await expect(args.onReview).toHaveBeenCalledTimes(1);
  },
};
