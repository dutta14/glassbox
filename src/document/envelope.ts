// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D1, D2, D6)

import type { Note, NoteFormat } from "../types";
import { parseNote } from "../storage/markdown";
import { parseTags } from "../storage/notes";
import { fingerprint } from "../provenance/evidence";
import { DATE_KEYS } from "../provenance/dateKeys";
import type { TypedDate } from "../provenance/types";
import {
  parseLooseFrontMatter,
  type FrontMatterValue,
  type LooseFrontMatter,
} from "./frontmatter";
import { fileStem, resolveTitle } from "./title";
import type {
  Diagnostic,
  DocumentSource,
  NewlineStyle,
  TitleSource,
} from "./types";

/**
 * Reads one Markdown file into what the app needs without losing what it does
 * not understand. Everything outside the body is kept as bytes so a body edit
 * writes back the same BOM, front matter, separator and final newline (D3).
 */

export const MAX_DOCUMENT_BYTES = 5_242_880;

export interface DocumentEnvelope {
  path: string;
  kind: "glassbox" | "markdown";
  bom: boolean;
  newline: NewlineStyle;
  finalNewline: boolean;
  frontMatter: null | {
    raw: string;
    state: "parsed" | "partial" | "unclosed" | "duplicate-keys";
    fields: Record<string, FrontMatterValue>;
    diagnostics: Diagnostic[];
  };
  /** The line endings between the front matter and the body, verbatim. */
  gap: string;
  bodyStart: number;
  body: string;
  /** The body and final newline exactly as written, kept only for a mixed file (D3). */
  rawBody?: string;
  declaredId: string | null;
  title: string;
  titleSource: TitleSource;
  diagnostics: Diagnostic[];
  revision: string;
  bytesFingerprint: string;
  /** The decoded original, without the BOM. */
  text: string;
  meta: DocumentMeta;
}

export interface DocumentMeta {
  tags: string[];
  /** The declared tags without the body's hashtags (Notes 05 D11). */
  storedTags?: string[];
  createdAt: string | null;
  /** Every readable typed date in the front matter (AI 04 D2). */
  sourceDates?: TypedDate[];
  format?: NoteFormat;
  authorship: "owner" | "other" | null;
  /** The note a strict Glassbox file holds, exactly as parseNote reads it. */
  legacy: Note | null;
}

export type Decoded =
  { ok: true; text: string; bom: boolean } | { ok: false; byteOffset?: number };

const SCAN_LIMIT = 64 * 1024;

const decodes = (bytes: Uint8Array, stream = true): boolean => {
  try {
    new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes, {
      stream,
    });
    return true;
  } catch {
    return false;
  }
};

/**
 * Where the first ill-formed sequence starts, within the first 64 KiB. The
 * byte that breaks it may be a continuation byte or two later, so the answer
 * steps back to the end of the last complete character.
 */
const firstInvalidByte = (bytes: Uint8Array): number | undefined => {
  let hi = Math.min(bytes.length, SCAN_LIMIT);
  if (decodes(bytes.subarray(0, hi))) return undefined;
  let lo = 0;
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if (decodes(bytes.subarray(0, mid))) lo = mid;
    else hi = mid;
  }
  let start = hi - 1;
  while (
    start > 0 &&
    hi - 1 - start < 3 &&
    !decodes(bytes.subarray(0, start), false)
  )
    start -= 1;
  return start;
};

export const decodeDocument = (bytes: Uint8Array): Decoded => {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return { ok: false, byteOffset: firstInvalidByte(bytes) };
  }
  const bom = text.charCodeAt(0) === 0xfeff;
  return { ok: true, text: bom ? text.slice(1) : text, bom };
};

/** FNV-1a over the raw bytes and their length. Cheap, sync, and blind to nothing. */
export const bytesFingerprint = (bytes: Uint8Array): string => {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return `${bytes.length.toString(36)}-${hash.toString(16).padStart(8, "0")}`;
};

const newlineStyle = (text: string): NewlineStyle => {
  const cr = text.split("\r").length - 1;
  if (cr === 0) return "lf";
  const lf = text.split("\n").length - 1;
  const crlf = text.split("\r\n").length - 1;
  return crlf === cr && crlf === lf ? "crlf" : "mixed";
};

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A day is noon local time on that day, as AI 03 stores it. */
const parseDate = (raw: string): string | null => {
  const text = raw.trim();
  const day = DAY.exec(text);
  if (day) {
    const [y, m, d] = [Number(day[1]), Number(day[2]), Number(day[3])];
    const date = new Date(y, m - 1, d, 12);
    return date.getMonth() === m - 1 && date.getDate() === d
      ? date.toISOString()
      : null;
  }
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{1,2}:\d{2}/.test(text)) return null;
  const t = Date.parse(text.replace(" ", "T"));
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};

