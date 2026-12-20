// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D2, D4, D7, D12, D13)
import type { MetaChange } from "../../document/metaPatch";
import type { PatchMetaResult } from "../../hooks/useNotes";

export type EditorMode = "read" | "write" | "preview";

export const modeTabId = (base: string, mode: EditorMode): string =>
  `${base}-tab-${mode}`;
export const modePanelId = (base: string, mode: EditorMode): string =>
  `${base}-panel-${mode}`;

/**
 * What the open editor can do beyond typing. App builds it (useEditorSession);
 * NoteEditor only renders it, so a story or test can hand in a plain object.
 */
export interface EditorSession {
  /** A document that has never been saved (D7). */
  isNew: boolean;
  /** The buffer differs from the last commit that is still current (D3). */
  dirty: boolean;
  /** The write guard refused a commit: "File changed outside Glassbox" (D12). */
  conflict: boolean;
  /** Changes when the buffer is replaced from disk, remounting the field. */
  remountKey: number;
  /** Save now, or open the first-save dialog. */
  onSave: () => void;
  /** The body field's compositionstart (true) and compositionend (false). */
  onComposing: (on: boolean) => void;
  onCopy: () => void;
  onDownload: () => void;
  onKeepDraft: () => void;
  onShortcuts: () => void;
  onReview: () => void;
  onReload: () => void;
  /** Absent where a rename is not offered (D8.4). */
  onRename?: () => void;
  /** Absent where metadata cannot be changed at all. */
  onPatchMeta?: (change: MetaChange) => Promise<PatchMetaResult>;
  /** A polite announcement: "Markdown copied.", a quota message. */
  notice: string | null;
}
