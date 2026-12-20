// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D9, D11)
import { useId, useState, type FormEvent } from "react";
import { COPY } from "../../engine/copy";
import { EDITOR_COPY } from "../../engine/editorCopy";
import type { MetaChange } from "../../document/metaPatch";
import { metadataPatchable } from "../../document/messages";
import { storedTagsOf, type PatchMetaResult } from "../../hooks/useNotes";
import type { Note } from "../../types";

/* Shown but never removable here (D9.7). */
const PROTECTED = new Set(["ai-generated", "no-ask"]);

const reasonText = (result: PatchMetaResult): string | null => {
  if (result.ok) return null;
  switch (result.reason) {
    case "invalid-tag":
      return EDITOR_COPY.tagInvalid;
    case "protected":
      return EDITOR_COPY.metaProtected;
    case "blocked":
      return COPY.editor.metaBlocked;
    case "conflict":
      return COPY.editor.changedOnDisk;
    case "failed":
      return result.message ?? COPY.editor.status.failed;
  }
};

interface DocumentDetailsProps {
  note: Note;
  readOnly: boolean;
  onPatchMeta: (change: MetaChange) => Promise<PatchMetaResult>;
}

/** Tags and metadata, changed one transaction at a time (D9). */
const DocumentDetails = ({
  note,
  readOnly,
  onPatchMeta,
}: DocumentDetailsProps) => {
  const [tag, setTag] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fieldId = useId();
  const errorId = useId();
  const source = note.source;
  const markdown = source?.kind === "markdown";
  const editable = !readOnly && (!markdown || metadataPatchable(source));
  const storedTags = storedTagsOf(note);
  const stored = new Set(storedTags);
  const bodyOnly = note.tags.filter((t) => !stored.has(t));

  const run = async (change: MetaChange) => {
    if (busy) return;
    setBusy(true);
    const result = await onPatchMeta(change);
    setBusy(false);
    setError(reasonText(result));
    if (result.ok && change.kind === "addTag") setTag("");
  };

  const onAdd = (e: FormEvent) => {
    e.preventDefault();
    if (tag.trim() === "") return;
    void run({ kind: "addTag", tag: tag.trim() });
  };

  return (
    <div className="editor-details__content">
      {markdown && !metadataPatchable(source) && (
        <p className="editor-details__note">{COPY.editor.metaBlocked}</p>
      )}
      <h3 className="editor-details__heading">{EDITOR_COPY.tags}</h3>
      <ul className="editor-details__tags">
        {storedTags.map((t) => (
          <li key={t} className="editor-details__tag">
            <span className="tag">#{t}</span>
            {PROTECTED.has(t) ? (
              <span className="editor-details__protected">
                {EDITOR_COPY.metaProtected}
              </span>
            ) : (
              editable && (
                <button
                  type="button"
                  className="editor-action"
                  aria-label={EDITOR_COPY.removeTag(t)}
                  disabled={busy}
                  onClick={() => void run({ kind: "removeTag", tag: t })}
                >
                  ×
                </button>
              )
            )}
          </li>
        ))}
        {bodyOnly.map((t) => (
          <li key={`body-${t}`} className="editor-details__tag">
            <span className="tag">#{t}</span>
          </li>
        ))}
      </ul>
      {editable && (
        <form className="editor-details__add" onSubmit={onAdd}>
          <label htmlFor={fieldId} className="sr-only">
            {EDITOR_COPY.addTag}
          </label>
          <input
            id={fieldId}
            className="editor-dialog__field"
            type="text"
            value={tag}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error !== null || undefined}
            aria-describedby={error !== null ? errorId : undefined}
            onChange={(e) => {
              setTag(e.target.value);
              setError(null);
            }}
          />
          <button type="submit" className="editor-action" disabled={busy}>
            {EDITOR_COPY.addTag}
          </button>
        </form>
      )}
      {error !== null && (
        <p id={errorId} className="editor-details__error" role="alert">
          {error}
        </p>
      )}
      {source?.rawFrontMatter && (
        <>
          <p className="editor-details__note">{EDITOR_COPY.otherKept}</p>
          <details className="editor-details__source">
            <summary>{EDITOR_COPY.showSource}</summary>
            <pre>{source.rawFrontMatter}</pre>
          </details>
        </>
      )}
    </div>
  );
};

export default DocumentDetails;
