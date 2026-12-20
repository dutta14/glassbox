// Contract: specs/roadmap-architecture/editor-03-document-index.md (D9, D10)
import { INDEX_DB_PREFIX } from "./feed";
import { EXTRACTOR_VERSION, type NotIndexed, type Row } from "./types";

/**
 * Raw IndexedDB, one database per workspace, so forgetting a workspace is
 * one deleteDatabase and two workspaces can never share a row. A cache of
 * the in-memory read model: never read on the hot path, never the truth.
 */

export const SCHEMA_VERSION = 1;
const ROWS = "rows";
const NOT_INDEXED = "notIndexed";
const META = "meta";
const META_KEY = "meta";
/** Rows per read while loading, so no single request clones the whole index. */
const PAGE = 250;
/** An open that neither succeeds nor fails by then is treated as blocked. */
const OPEN_TIMEOUT_MS = 3_000;

export interface IndexMeta {
  schema: number;
  extractor: number;
  workspaceId: string;
  state: "building" | "complete";
  rowCount: number;
  writtenAt: string;
  /** Excluded path prefixes (D13). Derived storage: losing it resets to none. */
  excluded: string[];
}

export interface WriteBatch {
  rows: Row[];
  notIndexed: NotIndexed[];
  deletes: string[];
  state: IndexMeta["state"];
  excluded: string[];
}

export interface IndexDb {
  write(batch: WriteBatch): Promise<void>;
  close(): void;
}

export type OpenResult =
  | {
      kind: "ok";
      db: IndexDb;
      rows: Row[];
      notIndexed: NotIndexed[];
      /** Null for a database that was just created. */
      meta: IndexMeta | null;
    }
  /** Unreadable or failed its integrity check: deleted and recreated empty. */
  | { kind: "corrupt"; db: IndexDb; excluded: string[] }
  /** No IndexedDB, quota, blocked or erroring: the session stays in memory. */
  | { kind: "unavailable" };

export const indexDbName = (workspaceId: string): string =>
  INDEX_DB_PREFIX + workspaceId;

const factoryOf = (factory?: IDBFactory | null): IDBFactory | null => {
  if (factory !== undefined) return factory;
  return typeof indexedDB === "undefined" ? null : indexedDB;
};

const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const done = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error("Transaction aborted"));
    tx.onerror = () => {
      /* onabort follows with the same error. */
    };
  });

const rawOpen = (
  factory: IDBFactory,
  name: string,
): Promise<{ db: IDBDatabase; upgradedFrom: number } | null> =>
  new Promise((resolve) => {
    let settled = false;
    const finish = (
      value: { db: IDBDatabase; upgradedFrom: number } | null,
    ) => {
      if (settled) {
        value?.db.close();
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), OPEN_TIMEOUT_MS);
    let upgradedFrom = -1;
    let req: IDBOpenDBRequest;
    try {
      req = factory.open(name, SCHEMA_VERSION);
    } catch {
      finish(null);
      return;
    }
    req.onupgradeneeded = (event) => {
      upgradedFrom = event.oldVersion;
      const db = req.result;
      for (const store of Array.from(db.objectStoreNames))
        db.deleteObjectStore(store);
      db.createObjectStore(ROWS, { keyPath: "key" });
      db.createObjectStore(NOT_INDEXED, { keyPath: "key" });
      db.createObjectStore(META);
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab upgrading or deleting this database: let it.
      db.onversionchange = () => db.close();
      finish({ db, upgradedFrom });
    };
    req.onerror = () => finish(null);
    req.onblocked = () => finish(null);
  });

