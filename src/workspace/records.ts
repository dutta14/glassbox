// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
import { normaliseDate, parseNote } from "../storage/markdown";
import { isNote } from "../storage/notes";
import type { CollectionDetail, NoteReference } from "./types";

/**
 * Shared knowledge about what a note, collection or conversation record looks
 * like and how it is written into a workspace. Discovery uses it to decide
 * what is representable; adoption uses it to produce the bytes.
 */

export type Built = { ok: true; text: string } | { ok: false; reason: string };

export type RawRecord = Record<string, unknown>;

const KNOWN_NOTE_KEYS: ReadonlySet<string> = new Set([
  "id",
  "title",
  "body",
  "tags",
  "createdAt",
  "updatedAt",
  "format",
]);

const SAFE_ID = /^[A-Za-z0-9._-]+$/;

/**
 * Ids become file names (`books/<id>.json`, `chats/<id>.json`, note headers).
 * "." and ".." match the pattern but name a directory, so they are refused too.
 */
export const isSafeId = (id: string): boolean =>
  SAFE_ID.test(id) && id !== "." && id !== "..";
const SAFE_KEY = /^[A-Za-z][A-Za-z0-9_-]*$/;

export const asRecord = (value: unknown): RawRecord | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as RawRecord)
    : null;

/** A lone surrogate cannot survive being written as UTF-8. */
const isWellFormed = (text: string): boolean => {
  try {
    encodeURIComponent(text);
    return true;
  } catch {
    return false;
  }
};

const cleanLine = (value: string): boolean =>
  value !== "" && value === value.trim() && !/[\r\n]/.test(value);

export const noteExtraKeys = (record: RawRecord): string[] =>
  Object.keys(record).filter((key) => !KNOWN_NOTE_KEYS.has(key));

/**
 * The note as Markdown with front matter. It is byte-identical to
 * `serialiseNote` for a record with no unknown fields. Unknown fields are
 * appended as JSON literals, which the existing parser reads past, so nothing
 * the record carried is dropped. When a field cannot be kept exactly, the
 * answer is a reason rather than a lossy note.
 */
export const noteToMarkdown = (record: RawRecord, id?: string): Built => {
  if (!isNote(record)) return { ok: false, reason: "not a note record" };
  const noteId = id ?? record.id;
  if (!isSafeId(noteId)) {
    return {
      ok: false,
      reason: `id ${JSON.stringify(noteId)} has characters that cannot be kept exactly in a file header`,
    };
  }
  for (const key of ["createdAt", "updatedAt"] as const) {
    const value = record[key];
    if (!cleanLine(value) || normaliseDate(value) === null) {
      return {
        ok: false,
        reason: `${key} ${JSON.stringify(value)} is not a date that can be kept exactly`,
      };
    }
  }
  if (!isWellFormed(record.body)) {
    return {
      ok: false,
      reason: "body holds a broken character that would change when saved",
    };
  }
  const extras: string[] = [];
  for (const key of noteExtraKeys(record)) {
    if (!SAFE_KEY.test(key)) {
      return {
        ok: false,
        reason: `unknown field ${JSON.stringify(key)} has a name that cannot be kept in a file header`,
      };
    }
    extras.push(`${key}: ${JSON.stringify(record[key])}`);
  }
  const lines = [
    "---",
    `id: ${noteId}`,
    `title: ${JSON.stringify(record.title)}`,
    `tags: ${JSON.stringify(record.tags)}`,
    `createdAt: ${record.createdAt}`,
    `updatedAt: ${record.updatedAt}`,
    ...("format" in record ? [`format: ${JSON.stringify(record.format)}`] : []),
    ...extras,
    "---",
    "",
    record.body,
  ];
  const text = lines.join("\n");

  const back = parseNote(text);
  if (
    !back.ok ||
    back.note.id !== noteId ||
    back.note.title !== record.title ||
    back.note.body !== record.body ||
    JSON.stringify(back.note.tags) !== JSON.stringify(record.tags)
  ) {
    return {
      ok: false,
      reason: "would not read back exactly as it was written",
    };
  }
  return { ok: true, text };
};

