// Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (D3)
import { parseNote } from "../storage/markdown";
import { parseTags } from "../storage/notes";
import { sha256Hex } from "../workspace/checksum";
import type { TypedDate } from "../provenance/types";
import {
  parseLooseFrontMatter,
  type FrontMatterField,
} from "../document/frontmatter";
import type { SourceRecord } from "./types";

export const MAX_SOURCE_BYTES = 5 * 1024 * 1024;
export const FRONT_MATTER_ORIGIN = "front matter";
export const GLASSBOX_ORIGIN = "Glassbox file";

export const isMarkdownName = (name: string): boolean =>
  /\.(md|markdown)$/i.test(name);

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A date-only value is a calendar day, not an instant. It is stored at 12:00
 * local time on that day, so no time zone within twelve hours moves it to
 * another day. Anything Date.parse cannot read is null, never a guess.
 */
export const parseSourceDate = (
  raw: string,
): Pick<TypedDate, "value" | "precision"> | null => {
  const text = raw.trim();
  const day = DAY.exec(text);
  if (day) {
    const [y, m, d] = [Number(day[1]), Number(day[2]), Number(day[3])];
    const date = new Date(y, m - 1, d, 12);
    // Rejects 2019-02-30 rather than rolling it into March.
    if (
      date.getFullYear() !== y ||
      date.getMonth() !== m - 1 ||
      date.getDate() !== d
    )
      return null;
    return { value: date.toISOString(), precision: "day" };
  }
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{1,2}:\d{2}/.test(text)) return null;
  const t = Date.parse(text);
  return Number.isNaN(t)
    ? null
    : { value: new Date(t).toISOString(), precision: "instant" };
};

const DATE_KEYS: readonly { key: string; type: TypedDate["type"] }[] = [
  { key: "published", type: "published" },
  { key: "date", type: "published" },
  { key: "created", type: "created" },
  { key: "updated", type: "modified" },
  { key: "modified", type: "modified" },
];
/** Only these may be the source date, in this order. Modified never is. */
const SOURCE_DATE_KEYS = ["published", "date", "created"];

const firstHeading = (body: string): string | null => {
  const match = /^#[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(body);
  return match ? match[1].trim() || null : null;
};

