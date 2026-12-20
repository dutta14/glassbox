// Contract: specs/roadmap-architecture/editor-03-document-index.md (D2, D4)

import { flattenInline, scanBlocks } from "./headings";

/**
 * Outgoing links of one document, as written. Nothing is resolved: a target
 * is the raw text the writer typed, and which document it names is Editor
 * 04's question. Pure, so it runs on unsaved buffers too.
 */
export interface OutgoingLink {
  kind: "wikilink" | "markdown";
  /** Raw, trimmed target; "" for a same-document link such as `[[#Notes]]`. */
  target: string;
  /** The part after `#`, or null. */
  fragment: string | null;
  /** `[[target|alias]]` or a Markdown link's text, flattened; null if none. */
  alias: string | null;
  /** 1-based line in the text passed in. */
  line: number;
}

/** Most links one document contributes to the index (D4). */
export const MAX_LINKS = 10_000;

const CODE_SPAN = /(`+)(?:(?!\1)[\s\S])*?\1/g;
const COMMENT_OPEN = "<!--";
const COMMENT_CLOSE = "-->";
const WIKILINK = /(!?)\[\[([^[\]\n]+?)\]\]/g;
const INLINE =
  /(!?)\[((?:\\.|[^\\[\]])*)\]\(\s*(<[^>\n]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;
const FULL_REF = /(!?)\[((?:\\.|[^\\[\]])*)\]\[((?:\\.|[^\\[\]])*)\]/g;
const SHORTCUT_REF = /(!?)\[((?:\\.|[^\\[\]])+)\](?![[(:])/g;
const DEFINITION = /^ {0,3}\[((?:\\.|[^\\[\]])+)\]:\s*(<[^>\n]*>|\S+)/;
const SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;

const blank = (s: string): string => " ".repeat(s.length);

const normaliseLabel = (label: string): string =>
  label.trim().replace(/\s+/g, " ").toLowerCase();

const decode = (text: string): string => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** A relative destination as `{target, fragment}`, or null for an external one. */
const relative = (
  raw: string,
): { target: string; fragment: string | null } | null => {
  const dest = raw.startsWith("<") ? raw.slice(1, -1) : raw;
  if (dest === "" || SCHEME.test(dest) || dest.startsWith("//")) return null;
  const hash = dest.indexOf("#");
  const path = hash === -1 ? dest : dest.slice(0, hash);
  const fragment = hash === -1 ? null : decode(dest.slice(hash + 1));
  return { target: decode(path), fragment: fragment === "" ? null : fragment };
};

const escaped = (line: string, at: number): boolean => {
  let n = 0;
  for (let i = at - 1; i >= 0 && line[i] === "\\"; i -= 1) n += 1;
  return n % 2 === 1;
};

interface Found {
  column: number;
  link: OutgoingLink;
}

/**
 * Wikilinks and relative Markdown links (inline and reference) in document
 * order. Recorded as nothing: anything in front matter, fenced or indented
 * code, code spans, HTML blocks and comments; embeds `![[…]]`; images; block
 * references `[[x#^id]]`; external URLs and autolinks. Links in list items
 * and blockquotes count.
 */
export const extractLinks = (
  text: string,
  options?: { frontMatter?: boolean; limit?: number },
): { links: OutgoingLink[]; truncated: boolean } => {
  const lines: { line: number; content: string; original: string }[] = [];
  const definitions = new Map<
    string,
    { target: string; fragment: string | null }
  >();
  let inComment = false;
  scanBlocks(
    text,
    {
      line: ({ kind, content, index }) => {
        if (kind !== "text") {
          if (kind === "blank") inComment = false;
          return;
        }
        let cleaned = content.replace(CODE_SPAN, blank);
        // Inline HTML comments, which may run over several lines.
        let at = 0;
        while (at < cleaned.length) {
          if (inComment) {
            const close = cleaned.indexOf(COMMENT_CLOSE, at);
            const end = close === -1 ? cleaned.length : close + 3;
            cleaned =
              cleaned.slice(0, at) +
              blank(cleaned.slice(at, end)) +
              cleaned.slice(end);
            if (close === -1) break;
            inComment = false;
            at = end;
          } else {
            const open = cleaned.indexOf(COMMENT_OPEN, at);
            if (open === -1) break;
            inComment = true;
            at = open;
          }
        }
        const def = DEFINITION.exec(cleaned);
        if (def) {
          const label = normaliseLabel(def[1]);
          const dest = relative(def[2]);
          if (dest && !definitions.has(label)) definitions.set(label, dest);
          return;
        }
        if (cleaned.includes("["))
          lines.push({ line: index + 1, content: cleaned, original: content });
      },
    },
    options,
  );

  const limit = options?.limit ?? MAX_LINKS;
  const out: OutgoingLink[] = [];
  let truncated = false;
  for (const { line, content, original } of lines) {
    const found: Found[] = [];
    let rest = content;
    for (const m of content.matchAll(WIKILINK)) {
      rest =
        rest.slice(0, m.index) +
        blank(m[0]) +
        rest.slice(m.index + m[0].length);
      if (m[1] === "!" || escaped(content, m.index)) continue;
      const inner = m[2];
      const bar = inner.indexOf("|");
      const head = bar === -1 ? inner : inner.slice(0, bar);
      const alias = bar === -1 ? null : inner.slice(bar + 1).trim() || null;
      const hash = head.indexOf("#");
      const target = (hash === -1 ? head : head.slice(0, hash)).trim();
      const fragment = hash === -1 ? null : head.slice(hash + 1).trim();
      if (fragment?.startsWith("^")) continue;
      if (target === "" && !fragment) continue;
      found.push({
        column: m.index,
        link: {
          kind: "wikilink",
          target,
          fragment: fragment || null,
          alias,
          line,
        },
      });
    }
    /* The label is read from the line before code spans were blanked, so
       `[**a** \`b\`](x.md)` keeps both words; positions are unchanged. */
    const markdown = (
      m: RegExpMatchArray & { index: number },
      dest: { target: string; fragment: string | null },
    ) => {
      const column = m.index;
      const start = column + m[1].length + 1;
      const alias = flattenInline(original.slice(start, start + m[2].length));
      found.push({
        column,
        link: {
          kind: "markdown",
          target: dest.target,
          fragment: dest.fragment,
          alias: alias === "" ? null : alias,
          line,
        },
      });
    };
    for (const m of rest.matchAll(INLINE)) {
      rest =
        rest.slice(0, m.index) +
        blank(m[0]) +
        rest.slice(m.index + m[0].length);
      if (m[1] === "!" || escaped(content, m.index)) continue;
      const dest = relative(m[3]);
      if (dest) markdown(m, dest);
    }
    if (definitions.size > 0) {
      for (const m of rest.matchAll(FULL_REF)) {
        rest =
          rest.slice(0, m.index) +
          blank(m[0]) +
          rest.slice(m.index + m[0].length);
        if (m[1] === "!" || escaped(content, m.index)) continue;
        const dest = definitions.get(normaliseLabel(m[3] || m[2]));
        if (dest) markdown(m, dest);
      }
      for (const m of rest.matchAll(SHORTCUT_REF)) {
        if (m[1] === "!" || escaped(content, m.index)) continue;
        const dest = definitions.get(normaliseLabel(m[2]));
        if (dest) markdown(m, dest);
      }
    }
    found.sort((a, b) => a.column - b.column);
    for (const f of found) {
      if (out.length >= limit) {
        truncated = true;
        break;
      }
      out.push(f.link);
    }
    if (truncated) break;
  }
  return { links: out, truncated };
};
