// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D6, D17.2)
import { useState, type KeyboardEvent, type MouseEvent } from "react";
import { COPY } from "../../engine/copy";
import type { FormatAction } from "../../editor/formatting";

export type ToolbarAction = FormatAction | "undo" | "redo";

interface ToolbarItem {
  id: ToolbarAction;
  label: string;
  /** Shown on the button. The label is the accessible name. */
  glyph: string;
  keys?: (mac: boolean) => string;
}

const ITEMS: readonly ToolbarItem[] = [
  {
    id: "bold",
    label: COPY.editor.bold,
    glyph: "B",
    keys: (m) => (m ? "Meta+B" : "Control+B"),
  },
  {
    id: "italic",
    label: COPY.editor.italic,
    glyph: "I",
    keys: (m) => (m ? "Meta+I" : "Control+I"),
  },
  {
    id: "link",
    label: COPY.editor.link,
    glyph: "Link",
    keys: (m) => (m ? "Meta+K" : "Control+K"),
  },
  { id: "list", label: COPY.editor.list, glyph: "List" },
  { id: "code", label: COPY.editor.code, glyph: "Code" },
  {
    id: "undo",
    label: COPY.editor.undo,
    glyph: "Undo",
    keys: (m) => (m ? "Meta+Z" : "Control+Z"),
  },
  {
    id: "redo",
    label: COPY.editor.redo,
    glyph: "Redo",
    keys: (m) => (m ? "Shift+Meta+Z" : "Control+Y"),
  },
];

/* Keeps the body field focused and its selection intact when a button is
   pressed with a pointer. */
const keepFocus = (e: MouseEvent) => e.preventDefault();

interface FormatToolbarProps {
  mac: boolean;
  disabled: boolean;
  onAction: (action: ToolbarAction) => void;
}

/** One Tab stop; arrow keys move between the buttons (roving tabindex). */
export const FormatToolbar = ({
  mac,
  disabled,
  onAction,
}: FormatToolbarProps) => {
  const [active, setActive] = useState(0);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    let next = -1;
    if (e.key === "ArrowRight") next = (active + 1) % ITEMS.length;
    else if (e.key === "ArrowLeft")
      next = (active - 1 + ITEMS.length) % ITEMS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = ITEMS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    setActive(next);
    e.currentTarget
      .querySelectorAll<HTMLButtonElement>("button")
      [next]?.focus();
  };

  return (
    <div
      role="toolbar"
      aria-label={COPY.editor.toolbar}
      aria-disabled={disabled || undefined}
      className="editor-toolbar"
      onKeyDown={onKeyDown}
    >
      {ITEMS.map((item, i) => (
        <button
          key={item.id}
          type="button"
          className={`editor-toolbar__button editor-toolbar__button--${item.id}`}
          aria-label={item.label}
          title={item.label}
          aria-keyshortcuts={item.keys?.(mac)}
          tabIndex={i === active ? 0 : -1}
          disabled={disabled}
          onMouseDown={keepFocus}
          onFocus={() => setActive(i)}
          onClick={() => onAction(item.id)}
        >
          <span aria-hidden="true">{item.glyph}</span>
        </button>
      ))}
      <span className="editor-toolbar__hint" aria-hidden="true">
        {COPY.editor.toolbarHint(mac)}
      </span>
    </div>
  );
};