const REMOTE_IMAGE =
  /!\[[^\]]*\]\(\s*<?https?:\/\/|<img\b[^>]*\bsrc\s*=\s*["']?https?:\/\//gi;

const countRemoteImages = (text: string): number =>
  text.match(REMOTE_IMAGE)?.length ?? 0;

const asList = (field: FrontMatterField | undefined): string[] => {
  if (!field) return [];
  return Array.isArray(field.value) ? field.value : [field.value];
};

const asText = (field: FrontMatterField | undefined): string | null => {
  if (!field) return null;
  const text = Array.isArray(field.value)
    ? field.value.join(", ")
    : field.value;
  return text.trim() === "" ? null : text.trim();
};

const isTrue = (field: FrontMatterField | undefined): boolean =>
  typeof field?.value === "string" && /^(true|yes)$/i.test(field.value.trim());

const stripExtension = (name: string): string =>
  name.replace(/\.(md|markdown)$/i, "");

interface Split {
  block: string | null;
  body: string;
  state: SourceRecord["frontMatterState"];
}

/** The block runs from `---` on line 1 to the first line that is exactly `---`. */
const splitFrontMatter = (text: string): Split => {
  if (!text.startsWith("---\n"))
    return { block: null, body: text, state: "none" };
  const close = /^---$/m;
  const rest = text.slice(4);
  const match = close.exec(rest);
  if (!match) return { block: null, body: text, state: "unclosed" };
  const block = rest.slice(0, match.index).replace(/\n$/, "");
  let body = rest.slice(match.index + 3);
  if (body.startsWith("\n")) body = body.slice(1);
  // One blank separator line, as Glassbox writes it.
  if (body.startsWith("\n")) body = body.slice(1);
  return { block, body, state: "parsed" };
};

type Unreadable = Extract<SourceRecord["readable"], { ok: false }>["reason"];

const cannotRead = (
  base: Pick<SourceRecord, "path" | "name" | "size" | "fileModified">,
  reason: Unreadable,
  bytesFingerprint = "",
): SourceRecord => ({
  ...base,
  bytesFingerprint,
  readable: { ok: false, reason },
  kind: "markdown",
  title: stripExtension(base.name),
  titleOrigin: "file name",
  body: "",
  rawFrontMatter: null,
  frontMatterState: "none",
  metadataIssues: [],
  tags: [],
  sourceDate: null,
  otherDates: [],
  declaredAuthors: [],
  sourceClassification: null,
  authorshipConflicts: [],
  quotation: null,
  excluded: false,
  conversions: [],
  remoteImages: 0,
});

/**
 * Reads one picked file into everything the preview needs. Reads only: the
 * File is a read-only snapshot, and nothing here can write to where it came
 * from. The body is never NFC-normalised or otherwise changed beyond the
 * conversions it lists; only fingerprints normalise.
 */
export const readSource = async (
  file: File,
  relPath?: string,
): Promise<SourceRecord> => {
  const base = {
    path: relPath || file.webkitRelativePath || file.name,
    name: file.name,
    size: file.size,
    fileModified:
      Number.isFinite(file.lastModified) && file.lastModified > 0
        ? new Date(file.lastModified).toISOString()
        : null,
  };
  if (!isMarkdownName(file.name)) return cannotRead(base, "not-markdown");
  if (file.size > MAX_SOURCE_BYTES) return cannotRead(base, "too-large");

  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return cannotRead(base, "unreadable");
  }
  const bytesFingerprint = await sha256Hex(bytes);
  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return cannotRead(base, "not-utf8", bytesFingerprint);
  }

  const conversions: string[] = [];
  let text = decoded;
  if (text.startsWith("\uFEFF")) {
    text = text.slice(1);
    conversions.push("Byte-order mark removed");
  }
  if (/\r/.test(text)) {
    text = text.replace(/\r\n?/g, "\n");
    conversions.push("Line endings converted to LF");
  }

  const split = splitFrontMatter(text);
  const metadataIssues: string[] = [];
  if (split.state === "unclosed")
    metadataIssues.push("Unclosed metadata block, imported as text");
  const loose =
    split.block === null ? null : parseLooseFrontMatter(split.block);
  if (loose) metadataIssues.push(...loose.issues);
  const fields = loose?.fields ?? {};

  const glassbox = parseNote(text);
  const glassboxNote = glassbox.ok ? glassbox.note : undefined;

  // Dates, typed and with their origin. Unknown stays unknown.
  const origin = glassboxNote ? GLASSBOX_ORIGIN : FRONT_MATTER_ORIGIN;
  const dates: { key: string; date: TypedDate }[] = [];
  if (glassboxNote) {
    if (!glassboxNote.dateUnknown && glassboxNote.createdAt)
      dates.push({
        key: "created",
        date: {
          value: glassboxNote.createdAt,
          type: "created",
          origin,
          precision: "instant",
        },
      });
    if (glassboxNote.updatedAt)
      dates.push({
        key: "updated",
        date: {
          value: glassboxNote.updatedAt,
          type: "modified",
          origin,
          precision: "instant",
        },
      });
  } else {
    for (const { key, type } of DATE_KEYS) {
      const field = fields[key];
      if (!field) continue;
      const raw = asText(field);
      const parsed = raw === null ? null : parseSourceDate(raw);
      if (!parsed) {
        metadataIssues.push(
          `Line ${field.line}: "${key}" is not a date Glassbox can read: ${JSON.stringify(raw ?? "")}`,
        );
        continue;
      }
      dates.push({ key, date: { ...parsed, type, origin } });
    }
  }
  const chosen =
    SOURCE_DATE_KEYS.map((key) => dates.find((d) => d.key === key)).find(
      (d) => d !== undefined,
    ) ?? null;
  const sourceDate = chosen?.date ?? null;
  const otherDates = dates.filter((d) => d !== chosen).map((d) => d.date);

  const tags = glassboxNote
    ? glassboxNote.tags
    : parseTags(
        ["tags", "tag", "keywords"]
          .flatMap((key) => asList(fields[key]))
          .join(" "),
      );
  const aiGenerated = tags.includes("ai-generated");

  const declaredAuthors = ["author", "authors", "by"]
    .flatMap((key) => asList(fields[key]))
    .filter((name) => name.trim() !== "");

  let declared: "owner" | "other" | null = null;
  const authorshipField = fields.authorship;
  if (authorshipField) {
    const value = asText(authorshipField)?.toLowerCase() ?? "";
    if (value === "owner" || value === "other") declared = value;
    else
      metadataIssues.push(
        `Line ${authorshipField.line}: "authorship" must be owner or other, not ${JSON.stringify(asText(authorshipField) ?? "")}`,
      );
  }
  const authorshipConflicts: string[] = [];
  if (declared === "owner" && aiGenerated)
    authorshipConflicts.push("authorship: owner, but tagged ai-generated");
  const sourceClassification =
    authorshipConflicts.length > 0 ? null : aiGenerated ? "other" : declared;

  const quotation =
    asText(fields.source) ??
    asText(fields["quoted-from"]) ??
    asText(fields.attribution);

  const excluded =
    aiGenerated ||
    tags.includes("no-ask") ||
    isTrue(fields.exclude) ||
    isTrue(fields["glassbox-exclude"]);

  const body = glassboxNote ? glassboxNote.body : split.body;
  const frontTitle = glassboxNote ? null : asText(fields.title);
  const heading =
    frontTitle === null && !glassboxNote ? firstHeading(body) : null;
  const [title, titleOrigin]: [string, SourceRecord["titleOrigin"]] =
    glassboxNote
      ? [glassboxNote.title, "glassbox"]
      : frontTitle !== null
        ? [frontTitle, "front matter"]
        : heading !== null
          ? [heading, "first heading"]
          : [stripExtension(file.name), "file name"];

  return {
    ...base,
    bytesFingerprint,
    readable: { ok: true, text },
    kind: glassboxNote ? "glassbox" : "markdown",
    ...(glassboxNote ? { glassboxNote } : {}),
    title,
    titleOrigin,
    body,
    rawFrontMatter: split.block,
    frontMatterState:
      split.state === "parsed" && metadataIssues.length > 0 && !glassboxNote
        ? "partial"
        : split.state,
    metadataIssues: glassboxNote ? [] : metadataIssues,
    tags,
    sourceDate,
    otherDates,
    declaredAuthors,
    sourceClassification,
    authorshipConflicts,
    quotation,
    excluded,
    conversions,
    remoteImages: countRemoteImages(body),
  };
};
