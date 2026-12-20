// Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (D3)

/**
 * A small, forgiving reader for the YAML subset Markdown archives actually
 * use: `key: value`, quoted scalars, JSON arrays, flow lists `[a, b]` and
 * block lists. Anything else (nested maps, `|` and `>` scalars, anchors) is
 * reported as an issue and its field ignored. It never throws: a metadata
 * problem is something to show the owner, not a reason to lose the file.
 */

export interface FrontMatterField {
  value: string | string[];
  /** The file line the key is on. */
  line: number;
}

export interface LooseFrontMatter {
  /** Keys lowercased. */
  fields: Record<string, FrontMatterField>;
  /** Human copy, one per problem. */
  issues: string[];
}

/* The block starts on file line 2: line 1 is the opening `---`. */
const FIRST_LINE = 2;

const KEY_LINE = /^([A-Za-z0-9_][A-Za-z0-9_ .-]*?)\s*:(?:\s+(.*)|\s*)$/;
const LIST_ITEM = /^\s*-(?:\s+(.*)|\s*)$/;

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
  const issues: string[] = [];
  const lines = block.split("\n");

  const set = (key: string, value: string | string[], line: number) => {
    if (key in fields) {
      issues.push(
        `Line ${line}: "${key}" repeats an earlier key, so the first value was kept`,
      );
      return;
    }
    fields[key] = { value, line };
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
      issues.push(notUnderstood(line, raw));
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
        issues.push(notUnderstood(line, raw));
        i = skipIndented(i + 1);
        // A list item at column 0 is not indented; skip those too.
        while (i < lines.length && LIST_ITEM.test(lines[i])) i += 1;
        continue;
      }
      set(key, j > i + 1 ? items : "", line);
      i = j;
      continue;
    }

    if (/^[|>&*{!]/.test(value)) {
      issues.push(notUnderstood(line, raw));
      i = skipIndented(i + 1);
      continue;
    }
    if (value.startsWith("[")) {
      const items = flowList(value);
      if (items === null) issues.push(notUnderstood(line, raw));
      else set(key, items, line);
      i += 1;
      continue;
    }
    const text = scalar(value);
    if (text === null) issues.push(notUnderstood(line, raw));
    else set(key, text, line);
    i += 1;
  }
  return { fields, issues };
};
