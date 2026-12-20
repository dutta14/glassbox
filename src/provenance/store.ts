// Contract: specs/roadmap-architecture/ai-03-safe-archive-import.md (D4, D8)
import type { Note } from "../types";
import { GLASSBOX_DIR } from "../workspace/manifest";
import { isNotFound } from "../workspace/types";
import { contentRevision } from "./evidence";
import { emptyProvenance, type ProvenanceDoc, type Tombstone } from "./types";

export const PROVENANCE_FILE = "provenance.json";
export const PROVENANCE_PATH = `${GLASSBOX_DIR}/${PROVENANCE_FILE}`;
export const PROVENANCE_KEY = "glassbox.provenance.v1";
/** Documented limit: older tombstones are dropped first. */
export const TOMBSTONE_CAP = 2000;
const MAX_ATTEMPTS = 3;

/**
 * The stored document's revision was not the one the caller read. Another tab
 * or device committed in between. Wall-clock time never decides which of two
 * documents wins, so the caller reloads and re-applies instead.
 */
export class ProvenanceConflict extends Error {
  constructor(expected: number, found: number) {
    super(
      `The import record changed while this was saved (expected revision ${expected}, found ${found}).`,
    );
    this.name = "ProvenanceConflict";
  }
}

/** The stored document exists but cannot be read as one. Never overwritten. */
export class ProvenanceUnreadable extends Error {
  constructor(detail: string) {
    super(`The import record couldn't be read: ${detail}`);
    this.name = "ProvenanceUnreadable";
  }
}

export interface ProvenanceStore {
  readonly kind: "local" | "folder";
  /** Missing reads as an empty document at revision 0. Malformed throws. */
  load(): Promise<ProvenanceDoc>;
  /**
   * Re-reads, refuses with ProvenanceConflict unless the stored revision is
   * `expectedRevision`, then writes what `mutate` returns at revision + 1.
   */
  commit(
    expectedRevision: number,
    mutate: (doc: ProvenanceDoc) => ProvenanceDoc,
  ): Promise<ProvenanceDoc>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Strict about the shape it relies on; unknown keys pass through untouched. */
export const parseProvenance = (text: string): ProvenanceDoc => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ProvenanceUnreadable("it is not valid JSON.");
  }
  if (!isRecord(parsed)) throw new ProvenanceUnreadable("it is not an object.");
  if (parsed.schema !== 1)
    throw new ProvenanceUnreadable(
      `schema ${JSON.stringify(parsed.schema)} is not supported.`,
    );
  if (
    typeof parsed.revision !== "number" ||
    !Number.isInteger(parsed.revision) ||
    parsed.revision < 0
  )
    throw new ProvenanceUnreadable("its revision is missing.");
  if (!isRecord(parsed.records))
    throw new ProvenanceUnreadable("its records are missing.");
  if (!Array.isArray(parsed.tombstones))
    throw new ProvenanceUnreadable("its tombstones are missing.");
  return parsed as ProvenanceDoc;
};

const capTombstones = (tombstones: Tombstone[]): Tombstone[] =>
  tombstones.length > TOMBSTONE_CAP
    ? tombstones.slice(tombstones.length - TOMBSTONE_CAP)
    : tombstones;

/** The written document. Unknown keys on the stored one are carried over. */
const next = (
  stored: ProvenanceDoc,
  mutated: ProvenanceDoc,
  workspaceId: string | undefined,
): ProvenanceDoc => ({
  ...stored,
  ...mutated,
  schema: 1,
  revision: stored.revision + 1,
  ...(workspaceId === undefined ? {} : { workspaceId }),
  tombstones: capTombstones(mutated.tombstones),
});

const serialise = (doc: ProvenanceDoc): string =>
  `${JSON.stringify(doc, null, 2)}\n`;

