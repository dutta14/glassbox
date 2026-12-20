// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D1, D7)
import type { NoteFormat } from "../types";

/**
 * The locations this browser has opened, which one is current, and recovery
 * drafts. Handles are structured-clone objects that survive a reload only in
 * IndexedDB; nothing else here is secret, and no note text is stored outside
 * `drafts`.
 *
 * Raw IDB on purpose: a wrapper would save a few lines and add a dependency.
 */

export const DB_NAME = "glassbox";
export const DB_VERSION = 2;

const LEGACY_STORE = "handles";
const LEGACY_KEY = "directory";
const WORKSPACES = "workspaces";
const DRAFTS = "drafts";
const META = "meta";
const BY_WORKSPACE = "byWorkspaceId";
const CURRENT_KEY = "current";

export interface LocationEntry {
  schema: 1;
  /** Local only, never written to disk. */
  entryId: string;
  /** The last manifest id read here; null until the first successful open. */
  workspaceId: string | null;
  /** Display name when last opened: the manifest name, else the folder name. */
  name: string;
  /** `handle.name` when the location was added. */
  folderName: string;
  handle: FileSystemDirectoryHandle;
  addedAt: string;
  /** Set only by a committed switch. */
  lastOpenedAt: string | null;
}

export interface RecoveryDraft {
  schema: 1;
  workspaceId: string;
  noteId: string;
  workspaceName: string;
  title: string;
  body: string;
  format: NoteFormat;
  /** The folder note's revision when the draft was kept; null in the browser. */
  baseRevision: string | null;
  /** `updatedAt` of the last saved version. */
  baseUpdatedAt: number;
  savedAt: string;
}

export interface WorkspaceDb {
  listLocations(): Promise<LocationEntry[]>;
  putLocation(entry: LocationEntry): Promise<void>;
  removeLocation(entryId: string): Promise<void>;
  getCurrent(): Promise<string | null>;
  setCurrent(entryId: string | null): Promise<void>;
  /** Writes `entry` and sets it current in one readwrite transaction. */
  commitOpen(entry: LocationEntry): Promise<void>;
  /**
   * Writes every draft in one readwrite transaction, all or none. Each is
   * read back inside that transaction, and a mismatch aborts it. Resolves only
   * once the transaction has committed.
   */
  putDrafts(drafts: readonly RecoveryDraft[]): Promise<void>;
  listDrafts(workspaceId: string): Promise<RecoveryDraft[]>;
  countDrafts(workspaceId: string): Promise<number>;
  removeDraft(workspaceId: string, noteId: string): Promise<void>;
}

/** A second location claiming a workspace id. A bug, never a UI state. */
export class DuplicateWorkspaceError extends Error {
  readonly workspaceId: string;
  constructor(workspaceId: string) {
    super(`Another location already holds workspace ${workspaceId}.`);
    this.name = "DuplicateWorkspaceError";
    this.workspaceId = workspaceId;
  }
}

export class DraftNotConfirmedError extends Error {
  constructor() {
    super("The recovery copy could not be read back.");
    this.name = "DraftNotConfirmedError";
  }
}

const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const done = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException("", "AbortError"));
  });

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    // Synchronous only: a versionchange transaction cannot await the filesystem.
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(LEGACY_STORE))
        db.createObjectStore(LEGACY_STORE);
      if (!db.objectStoreNames.contains(WORKSPACES))
        db.createObjectStore(WORKSPACES, { keyPath: "entryId" }).createIndex(
          BY_WORKSPACE,
          "workspaceId",
          { unique: false },
        );
      if (!db.objectStoreNames.contains(DRAFTS))
        db.createObjectStore(DRAFTS, {
          keyPath: ["workspaceId", "noteId"],
        }).createIndex(BY_WORKSPACE, "workspaceId", { unique: false });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () =>
      reject(new DOMException("blocked", "InvalidStateError"));
  });

const isDirectoryHandle = (
  value: unknown,
): value is FileSystemDirectoryHandle =>
  typeof value === "object" &&
  value !== null &&
  (value as FileSystemHandle).kind === "directory";

/* The v1 database remembered one handle. It becomes one location, current,
   so a returning writer opens the same folder as before. */
const migrateLegacy = async (db: IDBDatabase): Promise<void> => {
  const tx = db.transaction([LEGACY_STORE, WORKSPACES, META], "readwrite");
  const finished = done(tx);
  const legacy = tx.objectStore(LEGACY_STORE);
  const workspaces = tx.objectStore(WORKSPACES);
  const [stored, count] = await Promise.all([
    request(legacy.get(LEGACY_KEY)),
    request(workspaces.count()),
  ]);
  if (stored !== undefined) {
    if (count === 0 && isDirectoryHandle(stored)) {
      const entry: LocationEntry = {
        schema: 1,
        entryId: crypto.randomUUID(),
        workspaceId: null,
        name: stored.name,
        folderName: stored.name,
        handle: stored,
        addedAt: new Date().toISOString(),
        lastOpenedAt: null,
      };
      workspaces.put(entry);
      tx.objectStore(META).put({ entryId: entry.entryId }, CURRENT_KEY);
    }
    legacy.delete(LEGACY_KEY);
  }
  await finished;
};

