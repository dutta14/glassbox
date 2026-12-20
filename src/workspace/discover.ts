// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
// Folder notes are read as documents: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D7)
import { isBook, BOOKS_DIR, BOOKS_KEY } from "../storage/bookStore";
import {
  CHATS_DIR,
  CONVERSATIONS_KEY,
  isConversation,
} from "../storage/conversationStore";
import { NOTES_DIR } from "../storage/folderSupport";
import { NOTES_KEY, isNote } from "../storage/notes";
import { bytesToBase64, sha256Hex } from "./checksum";
import {
  asRecord,
  bookReferences,
  collectionAnnotations,
  collectionDetail,
  conversationReferences,
  noteAnnotations,
  noteExtraKeys,
  isSafeId,
  noteToMarkdown,
  unknownFrontmatterKeys,
  type RawRecord,
} from "./records";
import {
  classifyFsError,
  errorMessage,
  isNotFound,
  WorkspaceAccessError,
  type BrowserSourceId,
  type CorruptRecord,
  type ItemKind,
  type ItemRef,
  type NoteReference,
  type RawPayload,
  type SourceId,
  type SourceInventory,
  type UnresolvedRelationship,
} from "./types";

/**
 * Read-only inventory. Nothing in this file creates a directory, opens a
 * writable, or calls setItem/removeItem: it reads raw bytes and strings,
 * because the stores' own readers drop what they cannot parse and discovery
 * exists to name exactly that.
 */

export const BROWSER_KEYS: Record<BrowserSourceId, string> = {
  "browser-notes": NOTES_KEY,
  "browser-collections": BOOKS_KEY,
  "browser-conversations": CONVERSATIONS_KEY,
};

const BROWSER_LABELS: Record<BrowserSourceId, string> = {
  "browser-notes": "Browser notes",
  "browser-collections": "Browser collections",
  "browser-conversations": "Browser conversations",
};

const utf8Length = (text: string): number =>
  new TextEncoder().encode(text).length;

/**
 * One checksum over every payload's path and contents. Paths in
 * `excludePaths` are left out, which is how a resumed adoption ignores the
 * files it wrote itself.
 */
export const inventoryChecksum = async (
  payloads: RawPayload[],
  excludePaths: ReadonlySet<string> = new Set(),
): Promise<string> => {
  const lines = await Promise.all(
    payloads
      .filter((payload) => !excludePaths.has(payload.path))
      .map(
        async (payload) =>
          `${payload.path}\t${payload.encoding ?? "utf8"}\t${await sha256Hex(payload.contents)}`,
      ),
  );
  return sha256Hex(lines.sort().join("\n"));
};

const toUnresolved = (
  references: NoteReference[],
  noteIds: ReadonlySet<string>,
): UnresolvedRelationship[] =>
  references
    .filter((ref) => !noteIds.has(ref.noteId))
    .map((ref) => ({
      sourceId: ref.sourceId,
      fromKind: ref.fromKind,
      fromId: ref.fromId,
      missingNoteId: ref.noteId,
      where: ref.where,
    }));

const finish = async (
  parts: Omit<SourceInventory, "unresolved" | "checksum"> & {
    noteIds: ReadonlySet<string>;
  },
): Promise<SourceInventory> => {
  const { noteIds, ...inventory } = parts;
  return {
    ...inventory,
    unresolved: toUnresolved(parts.references, noteIds),
    checksum: await inventoryChecksum(parts.rawPayloads),
  };
};

// ---------------------------------------------------------------- folder

const accessError = (error: unknown, what: string): WorkspaceAccessError =>
  classifyFsError(error) === "denied"
    ? new WorkspaceAccessError(
        "denied",
        `Permission to read ${what} was denied. Reconnect the folder and allow access, then try again.`,
      )
    : new WorkspaceAccessError(
        "unreadable",
        `${what} could not be read: ${errorMessage(error)}. Check that the folder is still available, then try again.`,
      );

