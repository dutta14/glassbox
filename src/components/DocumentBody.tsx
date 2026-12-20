// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D5)
import { Suspense, lazy, useContext, type ReactNode } from "react";
import { DocumentLinksContext } from "../document/links";
import type { NoteReading } from "../hooks/useNoteReading";
import { ReadingView } from "./NoteReading";

/* The parser and renderer are their own chunk: nothing on the first screen
   waits for them, and until they arrive the literal view stands in, so an
   article is never empty. */
const MarkdownView = lazy(() => import("../document/render/MarkdownView"));

interface DocumentBodyProps {
  reading: NoteReading;
  query?: string;
  /** The heading level the page's title sits at, so a body H1 nests under it. */
  headingOffset?: number;
  omitFirstHeading?: boolean;
  softBreaks?: "br" | "space";
  readAsset?: (path: string) => Promise<Blob | null>;
  /** What to show while the renderer loads. The literal reading view by
      default, and then the body also waits to be scrolled near: the feed's
      long run of posts parses only what the reader can reach. */
  fallback?: ReactNode;
  className?: string;
}

/**
 * A read-only note body. Prose is rendered as Markdown; verse keeps the
 * literal view, which preserves every line and indent as typed (criterion 7).
 */
export const DocumentBody = ({
  reading,
  query,
  headingOffset,
  omitFirstHeading,
  softBreaks,
  readAsset,
  fallback,
  className,
}: DocumentBodyProps) => {
  const resolveDocument = useContext(DocumentLinksContext);
  const literal = fallback ?? <ReadingView reading={reading} query={query} />;
  if (reading.verse || reading.isEmpty) return literal;
  return (
    <Suspense fallback={literal}>
      <MarkdownView
        body={reading.readBody}
        query={query}
        cap={reading.cap}
        headingOffset={headingOffset}
        omitFirstHeading={omitFirstHeading}
        softBreaks={softBreaks}
        resolveDocument={resolveDocument}
        readAsset={readAsset}
        className={className}
        placeholder={!fallback && literal}
      />
    </Suspense>
  );
};
