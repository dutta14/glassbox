// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D6, D7)
//
// "Some files need attention": every file the last read could not load, and
// every document that loaded with a problem, grouped by file. The same modal
// pattern as SettingsModal: a portal, the app behind it inert, focus on the
// close button, Escape to close and Tab held inside.

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import type { DocumentProblemsReport } from "../document/problems";
import "../styles/SettingsModal.css";
import "../styles/DocumentProblems.css";

interface DocumentProblemsProps {
  report: DocumentProblemsReport;
  /** Opens a document that loaded, and closes the panel. */
  onOpen: (noteId: string) => void;
  onClose: () => void;
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const DocumentProblems = ({
  report,
  onOpen,
  onClose,
}: DocumentProblemsProps) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeRef.current?.focus();
    return () => opener?.focus();
  }, []);

  useEffect(() => {
    const root = document.getElementById("root");
    if (!root) return;
    const hadInert = root.hasAttribute("inert");
    root.setAttribute("inert", "");
    return () => {
      if (!hadInert) root.removeAttribute("inert");
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "Tab") return;
      const root = dialogRef.current;
      if (!root) return;
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>(FOCUSABLE),
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div
      className="settings-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="settings-modal document-problems"
      >
        <header className="settings-modal__header">
          <h2 id={titleId} className="settings-modal__title">
            Files that need attention
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="settings-modal__close"
            onClick={onClose}
            aria-label="Close files that need attention"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="m4 4 8 8M12 4l-8 8"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </header>

        {report.notice && (
          <p className="document-problems__notice">{report.notice}</p>
        )}

        {report.files.length === 0 ? (
          <p className="document-problems__empty">
            Every file in this workspace opened.
          </p>
        ) : (
          <ul className="document-problems__files">
            {report.files.map((file) => (
              <li key={file.path} className="document-problems__file">
                <div className="document-problems__head">
                  <h3 className="document-problems__path">{file.path}</h3>
                  {file.noteId !== null && (
                    <button
                      type="button"
                      className="document-problems__open"
                      aria-label={`Open ${file.path}`}
                      onClick={() => {
                        if (file.noteId !== null) onOpen(file.noteId);
                      }}
                    >
                      Open
                    </button>
                  )}
                </div>
                <ul className="document-problems__list">
                  {file.problems.map((problem, i) => (
                    <li
                      key={`${problem.message}-${i}`}
                      className="document-problems__problem"
                    >
                      {problem.message}
                      {problem.location && (
                        <span className="document-problems__location">
                          {" "}
                          ({problem.location})
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}

        {report.otherIgnored > 0 && (
          <p className="document-problems__ignored">
            Other files ignored: {report.otherIgnored}
          </p>
        )}
      </div>
    </div>,
    document.body,
  );
};

export default DocumentProblems;
