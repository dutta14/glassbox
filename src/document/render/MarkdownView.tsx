// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D5)
// The default export is loaded with React.lazy, so the parser and its
// dependencies stay out of the initial route.

import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Definition, Root } from "mdast";
import { splitSectionBreaks } from "../../utils/sectionBreaks";
import { parseMarkdown } from "./parse";
import {
  blocks,
  collectDefinitions,
  sectionBreak,
  type RenderContext,
} from "./renderMdast";
import "../../styles/Markdown.css";

export interface MarkdownViewProps {
  /** The Markdown to show: the note's body, past any lifted leading image. */
  body: string;
  query?: string;
  /** From `dropCapDepth`; applied only when the text opens on a paragraph. */
  cap?: number;
  headingOffset?: number;
  omitFirstHeading?: boolean;
  /** Book pages run a chapter's lines together rather than breaking them. */
  softBreaks?: "br" | "space";
  resolveDocument?: (path: string) => string | null;
  readAsset?: (path: string) => Promise<Blob | null>;
  /** The container's classes. The reading view's by default. */
  className?: string;
  /** When given, parsing waits until the container nears the viewport and
      this stands in meanwhile. The feed sets it: a long run of posts would
      otherwise parse and lay out every one, tables and all. */
  placeholder?: ReactNode;
}

type Part =
  | { kind: "text"; start: number; source: string; tree: Root }
  | { kind: "break"; start: number; number: string; opening: boolean };

const noDocuments = () => null;

/* One observer for every deferred view on the page, rather than one each. */
const waiting = new Map<Element, () => void>();
let nearby: IntersectionObserver | undefined;
const whenNear = (el: Element, show: () => void) => {
  nearby ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        nearby?.unobserve(entry.target);
        waiting.get(entry.target)?.();
        waiting.delete(entry.target);
      }
    },
    { rootMargin: "100% 0px" },
  );
  waiting.set(el, show);
  nearby.observe(el);
  return () => {
    waiting.delete(el);
    nearby?.unobserve(el);
  };
};

/* Hand-written breaks ("---" over "[2]", or a "[1]" that opens the note) are
   cut out before parsing. Left in, "text\n---" would be read as a setext
   heading and the break would vanish into it. */
const partsOf = (body: string): Part[] =>
  splitSectionBreaks(body).map((seg) =>
    seg.kind === "text"
      ? {
          kind: "text",
          start: seg.start,
          source: seg.text,
          tree: parseMarkdown(seg.text),
        }
      : seg,
  );

const opensOnParagraph = (parts: Part[], omitFirstHeading: boolean) => {
  let skippedHeading = !omitFirstHeading;
  for (const part of parts) {
    if (part.kind === "break") return false;
    for (const node of part.tree.children) {
      if (node.type === "definition") continue;
      if (!skippedHeading && node.type === "heading" && node.depth === 1) {
        skippedHeading = true;
        continue;
      }
      return node.type === "paragraph";
    }
  }
  return false;
};

const MarkdownView = ({
  body,
  query = "",
  cap = 0,
  headingOffset = 0,
  omitFirstHeading = false,
  softBreaks = "br",
  resolveDocument = noDocuments,
  readAsset,
  className = "editor__body editor__read",
  placeholder,
}: MarkdownViewProps) => {
  const [shown, setShown] = useState(
    () => !placeholder || typeof IntersectionObserver === "undefined",
  );
  const sentinel = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const container = sentinel.current?.parentElement;
    if (shown || !container) return;
    return whenNear(container, () => setShown(true));
  }, [shown]);

  const parts = useMemo(() => (shown ? partsOf(body) : []), [body, shown]);

  const content = useMemo(() => {
    const definitions = new Map<string, Definition>();
    for (const part of parts)
      if (part.kind === "text")
        for (const [id, def] of collectDefinitions(part.tree))
          if (!definitions.has(id)) definitions.set(id, def);

    const state = { lastBreak: 1, omitted: false };
    const out: ReactNode[] = [];
    for (const part of parts) {
      if (part.kind === "break") {
        state.lastBreak = Number(part.number);
        out.push(
          part.opening ? (
            <div
              key={`b${part.start}`}
              className="editor__break editor__break--opening md-break"
              data-break="true"
            >
              <span className="editor__break-number">{part.number}</span>
            </div>
          ) : (
            sectionBreak(part.number, `b${part.start}`)
          ),
        );
        continue;
      }
      const ctx: RenderContext = {
        source: part.source,
        query,
        softBreaks,
        headingOffset,
        definitions,
        resolveDocument,
        readAsset,
        omitFirstHeading,
        state,
      };
      out.push(...blocks(part.tree.children, ctx, `s${part.start}`, true));
    }
    return out;
  }, [
    parts,
    query,
    softBreaks,
    headingOffset,
    omitFirstHeading,
    resolveDocument,
    readAsset,
  ]);

  const dropCap =
    cap !== 0 && opensOnParagraph(parts, omitFirstHeading)
      ? String(cap)
      : undefined;

  if (!shown)
    return (
      <>
        {placeholder}
        <span ref={sentinel} hidden />
      </>
    );

  return (
    <div
      className={`${className} md-view`}
      data-dropcap={dropCap}
      data-markdown="true"
    >
      {content}
    </div>
  );
};

export default MarkdownView;
