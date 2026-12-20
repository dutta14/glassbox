// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D6)

export interface TextSelection {
  start: number;
  end: number;
}

/** Replace `[start, end)` with `text`, then select `selection`. */
export interface TextEdit {
  start: number;
  end: number;
  text: string;
  selection: TextSelection;
}

export type FormatAction = "bold" | "italic" | "link" | "list" | "code";

const isHigh = (code: number) => code >= 0xd800 && code <= 0xdbff;

/* Never split a surrogate pair: an index between its halves moves outward. */
const clamp = (text: string, sel: TextSelection): TextSelection => {
  let start = Math.max(0, Math.min(sel.start, sel.end, text.length));
  let end = Math.min(text.length, Math.max(sel.start, sel.end));
  if (start > 0 && isHigh(text.charCodeAt(start - 1))) start -= 1;
  if (end > 0 && end < text.length && isHigh(text.charCodeAt(end - 1)))
    end += 1;
  return { start, end };
};

const wrap = (
  text: string,
  { start, end }: TextSelection,
  before: string,
  after: string,
): TextEdit => {
  const inner = text.slice(start, end);
  return {
    start,
    end,
    text: `${before}${inner}${after}`,
    selection: {
      start: start + before.length,
      end: start + before.length + inner.length,
    },
  };
};

const LIST_MARK = "- ";

const list = (text: string, { start, end }: TextSelection): TextEdit => {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  // A selection ending just after a newline does not take the next line.
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const nl = text.indexOf("\n", last);
  const lineEnd = nl === -1 ? text.length : nl;
  const lines = text.slice(lineStart, lineEnd).split("\n");
  const allListed = lines.every((l) => l.startsWith(LIST_MARK));
  const next = lines
    .map((l) => (allListed ? l.slice(LIST_MARK.length) : LIST_MARK + l))
    .join("\n");
  if (start === end) {
    const shift = allListed
      ? -Math.min(LIST_MARK.length, start - lineStart)
      : LIST_MARK.length;
    return {
      start: lineStart,
      end: lineEnd,
      text: next,
      selection: { start: start + shift, end: start + shift },
    };
  }
  return {
    start: lineStart,
    end: lineEnd,
    text: next,
    selection: { start: lineStart, end: lineStart + next.length },
  };
};

const code = (text: string, sel: TextSelection): TextEdit => {
  const inner = text.slice(sel.start, sel.end);
  if (!inner.includes("\n")) return wrap(text, sel, "`", "`");
  const lead = sel.start === 0 || text[sel.start - 1] === "\n" ? "" : "\n";
  const tail = sel.end === text.length || text[sel.end] === "\n" ? "" : "\n";
  const before = `${lead}\`\`\`\n`;
  const body = inner.endsWith("\n") ? inner : `${inner}\n`;
  return {
    start: sel.start,
    end: sel.end,
    text: `${before}${body}\`\`\`${tail}`,
    selection: {
      start: sel.start + before.length,
      end: sel.start + before.length + inner.length,
    },
  };
};

const link = (text: string, sel: TextSelection): TextEdit => {
  const inner = text.slice(sel.start, sel.end);
  const urlAt = sel.start + 1 + inner.length + 2;
  return {
    start: sel.start,
    end: sel.end,
    text: `[${inner}](url)`,
    selection: { start: urlAt, end: urlAt + 3 },
  };
};

/**
 * The edit a toolbar action makes. Pure: it changes only the selected span
 * (or the selected lines, for a list) and says what to select afterwards.
 */
export const formatEdit = (
  action: FormatAction,
  text: string,
  selection: TextSelection,
): TextEdit => {
  const sel = clamp(text, selection);
  switch (action) {
    case "bold":
      return wrap(text, sel, "**", "**");
    case "italic":
      return wrap(text, sel, "*", "*");
    case "code":
      return code(text, sel);
    case "link":
      return link(text, sel);
    case "list":
      return list(text, sel);
  }
};

/** What the text reads after an edit. For tests and the fallback path. */
export const applyEdit = (text: string, edit: TextEdit): string =>
  text.slice(0, edit.start) + edit.text + text.slice(edit.end);