export const deleteIndexDb = (
  workspaceId: string,
  factory?: IDBFactory | null,
): Promise<boolean> => {
  const idb = factoryOf(factory);
  if (!idb) return Promise.resolve(false);
  return new Promise((resolve) => {
    try {
      const req = idb.deleteDatabase(indexDbName(workspaceId));
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
};

const wrap = (db: IDBDatabase, workspaceId: string): IndexDb => ({
  async write(batch) {
    const tx = db.transaction([ROWS, NOT_INDEXED, META], "readwrite");
    const finished = done(tx);
    const rows = tx.objectStore(ROWS);
    const notIndexed = tx.objectStore(NOT_INDEXED);
    for (const key of batch.deletes) {
      rows.delete(key);
      notIndexed.delete(key);
    }
    for (const row of batch.rows) {
      notIndexed.delete(row.key);
      rows.put(row);
    }
    for (const entry of batch.notIndexed) {
      rows.delete(entry.key);
      notIndexed.put(entry);
    }
    // Counted inside the transaction, so the integrity record matches it.
    const count = rows.count();
    count.onsuccess = () => {
      const meta: IndexMeta = {
        schema: SCHEMA_VERSION,
        extractor: EXTRACTOR_VERSION,
        workspaceId,
        state: batch.state,
        rowCount: count.result,
        writtenAt: new Date().toISOString(),
        excluded: batch.excluded,
      };
      tx.objectStore(META).put(meta, META_KEY);
    };
    await finished;
  },
  close: () => db.close(),
});

const readAll = async (
  db: IDBDatabase,
): Promise<{
  meta: IndexMeta | undefined;
  rows: Row[];
  notIndexed: NotIndexed[];
}> => {
  const first = db.transaction([META, NOT_INDEXED], "readonly");
  const meta = (await request(first.objectStore(META).get(META_KEY))) as
    IndexMeta | undefined;
  const notIndexed = (await request(
    first.objectStore(NOT_INDEXED).getAll(),
  )) as NotIndexed[];
  const rows: Row[] = [];
  let after: string | null = null;
  for (;;) {
    const tx = db.transaction(ROWS, "readonly");
    const range: IDBKeyRange | null =
      after === null ? null : IDBKeyRange.lowerBound(after, true);
    const page = (await request(
      tx.objectStore(ROWS).getAll(range, PAGE),
    )) as Row[];
    rows.push(...page);
    if (page.length < PAGE) break;
    after = page[page.length - 1].key;
  }
  return { meta, rows, notIndexed };
};

const intact = (
  meta: IndexMeta | undefined,
  rows: readonly Row[],
  workspaceId: string,
): boolean =>
  meta === undefined
    ? rows.length === 0
    : meta.schema === SCHEMA_VERSION &&
      meta.extractor === EXTRACTOR_VERSION &&
      meta.workspaceId === workspaceId &&
      meta.state === "complete" &&
      meta.rowCount === rows.length;

/**
 * Opens a workspace's index and checks it. A database that fails the check
 * is deleted and recreated empty (`corrupt`); one that cannot be opened at
 * all leaves the session in memory (`unavailable`). Never throws.
 */
export const openIndexDb = async (
  workspaceId: string,
  factory?: IDBFactory | null,
): Promise<OpenResult> => {
  const idb = factoryOf(factory);
  if (!idb) return { kind: "unavailable" };
  const name = indexDbName(workspaceId);
  const opened = await rawOpen(idb, name);
  if (!opened) return { kind: "unavailable" };
  let excluded: string[] = [];
  try {
    const read = await readAll(opened.db);
    excluded = Array.isArray(read.meta?.excluded) ? read.meta.excluded : [];
    if (opened.upgradedFrom <= 0 && intact(read.meta, read.rows, workspaceId))
      return {
        kind: "ok",
        db: wrap(opened.db, workspaceId),
        rows: read.rows,
        notIndexed: read.notIndexed,
        meta: read.meta ?? null,
      };
  } catch {
    // Unreadable: discarded below like any other failed check.
  }
  opened.db.close();
  await deleteIndexDb(workspaceId, idb);
  const fresh = await rawOpen(idb, name);
  if (!fresh) return { kind: "unavailable" };
  return { kind: "corrupt", db: wrap(fresh.db, workspaceId), excluded };
};

/** Index databases whose workspace this browser no longer knows (R5). */
export const sweepOrphanIndexes = async (
  known: ReadonlySet<string>,
  factory?: IDBFactory | null,
): Promise<string[]> => {
  const idb = factoryOf(factory);
  if (!idb || typeof idb.databases !== "function") return [];
  const removed: string[] = [];
  for (const { name } of await idb.databases()) {
    if (!name?.startsWith(INDEX_DB_PREFIX)) continue;
    const id = name.slice(INDEX_DB_PREFIX.length);
    if (known.has(id)) continue;
    if (await deleteIndexDb(id, idb)) removed.push(id);
  }
  return removed;
};