const list = (value: FrontMatterValue | undefined): string[] =>
  value === undefined || value === null
    ? []
    : Array.isArray(value)
      ? value
      : [String(value)];

const isTrue = (value: FrontMatterValue | undefined): boolean =>
  value === true || (typeof value === "string" && /^yes$/i.test(value.trim()));

const HASHTAG = /#[a-z0-9][a-z0-9-]*/gi;

export const bodyTags = (body: string): string[] =>
  parseTags((body.match(HASHTAG) ?? []).join(" "));

interface Split {
  frontMatter: DocumentEnvelope["frontMatter"];
  parsed: LooseFrontMatter | null;
  gap: string;
  bodyStart: number;
}

const OPEN = /^---\r?\n/;
const LINE = /[^\n]*(?:\n|$)/g;

const split = (text: string): Split => {
  const open = OPEN.exec(text);
  if (!open) return { frontMatter: null, parsed: null, gap: "", bodyStart: 0 };
  LINE.lastIndex = open[0].length;
  let end = -1;
  let blockEnd = open[0].length;
  for (let m = LINE.exec(text); m && m[0] !== ""; m = LINE.exec(text)) {
    const content = m[0].replace(/\r?\n$/, "");
    if (content === "---" || content === "...") {
      blockEnd = m.index;
      end = m.index + m[0].length;
      break;
    }
  }
  if (end === -1) {
    const message =
      "Front matter opens on line 1 but never closes, so the whole file is shown as text.";
    return {
      frontMatter: {
        raw: "",
        state: "unclosed",
        fields: {},
        diagnostics: [{ code: "front-matter-unclosed", message, line: 1 }],
      },
      parsed: null,
      gap: "",
      bodyStart: 0,
    };
  }
  const block = text
    .slice(open[0].length, blockEnd)
    .replace(/\r\n?/g, "\n")
    .replace(/\n$/, "");
  const parsed = parseLooseFrontMatter(block);
  const gap = /^\r?\n/.exec(text.slice(end))?.[0] ?? "";
  return {
    frontMatter: {
      raw: text.slice(0, end),
      state: parsed.state,
      fields: parsed.values,
      diagnostics: parsed.diagnostics,
    },
    parsed,
    gap,
    bodyStart: end + gap.length,
  };
};

const SOURCE_DATE_KEYS = ["createdat", "published", "date", "created"];

/* `createdAt` is Glassbox's own key and means created; the rest follow the
   importer's table. */
const TYPED_DATE_KEYS = [
  { key: "createdat", type: "created" as const },
  ...DATE_KEYS,
];

const typedDates = (fields: Record<string, FrontMatterValue>): TypedDate[] => {
  const found: TypedDate[] = [];
  for (const { key, type } of TYPED_DATE_KEYS) {
    const value = fields[key];
    if (typeof value !== "string") continue;
    const parsed = parseDate(value);
    if (parsed === null) continue;
    found.push({
      value: parsed,
      type,
      origin: "source metadata",
      precision: DAY.test(value.trim()) ? "day" : "instant",
    });
  }
  return found;
};

/**
 * Pure. `text` is the decoded file without its BOM. Never throws: a file that
 * decoded is always a document.
 */
