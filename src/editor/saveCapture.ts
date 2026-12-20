// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D4)

/** What a commit was taken from, fixed synchronously when it is queued. */
export interface SaveCapture {
  workspaceGeneration: number;
  noteId: string;
  path: string | null;
  /** The revision the write guard compares with the bytes on disk. */
  base: string | null;
  bufferRevision: number;
  kind: "text" | "meta";
}

export interface CaptureLatest {
  workspaceGeneration: number;
  bufferRevision: number;
}

/**
 * A resolved commit makes its document Saved only if nothing moved since it
 * was captured: the same workspace generation and the same buffer revision.
 * Later typing, or a switch to another workspace, leaves it Unsaved.
 */
export const isStillCurrent = (
  capture: SaveCapture,
  latest: CaptureLatest,
): boolean =>
  capture.workspaceGeneration === latest.workspaceGeneration &&
  capture.bufferRevision === latest.bufferRevision;
