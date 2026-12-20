// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D5)

export interface KeyLike {
  key: string;
  keyCode?: number;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing?: boolean;
  nativeEvent?: { isComposing?: boolean };
}

/**
 * True while an input method owns the key. Every editor shortcut and the
 * App-level Escape return early on it, so Escape cancels a candidate instead
 * of closing the editor and Cmd/Ctrl+S never saves half-composed text.
 */
export const isComposingKey = (e: KeyLike): boolean =>
  e.isComposing === true ||
  e.nativeEvent?.isComposing === true ||
  e.keyCode === 229;

/* Some scripted and real input methods deliver keys without the composing
   flag. The body field reports its own compositionstart and compositionend
   here so the window-level Escape can still yield to it. */
let composingNow = false;
export const setEditorComposing = (value: boolean): void => {
  composingNow = value;
};
export const editorComposing = (): boolean => composingNow;

export const isMacPlatform = (): boolean =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export type EditorShortcut = "save" | "bold" | "italic" | "link";

/**
 * The editor's own keys: Cmd+S/B/I/K on a Mac, Ctrl elsewhere, with no other
 * modifier held. Everything else, Tab, Cmd/Ctrl+F, Cmd/Ctrl+E, undo and redo,
 * and any screen reader chord, is left to the browser and assistive tech.
 */
export const editorShortcut = (
  e: KeyLike,
  mac: boolean = isMacPlatform(),
): EditorShortcut | null => {
  if (isComposingKey(e)) return null;
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!mod || e.altKey || e.shiftKey) return null;
  switch (e.key.toLowerCase()) {
    case "s":
      return "save";
    case "b":
      return "bold";
    case "i":
      return "italic";
    case "k":
      return "link";
    default:
      return null;
  }
};

/** The read-only list the Keyboard shortcuts sheet shows. */
export const shortcutList = (
  mac: boolean,
): { keys: string; action: string }[] => {
  const m = mac ? "⌘" : "Ctrl+";
  return [
    { keys: `${m}S`, action: "Save now" },
    { keys: `${m}B`, action: "Bold" },
    { keys: `${m}I`, action: "Italic" },
    { keys: `${m}K`, action: "Link" },
    { keys: `${m}Z`, action: "Undo" },
    { keys: mac ? "⇧⌘Z" : "Ctrl+Shift+Z or Ctrl+Y", action: "Redo" },
    { keys: `${m}N`, action: "New document" },
    { keys: "Esc", action: "Leave the editor" },
  ];
};
