// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D2.3, D6)
import type { TextEdit } from "./formatting";

/**
 * The only code that touches the body textarea's editing API. Editor 02
 * replaces this module when it swaps the engine.
 */

export interface SurfaceSnapshot {
  selectionStart: number;
  selectionEnd: number;
  selectionDirection: "forward" | "backward" | "none";
  scrollTop: number;
}

export const snapshot = (field: HTMLTextAreaElement): SurfaceSnapshot => ({
  selectionStart: field.selectionStart,
  selectionEnd: field.selectionEnd,
  selectionDirection: field.selectionDirection ?? "none",
  scrollTop: field.scrollTop,
});

export const restore = (
  field: HTMLTextAreaElement,
  snap: SurfaceSnapshot,
  focus = true,
): void => {
  if (focus) field.focus({ preventScroll: true });
  field.setSelectionRange(
    snap.selectionStart,
    snap.selectionEnd,
    snap.selectionDirection,
  );
  field.scrollTop = snap.scrollTop;
};

/* execCommand is deprecated, and it is still the one way to make a scripted
   edit join the textarea's own undo history. Typed here because the DOM
   library marks it deprecated. */
const exec = (command: string, value?: string): boolean => {
  if (typeof document.execCommand !== "function") return false;
  try {
    return document.execCommand(command, false, value);
  } catch {
    return false;
  }
};

/**
 * Applies an edit so that Cmd/Ctrl+Z undoes it like typing. Falls back to
 * setRangeText plus an input event where execCommand is refused; the text is
 * then right but undo may not cover the edit (a recorded known limitation).
 */
export const applyEdit = (field: HTMLTextAreaElement, edit: TextEdit): void => {
  field.focus({ preventScroll: true });
  field.setSelectionRange(edit.start, edit.end);
  const expected =
    field.value.slice(0, edit.start) + edit.text + field.value.slice(edit.end);
  const inserted =
    edit.text === ""
      ? exec("delete")
      : exec("insertText", edit.text) && field.value === expected;
  if (!inserted && field.value !== expected) {
    field.setRangeText(edit.text, edit.start, edit.end, "end");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  field.setSelectionRange(edit.selection.start, edit.selection.end);
};

export const undo = (field: HTMLTextAreaElement): void => {
  field.focus({ preventScroll: true });
  exec("undo");
};

export const redo = (field: HTMLTextAreaElement): void => {
  field.focus({ preventScroll: true });
  exec("redo");
};

/** Selects the whole buffer, for copying by hand after a clipboard refusal. */
export const selectAll = (field: HTMLTextAreaElement): void => {
  field.focus({ preventScroll: true });
  field.setSelectionRange(0, field.value.length);
};
