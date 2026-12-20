// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D9)
import { parseLooseFrontMatter, type FrontMatterValue } from "./frontmatter";
import type { NewlineStyle } from "./types";

/**
 * Title and tag edits as loss-aware patches over a document's front matter.
 * Only the value being changed is rewritten; every other byte of the block,
 * its key order, comments, blank lines, quoting and newline style, is kept.
 * Anything this cannot change exactly is blocked, never approximated.
 * Loaded lazily with Document details and the folder store.
 */

export type MetaChange =
  | { kind: "title"; value: string }
  | { kind: "addTag"; tag: string }
  | { kind: "removeTag"; tag: string };

export interface MetaDocument {
  /** `frontMatter.raw`: the opening and closing delimiters included. Null or "" when absent. */
  raw: string | null;
  state: "parsed" | "partial" | "unclosed" | "duplicate-keys" | null;
  gap: string;
  newline: NewlineStyle;
}

export type MetaPlan =
  | { ok: true; raw: string; gap: string; changed: boolean }
  | { ok: false; reason: "blocked" | "protected" | "invalid-tag" };

export const PROTECTED_TAGS: ReadonlySet<string> = new Set([
  "ai-generated",
  "no-ask",
]);

const TAG = /^[a-z0-9][a-z0-9-]*$/;