const createDb = (db: IDBDatabase): WorkspaceDb => {
  const assertUnique = async (
    tx: IDBTransaction,
    entry: LocationEntry,
  ): Promise<void> => {
    if (entry.workspaceId === null) return;
    const holders = await request(
      tx
        .objectStore(WORKSPACES)
        .index(BY_WORKSPACE)
        .getAllKeys(entry.workspaceId),
    );
    if (holders.some((key) => key !== entry.entryId)) {
      tx.abort();
      throw new DuplicateWorkspaceError(entry.workspaceId);
    }
  };

  const writeLocation = async (
    entry: LocationEntry,
    current: boolean,
  ): Promise<void> => {
    const tx = db.transaction(
      current ? [WORKSPACES, META] : [WORKSPACES],
      "readwrite",
    );
    const finished = done(tx);
    try {
      await assertUnique(tx, entry);
    } catch (error) {
      await finished.catch(() => undefined);
      throw error;
    }
    tx.objectStore(WORKSPACES).put(entry);
    if (current)
      tx.objectStore(META).put({ entryId: entry.entryId }, CURRENT_KEY);
    await finished;
  };

  return {
    listLocations: async () => {
      const tx = db.transaction(WORKSPACES, "readonly");
      const all = await request(
        tx.objectStore(WORKSPACES).getAll() as IDBRequest<LocationEntry[]>,
      );
      return all.filter((entry) => isDirectoryHandle(entry.handle));
    },
    putLocation: (entry) => writeLocation(entry, false),
    commitOpen: (entry) => writeLocation(entry, true),
    removeLocation: async (entryId) => {
      const tx = db.transaction([WORKSPACES, META], "readwrite");
      const finished = done(tx);
      tx.objectStore(WORKSPACES).delete(entryId);
      const meta = tx.objectStore(META);
      const current = (await request(meta.get(CURRENT_KEY))) as
        { entryId: string } | null | undefined;
      if (current?.entryId === entryId) meta.put(null, CURRENT_KEY);
      await finished;
    },
    getCurrent: async () => {
      const tx = db.transaction(META, "readonly");
      const value = (await request(tx.objectStore(META).get(CURRENT_KEY))) as
        { entryId: string } | null | undefined;
      return value?.entryId ?? null;
    },
    setCurrent: async (entryId) => {
      const tx = db.transaction(META, "readwrite");
      const finished = done(tx);
      tx.objectStore(META).put(
        entryId === null ? null : { entryId },
        CURRENT_KEY,
      );
      await finished;
    },
    putDrafts: async (drafts) => {
      const tx = db.transaction(DRAFTS, "readwrite");
      const finished = done(tx);
      const fail = async (error: unknown): Promise<never> => {
        try {
          tx.abort();
        } catch {
          // Already aborted by the failed request.
        }
        await finished.catch(() => undefined);
        throw error;
      };
      const store = tx.objectStore(DRAFTS);
      try {
        for (const draft of drafts) store.put(draft);
      } catch (error) {
        return fail(error);
      }
      let backs: (RecoveryDraft | undefined)[];
      try {
        backs = await Promise.all(
          drafts.map(
            (draft) =>
              request(store.get([draft.workspaceId, draft.noteId])) as Promise<
                RecoveryDraft | undefined
              >,
          ),
        );
      } catch (error) {
        return fail(error);
      }
      const confirmed = drafts.every(
        (draft, i) =>
          backs[i]?.body === draft.body && backs[i]?.savedAt === draft.savedAt,
      );
      if (!confirmed) return fail(new DraftNotConfirmedError());
      await finished;
    },
    listDrafts: async (workspaceId) => {
      const tx = db.transaction(DRAFTS, "readonly");
      return (await request(
        tx.objectStore(DRAFTS).index(BY_WORKSPACE).getAll(workspaceId),
      )) as RecoveryDraft[];
    },
    countDrafts: async (workspaceId) => {
      const tx = db.transaction(DRAFTS, "readonly");
      return request(
        tx.objectStore(DRAFTS).index(BY_WORKSPACE).count(workspaceId),
      );
    },
    removeDraft: async (workspaceId, noteId) => {
      const tx = db.transaction(DRAFTS, "readwrite");
      const finished = done(tx);
      tx.objectStore(DRAFTS).delete([workspaceId, noteId]);
      await finished;
    },
  };
};

let opening: Promise<WorkspaceDb | null> | null = null;

const isIndexedDbAvailable = (): boolean => {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch {
    return false;
  }
};

/** Null when IndexedDB is unavailable or blocked, as in some private modes. */
/** The entry a committed open writes: the known one refreshed, or a new one. */
export const openedLocation = (
  known: LocationEntry | undefined,
  fields: Pick<LocationEntry, "entryId" | "workspaceId" | "name" | "handle">,
): LocationEntry => {
  const now = new Date().toISOString();
  return {
    schema: 1,
    addedAt: now,
    ...known,
    ...fields,
    folderName: fields.handle.name,
    lastOpenedAt: now,
  };
};

export const openWorkspaceDb = (): Promise<WorkspaceDb | null> => {
  opening ??= (async () => {
    if (!isIndexedDbAvailable()) return null;
    try {
      const db = await openDb();
      // Another tab upgrading must not be blocked by this connection.
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      await migrateLegacy(db);
      return createDb(db);
    } catch {
      opening = null;
      return null;
    }
  })();
  return opening;
};

/** Tests only: forget the cached connection. */
export const resetWorkspaceDbForTests = (): void => {
  opening = null;
};
