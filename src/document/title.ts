// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D2)
// Contract: specs/roadmap-architecture/editor-03-document-index.md (D2, O1)

import type { FrontMatterValue } from "./frontmatter";
import { flattenInline, scanBlocks } from "./headings";
import type { Diagnostic, TitleSource } from "./types";

export { flattenInline };

export const UNTITLED_DOCUMENT = "Untitled document";

/**
 * The first level-1 heading, ATX or setext, as plain text, found by the
 * lane's heading scanner (Editor 03, owner decision O1). Null when there is
 * none. Headings in code, HTML blocks, blockquotes and list items do not
 * count, and an empty H1 is passed over.
 */
export const firstHeading = (body: string): string | null => {
  let found: string | null = null;
  scanBlocks(
    body,
    {
      heading: ({ level, raw }) => {
        if (level !== 1) return false;
        const text = flattenInline(raw);
        if (text === "") return false;
        found = text;
        return true;
      },
    },
    { frontMatter: false },
  );
  return found;
};

export interface ResolvedTitle {
  title: string;
  source: TitleSource;
  diagnostics: Diagnostic[];
}

export const fileStem = (path: string): string =>
  (path.split("/").pop() ?? path).replace(/\.md$/i, "");

const describe = (value: FrontMatterValue): string =>
  value === null
    ? "empty (null)"
    : Array.isArray(value)
      ? "a list"
      : typeof value === "number"
        ? "a number"
        : "true or false";

/**
 * Front matter title, first H1, file name, then the fallback. `stem` is null
 * for a Glassbox note, whose file name is a generated slug; its fallback is
 * the empty title the app already shows as "Untitled".
 */
export const resolveTitle = (
  declared: FrontMatterValue | undefined,
  body: string,
  stem: string | null,
  line?: number,
): ResolvedTitle => {
  const diagnostics: Diagnostic[] = [];
  if (typeof declared === "string") {
    if (declared.trim() !== "")
      return { title: declared, source: "front matter", diagnostics };
  } else if (declared !== undefined) {
    diagnostics.push({
      code: "title-not-text",
      message: `The front matter title is ${describe(declared)}, not text, so it was not used.`,
      line,
    });
  }
  const heading = firstHeading(body);
  if (heading !== null)
    return { title: heading, source: "first heading", diagnostics };
  if (stem !== null && stem.trim() !== "")
    return { title: stem, source: "file name", diagnostics };
  return {
    title: stem === null ? "" : UNTITLED_DOCUMENT,
    source: "untitled",
    diagnostics,
  };
};