const listFiles = async (
  root: FileSystemDirectoryHandle,
  dirName: string,
  extension: string,
): Promise<FileSystemFileHandle[]> => {
  let dir: FileSystemDirectoryHandle;
  try {
    dir = await root.getDirectoryHandle(dirName);
  } catch (error) {
    if (isNotFound(error)) return [];
    throw accessError(error, `the ${dirName} folder`);
  }
  const files: FileSystemFileHandle[] = [];
  try {
    for await (const entry of dir.values()) {
      if (entry.kind !== "file") continue;
      if (!entry.name.toLowerCase().endsWith(extension)) continue;
      files.push(entry as FileSystemFileHandle);
    }
  } catch (error) {
    throw accessError(error, `the ${dirName} folder`);
  }
  return files.sort((a, b) => a.name.localeCompare(b.name));
};

interface FolderFile {
  path: string;
  text: string;
  bytes: number;
  payload: RawPayload;
  /** Set when the bytes were not valid UTF-8. */
  notText?: true;
}

type ReadResult =
  { ok: true; file: FolderFile } | { ok: false; corrupt: CorruptRecord };

const readFolderFile = async (
  handle: FileSystemFileHandle,
  dirName: string,
): Promise<ReadResult> => {
  const path = `${dirName}/${handle.name}`;
  let buffer: ArrayBuffer;
  try {
    buffer = await (await handle.getFile()).arrayBuffer();
  } catch (error) {
    if (classifyFsError(error) === "denied") throw accessError(error, path);
    return {
      ok: false,
      corrupt: {
        sourceId: "folder",
        path,
        reason: `could not be read: ${errorMessage(error)}`,
      },
    };
  }
  const bytes = new Uint8Array(buffer);
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return {
      ok: true,
      file: {
        path,
        text,
        bytes: bytes.length,
        payload: { path, contents: text },
      },
    };
  } catch {
    return {
      ok: true,
      file: {
        path,
        text: "",
        bytes: bytes.length,
        notText: true,
        payload: { path, contents: bytesToBase64(bytes), encoding: "base64" },
      },
    };
  }
};

const validNoteIds = (items: ItemRef[]): Set<string> =>
  new Set(items.filter((item) => item.kind === "note").map((item) => item.id));

export const discoverFolder = async (
  root: FileSystemDirectoryHandle,
): Promise<SourceInventory> => {
  const items: ItemRef[] = [];
  const corrupt: CorruptRecord[] = [];
  const references: NoteReference[] = [];
  const rawPayloads: RawPayload[] = [];

  const jsonKinds = [
    { dir: BOOKS_DIR, kind: "collection" as const },
    { dir: CHATS_DIR, kind: "conversation" as const },
  ];

  /* Read-only: an inventory is taken before the reader decides anything, so
     it must not create .glassbox/ in a folder that has none. A document with
     no id and no registry entry is given one for this inventory only. */
  /* The document reader is fetched here rather than imported, so it stays
     out of the initial route until a folder is actually read (notes-04). */
  const [{ MAX_DOCUMENT_BYTES, readEnvelope }, { openRegistry }] =
    await Promise.all([
      import("../document/envelope"),
      import("../document/registry"),
    ]);
  const registry = await openRegistry(root, true);

  for (const handle of await listFiles(root, NOTES_DIR, ".md")) {
    const read = await readFolderFile(handle, NOTES_DIR);
    if (!read.ok) {
      corrupt.push(read.corrupt);
      continue;
    }
    const { file } = read;
    rawPayloads.push(file.payload);
    // Only a file the store could not load at all is corrupt (notes-04 D6).
    if (file.bytes > MAX_DOCUMENT_BYTES) {
      corrupt.push({
        sourceId: "folder",
        path: file.path,
        reason: "File exceeds the current editor limit",
      });
      continue;
    }
    if (file.notText) {
      corrupt.push({
        sourceId: "folder",
        path: file.path,
        reason: "This file is not supported UTF-8 Markdown",
      });
      continue;
    }
    const envelope = readEnvelope(handle.name, file.text, false, "");
    const legacy = envelope.meta.legacy;
    items.push({
      sourceId: "folder",
      kind: "note",
      id: envelope.declaredId ?? registry.idFor(handle.name),
      title: envelope.title,
      path: file.path,
      checksum: await sha256Hex(file.text),
      bytes: file.bytes,
      provenance: file.path,
      annotations: noteAnnotations(
        envelope.meta.tags,
        envelope.meta.format,
        legacy ? unknownFrontmatterKeys(file.text) : [],
      ),
    });
  }

  for (const { dir, kind } of jsonKinds) {
    for (const handle of await listFiles(root, dir, ".json")) {
      const read = await readFolderFile(handle, dir);
      if (!read.ok) {
        corrupt.push(read.corrupt);
        continue;
      }
      const { file } = read;
      rawPayloads.push(file.payload);
      if (file.notText) {
        corrupt.push({
          sourceId: "folder",
          path: file.path,
          reason: "is not valid UTF-8 text",
        });
        continue;
      }
      const json = parseJsonRecord(file.text);
      const fault = json.ok ? kindFault(kind, json.value) : json.reason;
      if (!json.ok || fault !== null) {
        corrupt.push({
          sourceId: "folder",
          path: file.path,
          reason: fault ?? "is not readable",
        });
        continue;
      }
      const built = await jsonItem(
        "folder",
        kind,
        json.value,
        file.path,
        file.path,
        file.text,
      );
      items.push(built.item);
      references.push(...built.references);
    }
  }

  return finish({
    sourceId: "folder",
    label: root.name,
    available: true,
    items,
    corrupt,
    references,
    rawPayloads,
    noteIds: validNoteIds(items),
  });
};

