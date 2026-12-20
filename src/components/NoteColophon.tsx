import { useContext, type ReactNode } from "react";
import type { Note } from "../types";
import type { ImportRecord } from "../provenance/types";
import { ProvenanceContext } from "../hooks/useProvenance";
import { COPY } from "../engine/copy";
import { readingTime } from "../utils/readingTime";
import {
  METADATA_UNREADABLE,
  hasMetadataProblem,
  isBlockProblem,
  titleSourceLabel,
} from "../document/messages";
import type { DocumentSource } from "../document/types";
import "../styles/NoteEditor.css";

const formatWritten = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = Date.now();
  const diff = Math.max(0, now - d.getTime());
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  // The year is always carried. Notes here go back well over a decade, and a
  // bare "Dec 28" on something written in 2010 reads as though it were written
  // last winter.
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

const formatSourceDate = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

const CLASSIFICATION: Record<
  ImportRecord["authorship"]["classification"],
  string
> = {
  owner: "Owner-authored",
  other: "Other author",
  unknown: "Unknown",
};

/* Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (D9).
   Only for imported notes; a note written here has no provenance line. */
const ProvenanceLine = ({ record }: { record: ImportRecord }) => {
  const { sourceDate, authorship } = record;
  const date = sourceDate
    ? `${formatSourceDate(sourceDate.value)} (${sourceDate.type} · ${sourceDate.origin})`
    : "Unknown";
  return (
    <p className="editor__provenance">
      Imported from {record.source.path} · Source date: {date} · Authorship:{" "}
      {CLASSIFICATION[authorship.classification]} ({authorship.origin})
    </p>
  );
};

/* Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D7).
   Where a document read from a folder came from, and what could not be read
   in it. The source itself is one button away. */
const DocumentLines = ({
  source,
  sourceToggle,
}: {
  source: DocumentSource;
  sourceToggle?: ReactNode;
}) => {
  const label = titleSourceLabel(source);
  const showPath = source.kind === "markdown" || label !== null;
  const problem = hasMetadataProblem(source);
  /* A shared id, or a single value that could not be used (a title that is
     not text, a date that could not be read). Each says what it is. */
  const others = source.diagnostics.filter((d) => !isBlockProblem(d.code));
  return (
    <>
      {showPath && (
        <p className="editor__document">
          {label && (
            <>
              {label}
              <span className="editor__meta-separator" aria-hidden="true">
                {" · "}
              </span>
            </>
          )}
          <span className="editor__document-path">{source.path}</span>
          {!problem && sourceToggle && (
            <>
              <span className="editor__meta-separator" aria-hidden="true">
                {" · "}
              </span>
              {sourceToggle}
            </>
          )}
        </p>
      )}
      {problem && (
        <p className="editor__document-notice">
          {METADATA_UNREADABLE}
          {sourceToggle && <> {sourceToggle}</>}
        </p>
      )}
      {others.map((d) => (
        <p key={d.message} className="editor__document-notice">
          {d.message}
        </p>
      ))}
    </>
  );
};

interface NoteColophonProps {
  note: Note;
  /** Trails the reading time on the same line, as the feed's Edit link does. */
  action?: ReactNode;
  /** The "Show source" button, for a document read from a folder. */
  sourceToggle?: ReactNode;
}

/* A chapter opens with its title and nothing else, so when the note was
   written and what it is tagged with are held back to the foot. They are still
   the first thing after the prose ends, just no longer standing between the
   title and the first line.

   The date is createdAt, not updatedAt. A poem from 2011 belongs to 2011, and
   correcting a typo in it this afternoon does not make it a poem from this
   afternoon. The rail orders on createdAt for the same reason, so the foot of
   the note agrees with the list it came from. */
export const NoteColophon = ({
  note,
  action,
  sourceToggle,
}: NoteColophonProps) => {
  const record = useContext(ProvenanceContext)?.recordFor(note.id);
  return (
    <footer className="editor__colophon">
      <p className="editor__written">
        {/* createdAt holds the import time when the source gave no date, and
          that time is not when the note was written. */}
        {note.dateUnknown ? (
          COPY.dateUnknown
        ) : (
          <>
            Written{" "}
            <time dateTime={note.createdAt}>
              {formatWritten(note.createdAt)}
            </time>
          </>
        )}
        <span className="editor__meta-separator" aria-hidden="true">
          {" · "}
        </span>
        <span className="editor__reading-time">
          {readingTime(note.body)} min read
        </span>
        {action && (
          <>
            <span className="editor__meta-separator" aria-hidden="true">
              {" · "}
            </span>
            {action}
          </>
        )}
      </p>
      {note.tags.length > 0 && (
        <div className="editor__tags" role="group" aria-label="Tags">
          {note.tags.map((tag) => (
            <span key={tag} className="tag">
              {tag}
            </span>
          ))}
        </div>
      )}
      {record && <ProvenanceLine record={record} />}
      {note.source && (
        <DocumentLines source={note.source} sourceToggle={sourceToggle} />
      )}
    </footer>
  );
};
