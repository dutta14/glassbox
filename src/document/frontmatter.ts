// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D1)
// Moved here from src/import/ (AI 03, D3), which now imports it from this file.

import type { Diagnostic, DiagnosticCode } from "./types";

/**
 * A small, forgiving reader for the YAML subset Markdown files actually use:
 * `key: value`, quoted scalars, JSON arrays, flow lists `[a, b]` and block
 * lists. Anything else (nested maps, `|` and `>` scalars, anchors, tags,
 * merges, flow maps) is reported and its field ignored. It never throws and it
 * never builds an object from YAML: a metadata problem is something to show
 * the owner, not a reason to lose the file.
 */

export interface FrontMatterField {
  value: string | string[];
  /** The file line the key is on. */
  line: number;
}

/** A scalar as YAML would type it. Never an object. */
export type FrontMatterValue = string | string[] | boolean | number | null;

export interface LooseFrontMatter {
  /** Keys lowercased. */
  fields: Record<string, FrontMatterField>;
  /** The same fields, typed: an unquoted `true`, `3` or `null` is not text. */
  values: Record<string, FrontMatterValue>;
  /** Human copy, one per problem. */
  issues: string[];
  state: "parsed" | "partial" | "duplicate-keys";
  diagnostics: Diagnostic[];
}

export const MAX_FRONT_MATTER_LINES = 256;
export const MAX_FRONT_MATTER_BYTES = 64 * 1024;
export const MAX_SCALAR_BYTES = 4 * 1024;

/* The block starts on file line 2: line 1 is the opening `---`. */
const FIRST_LINE = 2;

const KEY_LINE = /^([A-Za-z0-9_][A-Za-z0-9_ .-]*?)\s*:(?:\s+(.*)|\s*)$/;
const LIST_ITEM = /^\s*-(?:\s+(.*)|\s*)$/;
const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/;

const notUnderstood = (line: number, raw: string): string =>
  `Line ${line} not understood: ${JSON.stringify(raw.trim())}`;

/** A quoted scalar, or the text as written. Null when quoting is broken. */
const scalar = (raw: string): string | null => {
  const text = raw.trim();
  if (text.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(text);
      return typeof parsed === "string" ? parsed : null;
    } catch {
      return null;
    }
  }
  if (text.startsWith("'")) {
    if (text.length < 2 || !text.endsWith("'")) return null;
    return text.slice(1, -1).replace(/''/g, "'");
  }
  return text;
};

