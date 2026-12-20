// Contract: specs/roadmap-architecture/editor-03-document-index.md (D2, D3)

/**
 * The lane's one heading scanner. A line scanner, not a Markdown parser: it
 * knows enough block structure (front matter, fenced and indented code, HTML
 * blocks, blockquotes, list items) to say which lines are top-level headings
 * and which lines are prose a link can live in. Pure: no storage, editor or
 * DOM imports, so it runs on unsaved buffers as well as committed text.
 *
 * The title rule (`firstHeading` in title.ts) is this scanner stopped at the
 * first level-1 heading, so the title and the index never disagree.
 */

/** What a line is, once its containers are taken off. */
export type LineKind = "text" | "code" | "html" | "blank" | "front-matter";

export interface ScannedLine {
  /** 0-based line number in the scanned text. */
  index: number;
  /** UTF-16 offset of the line's first character in the scanned text. */
  offset: number;
  kind: LineKind;
  /** The line without a trailing CR, list indent or blockquote markers. */
  content: string;
  /** Inside a list item or a blockquote. */
  contained: boolean;
}

export interface RawHeading {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  /** Heading Markdown before inline markup is flattened. */
  raw: string;
  index: number;
  offset: number;
}

export interface ScanVisitor {
  /** Return true to stop scanning. */
  heading?: (heading: RawHeading) => boolean | void;
  line?: (line: ScannedLine) => void;
}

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
const THEMATIC = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const LIST = /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+|$)/;
const QUOTE = /^ {0,3}>/;
const QUOTE_PREFIX = /^(?: {0,3}> ?)+/;

/* CommonMark HTML blocks, types 1-7. Types 1-5 end on a line containing
   their closer; 6 and 7 end at a blank line. Type 7 cannot interrupt a
   paragraph. */
const HTML_BLOCK_TAGS =
  "address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul";