/** The tag as stored, or null when the hashtag rules would change it. */
export const normaliseTag = (input: string): string | null => {
  const tag = input.trim().replace(/^#/, "").toLowerCase();
  return TAG.test(tag) ? tag : null;
};

/** Whether title and tag controls may write to this document at all (D9.2). */
export const isPatchable = (
  doc: Pick<MetaDocument, "raw" | "state">,
): boolean =>
  doc.raw === null || doc.raw === ""
    ? doc.state === null
    : doc.state === "parsed";

interface Line {
  content: string;
  eol: string;
}

const splitLines = (raw: string): Line[] => {
  const lines: Line[] = [];
  const re = /([^\r\n]*)(\r\n|\n|\r|$)/g;
  for (let m = re.exec(raw); m; m = re.exec(raw)) {
    if (m[0] === "") break;
    lines.push({ content: m[1], eol: m[2] });
  }
  return lines;
};

const join = (lines: Line[]): string =>
  lines.map((l) => l.content + l.eol).join("");

const KEY_LINE = /^([A-Za-z0-9_][A-Za-z0-9_ .-]*?)\s*:(?:(\s+)(.*)|\s*)$/;
const LIST_ITEM = /^(\s*)-(?:\s+(.*)|\s*)$/;
const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/;

const findKey = (lines: Line[], key: string): number => {
  for (let i = 1; i < lines.length - 1; i += 1) {
    const m = KEY_LINE.exec(lines[i].content);
    if (m && m[1].trim().toLowerCase() === key) return i;
  }
  return -1;
};

/* Written plain only when the loose reader, and YAML, would read it back as
   the same string; otherwise double-quoted. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

const plainSafe = (value: string): boolean =>
  value !== "" &&
  value === value.trim() &&
  !/^[-?:,[\]{}#&*!|>'"%@`~]/.test(value) &&
  !/:\s|\s#|:$/.test(value) &&
  !/^(null|true|false|yes|no|on|off)$/i.test(value) &&
  !NUMBER.test(value) &&
  !CONTROL.test(value);

const doubleQuoted = (value: string): string => JSON.stringify(value);

const quoteLike = (existing: string, value: string): string => {
  if (existing.startsWith('"')) return doubleQuoted(value);
  if (existing.startsWith("'"))
    return CONTROL.test(value)
      ? doubleQuoted(value)
      : `'${value.replace(/'/g, "''")}'`;
  return plainSafe(value) ? value : doubleQuoted(value);
};

const newlineOf = (lines: Line[], at: number): string => {
  for (let i = at; i >= 0; i -= 1) if (lines[i].eol) return lines[i].eol;
  return "\n";
};

/** The inner block, as the envelope hands it to the loose reader. */
const innerBlock = (lines: Line[]): string =>
  lines
    .slice(1, -1)
    .map((l) => l.content)
    .join("\n");

const BLOCKED: MetaPlan = { ok: false, reason: "blocked" };

const sameValue = (a: FrontMatterValue, b: FrontMatterValue): boolean =>
  Array.isArray(a) && Array.isArray(b)
    ? a.length === b.length && a.every((x, i) => x === b[i])
    : a === b;

/* Re-reads the patched block: every other field must read back identically
   and the changed one as intended, or nothing is written. */
const verify = (
  before: Line[],
  after: Line[],
  key: string,
  expected: FrontMatterValue,
  read: (v: FrontMatterValue) => FrontMatterValue = (v) => v,
): boolean => {
  const old = parseLooseFrontMatter(innerBlock(before));
  const next = parseLooseFrontMatter(innerBlock(after));
  if (next.state !== "parsed") return false;
  const keys = new Set([
    ...Object.keys(old.values),
    ...Object.keys(next.values),
  ]);
  for (const k of keys) {
    if (k === key) continue;
    if (!(k in old.values) || !(k in next.values)) return false;
    if (!sameValue(old.values[k], next.values[k])) return false;
  }
  return key in next.values && sameValue(read(next.values[key]), expected);
};

const createBlock = (
  doc: MetaDocument,
  key: string,
  value: string,
): MetaPlan => {
  const nl = doc.newline === "crlf" ? "\r\n" : "\n";
  return {
    ok: true,
    raw: `---${nl}${key}: ${value}${nl}---${nl}`,
    gap: nl,
    changed: true,
  };
};

/* Lines after `index` that belong to its value: indented continuations and
   list items, up to the next top-level key. */
const valueLines = (lines: Line[], index: number): number[] => {
  const out: number[] = [];
  for (let i = index + 1; i < lines.length - 1; i += 1) {
    const { content } = lines[i];
    if (content.trim() === "") {
      out.push(i);
      continue;
    }
    if (/^\s/.test(content) || LIST_ITEM.test(content)) {
      out.push(i);
      continue;
    }
    break;
  }
  // Trailing blank lines belong to the block, not to this value.
  while (out.length > 0 && lines[out[out.length - 1]].content.trim() === "")
    out.pop();
  return out;
};

const planTitle = (doc: MetaDocument, value: string): MetaPlan => {
  if (/[\r\n]/.test(value)) return BLOCKED;
  if (!doc.raw) return createBlock(doc, "title", quoteLike("", value));
  const lines = splitLines(doc.raw);
  const at = findKey(lines, "title");
  let next: Line[];
  if (at === -1) {
    const close = lines.length - 1;
    const nl = newlineOf(lines, close - 1);
    next = [
      ...lines.slice(0, close),
      { content: `title: ${quoteLike("", value)}`, eol: nl },
      lines[close],
    ];
  } else {
    if (valueLines(lines, at).length > 0) return BLOCKED;
    const m = KEY_LINE.exec(lines[at].content);
    if (!m) return BLOCKED;
    const existing = (m[3] ?? "").trimEnd();
    if (/^[|>&*{![]/.test(existing)) return BLOCKED;
    if (/\s#/.test(existing) && !/^["']/.test(existing)) return BLOCKED;
    if (/^["']/.test(existing) && !/["']$/.test(existing)) return BLOCKED;
    const prefix = lines[at].content.slice(
      0,
      lines[at].content.length - (m[3] ?? "").length - (m[2] ?? "").length,
    );
    const replaced = `${prefix}${m[2] ?? " "}${quoteLike(existing, value)}`;
    next = lines.map((l, i) => (i === at ? { ...l, content: replaced } : l));
  }
  if (!verify(lines, next, "title", value)) return BLOCKED;
  const raw = join(next);
  return { ok: true, raw, gap: doc.gap, changed: raw !== doc.raw };
};

const tagList = (v: FrontMatterValue | undefined): string[] => {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") return v.split(/[,\s]+/).filter(Boolean);
  return [];
};

const currentTags = (lines: Line[]): string[] =>
  tagList(parseLooseFrontMatter(innerBlock(lines)).values.tags);

const planTags = (doc: MetaDocument, tag: string, add: boolean): MetaPlan => {
  if (!doc.raw) return add ? createBlock(doc, "tags", `[${tag}]`) : BLOCKED;
  const lines = splitLines(doc.raw);
  const at = findKey(lines, "tags");
  const before = at === -1 ? [] : currentTags(lines);
  const has = before.some((t) => t.toLowerCase() === tag);
  if (!add && !has) {
    // Held by `tag` or `keywords`, which this does not rewrite.
    const values = parseLooseFrontMatter(innerBlock(lines)).values;
    const elsewhere = [...tagList(values.tag), ...tagList(values.keywords)];
    if (elsewhere.some((t) => t.toLowerCase() === tag)) return BLOCKED;
  }
  if (add === has)
    return { ok: true, raw: doc.raw, gap: doc.gap, changed: false };
  let next: Line[];

  if (at === -1) {
    const close = lines.length - 1;
    next = [
      ...lines.slice(0, close),
      { content: `tags: [${tag}]`, eol: newlineOf(lines, close - 1) },
      lines[close],
    ];
  } else {
    const m = KEY_LINE.exec(lines[at].content);
    if (!m) return BLOCKED;
    const value = (m[3] ?? "").trimEnd();
    const items = valueLines(lines, at);
    const head = lines[at].content.slice(
      0,
      lines[at].content.length - (m[3] ?? "").length,
    );
    const tail = (m[3] ?? "").slice(value.length);
    if (value === "" && items.length > 0) {
      // A block sequence of plain `- item` lines.
      for (const i of items) {
        const li = LIST_ITEM.exec(lines[i].content);
        if (lines[i].content.trim() === "") continue;
        if (!li || /^["'[{&*!|>]/.test(li[2] ?? "") || /\s#/.test(li[2] ?? ""))
          return BLOCKED;
      }
      if (add) {
        const last = items[items.length - 1];
        const indent = LIST_ITEM.exec(lines[last].content)?.[1] ?? "";
        next = [
          ...lines.slice(0, last + 1),
          { content: `${indent}- ${tag}`, eol: newlineOf(lines, last) },
          ...lines.slice(last + 1),
        ];
      } else {
        const drop = items.find(
          (i) =>
            (LIST_ITEM.exec(lines[i].content)?.[2] ?? "")
              .trim()
              .toLowerCase() === tag,
        );
        if (drop === undefined) return BLOCKED;
        next = lines.filter((_, i) => i !== drop);
      }
    } else if (value.startsWith("[")) {
      if (!value.endsWith("]") || /[[\]{}#'"]/.test(value.slice(1, -1)))
        return BLOCKED;
      const inner = value.slice(1, -1);
      let replaced: string;
      if (add) {
        replaced =
          inner.trim() === "" ? `[${tag}]` : `[${inner.trimEnd()}, ${tag}]`;
      } else {
        const parts = inner.split(",");
        const index = parts.findIndex((p) => p.trim().toLowerCase() === tag);
        if (index === -1) return BLOCKED;
        const kept = parts.filter((_, i) => i !== index);
        if (kept.length > 0 && index === 0) kept[0] = kept[0].trimStart();
        replaced = `[${kept.join(",")}]`;
      }
      next = lines.map((l, i) =>
        i === at ? { ...l, content: `${head}${replaced}${tail}` } : l,
      );
    } else if (value === "") {
      if (!add) return BLOCKED;
      const sep = m[2] ? "" : " ";
      next = lines.map((l, i) =>
        i === at ? { ...l, content: `${head}${sep}[${tag}]` } : l,
      );
    } else {
      // A one-line scalar list, kept in its style.
      if (/^["'|>&*{!]/.test(value) || /\s#/.test(value) || items.length > 0)
        return BLOCKED;
      const comma = value.includes(",");
      const parts = value.split(comma ? "," : /\s+/);
      let replaced: string;
      if (add) replaced = comma ? `${value}, ${tag}` : `${value} ${tag}`;
      else {
        const kept = parts.filter((p) => p.trim().toLowerCase() !== tag);
        if (kept.length === parts.length) return BLOCKED;
        replaced = comma
          ? kept
              .map((p, i) => (i === 0 ? p.trim() : p))
              .join(",")
              .trim()
          : kept.join(" ");
      }
      if (replaced === "") replaced = "[]";
      next = lines.map((l, i) =>
        i === at ? { ...l, content: `${head}${replaced}${tail}` } : l,
      );
    }
  }
  const expected = add
    ? [...before, tag]
    : before.filter((t) => t.toLowerCase() !== tag);
  if (!verify(lines, next, "tags", expected, tagList)) return BLOCKED;
  const raw = join(next);
  return { ok: true, raw, gap: doc.gap, changed: raw !== doc.raw };
};

/**
 * Plans one metadata edit over the document's front matter. Pure. A document
 * whose block is partial, unclosed or has repeated keys is blocked whole.
 */
export const planMetaPatch = (
  doc: MetaDocument,
  change: MetaChange,
): MetaPlan => {
  if (!isPatchable(doc)) return BLOCKED;
  if (change.kind === "title") return planTitle(doc, change.value);
  const tag = normaliseTag(change.tag);
  if (tag === null) return { ok: false, reason: "invalid-tag" };
  if (change.kind === "removeTag" && PROTECTED_TAGS.has(tag))
    return { ok: false, reason: "protected" };
  return planTags(doc, tag, change.kind === "addTag");
};
