// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D8.2, D10.5, D16)
import { COPY } from "../../engine/copy";
import type { DocumentSource } from "../../document/types";

interface EditorFooterProps {
  source: DocumentSource | undefined;
  isNew: boolean;
  onRename?: () => void;
  onShortcuts: () => void;
}

/** What will be kept on save, and the file-level actions. */
export const EditorFooter = ({
  source,
  isNew,
  onRename,
  onShortcuts,
}: EditorFooterProps) => (
  <footer className="editor-footer">
    <p className="editor-footer__line">
      {isNew
        ? COPY.editor.newBar
        : source
          ? `${COPY.editor.oneDocument(source.path)} · ${COPY.editor.footerKept(
              source.rawFrontMatter !== null,
              source.newline,
              source.bom === true,
            )}`
          : null}
    </p>
    {source && !isNew && (
      <p className="editor-footer__line">{COPY.editor.footerHeading}</p>
    )}
    <div className="editor-footer__actions">
      {onRename && (
        <button type="button" className="editor-action" onClick={onRename}>
          {COPY.editor.renameFile}
        </button>
      )}
      <button type="button" className="editor-action" onClick={onShortcuts}>
        {COPY.editor.shortcuts}
      </button>
    </div>
  </footer>
);
