// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D5)
import type { Meta, StoryObj } from "@storybook/react-vite";
import { MemoryRouter } from "react-router-dom";
import { expect, within } from "storybook/test";
import MarkdownView from "./MarkdownView";

const SAMPLE = `# Field notes

Some *emphasis*, **strong** text, ~~a struck line~~ and \`inline code\`.
A soft break sits here.

- [x] Pack the lantern
- [ ] Find the trail

1. First
2. Second

> A quoted line.

| Trail | Miles |
| :---- | ----: |
| Ridge | 4.2 |

\`\`\`js
const x = 1;
\`\`\`

See [the map](https://example.com/map) or <https://example.com>.`;

const HOSTILE = `A paragraph with <script>alert(1)</script> inline.

<iframe src="https://example.com"></iframe>

[a script link](javascript:alert(1)) and [a data link](data:text/html,hi).

![remote picture](https://example.com/p.png)`;

const meta = {
  title: "Documents/MarkdownView",
  component: MarkdownView,
  decorators: [
    (Story) => (
      <MemoryRouter>
        <main>
          <Story />
        </main>
      </MemoryRouter>
    ),
  ],
  args: { body: SAMPLE },
} satisfies Meta<typeof MarkdownView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Sample: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole("heading", { name: "Field notes" }),
    ).toBeVisible();
    await expect(canvas.getByRole("table")).toBeVisible();
    await expect(canvas.getAllByRole("checkbox")).toHaveLength(2);
  },
};

export const HostileSource: Story = {
  args: { body: HOSTILE },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvasElement.querySelector("script")).toBeNull();
    await expect(canvasElement.querySelector("iframe")).toBeNull();
    await expect(
      canvas.queryByRole("link", { name: "a script link" }),
    ).toBeNull();
    await expect(
      canvas.getByRole("button", { name: /Load image/ }),
    ).toBeVisible();
  },
};