/** Same JSON a book or conversation store writes. */
export const recordToJson = (record: RawRecord, id?: string): string =>
  JSON.stringify(id === undefined ? record : { ...record, id }, null, 2);

const stringArray = (value: unknown): string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string")
    ? (value as string[])
    : [];

export const collectionDetail = (book: RawRecord): CollectionDetail => {
  const stories = Array.isArray(book.stories) ? book.stories : [];
  return {
    chapterIds: stringArray(book.chapterIds),
    unnumberedIds: stringArray(book.unnumberedIds),
    stories: stories.flatMap((story) => {
      const mark = asRecord(story);
      return mark &&
        typeof mark.startsAt === "string" &&
        typeof mark.title === "string"
        ? [{ startsAt: mark.startsAt, title: mark.title }]
        : [];
    }),
  };
};

export const bookReferences = (
  sourceId: NoteReference["sourceId"],
  book: RawRecord,
): NoteReference[] => {
  const fromId = String(book.id);
  const refs: NoteReference[] = [];
  const add = (noteId: string, where: string): void => {
    refs.push({ sourceId, fromKind: "collection", fromId, noteId, where });
  };
  stringArray(book.chapterIds).forEach((id, i) => add(id, `chapterIds[${i}]`));
  stringArray(book.unnumberedIds).forEach((id, i) =>
    add(id, `unnumberedIds[${i}]`),
  );
  if (Array.isArray(book.stories)) {
    book.stories.forEach((story, i) => {
      const mark = asRecord(story);
      if (mark && typeof mark.startsAt === "string") {
        add(mark.startsAt, `stories[${i}].startsAt`);
      }
    });
  }
  return refs;
};

export const conversationReferences = (
  sourceId: NoteReference["sourceId"],
  conversation: RawRecord,
): NoteReference[] => {
  const fromId = String(conversation.id);
  const refs: NoteReference[] = [];
  const messages = Array.isArray(conversation.messages)
    ? conversation.messages
    : [];
  messages.forEach((message, i) => {
    const answer = asRecord(asRecord(message)?.answer);
    const sources = Array.isArray(answer?.sources) ? answer.sources : [];
    sources.forEach((source, j) => {
      const noteId = asRecord(source)?.noteId;
      if (typeof noteId === "string") {
        refs.push({
          sourceId,
          fromKind: "conversation",
          fromId,
          noteId,
          where: `messages[${i}].answer.sources[${j}]`,
        });
      }
    });
  });
  return refs;
};

export const noteAnnotations = (
  tags: string[],
  format: unknown,
  extraKeys: string[],
): string[] => [
  ...(tags.includes("ai-generated") ? ["tag: ai-generated"] : []),
  ...(typeof format === "string" ? [`format: ${format}`] : []),
  ...(extraKeys.length > 0
    ? [`unknown metadata: ${extraKeys.join(", ")}`]
    : []),
];

/** Keys in a note file's front matter that the app does not know. */
export const unknownFrontmatterKeys = (text: string): string[] => {
  if (!text.startsWith("---\n")) return [];
  const rest = text.slice(4);
  const end = rest.indexOf("\n---");
  if (end === -1) return [];
  const keys = new Set<string>();
  for (const line of rest.slice(0, end).split("\n")) {
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim();
    if (key !== "" && !KNOWN_NOTE_KEYS.has(key)) keys.add(key);
  }
  return [...keys];
};

export const collectionAnnotations = (detail: CollectionDetail): string[] => [
  `${detail.chapterIds.length} chapters`,
  ...(detail.unnumberedIds.length > 0
    ? [`${detail.unnumberedIds.length} unnumbered`]
    : []),
  ...(detail.stories.length > 0 ? [`${detail.stories.length} stories`] : []),
];
