import { describe, it, expect } from "vitest";
import { validateFileName, nameTaken, suggestAlternative } from "./fileName";
import { editorShortcut, isComposingKey, type KeyLike } from "./shortcuts";
import { applyEdit, formatEdit } from "./formatting";
import { isStillCurrent, type SaveCapture } from "./saveCapture";
import { EDITOR_COPY } from "../engine/editorCopy";

const ERR = EDITOR_COPY.fileNameErrors;

describe("validateFileName", () => {
  it("adds .md when there is no extension and keeps dots in the stem", () => {
    expect(validateFileName(" Morning pages ")).toEqual({
      ok: true,
      name: "Morning pages.md",
    });
    expect(validateFileName("v1.2 plan")).toEqual({
      ok: true,
      name: "v1.2 plan.md",
    });
    expect(validateFileName("notes.MD")).toEqual({
      ok: true,
      name: "notes.md",
    });
  });

  it.each([
    ["", ERR.empty],
    ["a/b", ERR.slash],
    ["a\\b", ERR.slash],
    ["what?", ERR.characters],
    [".hidden", ERR.dot],
    ["plan.txt", ERR.extension],
    ["trailing. ", ERR.trailing],
    ["x".repeat(198), ERR.long],
    ["con", ERR.reserved],
    ["LPT1.md", ERR.reserved],
  ])("rejects %j", (input, error) => {
    expect(validateFileName(input)).toEqual({ ok: false, error });
  });
});

describe("naming collisions", () => {
  it("compares names case-insensitively", () => {
    expect(nameTaken("Plan.md", ["plan.md"])).toBe(true);
    expect(nameTaken("plan-2.md", ["plan.md"])).toBe(false);
  });

  it("suggests the first free numbered name", () => {
    expect(suggestAlternative("plan.md", ["plan.md", "PLAN-2.md"])).toBe(
      "plan-3.md",
    );
    expect(suggestAlternative("plan-2.md", ["plan-2.md"])).toBe("plan-3.md");
  });
});

const key = (k: string, mods: Partial<KeyLike> = {}): KeyLike => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe("editorShortcut", () => {
  it("uses Cmd on a Mac and Ctrl elsewhere", () => {
    expect(editorShortcut(key("s", { metaKey: true }), true)).toBe("save");
    expect(editorShortcut(key("s", { ctrlKey: true }), true)).toBeNull();
    expect(editorShortcut(key("B", { ctrlKey: true }), false)).toBe("bold");
    expect(editorShortcut(key("i", { metaKey: true }), false)).toBeNull();
  });

  it("leaves chords with Alt or Shift, and unknown keys, to the browser", () => {
    expect(
      editorShortcut(key("k", { metaKey: true, shiftKey: true }), true),
    ).toBeNull();
    expect(
      editorShortcut(key("k", { metaKey: true, altKey: true }), true),
    ).toBeNull();
    expect(editorShortcut(key("f", { metaKey: true }), true)).toBeNull();
  });

  it("ignores every key while an input method is composing", () => {
    expect(isComposingKey(key("Escape", { keyCode: 229 }))).toBe(true);
    expect(
      isComposingKey(key("Escape", { nativeEvent: { isComposing: true } })),
    ).toBe(true);
    expect(
      editorShortcut(key("s", { metaKey: true, isComposing: true }), true),
    ).toBeNull();
  });
});

const run = (
  action: Parameters<typeof formatEdit>[0],
  text: string,
  start: number,
  end = start,
) => {
  const edit = formatEdit(action, text, { start, end });
  const next = applyEdit(text, edit);
  return {
    next,
    selected: next.slice(edit.selection.start, edit.selection.end),
  };
};

describe("formatEdit", () => {
  it("wraps the selection for bold, italic and inline code, keeping it selected", () => {
    expect(run("bold", "a word b", 2, 6)).toEqual({
      next: "a **word** b",
      selected: "word",
    });
    expect(run("italic", "word", 0, 4)).toEqual({
      next: "*word*",
      selected: "word",
    });
    expect(run("code", "x", 0, 1)).toEqual({ next: "`x`", selected: "x" });
  });

  it("fences a multi-line code selection on its own lines", () => {
    expect(run("code", "aa\nbb\ncc", 1, 5).next).toBe("a\n```\na\nbb\n```\ncc");
  });

  it("makes a link and selects the url placeholder", () => {
    expect(run("link", "see docs", 4, 8)).toEqual({
      next: "see [docs](url)",
      selected: "url",
    });
  });

  it("toggles list markers on every selected line", () => {
    expect(run("list", "one\ntwo\nthree", 1, 5).next).toBe(
      "- one\n- two\nthree",
    );
    expect(run("list", "- one\n- two", 0, 11).next).toBe("one\ntwo");
  });

  it("never splits a surrogate pair", () => {
    const text = "a😀b";
    const { next } = run("bold", text, 2, 3);
    expect(next).toBe("a**😀**b");
  });
});

describe("isStillCurrent", () => {
  const capture: SaveCapture = {
    workspaceGeneration: 1,
    noteId: "n",
    path: "notes/n.md",
    base: "r1",
    bufferRevision: 4,
    kind: "text",
  };
  it("is current only for the same workspace generation and buffer revision", () => {
    expect(
      isStillCurrent(capture, { workspaceGeneration: 1, bufferRevision: 4 }),
    ).toBe(true);
    expect(
      isStillCurrent(capture, { workspaceGeneration: 1, bufferRevision: 5 }),
    ).toBe(false);
    expect(
      isStillCurrent(capture, { workspaceGeneration: 2, bufferRevision: 4 }),
    ).toBe(false);
  });
});