export const readEnvelope = (
  path: string,
  text: string,
  bom: boolean,
  bytesPrint: string,
): DocumentEnvelope => {
  const newline = newlineStyle(text);
  const revision = fingerprint(text);
  const strict = bom ? null : parseNote(text);
  const legacy = strict?.ok ? strict.note : null;
  const { frontMatter, parsed, gap, bodyStart } = split(text);

  const rest = text.slice(bodyStart);
  const finalNewline = rest.endsWith("\n");
  const body = rest.replace(/\r?\n$/, "").replace(/\r\n?/g, "\n");
  const fields = frontMatter?.fields ?? {};
  const line = (key: string) => parsed?.fields[key]?.line;
  const diagnostics: Diagnostic[] = [...(frontMatter?.diagnostics ?? [])];

  const base = {
    path,
    bom,
    newline,
    finalNewline,
    frontMatter,
    gap,
    bodyStart,
    body,
    ...(newline === "mixed" ? { rawBody: rest } : {}),
    revision,
    bytesFingerprint: bytesPrint,
    text,
  };

  if (legacy) {
    const resolved = resolveTitle(legacy.title, legacy.body, null);
    return {
      ...base,
      kind: "glassbox",
      declaredId: legacy.id,
      title: resolved.title,
      titleSource: resolved.source,
      diagnostics: [],
      meta: {
        tags: legacy.tags,
        createdAt: legacy.createdAt || null,
        ...(legacy.format ? { format: legacy.format } : {}),
        authorship: null,
        legacy,
      },
    };
  }

  const resolved = resolveTitle(
    fields.title,
    body,
    fileStem(path),
    line("title"),
  );
  diagnostics.push(...resolved.diagnostics);

  let createdAt: string | null = null;
  for (const key of SOURCE_DATE_KEYS) {
    const value = fields[key];
    if (value === undefined || value === null || value === "") continue;
    createdAt = typeof value === "string" ? parseDate(value) : null;
    if (createdAt === null)
      diagnostics.push({
        code: "date-unreadable",
        message: `The date in "${key}" could not be read, so the date is unknown.`,
        line: line(key),
      });
    break;
  }

  let authorship: DocumentMeta["authorship"] = null;
  const declared = fields.authorship;
  if (typeof declared === "string" && /^(owner|other)$/i.test(declared.trim()))
    authorship = declared.trim().toLowerCase() as "owner" | "other";
  else if (declared !== undefined && declared !== null && declared !== "")
    diagnostics.push({
      code: "authorship-invalid",
      message: 'Authorship should be "owner" or "other", so it was not used.',
      line: line("authorship"),
    });
  const aiGenerated = isTrue(fields["ai-generated"]);
  if (aiGenerated) authorship = "other";

  const declaredTags = [
    ...list(fields.tags),
    ...list(fields.tag),
    ...list(fields.keywords),
  ];
  const provenance = [
    ...(isTrue(fields.exclude) || isTrue(fields["glassbox-exclude"])
      ? ["no-ask"]
      : []),
    ...(aiGenerated ? ["ai-generated"] : []),
  ];
  const tags = parseTags(
    [...declaredTags, ...bodyTags(body), ...provenance].join(","),
  );
  const storedTags = parseTags([...declaredTags, ...provenance].join(","));
  const format = fields.format;
  const id = fields.id;
  const sourceDates = typedDates(fields);

  return {
    ...base,
    kind: "markdown",
    declaredId:
      typeof id === "string" && id.trim() !== ""
        ? id.trim()
        : typeof id === "number"
          ? String(id)
          : null,
    title: resolved.title,
    titleSource: resolved.source,
    diagnostics,
    meta: {
      tags,
      storedTags,
      createdAt,
      ...(sourceDates.length > 0 ? { sourceDates } : {}),
      ...(format === "verse" || format === "prose" ? { format } : {}),
      authorship,
      legacy: null,
    },
  };
};

/** The note the app shows for a document. Dates the file lacks come from its mtime. */
export const noteFromEnvelope = (
  envelope: DocumentEnvelope,
  id: string,
  idOrigin: DocumentSource["idOrigin"],
  lastModified: number,
  extra: Diagnostic[] = [],
): Note => {
  const fileIso = new Date(lastModified).toISOString();
  const markdown = envelope.kind === "markdown";
  const source: DocumentSource = {
    path: envelope.path,
    kind: envelope.kind,
    titleSource: envelope.titleSource,
    diagnostics: [...envelope.diagnostics, ...extra],
    metadataLocked: markdown,
    rawFrontMatter: envelope.frontMatter?.raw || null,
    revision: envelope.revision,
    idOrigin,
    newline: envelope.newline,
    declaredAuthorship: envelope.meta.authorship,
    text: envelope.text,
    bom: envelope.bom,
    frontMatterState: envelope.frontMatter?.state ?? null,
    gap: envelope.gap,
    ...(envelope.meta.storedTags
      ? { storedTags: envelope.meta.storedTags }
      : {}),
    ...(envelope.meta.sourceDates
      ? { sourceDates: envelope.meta.sourceDates }
      : {}),
  };
  const legacy = envelope.meta.legacy;
  if (legacy) {
    return {
      ...legacy,
      id,
      title: envelope.title,
      createdAt: legacy.createdAt || fileIso,
      updatedAt: legacy.updatedAt || fileIso,
      source,
    };
  }
  const { createdAt, format, tags } = envelope.meta;
  return {
    id,
    title: envelope.title,
    body: envelope.body,
    tags,
    createdAt: createdAt ?? fileIso,
    updatedAt: fileIso,
    ...(format === undefined ? {} : { format }),
    ...(createdAt === null ? { dateUnknown: true } : {}),
    source,
  };
};
