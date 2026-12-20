// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D7)
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NoteEditor } from "./NoteEditor";
import type { Note } from "../types";
import type { DocumentSource } from "../document/types";

const markdown: DocumentSource = {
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
  text: "# Plain\n\nBody.",
};

const makeNote = (overrides: Partial<Note> = {}): Note => ({
  id: "doc-1",
  title: "Plain",
  body: "# Plain\n\nBody.",
  tags: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const renderEditor = (note: Note, onChangeTitle = vi.fn()) =>
  render(
    <NoteEditor
      readAsset={async () => null}
      note={note}
      scrollToOffset={null}
      previousNote={null}
      nextNote={null}
      onChangeTitle={onChangeTitle}
      onChangeBody={vi.fn()}
      onScrollHandled={vi.fn()}
      onSelectNote={vi.fn()}
    />,
  );

describe("NoteEditor — an ordinary Markdown document (criteria 3, 6, 12)", () => {
  it("shows the title read-only and says where it comes from", async () => {
    const onChangeTitle = vi.fn();
    renderEditor(makeNote({ source: markdown }), onChangeTitle);
    const title = screen.getByRole("textbox", { name: "Note title" });
    expect(title).toHaveAttribute("readonly");
    expect(title).toHaveAccessibleDescription(
      /Title from first heading — edit the heading in the text\./,
    );
    // Notes 05 (D9.9): a readable block is no longer "a later milestone".
    expect(title).not.toHaveAccessibleDescription(/later milestone/);
    await userEvent.type(title, "x");
    expect(onChangeTitle).not.toHaveBeenCalled();
  });

  it("says the metadata could not be read when the front matter is broken", () => {
    renderEditor(
      makeNote({
        source: {
          ...markdown,
          titleSource: "file name",
          diagnostics: [
            {
              code: "front-matter-unclosed",
              message: "Front matter is not closed.",
              line: 1,
            },
          ],
        },
      }),
    );
    expect(
      screen.getByRole("textbox", { name: "Note title" }),
    ).toHaveAccessibleDescription(
      /This metadata needs review before it can be changed here\./,
    );
  });

  it("keeps a Glassbox note's title editable", async () => {
    const onChangeTitle = vi.fn();
    renderEditor(makeNote(), onChangeTitle);
    const title = screen.getByRole("textbox", { name: "Note title" });
    expect(title).not.toHaveAttribute("readonly");
    await userEvent.type(title, "x");
    expect(onChangeTitle).toHaveBeenCalled();
  });
});
