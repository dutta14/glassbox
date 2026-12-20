// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D2, D4, D5, D6, D12, D13)
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { NoteEditor } from "./NoteEditor";
import type { EditorSession } from "./editor/session";
import type { Note } from "../types";
import type { SaveStatus } from "../hooks/useNotes";
import type { DocumentSource } from "../document/types";

const makeNote = (overrides: Partial<Note> = {}): Note => ({
  id: "doc-1",
  title: "Plain",
  body: "Hello world",
  tags: [],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

const makeSession = (
  overrides: Partial<EditorSession> = {},
): EditorSession => ({
  isNew: false,
  dirty: false,
  conflict: false,
  remountKey: 0,
  onSave: vi.fn(),
  onComposing: vi.fn(),
  onCopy: vi.fn(),
  onDownload: vi.fn(),
  onKeepDraft: vi.fn(),
  onShortcuts: vi.fn(),
  onReview: vi.fn(),
  onReload: vi.fn(),
  notice: null,
  ...overrides,
});

interface HarnessProps {
  note?: Note;
  session?: EditorSession;
  saveStatus?: SaveStatus | null;
  onRetrySave?: () => void;
  onChangeBody?: (body: string) => void;
}

/* jsdom is not a Mac, so the editor's modifier is Ctrl. */

/* Holds the body in state, as App does, so typing and toolbar edits show. */
const Harness = ({
  note = makeNote(),
  session = makeSession(),
  saveStatus = null,
  onRetrySave,
  onChangeBody,
}: HarnessProps) => {
  const [body, setBody] = useState(note.body);
  return (
    <NoteEditor
      readAsset={async () => null}
      note={{ ...note, body }}
      scrollToOffset={null}
      previousNote={null}
      nextNote={null}
      onChangeTitle={vi.fn()}
      onChangeBody={(next) => {
        setBody(next);
        onChangeBody?.(next);
      }}
      onScrollHandled={vi.fn()}
      onSelectNote={vi.fn()}
      saveStatus={saveStatus}
      onRetrySave={onRetrySave}
      session={session}
    />
  );
};

const body = () =>
  screen.getByLabelText<HTMLTextAreaElement>("Note body", {
    selector: "textarea",
  });

describe("NoteEditor — Read, Write and Preview (D2)", () => {
  it("keeps the same body field mounted through every mode", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const field = body();
    await user.click(screen.getByRole("tab", { name: "Preview" }));
    expect(body()).toBe(field);
    await user.click(screen.getByRole("tab", { name: "Read" }));
    expect(body()).toBe(field);
    await user.click(screen.getByRole("tab", { name: "Write" }));
    expect(body()).toBe(field);
  });

  it("puts the caret back where it was on returning to Write", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const field = body();
    field.focus();
    field.setSelectionRange(2, 5);
    await user.click(screen.getByRole("tab", { name: "Read" }));
    await user.click(screen.getByRole("tab", { name: "Write" }));
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([2, 5]);
  });

  it("marks only the chosen mode as selected", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByRole("tab", { name: "Write" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await user.click(screen.getByRole("tab", { name: "Preview" }));
    expect(screen.getByRole("tab", { name: "Preview" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: "Write" })).toHaveAttribute(
      "aria-selected",
      "false",
    );
  });

  it("hides the formatting toolbar in Read", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByRole("toolbar", { name: "Formatting" })).toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Read" }));
    expect(screen.queryByRole("toolbar", { name: "Formatting" })).toBeNull();
  });
});

describe("NoteEditor — formatting (D6)", () => {
  it("wraps the selection in bold from the toolbar", async () => {
    const user = userEvent.setup();
    const onChangeBody = vi.fn();
    render(<Harness onChangeBody={onChangeBody} />);
    const field = body();
    field.focus();
    field.setSelectionRange(6, 11);
    await user.click(screen.getByRole("button", { name: "Bold" }));
    expect(field.value).toBe("Hello **world**");
    expect(onChangeBody).toHaveBeenLastCalledWith("Hello **world**");
    expect([field.selectionStart, field.selectionEnd]).toEqual([8, 13]);
  });

  it("applies italic with the keyboard shortcut in the body", () => {
    render(<Harness />);
    const field = body();
    field.focus();
    field.setSelectionRange(0, 5);
    fireEvent.keyDown(field, { key: "i", ctrlKey: true });
    expect(field.value).toBe("*Hello* world");
  });

  it("does not format while an input method is composing", () => {
    render(<Harness />);
    const field = body();
    field.focus();
    field.setSelectionRange(0, 5);
    fireEvent.keyDown(field, {
      key: "b",
      ctrlKey: true,
      isComposing: true,
    });
    expect(field.value).toBe("Hello world");
  });
});

