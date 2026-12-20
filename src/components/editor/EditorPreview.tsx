// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D2.4–D2.7, D18.6)
import { useEffect, useState } from "react";
import { EDITOR_COPY } from "../../engine/editorCopy";
import { useNoteReading } from "../../hooks/useNoteReading";
import type { Note } from "../../types";
import { DocumentBody } from "../DocumentBody";

/** Past this, Preview waits to be asked (D18.6). */
export const LARGE_PREVIEW_CHARS = 1_000_000;

interface EditorPreviewProps {
  /** The buffer: the note as it is on screen, saved or not. */
  note: Pick<Note, "body" | "format">;
  /** Re-render after typing stops rather than on every keystroke (Preview). */
  idle: boolean;
  readAsset?: (path: string) => Promise<Blob | null>;
}

type IdleHandle = { cancel: () => void };

const whenIdle = (run: () => void): IdleHandle => {
  let idleId: number | null = null;
  const timer = window.setTimeout(() => {
    if (typeof window.requestIdleCallback === "function")
      idleId = window.requestIdleCallback(run, { timeout: 500 });
    else run();
  }, 150);
  return {
    cancel: () => {
      window.clearTimeout(timer);
      if (idleId !== null) window.cancelIdleCallback(idleId);
    },
  };
};

/** The buffer through the reading route's own renderer. */
const EditorPreview = ({ note, idle, readAsset }: EditorPreviewProps) => {
  const [shown, setShown] = useState(note);
  const [asked, setAsked] = useState(false);

  const stale = shown.body !== note.body || shown.format !== note.format;
  // Read follows the buffer at once; only Preview waits for typing to stop.
  if (stale && !idle) setShown(note);

  useEffect(() => {
    if (!stale || !idle) return;
    const handle = whenIdle(() => setShown(note));
    return handle.cancel;
  }, [note, stale, idle]);

  const reading = useNoteReading(shown);

  if (shown.body.length > LARGE_PREVIEW_CHARS && !asked)
    return (
      <div className="editor-preview__large">
        <p>{EDITOR_COPY.previewLarge}</p>
        <button
          type="button"
          className="editor-action"
          onClick={() => setAsked(true)}
        >
          {EDITOR_COPY.previewShow}
        </button>
      </div>
    );
  if (shown.body.trim() === "")
    return <p className="editor-preview__empty">{EDITOR_COPY.previewEmpty}</p>;
  return (
    <div className="editor-preview__body">
      <DocumentBody reading={reading} readAsset={readAsset} headingOffset={1} />
    </div>
  );
};

export default EditorPreview;
