// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D12.2)
import { useEffect, useState } from "react";
import { COPY } from "../../engine/copy";

interface ChangedOnDiskNoticeProps {
  onReview: () => void;
  onCopy: () => void;
  onReload: () => void;
}

/** Announced once as an alert, then left as a static notice. */
export const ChangedOnDiskNotice = ({
  onReview,
  onCopy,
  onReload,
}: ChangedOnDiskNoticeProps) => {
  const [announce, setAnnounce] = useState(true);
  useEffect(() => {
    const t = window.setTimeout(() => setAnnounce(false), 1000);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div
      className="editor-notice"
      role={announce ? "alert" : undefined}
      aria-labelledby="editor-notice-title"
    >
      <p id="editor-notice-title" className="editor-notice__title">
        {COPY.editor.changedOnDisk}
      </p>
      <p className="editor-notice__body">{COPY.editor.changedOnDiskBody}</p>
      <div className="editor-notice__actions">
        <button type="button" className="editor-action" onClick={onReview}>
          {COPY.editor.reviewVersions}
        </button>
        <button type="button" className="editor-action" onClick={onCopy}>
          {COPY.editor.copyMarkdown}
        </button>
        <button type="button" className="editor-action" onClick={onReload}>
          {COPY.editor.reloadFile}
        </button>
      </div>
    </div>
  );
};