const typed = (raw: string, text: string): FrontMatterValue => {
  if (/^["']/.test(raw.trim())) return text;
  if (/^(null|~)$/i.test(text)) return null;
  if (/^(true|false)$/i.test(text)) return text.toLowerCase() === "true";
  if (NUMBER.test(text)) return Number(text);
  return text;
};

const flowList = (raw: string): string[] | null => {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed))
      return parsed.every((item) => typeof item === "string")
        ? parsed
        : parsed.map((item) => String(item));
  } catch {
    // Not JSON. Read it as a YAML flow list.
  }
  if (!raw.endsWith("]")) return null;
  const inner = raw.slice(1, -1).trim();
  if (inner === "") return [];
  const items: string[] = [];
  for (const part of inner.split(",")) {
    const item = scalar(part);
    if (item === null || /^[[{]/.test(item)) return null;
    if (item !== "") items.push(item);
  }
  return items;
};

const isIndented = (raw: string): boolean => /^\s/.test(raw);

export const parseLooseFrontMatter = (block: string): LooseFrontMatter => {
  const fields: Record<string, FrontMatterField> = {};
  const values: Record<string, FrontMatterValue> = {};
  const issues: string[] = [];
  const diagnostics: Diagnostic[] = [];
  let partial = false;
  let duplicate = false;

  const report = (code: DiagnosticCode, line: number, message: string) => {
    issues.push(message);
    diagnostics.push({ code, message, line });
    if (code === "front-matter-duplicate-key") duplicate = true;
    else partial = true;
  };
  const result = (): LooseFrontMatter => ({
    fields,
    values,
    issues,
    diagnostics,
    state: partial ? "partial" : duplicate ? "duplicate-keys" : "parsed",
  });

  if (block.length > MAX_FRONT_MATTER_BYTES) {
    report(
      "front-matter-too-large",
      FIRST_LINE,
      `Front matter is larger than ${MAX_FRONT_MATTER_BYTES / 1024} KiB, so none of it was read`,
    );
    return result();
  }
  let lines = block.split("\n");
  if (lines.length > MAX_FRONT_MATTER_LINES) {
    report(
      "front-matter-too-large",
      FIRST_LINE + MAX_FRONT_MATTER_LINES,
      `Front matter is longer than ${MAX_FRONT_MATTER_LINES} lines, so the rest was not read`,
    );
    lines = lines.slice(0, MAX_FRONT_MATTER_LINES);
  }

  const set = (
    key: string,
    value: string | string[],
    typedValue: FrontMatterValue,
    line: number,
  ) => {
    if (key in fields) {
      report(
        "front-matter-duplicate-key",
        line,
        `Line ${line}: "${key}" repeats an earlier key, so the first value was kept`,
      );
      return;
    }
    const size = Array.isArray(value) ? value.join("").length : value.length;
    if (size > MAX_SCALAR_BYTES) {
      report(
        "front-matter-too-large",
        line,
        `Line ${line}: "${key}" is longer than ${MAX_SCALAR_BYTES / 1024} KiB and was not read`,
      );
      return;
    }
    fields[key] = { value, line };
    values[key] = typedValue;
  };

  /* Skips the indented lines that belong to something not understood, so a
     nested map or a block scalar is one issue, not one per line. */
  const skipIndented = (from: number): number => {
    let i = from;
    while (i < lines.length && (lines[i].trim() === "" || isIndented(lines[i])))
      i += 1;
    return i;
  };

  let i = 0;
  while (i < lines.length) {
    const raw = lines[i];
    const line = i + FIRST_LINE;
    if (raw.trim() === "" || raw.trimStart().startsWith("#")) {
      i += 1;
      continue;
    }
    const match = isIndented(raw) ? null : KEY_LINE.exec(raw);
    if (!match) {
      report("front-matter-partial", line, notUnderstood(line, raw));
      i = skipIndented(i + 1);
      continue;
    }
    const key = match[1].trim().toLowerCase();
    const value = (match[2] ?? "").trim();

    if (value === "") {
      // A block list, a nested map, or simply empty.
      const items: string[] = [];
      let j = i + 1;
      let nested = false;
      while (j < lines.length) {
        const next = lines[j];
        if (next.trim() === "") {
          j += 1;
          continue;
        }
        const item = LIST_ITEM.exec(next);
        if (item) {
          const text = scalar(item[1] ?? "");
          if (text === null || /^[[{]/.test(text) || /^\S+:\s/.test(text)) {
            nested = true;
            break;
          }
          if (text !== "") items.push(text);
          j += 1;
          continue;
        }
        if (isIndented(next)) nested = true;
        break;
      }
      if (nested) {
        report("front-matter-partial", line, notUnderstood(line, raw));
        i = skipIndented(i + 1);
        // A list item at column 0 is not indented; skip those too.
        while (i < lines.length && LIST_ITEM.test(lines[i])) i += 1;
        continue;
      }
      if (j > i + 1) set(key, items, items, line);
      else set(key, "", "", line);
      i = j;
      continue;
    }

    if (/^[|>&*{!]/.test(value)) {
      report("front-matter-partial", line, notUnderstood(line, raw));
      i = skipIndented(i + 1);
      continue;
    }
    if (value.startsWith("[")) {
      const items = flowList(value);
      if (items === null)
        report("front-matter-partial", line, notUnderstood(line, raw));
      else set(key, items, items, line);
      i += 1;
      continue;
    }
    const text = scalar(value);
    if (text === null)
      report("front-matter-partial", line, notUnderstood(line, raw));
    else set(key, text, typed(value, text), line);
    i += 1;
  }
  return result();
};