// ---------------------------------------------------------------- records

type JsonResult = { ok: true; value: unknown } | { ok: false; reason: string };

const parseJsonRecord = (text: string): JsonResult => {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, reason: "is not valid JSON" };
  }
};

const missingFields = (
  record: RawRecord,
  checks: Record<string, (value: unknown) => boolean>,
): string => {
  const bad = Object.entries(checks)
    .filter(([key, ok]) => !ok(record[key]))
    .map(([key]) => key);
  return bad.length > 0
    ? `missing or invalid: ${bad.join(", ")}`
    : "is not a valid record";
};

const isString = (value: unknown): boolean => typeof value === "string";
const isStrings = (value: unknown): boolean =>
  Array.isArray(value) && value.every(isString);

/** Why a value is not a record of this kind, or null when it is one. */
const kindFault = (kind: ItemKind, value: unknown): string | null => {
  const record = asRecord(value);
  if (!record) return "is not an object";
  if (kind === "note") {
    return isNote(record)
      ? null
      : missingFields(record, {
          id: isString,
          title: isString,
          body: isString,
          tags: isStrings,
          createdAt: isString,
          updatedAt: isString,
        });
  }
  if (kind === "collection") {
    return isBook(record)
      ? null
      : missingFields(record, {
          id: isString,
          title: isString,
          chapterIds: isStrings,
          createdAt: isString,
          updatedAt: isString,
        });
  }
  return isConversation(record)
    ? null
    : missingFields(record, {
        id: isString,
        title: isString,
        createdAt: isString,
        updatedAt: isString,
        messages: Array.isArray,
      });
};

/** Builds the preview entry for a valid collection or conversation record. */
const jsonItem = async (
  sourceId: SourceId,
  kind: "collection" | "conversation",
  value: unknown,
  path: string,
  provenance: string,
  text: string,
): Promise<{ item: ItemRef; references: NoteReference[] }> => {
  const record = value as RawRecord;
  const base = {
    sourceId,
    id: String(record.id),
    title: String(record.title),
    path,
    checksum: await sha256Hex(text),
    bytes: utf8Length(text),
    provenance,
  };
  if (kind === "collection") {
    const detail = collectionDetail(record);
    return {
      item: {
        ...base,
        kind,
        annotations: collectionAnnotations(detail),
        collection: detail,
      },
      references: bookReferences(sourceId, record),
    };
  }
  const messages = Array.isArray(record.messages) ? record.messages.length : 0;
  return {
    item: {
      ...base,
      kind,
      annotations: [`${messages} messages`],
      ...(typeof record.workspaceId === "string"
        ? { claimedWorkspaceId: record.workspaceId }
        : {}),
    },
    references: conversationReferences(sourceId, record),
  };
};

// ---------------------------------------------------------------- browser

const KINDS: Record<BrowserSourceId, ItemKind> = {
  "browser-notes": "note",
  "browser-collections": "collection",
  "browser-conversations": "conversation",
};

