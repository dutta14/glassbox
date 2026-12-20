// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D6, D7)
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { NotesRail } from "./NotesRail";
import type { Note } from "../types";
import type { DocumentSource } from "../document/types";

const source = (overrides: Partial<DocumentSource>): DocumentSource => ({
  path: "plain.md",
  kind: "markdown",
  titleSource: "first heading",
  diagnostics: [],
  metadataLocked: true,
  rawFrontMatter: null,
  revision: "r1",
  idOrigin: "registry",
  newline: "lf",
  declaredAuthorship: null,
  text: "# Plain",
  ...overrides,
});

const mk = (id: string, title: string, s: DocumentSource): Note => ({
  id,
  title,
  body: "",
  tags: [],
  createdAt: "2025-06-15T12:00:00",
  updatedAt: "2025-06-15T12:00:00",
  source: s,
});

const plain = mk("doc-1", "Plain", source({}));
const broken = mk(
  "doc-2",
  "Broken",
  source({
    path: "broken.md",
    titleSource: "file name",
    diagnostics: [
      {
        code: "front-matter-unclosed",
        message: "Front matter is not closed.",
        line: 1,
        column: 1,
      },
    ],
  }),
);

const props = (
  overrides: Partial<ComponentProps<typeof NotesRail>> = {},
): ComponentProps<typeof NotesRail> => ({
  notes: [plain, broken],
  selectedNoteId: null,
  folderState: "unsupported",
  folderName: null,
  connectError: null,
  onSelect: vi.fn(),
  onCreate: vi.fn(),
  books: [],
  selectedBookId: null,
  bookNameByNoteId: new Map(),
  onSelectBook: vi.fn(),
  onAddNoteToBook: vi.fn(),
  onDeleteBook: vi.fn(),
  onCreateBook: vi.fn(),
  onDeleteNote: vi.fn(),
  onToggleNoteFormat: vi.fn(),
  onConnectFolder: vi.fn(),
  onReconnectFolder: vi.fn(),
  onDisconnectFolder: vi.fn(),
  theme: "dark",
  onToggleTheme: vi.fn(),
  ...overrides,
});

const renderRail = (
  overrides: Partial<ComponentProps<typeof NotesRail>> = {},
) => render(<NotesRail {...props(overrides)} />);

const report = {
  files: [
    {
      path: "torn.md",
      code: "not-utf8" as const,
      message: "This file is not supported UTF-8 Markdown",
      byteOffset: 3,
    },
  ],
  otherIgnored: 2,
  notice: null,
};

afterEach(() => vi.restoreAllMocks());

describe("NotesRail — files that need attention (criteria 11, 12)", () => {
  it("shows no attention button when every file opened cleanly", () => {
    renderRail({ notes: [plain], loadReport: null });
    expect(
      screen.queryByRole("button", { name: /need attention/ }),
    ).not.toBeInTheDocument();
  });

  it("counts loaded documents with problems and files that did not load", () => {
    renderRail({ loadReport: report });
    expect(
      screen.getByRole("button", { name: "Some files need attention (2)" }),
    ).toHaveAttribute("aria-haspopup", "dialog");
    expect(screen.getByText("2 files need attention")).toBeInTheDocument();
  });

  it("lists every problem by file, with its place, and the ignored count", async () => {
    const user = userEvent.setup();
    renderRail({ loadReport: report });
    await user.click(
      screen.getByRole("button", { name: "Some files need attention (2)" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Files that need attention",
    });
    expect(within(dialog).getByText("torn.md")).toBeInTheDocument();
    expect(within(dialog).getByText("(byte 3)")).toBeInTheDocument();
    expect(within(dialog).getByText("broken.md")).toBeInTheDocument();
    expect(within(dialog).getByText("(line 1, column 1)")).toBeInTheDocument();
    expect(within(dialog).getByText("Other files ignored: 2")).toBeVisible();
    expect(
      within(dialog).queryByRole("button", { name: "Open torn.md" }),
    ).not.toBeInTheDocument();
  });

  it("opens a loaded document from the panel and closes it", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderRail({ loadReport: report, onSelect });
    await user.click(
      screen.getByRole("button", { name: "Some files need attention (2)" }),
    );
    await user.click(
      await screen.findByRole("button", { name: "Open broken.md" }),
    );
    expect(onSelect).toHaveBeenCalledWith("doc-2");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes on Escape and returns focus to the attention button", async () => {
    const user = userEvent.setup();
    renderRail({ loadReport: report });
    const opener = screen.getByRole("button", {
      name: "Some files need attention (2)",
    });
    await user.click(opener);
    const close = await screen.findByRole("button", {
      name: "Close files that need attention",
    });
    expect(close).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});
