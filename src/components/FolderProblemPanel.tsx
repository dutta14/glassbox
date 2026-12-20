// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md (Integration, item 1)
import { useEffect, useRef } from "react";
import type { FolderProblem } from "../workspace/flow";
import { BROWSER_ONLY_LABEL } from "../workspace/identity";
import "../styles/WorkspaceGate.css";

interface FolderProblemPanelProps {
  problem: FolderProblem;
  canChooseFolder: boolean;
  /** Set when a workspace is already open, so the writer can go back to it. */
  onKeepCurrent: (() => void) | null;
  onTryAgain: () => void;
  onChooseAnother: () => void;
  onOpenBrowserOnly: (() => void) | null;
}

const titleFor = (problem: FolderProblem): string => {
  if (problem.subject === "manifest") {
    return problem.kind === "unsupported"
      ? "This folder needs a newer Glassbox"
      : "This folder's workspace file cannot be used";
  }
  if (problem.subject === "journal") {
    return "This folder's adoption record cannot be used";
  }
  if (problem.subject === "identity") {
    return "This folder's copy did not finish";
  }
  return problem.kind === "denied"
    ? "Glassbox cannot read this folder"
    : "This folder could not be read";
};

export const FolderProblemPanel = ({
  problem,
  canChooseFolder,
  onKeepCurrent,
  onTryAgain,
  onChooseAnother,
  onOpenBrowserOnly,
}: FolderProblemPanelProps) => {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <main className="gate" aria-labelledby="gate-problem-title">
      <h1
        id="gate-problem-title"
        className="gate__title"
        ref={headingRef}
        tabIndex={-1}
      >
        {titleFor(problem)}
      </h1>
      <p className="gate__body" role="alert">
        {problem.message}
      </p>
      <div className="gate__actions">
        <button
          type="button"
          className="gate__button gate__button--primary"
          onClick={onTryAgain}
        >
          Try again
        </button>
        {canChooseFolder && (
          <button
            type="button"
            className="gate__button"
            onClick={onChooseAnother}
          >
            Choose another folder
          </button>
        )}
        {onKeepCurrent && (
          <button
            type="button"
            className="gate__button"
            onClick={onKeepCurrent}
          >
            Keep the current workspace
          </button>
        )}
        {onOpenBrowserOnly && (
          <button
            type="button"
            className="gate__button"
            onClick={onOpenBrowserOnly}
          >
            Open {BROWSER_ONLY_LABEL}
          </button>
        )}
      </div>
      <details className="gate__details">
        <summary>Show technical details</summary>
        <p className="gate__note">
          {problem.detail} Folder: {problem.folderName}.
        </p>
      </details>
    </main>
  );
};