const discoverBrowserSource = async (
  sourceId: BrowserSourceId,
  storage: Storage,
  notes: ItemRef[],
): Promise<SourceInventory> => {
  const key = BROWSER_KEYS[sourceId];
  const kind = KINDS[sourceId];
  const label = BROWSER_LABELS[sourceId];
  const empty = {
    sourceId,
    label,
    items: [] as ItemRef[],
    corrupt: [] as CorruptRecord[],
    references: [] as NoteReference[],
    rawPayloads: [] as RawPayload[],
    noteIds: validNoteIds(notes),
  };

  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch (error) {
    return finish({
      ...empty,
      available: false,
      corrupt: [
        {
          sourceId,
          path: key,
          reason: `browser storage could not be read: ${errorMessage(error)}`,
        },
      ],
    });
  }
  if (raw === null) return finish({ ...empty, available: true });

  const rawPayloads: RawPayload[] = [{ path: key, contents: raw }];
  const parsed = parseJsonRecord(raw);
  if (!parsed.ok) {
    return finish({
      ...empty,
      available: true,
      rawPayloads,
      corrupt: [{ sourceId, path: key, reason: parsed.reason }],
    });
  }
  if (!Array.isArray(parsed.value)) {
    return finish({
      ...empty,
      available: true,
      rawPayloads,
      corrupt: [{ sourceId, path: key, reason: "is not a list of records" }],
    });
  }

  const items: ItemRef[] = [];
  const corrupt: CorruptRecord[] = [];
  const references: NoteReference[] = [];
  const seen = new Map<string, number>();

  for (const [index, value] of parsed.value.entries()) {
    const path = `${key}[${index}]`;
    const fault = kindFault(kind, value);
    if (fault !== null) {
      corrupt.push({ sourceId, path, reason: fault });
      continue;
    }
    const record = value as RawRecord;
    const id = String(record.id);
    // A collection or conversation id becomes books/<id>.json or
    // chats/<id>.json. "a/b" would nest and "../x" would leave the folder, so
    // such a record is named as unreadable rather than adopted. Notes get the
    // same check in noteToMarkdown. Folder records are not checked: their
    // names already exist on disk, and adoption never builds a path from them.
    if (kind !== "note" && !isSafeId(id)) {
      corrupt.push({
        sourceId,
        path,
        reason: `id ${JSON.stringify(id)} has characters that cannot be used in a file name`,
      });
      continue;
    }
    const firstAt = seen.get(id);
    if (firstAt !== undefined) {
      corrupt.push({
        sourceId,
        path,
        reason: `repeats id ${id}, already used at index ${firstAt}`,
      });
      continue;
    }
    seen.set(id, index);
    const provenance = `localStorage ${path}`;
    const text = JSON.stringify(record);

    if (kind === "note") {
      const built = noteToMarkdown(record);
      if (!built.ok) {
        corrupt.push({ sourceId, path, reason: built.reason });
        continue;
      }
      const note = record as RawRecord & { tags: string[] };
      items.push({
        sourceId,
        kind,
        id,
        title: String(record.title),
        path,
        checksum: await sha256Hex(text),
        bytes: utf8Length(text),
        provenance,
        annotations: noteAnnotations(
          note.tags,
          record.format,
          noteExtraKeys(record),
        ),
      });
      continue;
    }

    const built = await jsonItem(
      sourceId,
      kind,
      record,
      path,
      provenance,
      text,
    );
    items.push(built.item);
    references.push(...built.references);
  }

  return finish({
    sourceId,
    label,
    available: true,
    items,
    corrupt,
    references,
    rawPayloads,
    noteIds: validNoteIds(notes),
  });
};

/**
 * Three inventories, one per browser key. A collection's or conversation's
 * references are checked against the browser notes only, never against a
 * folder: a matching id elsewhere is not evidence the note is the same one.
 */
export const discoverBrowser = async (
  storage: Storage = localStorage,
): Promise<SourceInventory[]> => {
  const notes = await discoverBrowserSource("browser-notes", storage, []);
  const collections = await discoverBrowserSource(
    "browser-collections",
    storage,
    notes.items,
  );
  const conversations = await discoverBrowserSource(
    "browser-conversations",
    storage,
    notes.items,
  );
  return [notes, collections, conversations];
};

/** The folder and the three browser sources, in the order the preview lists them. */
export const discoverAll = async (
  root: FileSystemDirectoryHandle,
  storage: Storage = localStorage,
): Promise<SourceInventory[]> => [
  await discoverFolder(root),
  ...(await discoverBrowser(storage)),
];
