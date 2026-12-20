// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D4)

import { createId } from "../storage/notes";
import { GLASSBOX_DIR } from "../workspace/manifest";
import { isNotFound } from "../workspace/types";

/**
 * `.glassbox/documents.json`: the ids of documents that do not declare one,
 * keyed by their path inside notes/, exactly as the directory lists it. A
 * document that declares an id is never recorded here. Unknown keys, at the
 * top level and in each entry, are kept on rewrite.
 */

export const REGISTRY_FILE = "documents.json";
export const REGISTRY_WRITE_FAILED =
  "Document ids couldn't be saved. They may change next time.";

interface RegistryEntry {
  id: string;
  firstSeen: string;
  [unknown: string]: unknown;
}

interface RegistryFile {
  schema: 1;
  documents: Record<string, RegistryEntry>;
  [unknown: string]: unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parse = (text: string): RegistryFile | null => {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || parsed.schema !== 1) return null;
    const documents: Record<string, RegistryEntry> = {};
    if (isRecord(parsed.documents)) {
      for (const [path, entry] of Object.entries(parsed.documents)) {
        if (isRecord(entry) && typeof entry.id === "string" && entry.id !== "")
          documents[path] = {
            ...entry,
            id: entry.id,
            firstSeen:
              typeof entry.firstSeen === "string" ? entry.firstSeen : "",
          };
      }
    }
    return { ...parsed, schema: 1, documents };
  } catch {
    return null;
  }
};

export interface DocumentRegistry {
  /** The id recorded for a path, or a fresh one remembered for this session. */
  idFor(path: string): string;
  /** The id this registry already holds for a path, without making one. */
  peek(path: string): string | null;
  /** Whether a path was recorded on disk when it was last read. */
  has(path: string): boolean;
  /**
   * Writes the paths added this session, if any. False when that write
   * failed; the added ids are kept in memory and retried on the next save.
   */
  save(): Promise<boolean>;
}

type ReadResult =
  | { ok: true; file: RegistryFile }
  // Unreadable or invalid JSON: never overwritten with less than it held.
  | { ok: false };

const readRegistry = async (
  root: FileSystemDirectoryHandle,
): Promise<ReadResult> => {
  try {
    const dir = await root.getDirectoryHandle(GLASSBOX_DIR);
    const handle = await dir.getFileHandle(REGISTRY_FILE);
    const text = await (await handle.getFile()).text();
    /* An empty file holds nothing to lose: it is what a write that failed
       after creating the file leaves behind, so it reads as a fresh one. */
    if (text.trim() === "")
      return { ok: true, file: { schema: 1, documents: {} } };
    const parsed = parse(text);
    return parsed ? { ok: true, file: parsed } : { ok: false };
  } catch (error) {
    return isNotFound(error)
      ? { ok: true, file: { schema: 1, documents: {} } }
      : { ok: false };
  }
};

/**
 * Reads the registry once and keeps it for as long as the caller does. A
 * store holds one for its whole session, so a path that could not be saved
 * keeps the id it was first given rather than a new one on every load.
 * Each save reads the file again first and merges: an entry already on disk
 * wins over one added here, and unknown keys are kept.
 */
export const openRegistry = async (
  root: FileSystemDirectoryHandle,
  readOnly = false,
): Promise<DocumentRegistry> => {
  const first = await readRegistry(root);
  let file: RegistryFile = first.ok ? first.file : { schema: 1, documents: {} };
  const added = new Map<string, RegistryEntry>();

  const known = (path: string): RegistryEntry | undefined =>
    Object.hasOwn(file.documents, path)
      ? file.documents[path]
      : added.get(path);

  return {
    has: (path) => Object.hasOwn(file.documents, path),
    peek: (path) => known(path)?.id ?? null,
    idFor: (path) => {
      const entry = known(path);
      if (entry) return entry.id;
      const fresh = { id: createId(), firstSeen: new Date().toISOString() };
      added.set(path, fresh);
      return fresh.id;
    },
    save: async () => {
      if (added.size === 0 || readOnly) return true;
      const latest = await readRegistry(root);
      if (!latest.ok) return false;
      // Another window may have recorded some of these paths since: its ids
      // are the ones on disk, so they stand and ours are dropped.
      const pending = [...added].filter(
        ([path]) => !Object.hasOwn(latest.file.documents, path),
      );
      const next: RegistryFile = {
        ...latest.file,
        documents: { ...latest.file.documents, ...Object.fromEntries(pending) },
      };
      try {
        const dir = await root.getDirectoryHandle(GLASSBOX_DIR, {
          create: true,
        });
        const handle = await dir.getFileHandle(REGISTRY_FILE, { create: true });
        const stream = await handle.createWritable();
        try {
          await stream.write(`${JSON.stringify(next, null, 2)}\n`);
          await stream.close();
        } catch (error) {
          await stream.abort().catch(() => undefined);
          throw error;
        }
        file = next;
        added.clear();
        return true;
      } catch {
        return false;
      }
    },
  };
};