describe("NoteEditor — saving (D4, D5)", () => {
  it("saves with Cmd/Ctrl+S", () => {
    const session = makeSession();
    render(<Harness session={session} />);
    const event = fireEvent.keyDown(body(), {
      key: "s",
      ctrlKey: true,
    });
    expect(session.onSave).toHaveBeenCalledTimes(1);
    expect(event).toBe(false);
  });

  it("ignores Cmd/Ctrl+S while composing, and still holds the browser back", () => {
    const session = makeSession();
    render(<Harness session={session} />);
    const event = fireEvent.keyDown(body(), {
      key: "s",
      ctrlKey: true,
      isComposing: true,
    });
    expect(session.onSave).not.toHaveBeenCalled();
    expect(event).toBe(false);
  });

  it("tells the session when composition starts and ends", () => {
    const session = makeSession();
    render(<Harness session={session} />);
    fireEvent.compositionStart(body());
    fireEvent.compositionEnd(body());
    expect(session.onComposing).toHaveBeenNthCalledWith(1, true);
    expect(session.onComposing).toHaveBeenNthCalledWith(2, false);
  });

  it("offers Try again, Copy Markdown, Keep a draft and Download when a save fails", async () => {
    const user = userEvent.setup();
    const session = makeSession();
    const onRetrySave = vi.fn();
    render(
      <Harness
        session={session}
        saveStatus="failed"
        onRetrySave={onRetrySave}
      />,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await user.click(screen.getByRole("button", { name: "Copy Markdown" }));
    await user.click(screen.getByRole("button", { name: /Keep a draft/ }));
    await user.click(screen.getByRole("button", { name: /Download/ }));
    expect(onRetrySave).toHaveBeenCalledTimes(1);
    expect(session.onCopy).toHaveBeenCalledTimes(1);
    expect(session.onKeepDraft).toHaveBeenCalledTimes(1);
    expect(session.onDownload).toHaveBeenCalledTimes(1);
  });

  it("keeps the buffer when a save fails", () => {
    render(
      <Harness
        note={makeNote({ body: "Unsaved words" })}
        saveStatus="failed"
      />,
    );
    expect(body().value).toBe("Unsaved words");
  });

  it("says Unsaved for a new document with text that was never saved", () => {
    render(
      <Harness
        note={makeNote({ title: "", body: "Draft" })}
        session={makeSession({ isNew: true, dirty: true })}
      />,
    );
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
  });
});

describe("NoteEditor — file changed outside Glassbox (D12)", () => {
  it("shows the notice with its three ways out and keeps the buffer", async () => {
    const user = userEvent.setup();
    const session = makeSession({ conflict: true, dirty: true });
    render(
      <Harness
        note={makeNote({ body: "My version" })}
        session={session}
        saveStatus="failed"
      />,
    );
    expect(
      screen.getByRole("alert", { name: "File changed outside Glassbox" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Keep a draft/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Review versions" }));
    await user.click(screen.getByRole("button", { name: "Copy Markdown" }));
    await user.click(screen.getByRole("button", { name: "Reload file" }));
    expect(session.onReview).toHaveBeenCalledTimes(1);
    expect(session.onCopy).toHaveBeenCalledTimes(1);
    expect(session.onReload).toHaveBeenCalledTimes(1);
    expect(body().value).toBe("My version");
  });

  it("stops announcing the notice as an alert after it has been read once", () => {
    vi.useFakeTimers();
    try {
      render(<Harness session={makeSession({ conflict: true })} />);
      expect(screen.getByRole("alert")).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(1000));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByText("File changed outside Glassbox")).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("NoteEditor — a front matter title (D9)", () => {
  const source: DocumentSource = {
    path: "plain.md",
    kind: "markdown",
    titleSource: "front matter",
    diagnostics: [],
    metadataLocked: false,
    rawFrontMatter: "---\ntitle: Plain\n---",
    revision: "r1",
    idOrigin: "registry",
    newline: "lf",
    declaredAuthorship: null,
    text: "---\ntitle: Plain\n---\nHello world",
  };

  it("commits the title through the session on Enter", async () => {
    const user = userEvent.setup();
    const onPatchMeta = vi.fn(async () => ({ ok: true as const }));
    render(
      <Harness
        note={makeNote({ source })}
        session={makeSession({ onPatchMeta })}
      />,
    );
    const title = screen.getByRole("textbox", { name: "Note title" });
    expect(title).not.toHaveAttribute("readonly");
    await user.clear(title);
    await user.type(title, "Renamed{Enter}");
    expect(onPatchMeta).toHaveBeenCalledWith({
      kind: "title",
      value: "Renamed",
    });
  });

  it("does not commit an unchanged title", async () => {
    const user = userEvent.setup();
    const onPatchMeta = vi.fn(async () => ({ ok: true as const }));
    render(
      <Harness
        note={makeNote({ source })}
        session={makeSession({ onPatchMeta })}
      />,
    );
    await user.click(screen.getByRole("textbox", { name: "Note title" }));
    await user.tab();
    expect(onPatchMeta).not.toHaveBeenCalled();
  });
});
