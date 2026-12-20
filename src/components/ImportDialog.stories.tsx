// Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (Validation)
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { ImportDialog, type ImportDialogProps } from "./ImportDialog";
import { readSource } from "../import/source";
import { emptyProvenance } from "../provenance/types";
import type { SourceRecord } from "../import/types";
import type { Note } from "../types";

const existing: Note = {
  id: "existing",
  title: "copy",
  body: "Already here.",
  tags: [],
  createdAt: "2020-01-01T12:00:00.000Z",
  updatedAt: "2020-01-01T12:00:00.000Z",
};

const read = (name: string, text: string | Uint8Array<ArrayBuffer>) =>
  readSource(new File([text], name), `essays/${name}`);

/* Reading is async, so the sources are prepared in a loader and handed to the
   dialog as if the owner had just picked them. */
const previewSources = async (): Promise<SourceRecord[]> =>
  Promise.all([
    read(
      "harbour.md",
      "---\ntitle: The harbour at dusk\ndate: 2019-11-06\nauthor: Anindya\n---\nThe boats came in one by one.",
    ),
    read("fragment.md", "Something about the light on the stairs."),
    read("broken.md", "---\ntitle: Half\ndraft: |\n---\nUnfinished."),
    read("private.md", "---\ntags: [no-ask]\n---\nNot for Ask."),
    read("copy.md", "Already here."),
    read("scan.md", new Uint8Array([0xff, 0xfe, 0x00])),
  ]);

let ids = 0;

const meta = {
  title: "Import/ImportDialog",
  component: ImportDialog,
  parameters: { layout: "fullscreen" },
  args: {
    notes: [existing],
    doc: emptyProvenance(),
    commit: fn<ImportDialogProps["commit"]>(async (mutate) => {
      const doc = mutate(emptyProvenance());
      return { ...doc, revision: doc.revision + 1 };
    }),
    importNotes: fn<ImportDialogProps["importNotes"]>(
      async (notes, onResult) => {
        for (const n of notes) onResult(n.id, { ok: true });
      },
    ),
    destination: { label: "Synthetic essays", kind: "folder" },
    onClose: fn(),
    createId: () => `story-${++ids}`,
    now: () => new Date("2026-03-01T10:00:00Z"),
  },
} satisfies Meta<typeof ImportDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  play: async () => {
    // The dialog portals to <body>, outside the story's canvas.
    const body = within(document.body);
    await expect(body.getByRole("dialog")).toBeVisible();
    await expect(body.getByLabelText("Choose files")).toBeInTheDocument();
  },
};

export const Preview: Story = {
  loaders: [async () => ({ sources: await previewSources() })],
  render: (args, { loaded }) => (
    <ImportDialog {...args} initialSources={loaded.sources as SourceRecord[]} />
  ),
  play: async () => {
    const body = within(document.body);
    await expect(
      (await body.findAllByText("Already imported")).length,
    ).toBeGreaterThan(0);
    await expect(body.getAllByText("Cannot read").length).toBeGreaterThan(0);
  },
};

export const ReportWithFailures: Story = {
  args: {
    importNotes: fn<ImportDialogProps["importNotes"]>(
      async (notes, onResult) => {
        for (const n of notes) {
          if (n.title === "fragment")
            onResult(n.id, {
              ok: false,
              failure: "quota",
              message: "The browser's storage is full.",
            });
          else onResult(n.id, { ok: true });
        }
      },
    ),
  },
  loaders: [async () => ({ sources: await previewSources() })],
  render: (args, { loaded }) => (
    <ImportDialog {...args} initialSources={loaded.sources as SourceRecord[]} />
  ),
  play: async () => {
    const body = within(document.body);
    await userEvent.click(
      await body.findByRole("button", { name: /Import selected/ }),
    );
    await expect(
      await body.findByRole("button", { name: "Retry failed files" }),
    ).toBeVisible();
  },
};

export const Mobile: Story = {
  ...Preview,
  globals: { viewport: { value: "mobile1", isRotated: false } },
};