/** `.glassbox/provenance.json`, beside the workspace manifest. */
export const createFolderProvenanceStore = (
  root: FileSystemDirectoryHandle,
  workspaceId?: string,
): ProvenanceStore => {
  const read = async (): Promise<ProvenanceDoc> => {
    let text: string;
    try {
      const dir = await root.getDirectoryHandle(GLASSBOX_DIR);
      const handle = await dir.getFileHandle(PROVENANCE_FILE);
      text = await (await handle.getFile()).text();
    } catch (error) {
      if (isNotFound(error)) return emptyProvenance(workspaceId);
      throw error;
    }
    return parseProvenance(text);
  };

  const write = async (doc: ProvenanceDoc): Promise<void> => {
    const dir = await root.getDirectoryHandle(GLASSBOX_DIR, { create: true });
    const handle = await dir.getFileHandle(PROVENANCE_FILE, { create: true });
    const writable = await handle.createWritable();
    try {
      await writable.write(serialise(doc));
      await writable.close();
    } catch (error) {
      // The writable commits only on close, so the old document is intact.
      await writable.abort().catch(() => undefined);
      throw error;
    }
  };

  return {
    kind: "folder",
    load: read,
    commit: async (expectedRevision, mutate) => {
      const stored = await read();
      if (stored.revision !== expectedRevision)
        throw new ProvenanceConflict(expectedRevision, stored.revision);
      const doc = next(stored, mutate(stored), workspaceId);
      await write(doc);
      return doc;
    },
  };
};

/**
 * `localStorage["glassbox.provenance.v1"]`, stamped with the workspace id. A
 * document stamped for another workspace is not this one's and is refused
 * rather than reused or overwritten.
 */
export const createLocalProvenanceStore = (
  workspaceId?: string,
  storage: Storage = localStorage,
): ProvenanceStore => {
  const read = (): ProvenanceDoc => {
    const text = storage.getItem(PROVENANCE_KEY);
    if (text === null) return emptyProvenance(workspaceId);
    const doc = parseProvenance(text);
    if (
      workspaceId !== undefined &&
      doc.workspaceId !== undefined &&
      doc.workspaceId !== workspaceId
    )
      throw new ProvenanceUnreadable("it belongs to another workspace.");
    return doc;
  };

  return {
    kind: "local",
    load: async () => read(),
    commit: async (expectedRevision, mutate) => {
      const stored = read();
      if (stored.revision !== expectedRevision)
        throw new ProvenanceConflict(expectedRevision, stored.revision);
      const doc = next(stored, mutate(stored), workspaceId);
      // setItem is atomic: a quota failure leaves the previous document.
      storage.setItem(PROVENANCE_KEY, serialise(doc));
      return doc;
    },
  };
};

/**
 * Loads, applies `mutate`, commits; on a conflict reloads and applies again,
 * at most three times, then rethrows for the caller to surface. `mutate` must
 * be a pure function of the document it is given for the retry to be safe.
 */
export const commitWithRetry = async (
  store: ProvenanceStore,
  mutate: (doc: ProvenanceDoc) => ProvenanceDoc,
  start?: ProvenanceDoc,
): Promise<ProvenanceDoc> => {
  let doc = start ?? (await store.load());
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await store.commit(doc.revision, mutate);
    } catch (error) {
      if (!(error instanceof ProvenanceConflict) || attempt >= MAX_ATTEMPTS)
        throw error;
      doc = await store.load();
    }
  }
};

/**
 * Settles pending records against the notes that actually exist.
 *
 * A pending record whose note is there at the planned revision was saved and
 * the run stopped before saying so: it becomes saved. A pending update whose
 * note is not at the planned revision did not land, so the record it was
 * replacing comes back. A pending new note that exists was written: its id
 * was minted for this import. A pending record with no note stays pending, and its
 * note is never shown as imported. Returns the same object when nothing
 * changed, so a caller can skip the commit.
 */
export const reconcilePending = (
  doc: ProvenanceDoc,
  notesById: ReadonlyMap<string, Pick<Note, "title" | "body">>,
): ProvenanceDoc => {
  let changed = false;
  const records = { ...doc.records };
  for (const [id, record] of Object.entries(doc.records)) {
    if (record.state !== "pending") continue;
    const note = notesById.get(id);
    if (!note) continue;
    /* A new note's id is fresh, so its existence alone proves the write
       landed; it may simply have been edited since. */
    if (contentRevision(note) === record.importedRevision || !record.previous) {
      const { previous: _previous, ...saved } = record;
      records[id] = { ...saved, state: "saved" };
      changed = true;
    } else {
      records[id] = record.previous;
      changed = true;
    }
  }
  return changed ? { ...doc, records } : doc;
};

/** The tombstone a deletion records, appended before the note is removed. */
export const withTombstone = (
  doc: ProvenanceDoc,
  note: Pick<Note, "id" | "title" | "body">,
  deletedAt: string,
): ProvenanceDoc => ({
  ...doc,
  tombstones: [
    ...doc.tombstones,
    {
      noteId: note.id,
      revision: contentRevision(note),
      metaRevision: doc.records[note.id]?.authorship.metaRevision ?? 0,
      deletedAt,
    },
  ],
});
