// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D2)

import type { FrontMatterValue } from "./frontmatter";
import type { Diagnostic, TitleSource } from "./types";

export const UNTITLED_DOCUMENT = "Untitled document";

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

const decodeEntities = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code =
        name[1] === "x" || name[1] === "X"
          ? parseInt(name.slice(2), 16)
          : parseInt(name.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });

/** Heading Markdown as the plain words a reader sees. */
export const flattenInline = (text: string): string =>
  decodeEntities(
    text
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1")
      .replace(/<((?:https?|mailto):[^>\s]+)>/gi, "$1")
      .replace(/(`+)([^`]*?)\1/g, "$2")
      .replace(/(\*\*|\*|~~)(?=\S)(.*?\S)\1/g, "$2")
      .replace(/(^|\W)(__|_)(?=\S)(.*?\S)\2(?!\w)/g, "$1$3")
      .replace(/\\([!-/:-@[-`{-~])/g, "$1"),
  )
    .replace(/\s+/g, " ")
    .trim();

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const SETEXT_1 = /^ {0,3}=+[ \t]*$/;
const SETEXT_2 = /^ {0,3}-+[ \t]*$/;
const INDENTED = /^(?: {4}|\t)/;
const BLOCK_START = /^ {0,3}(?:>|[-*+][ \t]|\d{1,9}[.)][ \t]|<)/;

/**
 * The first level-1 heading outside fenced and indented code, ATX or setext,
 * as plain text. Null when there is none.
 */
export const firstHeading = (body: string): string | null => {
  const lines = body.split("\n");
  let fence: string | null = null;
  let paragraph: string[] = [];
  for (const line of lines) {
    if (fence !== null) {
      const close = FENCE_CLOSE.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length)
        fence = null;
      continue;
    }
    if (line.trim() === "") {
      paragraph = [];
      continue;
    }
    if (paragraph.length === 0 && INDENTED.test(line)) continue;
    const open = FENCE.exec(line);
    if (
      open &&
      !(open[1][0] === "`" && line.slice(open[0].length).includes("`"))
    ) {
      fence = open[1];
      paragraph = [];
      continue;
    }
    const atx = ATX.exec(line);
    if (atx) {
      paragraph = [];
      if (atx[1].length === 1) {
        const text = flattenInline(atx[2] ?? "");
        if (text !== "") return text;
      }
      continue;
    }
    if (paragraph.length > 0 && SETEXT_1.test(line)) {
      const text = flattenInline(paragraph.join(" "));
      if (text !== "") return text;
      paragraph = [];
      continue;
    }
    if (paragraph.length > 0 && SETEXT_2.test(line)) {
      paragraph = [];
      continue;
    }
    if (BLOCK_START.test(line)) {
      paragraph = [];
      continue;
    }
    paragraph.push(line);
  }
  return null;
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
