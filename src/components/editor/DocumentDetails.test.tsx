// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D9, D11)
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DocumentDetails from "./DocumentDetails";
import type { DocumentSource } from "../../document/types";
import type { PatchMetaResult } from "../../hooks/useNotes";
import type { Note } from "../../types";

const source = (over: Partial<DocumentSource> = {}): DocumentSource => ({
  path: "map.md",
  kind: "markdown",
  titleSource: "front matter",
  diagnostics: [],
  metadataLocked: true,
  rawFrontMatter: "---\ntitle: Map\ntags: [kept, no-ask]\n---",
  frontMatterState: "parsed",
  storedTags: ["kept", "no-ask"],
  revision: "r1",
  idOrigin: "registry",
  newline: "lf",
  declaredAuthorship: null,
  text: "",
  ...over,
});

const note = (over: Partial<Note> = {}): Note => ({
  id: "d1",
  title: "Map",
  body: "Walk #harbour",
  tags: ["kept", "no-ask", "harbour"],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  source: source(),
  ...over,
});

const ok = async (): Promise<PatchMetaResult> => ({ ok: true });

describe("DocumentDetails — tags (D9)", () => {
  it("offers to remove a stored tag, and not a tag that only the body holds", () => {
    render(<DocumentDetails note={note()} readOnly={false} onPatchMeta={ok} />);
    expect(
      screen.getByRole("button", { name: "Remove tag kept" }),
    ).toBeInTheDocument();
    expect(screen.getByText("#harbour")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove tag harbour" }),
    ).toBeNull();
  });

  it("shows a provenance tag but never offers to remove it", () => {
    render(<DocumentDetails note={note()} readOnly={false} onPatchMeta={ok} />);
    expect(screen.getByText("#no-ask")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Remove tag no-ask" }),
    ).toBeNull();
  });

  it("adds a tag as one metadata change and clears the field", async () => {
    const user = userEvent.setup();
    const onPatchMeta = vi.fn(ok);
    render(
      <DocumentDetails
        note={note()}
        readOnly={false}
        onPatchMeta={onPatchMeta}
      />,
    );
    const field = screen.getByRole("textbox", { name: "Add tag" });
    await user.type(field, "walks{Enter}");
    expect(onPatchMeta).toHaveBeenCalledWith({ kind: "addTag", tag: "walks" });
    expect(field).toHaveValue("");
  });

  it("removes a stored tag as one metadata change", async () => {
    const user = userEvent.setup();
    const onPatchMeta = vi.fn(ok);
    render(
      <DocumentDetails
        note={note()}
        readOnly={false}
        onPatchMeta={onPatchMeta}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Remove tag kept" }));
    expect(onPatchMeta).toHaveBeenCalledWith({
      kind: "removeTag",
      tag: "kept",
    });
  });

  it("keeps the typed tag and says why when it is refused", async () => {
    const user = userEvent.setup();
    const onPatchMeta = vi.fn(async (): Promise<PatchMetaResult> => ({
      ok: false,
      reason: "invalid-tag",
    }));
    render(
      <DocumentDetails
        note={note()}
        readOnly={false}
        onPatchMeta={onPatchMeta}
      />,
    );
    const field = screen.getByRole("textbox", { name: "Add tag" });
    await user.type(field, "two words{Enter}");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(field).toHaveValue("two words");
    expect(field).toHaveAttribute("aria-invalid", "true");
  });

  it("is read-only, and says why, when the front matter needs review", () => {
    render(
      <DocumentDetails
        note={note({
          source: source({
            frontMatterState: "duplicate-keys",
            storedTags: ["kept"],
          }),
        })}
        readOnly={false}
        onPatchMeta={ok}
      />,
    );
    expect(
      screen.getByText(
        "This metadata needs review before it can be changed here.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Add tag" })).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Remove tag kept" }),
    ).toBeNull();
  });
});