const HTML_STARTS: readonly { start: RegExp; end: RegExp | null }[] = [
  {
    start: /^ {0,3}<(?:script|pre|style|textarea)(?:[\s>]|$)/i,
    end: /<\/(?:script|pre|style|textarea)>/i,
  },
  { start: /^ {0,3}<!--/, end: /-->/ },
  { start: /^ {0,3}<\?/, end: /\?>/ },
  { start: /^ {0,3}<![A-Za-z]/, end: />/ },
  { start: /^ {0,3}<!\[CDATA\[/, end: /\]\]>/ },
  {
    start: new RegExp(`^ {0,3}</?(?:${HTML_BLOCK_TAGS})(?:[\\s>]|/>|$)`, "i"),
    end: null,
  },
];
const HTML_TYPE_7 =
  /^ {0,3}(?:<[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][\w.:-]*(?:\s*=\s*(?:[^\s"'=<>`]+|'[^']*'|"[^"]*"))?)*\s*\/?>|<\/[A-Za-z][A-Za-z0-9-]*\s*>)[ \t]*$/;

type HtmlEnd = RegExp | "blank";

const htmlStart = (line: string, interrupting: boolean): HtmlEnd | null => {
  for (const { start, end } of HTML_STARTS)
    if (start.test(line)) return end ?? "blank";
  return !interrupting && HTML_TYPE_7.test(line) ? "blank" : null;
};

const columns = (line: string): number => {
  let col = 0;
  for (const ch of line) {
    if (ch === " ") col += 1;
    else if (ch === "\t") col += 4 - (col % 4);
    else break;
  }
  return col;
};

/** The line with `width` columns of leading whitespace removed. */
const dedent = (line: string, width: number): string => {
  let col = 0;
  let i = 0;
  while (i < line.length && col < width) {
    if (line[i] === " ") col += 1;
    else if (line[i] === "\t") col += 4 - (col % 4);
    else break;
    i += 1;
  }
  return line.slice(i);
};

/** The content column of a list item opened by `match`. */
const itemIndent = (match: RegExpExecArray): number => {
  const spaces = columns(match[3]);
  const gap = match[3] === "" || spaces > 4 ? 1 : spaces;
  return match[1].length + match[2].length + gap;
};

/** A line that would start a new block, so it cannot be a lazy continuation. */
const interrupts = (line: string): boolean =>
  ATX.test(line) ||
  FENCE.test(line) ||
  THEMATIC.test(line) ||
  QUOTE.test(line) ||
  LIST.test(line) ||
  htmlStart(line, true) !== null;

const opensFence = (content: string): string | null => {
  const open = FENCE.exec(content);
  if (!open) return null;
  // A backtick fence's info string cannot contain a backtick.
  if (open[1][0] === "`" && content.slice(open[0].length).includes("`"))
    return null;
  return open[1];
};

const closesFence = (content: string, fence: string): boolean => {
  const close = FENCE_CLOSE.exec(content);
  return (
    close !== null &&
    close[1][0] === fence[0] &&
    close[1].length >= fence.length
  );
};

/**
 * Where the body starts: past a leading front matter block, detected exactly
 * as readEnvelope does (`---` on line 1, closed by `---` or `...`). An
 * unclosed block is not front matter; the whole text is body.
 */
export const frontMatterEnd = (text: string): number => {
  const start = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const open = /^---\r?\n/.exec(text.slice(start, start + 5));
  if (!open) return 0;
  let at = start + open[0].length;
  while (at < text.length) {
    const nl = text.indexOf("\n", at);
    const end = nl === -1 ? text.length : nl + 1;
    const content = text.slice(at, nl === -1 ? text.length : nl);
    const line = content.endsWith("\r") ? content.slice(0, -1) : content;
    if (line === "---" || line === "...") return end;
    at = end;
  }
  return 0;
};

type Fence = { marker: string; context: "top" | "list" | "quote" };

/**
 * Walks `text` line by line. With `frontMatter`, a leading front matter
 * block is skipped (its lines are reported as "front-matter"). Line indexes
 * and offsets are relative to `text` either way.
 */
export const scanBlocks = (
  text: string,
  visitor: ScanVisitor,
  { frontMatter = true }: { frontMatter?: boolean } = {},
): void => {
  const bodyStart = frontMatter ? frontMatterEnd(text) : 0;
  let fence: Fence | null = null;
  let html: HtmlEnd | null = null;
  let listIndent: number | null = null;
  let inQuote = false;
  let prevBlank = true;
  let paragraph: string[] = [];
  let paragraphStart = { index: 0, offset: 0 };

  const emit = visitor.line;
  let offset = 0;
  let index = 0;
  while (offset <= text.length) {
    const nl = text.indexOf("\n", offset);
    const rawEnd = nl === -1 ? text.length : nl;
    let line = text.slice(offset, rawEnd);
    if (line.endsWith("\r")) line = line.slice(0, -1);
    if (index === 0 && line.charCodeAt(0) === 0xfeff) line = line.slice(1);
    const here = { index, offset };
    const report = (kind: LineKind, content: string, contained: boolean) =>
      emit?.({ ...here, kind, content, contained });
    const next = () => {
      offset = rawEnd + 1;
      index += 1;
    };

    if (offset < bodyStart) {
      report("front-matter", line, false);
      next();
      continue;
    }

    if (html !== null) {
      if (html === "blank" && line.trim() === "") {
        html = null;
        prevBlank = true;
        report("blank", line, false);
      } else {
        if (html !== "blank" && html.test(line)) html = null;
        report("html", line, false);
      }
      next();
      continue;
    }

    if (fence?.context === "top") {
      if (closesFence(line, fence.marker)) fence = null;
      report("code", line, false);
      next();
      continue;
    }

    if (line.trim() === "") {
      paragraph = [];
      prevBlank = true;
      inQuote = false;
      if (fence?.context === "quote") fence = null;
      report(fence ? "code" : "blank", line, listIndent !== null);
      next();
      continue;
    }

    /* A list item owns every line indented to its content column, and a
       lazy continuation of its paragraph. */
    if (listIndent !== null) {
      const indent = columns(line);
      const marker = indent < listIndent ? LIST.exec(line) : null;
      if (indent >= listIndent) {
        const content = dedent(line, listIndent);
        if (fence?.context === "list") {
          if (closesFence(content, fence.marker)) fence = null;
          report("code", content, true);
        } else {
          const opened = opensFence(content);
          if (opened !== null) fence = { marker: opened, context: "list" };
          report(opened !== null ? "code" : "text", content, true);
        }
        prevBlank = false;
        next();
        continue;
      }
      if (marker && !THEMATIC.test(line)) {
        listIndent = itemIndent(marker);
        fence = null;
        const content = line.slice(marker[0].length);
        const opened = opensFence(content);
        if (opened !== null) fence = { marker: opened, context: "list" };
        report(opened !== null ? "code" : "text", content, true);
        prevBlank = false;
        next();
        continue;
      }
      if (!prevBlank && fence === null && !interrupts(line)) {
        report("text", line, true);
        next();
        continue;
      }
      listIndent = null;
      fence = null;
    }

    if (QUOTE.test(line)) {
      inQuote = true;
      paragraph = [];
      const content = line.replace(QUOTE_PREFIX, "");
      if (fence?.context === "quote") {
        if (closesFence(content, fence.marker)) fence = null;
        report("code", content, true);
      } else {
        const opened = opensFence(content);
        if (opened !== null) fence = { marker: opened, context: "quote" };
        report(opened !== null ? "code" : "text", content, true);
      }
      prevBlank = false;
      next();
      continue;
    }
    if (inQuote) {
      if (!prevBlank && fence === null && !interrupts(line)) {
        report("text", line, true);
        next();
        continue;
      }
      inQuote = false;
      fence = null;
    }

    prevBlank = false;

    if (paragraph.length === 0 && INDENTED.test(line)) {
      report("code", line, false);
      next();
      continue;
    }

    const opened = opensFence(line);
    if (opened !== null) {
      fence = { marker: opened, context: "top" };
      paragraph = [];
      report("code", line, false);
      next();
      continue;
    }

    const htmlEnd = htmlStart(line, paragraph.length > 0);
    if (htmlEnd !== null) {
      paragraph = [];
      // Types 1-5 may close on the line they open.
      html = htmlEnd !== "blank" && htmlEnd.test(line) ? null : htmlEnd;
      report("html", line, false);
      next();
      continue;
    }

    const atx = ATX.exec(line);
    if (atx) {
      paragraph = [];
      report("text", line, false);
      const stop = visitor.heading?.({
        level: atx[1].length as RawHeading["level"],
        // A content of only hashes is the closing sequence (`### ###`).
        raw: /^#+$/.test(atx[2] ?? "") ? "" : (atx[2] ?? ""),
        ...here,
      });
      if (stop) return;
      next();
      continue;
    }

    if (paragraph.length > 0) {
      const setext = SETEXT_1.test(line) ? 1 : SETEXT_2.test(line) ? 2 : 0;
      if (setext !== 0) {
        const raw = paragraph.join(" ");
        paragraph = [];
        report("text", line, false);
        const stop = visitor.heading?.({
          level: setext as 1 | 2,
          raw,
          ...paragraphStart,
        });
        if (stop) return;
        next();
        continue;
      }
    }

    if (THEMATIC.test(line)) {
      paragraph = [];
      report("text", line, false);
      next();
      continue;
    }

    const marker = LIST.exec(line);
    if (marker) {
      paragraph = [];
      listIndent = itemIndent(marker);
      const content = line.slice(marker[0].length);
      const fenced = opensFence(content);
      if (fenced !== null) fence = { marker: fenced, context: "list" };
      report(fenced !== null ? "code" : "text", content, true);
      next();
      continue;
    }

    if (paragraph.length === 0) paragraphStart = here;
    paragraph.push(line);
    report("text", line, false);
    next();
  }
};

export interface Heading {
  /** Flattened, trimmed heading text; "" for an empty heading. */
  text: string;
  level: 1 | 2 | 3 | 4 | 5 | 6;
  /** 1-based line in the text passed in. */
  line: number;
  /** UTF-16 offset of the heading's first line in the text passed in. */
  offset: number;
}

export interface SluggedHeading extends Heading {
  /** GitHub-style anchor; null for a heading with no text. */
  slug: string | null;
}

/**
 * Every top-level ATX and setext heading in a document, in order. Headings
 * inside front matter, code, HTML blocks, blockquotes and list items are not
 * headings. `line` and `offset` are relative to the full text passed in.
 */
export const collectHeadings = (
  text: string,
  options?: { frontMatter?: boolean; limit?: number },
): { headings: Heading[]; truncated: boolean } => {
  const headings: Heading[] = [];
  const limit = options?.limit ?? Infinity;
  let truncated = false;
  scanBlocks(
    text,
    {
      heading: (h) => {
        if (headings.length >= limit) {
          truncated = true;
          return true;
        }
        headings.push({
          text: flattenInline(h.raw),
          level: h.level,
          line: h.index + 1,
          offset: h.offset,
        });
      },
    },
    options,
  );
  return { headings, truncated };
};

/**
 * The GitHub anchor convention: NFC, lowercase, drop everything but
 * letters, marks, numbers, spaces, hyphens and underscores, then each space
 * becomes a hyphen. Hyphens are not collapsed. Not the file-name `slugify`
 * in storage/markdown.ts, whose rules differ. This is the spec's `slugify`.
 */
export const headingSlug = (text: string): string =>
  text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N} _-]/gu, "")
    .replace(/ /g, "-");

/**
 * Slugs in document order. Duplicates get `-1`, `-2`, skipping a suffix a
 * literal heading already took. A heading whose slug is empty gets null and
 * consumes nothing.
 */
export const assignSlugs = <H extends { text: string }>(
  headings: readonly H[],
): (H & { slug: string | null })[] => {
  const taken = new Map<string, number>();
  return headings.map((h) => {
    const base = headingSlug(h.text);
    if (base === "") return { ...h, slug: null };
    let slug = base;
    if (taken.has(base)) {
      let n = taken.get(base)!;
      do {
        n += 1;
        slug = `${base}-${n}`;
      } while (taken.has(slug));
      taken.set(base, n);
    }
    taken.set(slug, 0);
    return { ...h, slug };
  });
};

/** Most headings one document contributes to the index (D4). */
export const MAX_HEADINGS = 2_000;

/**
 * The exported pair the lane calls (with `headingSlug`): every top-level
 * heading of a full document, front matter skipped, each with its slug.
 */
export const extractHeadings = (
  text: string,
  options?: { frontMatter?: boolean },
): SluggedHeading[] => assignSlugs(collectHeadings(text, options).headings);
