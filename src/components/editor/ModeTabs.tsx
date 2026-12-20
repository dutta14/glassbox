// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D2, D17.1)
import { useRef, type KeyboardEvent } from "react";
import { COPY } from "../../engine/copy";
import { modePanelId, modeTabId, type EditorMode } from "./session";

const MODES: readonly { id: EditorMode; label: string }[] = [
  { id: "read", label: COPY.editor.modeRead },
  { id: "write", label: COPY.editor.modeWrite },
  { id: "preview", label: COPY.editor.modePreview },
];

interface ModeTabsProps {
  /** Prefix for the tab and panel ids, unique per editor. */
  idBase: string;
  mode: EditorMode;
  onChange: (mode: EditorMode) => void;
}

/** Read, Write and Preview. Arrow keys move and activate (automatic tabs). */
export const ModeTabs = ({ idBase, mode, onChange }: ModeTabsProps) => {
  const listRef = useRef<HTMLDivElement>(null);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = MODES.findIndex((m) => m.id === mode);
    let next = -1;
    if (e.key === "ArrowRight") next = (at + 1) % MODES.length;
    else if (e.key === "ArrowLeft")
      next = (at - 1 + MODES.length) % MODES.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = MODES.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(MODES[next].id);
    listRef.current
      ?.querySelector<HTMLElement>(
        `#${CSS.escape(modeTabId(idBase, MODES[next].id))}`,
      )
      ?.focus();
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={COPY.editor.modes}
      className="editor-modes"
      onKeyDown={onKeyDown}
    >
      {MODES.map((m) => (
        <button
          key={m.id}
          id={modeTabId(idBase, m.id)}
          type="button"
          role="tab"
          className="editor-modes__tab"
          aria-selected={m.id === mode}
          aria-controls={modePanelId(idBase, m.id)}
          tabIndex={m.id === mode ? 0 : -1}
          onClick={() => onChange(m.id)}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
};
