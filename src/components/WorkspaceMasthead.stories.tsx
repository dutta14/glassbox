// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (Validation, Storybook)
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, within } from "storybook/test";
import { MastheadTagline, WorkspaceButton } from "./WorkspaceButton";
import "../styles/NotesRail.css";

/* The rail's masthead as NotesRail lays it out with a workspace open: the
   name is the heading, and the tagline, if any, sits under it. */
const Masthead = ({
  name,
  tagline,
}: {
  name: string;
  tagline: string | null;
}) => (
  <aside className="notes-rail" style={{ position: "static", height: "auto" }}>
    <div className="notes-rail__mast notes-rail__mast--workspace">
      <div className="notes-rail__identity">
        <WorkspaceButton name={name} expanded={false} onOpen={fn()} />
        <MastheadTagline tagline={tagline} />
      </div>
    </div>
  </aside>
);

const meta = {
  title: "Workspace/Masthead",
  component: Masthead,
  args: { name: "Field notebook", tagline: "Kept on the beach" },
} satisfies Meta<typeof Masthead>;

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

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("button", { name: "Workspaces, Field notebook open" }),
    ).toBeVisible();
    await expect(canvas.getByText("Kept on the beach")).toBeVisible();
  },
};

export const LongName: Story = {
  ...narrow,
  args: {
    name: "A very long workspace name that keeps going well past the two lines the masthead allows before it is clamped",
  },
};

export const RightToLeftName: Story = {
  args: { name: "دفتر الملاحظات الميدانية", tagline: "يُكتب على الشاطئ" },
  play: async ({ canvasElement }) => {
    await expect(
      canvasElement.querySelector(".notes-rail__workspace-name"),
    ).toHaveAttribute("dir", "auto");
  },
};

export const NoTagline: Story = {
  args: { tagline: null },
  play: async ({ canvasElement }) => {
    await expect(
      canvasElement.querySelector(".notes-rail__tagline"),
    ).toBeNull();
  },
};

export const LongTagline: Story = {
  ...narrow,
  args: {
    tagline:
      "Tide tables, shell counts, the weather at dawn and whatever else washed up on the sand that morning, written down before it is forgotten",
  },
};

export const Dark: Story = {
  globals: { theme: "dark" },
};

export const DarkNarrow: Story = {
  ...narrow,
  globals: { theme: "dark" },
  args: { name: "Reading room and its many annotated margins" },
};
