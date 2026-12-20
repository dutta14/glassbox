// Contract: specs/roadmap-architecture/editor-03-document-index.md (D7, D10-D13, D15)
import type { Note } from "../types";
import {
  deleteIndexDb,
  openIndexDb,
  type IndexDb,
  type OpenResult,
} from "./db";
import { deriveRow, isRow, keyOf, recordRevision } from "./derive";
import {
  createScheduler,
  type Scheduler,
  type SchedulerHost,
} from "./scheduler";
import {
  EXTRACTOR_VERSION,
  type CommitEvent,
  type IndexedHeading,
  type IndexState,
  type IndexStatus,
  type NotIndexed,
  type NotIndexedReason,
  type OutgoingLink,
  type Pending,
  type Row,
} from "./types";

/**
 * The in-memory read model of one workspace's index. Rows are derived only
 * from committed store results (the feed), read only when their revision is
 * the latest committed one, and written behind to IndexedDB as a cache.
 */

export interface IndexMatch {
  key: string;
  match: "title" | "alias";
}

export interface Indexer {
  readonly scope: string;
  receive(event: CommitEvent): void;
  status(): IndexStatus;
  headingsOf(key: string): IndexedHeading[] | Pending;
  outgoingLinksOf(key: string): OutgoingLink[] | Pending;
  findByTitleOrAlias(text: string): IndexMatch[];
  notIndexed(): NotIndexed[];
  excluded(): string[];
  setExcluded(prefixes: readonly string[]): void;
  rebuild(): Promise<void>;
  cancel(): void;
  /** Called after any change a status or read could see. */
  onChange(listener: () => void): () => void;
  /** Resolves once queued IndexedDB writes have settled (tests, bench). */
  flushed(): Promise<void>;
  dispose(): void;
}

export interface IndexerOptions {
  scope: string;
  workspaceId: string;
  /** Store writes in flight (the feed's counter); work pauses meanwhile. */
  writesInFlight?: () => number;
  /** Subscribes to "writes in flight dropped to zero". */
  observeWrites?: (listener: () => void) => () => void;
  open?: (workspaceId: string) => Promise<OpenResult>;
  remove?: (workspaceId: string) => Promise<boolean>;
  host?: SchedulerHost;
  /** Write-behind batch bounds (D9). */
  batchRows?: number;
  batchMs?: number;
}

const DIAGNOSED: ReadonlySet<NotIndexedReason> = new Set([
  "too-large",
  "not-utf8",
  "unreadable",
]);

const PENDING: Pending = { state: "pending" };

/** A browser record unchanged since its revision was computed (O3's inputs). */
const sameRecord = (a: Note, b: Note): boolean =>
  a === b ||
  (a.body === b.body &&
    a.title === b.title &&
    a.tags.join(",") === b.tags.join(","));

const fold = (text: string): string =>
  text.normalize("NFC").toLowerCase().trim();

const normalisePrefix = (prefix: string): string =>
  prefix
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.?\//, "");

interface Committed {
  seq: number;
  note: Note;
  /** Null until computed for a browser record or an unreported put (O3). */
  revision: string | null;
  /** When the commit resolved, for P4's measure. Only for upserts. */
  at?: number;
}

type Phase = "building" | "stale" | "ready";

const mark = (name: string, start?: number) => {
  try {
    if (start === undefined) performance.mark(name);
    else performance.measure(name, { start, end: performance.now() });
  } catch {
    // Diagnostics only.
  }
};

export const createIndexer = (options: IndexerOptions): Indexer => {
  const {
    scope,
    workspaceId,
    writesInFlight = () => 0,
    observeWrites,
    open = (id: string) => openIndexDb(id),
    remove = (id: string) => deleteIndexDb(id),
    host,
    batchRows = 200,
    batchMs = 100,
  } = options;

  const committed = new Map<string, Committed>();
  const rows = new Map<string, Row>();
  const failed = new Map<string, NotIndexed>();
  const keyById = new Map<string, string>();
  const removedAt = new Map<string, number>();
  const pending = new Set<string>();
  const byTitle = new Map<string, Set<string>>();
  const byAlias = new Map<string, Set<string>>();
  let urgent: string[] = [];
  let backlog: string[] = [];
  let excluded: string[] = [];

  let loaded = false;
  let snapshotSeq = -1;
  let phase: Phase = "building";
  let fullBuild = false;
  /** The database failed its check on open, so the full build is a repair. */
  let corrupt = false;
  let durable = true;
  let rebuilding = false;
  let parked = false;
  let disposed = false;
  let readyMarked = false;
  let db: IndexDb | null = null;
  let generation = 0;
  const listeners = new Set<() => void>();

  const changed = () => listeners.forEach((l) => l());

  /* ---------- write-behind (D9) ---------- */

  const writes = new Map<string, Row | NotIndexed | null>();
  let metaDirty = false;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();

  const fallBack = () => {
    durable = false;
    db?.close();
    db = null;
    writes.clear();
    changed();
  };

  const flush = () => {
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = null;
    if (!db || (writes.size === 0 && !metaDirty)) return;
    const target = db;
    const mine = generation;
    const batch = {
      rows: [] as Row[],
      notIndexed: [] as NotIndexed[],
      deletes: [] as string[],
      state:
        fullBuild && pending.size > 0
          ? ("building" as const)
          : ("complete" as const),
      excluded: [...excluded],
    };
    for (const [key, value] of writes) {
      if (value === null) batch.deletes.push(key);
      else if (isRow(value)) batch.rows.push(value);
      else batch.notIndexed.push(value);
    }
    writes.clear();
    metaDirty = false;
    chain = chain
      .then(() => target.write(batch))
      .catch(() => {
        // Quota or any write error: this session stays in memory (D10).
        if (mine === generation && db === target) fallBack();
      });
  };

  const queueWrite = (key: string, value: Row | NotIndexed | null) => {
    if (!durable) return;
    writes.set(key, value);
    if (writes.size >= batchRows) flush();
    else if (!flushTimer) flushTimer = setTimeout(flush, batchMs);
  };

  /* ---------- lookup maps ---------- */

  const unlinkMaps = (row: Row) => {
    byTitle.get(fold(row.title))?.delete(row.key);
    for (const alias of row.aliases) byAlias.get(fold(alias))?.delete(row.key);
  };
  const linkMaps = (row: Row) => {
    const add = (map: Map<string, Set<string>>, text: string) => {
      const k = fold(text);
      if (k === "") return;
      let set = map.get(k);
      if (!set) map.set(k, (set = new Set()));
      set.add(row.key);
    };
    add(byTitle, row.title);
    for (const alias of row.aliases) add(byAlias, alias);
  };

  const setRow = (row: Row) => {
    const old = rows.get(row.key);
    if (old) unlinkMaps(old);
    rows.set(row.key, row);
    failed.delete(row.key);
    linkMaps(row);
  };

  const dropRow = (key: string) => {
    const old = rows.get(key);
    if (old) unlinkMaps(old);
    rows.delete(key);
  };

  /* ---------- queue ---------- */

  const isExcluded = (key: string, path: string | null): boolean =>
    path !== null &&
    excluded.some((prefix) => normalisePrefix(path).startsWith(prefix)) &&
    key === path;

  const current = (key: string, revision: string): boolean => {
    const row = rows.get(key);
    if (row)
      return row.revision === revision && row.extractor === EXTRACTOR_VERSION;
    const off = failed.get(key);
    return (
      off !== undefined &&
      !DIAGNOSED.has(off.reason) &&
      off.revision === revision &&
      off.extractor === EXTRACTOR_VERSION
    );
  };

  let scheduler: Scheduler | null = null;

  const enqueue = (key: string, first: boolean) => {
    if (first) urgent.push(key);
    else backlog.push(key);
    if (loaded && snapshotSeq >= 0) scheduler?.wake();
  };

  /** Re-checks one key against its latest commit; queues it when behind. */
  const refresh = (key: string, first = false) => {
    const entry = committed.get(key);
    if (!entry) return;
    if (isExcluded(key, entry.note.source?.path ?? null)) {
      pending.delete(key);
      if (rows.has(key) || failed.has(key)) {
        dropRow(key);
        failed.delete(key);
        queueWrite(key, null);
      }
      return;
    }
    if (entry.revision !== null && current(key, entry.revision)) {
      pending.delete(key);
      return;
    }
    pending.add(key);
    enqueue(key, first);
  };

  const forget = (key: string) => {
    const entry = committed.get(key);
    if (entry && keyById.get(entry.note.id) === key)
      keyById.delete(entry.note.id);
    committed.delete(key);
    pending.delete(key);
    if (rows.has(key) || failed.has(key)) {
      dropRow(key);
      failed.delete(key);
      queueWrite(key, null);
    }
  };

  /** The phase after a diff: a full build, a repair, or rows behind (D10). */
  const rephase = () => {
    if (fullBuild) {
      phase = corrupt ? "stale" : "building";
      return;
    }
    for (const key of pending) {
      const entry = committed.get(key);
      // A save in flight is not "out of date"; it is just the next row.
      if (!entry || entry.at !== undefined) continue;
      if (entry.revision !== null || (!rows.has(key) && !failed.has(key))) {
        phase = "stale";
        return;
      }
    }
    // Browser records whose fingerprint is still being checked.
    if (pending.size > 0 && !readyMarked) phase = "building";
  };

  const settle = () => {
    if (!loaded || snapshotSeq < 0 || pending.size > 0) return;
    if (phase !== "ready" || fullBuild) {
      phase = "ready";
      fullBuild = false;
      corrupt = false;
      rebuilding = false;
      metaDirty = true;
      flush();
    }
    if (!readyMarked) {
      readyMarked = true;
      mark("glassbox:index-ready");
    }
  };

  const next = (): string | undefined => {
    while (urgent.length > 0) {
      const key = urgent.shift() as string;
      if (pending.has(key)) return key;
    }
    if (parked) return undefined;
    while (backlog.length > 0) {
      const key = backlog.shift() as string;
      if (pending.has(key)) return key;
    }
    return undefined;
  };

  const work = (): boolean => {
    if (disposed || !loaded || snapshotSeq < 0) return false;
    const key = next();
    if (key === undefined) {
      settle();
      changed();
      return false;
    }
    const entry = committed.get(key);
    if (entry) {
      if (entry.revision === null) {
        try {
          entry.revision = recordRevision(entry.note);
        } catch {
          entry.revision = "";
        }
      }
      if (!current(key, entry.revision)) {
        const result = deriveRow(entry.note, key, entry.revision);
        if (isRow(result)) setRow(result);
        else {
          dropRow(key);
          failed.set(key, result);
        }
        queueWrite(key, result);
      }
      pending.delete(key);
      if (entry.at !== undefined) {
        mark("glassbox:index-update", entry.at);
        entry.at = undefined;
      }
    }
    if (pending.size === 0) {
      settle();
      changed();
      return false;
    }
    if (pending.size % 50 === 0) changed();
    return urgent.length > 0 || (!parked && backlog.length > 0);
  };

  /* ---------- events (D7, D8) ---------- */

  const applySnapshot = (event: Extract<CommitEvent, { type: "snapshot" }>) => {
    if (event.seq < snapshotSeq) return;
    snapshotSeq = event.seq;
    const seen = new Set<string>();
    for (const note of event.notes) {
      const key = keyOf(note);
      seen.add(key);
      const known = committed.get(key);
      if (known && known.seq > event.seq) continue;
      if ((removedAt.get(key) ?? -1) > event.seq) continue;
      committed.set(key, {
        seq: event.seq,
        note,
        revision:
          note.source?.revision ??
          (known && known.revision !== null && sameRecord(known.note, note)
            ? known.revision
            : null),
      });
      keyById.set(note.id, key);
    }
    for (const [key, entry] of [...committed]) {
      if (!seen.has(key) && entry.seq < event.seq) forget(key);
    }
    // Rows loaded from the database for documents that are gone.
    for (const key of [...rows.keys(), ...failed.keys()])
      if (!committed.has(key) && !seen.has(key)) {
        const off = failed.get(key);
        if (off && DIAGNOSED.has(off.reason)) continue;
        dropRow(key);
        failed.delete(key);
        queueWrite(key, null);
      }
    // Files that could not be loaded at all (D13).
    for (const [key, off] of [...failed])
      if (DIAGNOSED.has(off.reason)) {
        failed.delete(key);
        queueWrite(key, null);
      }
    for (const diagnostic of event.diagnostics) {
      if (isExcluded(diagnostic.path, diagnostic.path)) continue;
      // A save that resolved after this listing started read the file fine.
      if ((committed.get(diagnostic.path)?.seq ?? -1) > event.seq) continue;
      dropRow(diagnostic.path);
      const off: NotIndexed = {
        key: diagnostic.path,
        path: diagnostic.path,
        reason: diagnostic.code,
      };
      failed.set(diagnostic.path, off);
      queueWrite(diagnostic.path, off);
    }
    urgent = urgent.filter((k) => committed.has(k));
    backlog = [];
    for (const key of committed.keys()) refresh(key);
    if (loaded) rephase();
    settle();
    changed();
  };

  const applyUpsert = (event: Extract<CommitEvent, { type: "upsert" }>) => {
    const key = keyOf(event.note);
    const known = committed.get(key);
    if (known && known.seq > event.seq) return;
    if ((removedAt.get(key) ?? -1) > event.seq) return;
    removedAt.delete(key);
    committed.set(key, {
      seq: event.seq,
      note: event.note,
      revision: event.revision ?? null,
      at: event.at,
    });
    /* A rename that left the old file keeps the note id at both paths, so
       the old key goes only on the feed's explicit remove event (D8). */
    keyById.set(event.note.id, key);
    refresh(key, true);
    changed();
  };

  const applyRemove = (event: Extract<CommitEvent, { type: "remove" }>) => {
    const key =
      event.key ??
      (event.noteId !== undefined
        ? (keyById.get(event.noteId) ?? `record:${event.noteId}`)
        : undefined);
    if (key === undefined) return;
    const known = committed.get(key);
    if (known && known.seq > event.seq) return;
    removedAt.set(key, event.seq);
    forget(key);
    settle();
    changed();
  };

  const receive = (event: CommitEvent) => {
    if (disposed || event.scope !== scope) return;
    if (event.type === "snapshot") applySnapshot(event);
    else if (event.type === "upsert") applyUpsert(event);
    else applyRemove(event);
  };

  /* ---------- database (D9, D10) ---------- */

  const adopt = (result: OpenResult, mine: number) => {
    if (disposed || mine !== generation) {
      if (result.kind !== "unavailable") result.db.close();
      return;
    }
    if (result.kind === "unavailable") {
      durable = false;
      writes.clear();
    } else if (result.kind === "corrupt") {
      db = result.db;
      excluded = result.excluded;
      fullBuild = true;
      corrupt = true;
    } else {
      db = result.db;
      if (result.meta === null) fullBuild = true;
      else excluded = result.meta.excluded;
      for (const row of result.rows) setRow(row);
      for (const off of result.notIndexed)
        if (!DIAGNOSED.has(off.reason)) failed.set(off.key, off);
    }
  };

  const load = async () => {
    const mine = generation;
    let result: OpenResult;
    try {
      result = await open(workspaceId);
    } catch {
      result = { kind: "unavailable" };
    }
    adopt(result, mine);
    if (disposed) return;
    loaded = true;
    if (snapshotSeq >= 0) {
      // A snapshot arrived while the database was loading: diff it again.
      for (const [key, off] of [...failed])
        if (!committed.has(key) && !DIAGNOSED.has(off.reason))
          failed.delete(key);
      for (const key of [...rows.keys()])
        if (!committed.has(key)) {
          dropRow(key);
          queueWrite(key, null);
        }
      for (const key of committed.keys()) refresh(key);
    }
    rephase();
    if (fullBuild) {
      metaDirty = true;
      flush();
    }
    settle();
    changed();
    scheduler?.wake();
  };

  scheduler = createScheduler({
    work,
    writesInFlight,
    urgent: () => urgent.length > 0,
    host,
  });
  const unobserve = observeWrites?.(() => scheduler?.wake());
  void load();

  /* ---------- read API (D11, D15) ---------- */

  const readable = (key: string): Row | null => {
    const row = rows.get(key);
    if (!row || pending.has(key) || !committed.has(key)) return null;
    return row.extractor === EXTRACTOR_VERSION ? row : null;
  };

  const status = (): IndexStatus => {
    let total = 0;
    for (const [key, entry] of committed)
      if (!isExcluded(key, entry.note.source?.path ?? null)) total++;
    const state: IndexState = !durable
      ? "memory-only"
      : !loaded || snapshotSeq < 0
        ? "idle"
        : phase;
    return {
      state,
      done: Math.max(0, total - pending.size),
      total,
      notIndexed: failed.size,
      rebuilding,
      durable,
    };
  };

  return {
    scope,
    receive,
    status,
    headingsOf(key) {
      return readable(key)?.headings ?? PENDING;
    },
    outgoingLinksOf(key) {
      return readable(key)?.links ?? PENDING;
    },
    findByTitleOrAlias(text) {
      const k = fold(text);
      const found: IndexMatch[] = [];
      const seen = new Set<string>();
      for (const key of byTitle.get(k) ?? [])
        if (readable(key)) {
          seen.add(key);
          found.push({ key, match: "title" });
        }
      for (const key of byAlias.get(k) ?? [])
        if (!seen.has(key) && readable(key))
          found.push({ key, match: "alias" });
      return found;
    },
    notIndexed: () =>
      [...failed.values()].sort((a, b) =>
        (a.path ?? a.key).localeCompare(b.path ?? b.key),
      ),
    excluded: () => [...excluded],
    setExcluded(prefixes) {
      excluded = [
        ...new Set(prefixes.map(normalisePrefix).filter((p) => p !== "")),
      ];
      for (const key of committed.keys()) refresh(key);
      for (const [key, off] of [...failed])
        if (off.path !== null && isExcluded(key, off.path)) {
          failed.delete(key);
          queueWrite(key, null);
        }
      metaDirty = true;
      flush();
      settle();
      changed();
    },
    async rebuild() {
      if (disposed) return;
      generation++;
      const mine = generation;
      rebuilding = true;
      parked = false;
      fullBuild = true;
      corrupt = false;
      phase = "building";
      for (const key of [...rows.keys()]) dropRow(key);
      for (const [key, off] of [...failed])
        if (!DIAGNOSED.has(off.reason)) failed.delete(key);
      writes.clear();
      metaDirty = false;
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = null;
      urgent = [];
      backlog = [];
      for (const key of committed.keys()) refresh(key);
      changed();
      const old = db;
      db = null;
      await chain;
      old?.close();
      if (durable) {
        await remove(workspaceId);
        let result: OpenResult;
        try {
          result = await open(workspaceId);
        } catch {
          result = { kind: "unavailable" };
        }
        if (disposed || mine !== generation) {
          if (result.kind !== "unavailable") result.db.close();
          return;
        }
        if (result.kind === "unavailable") fallBack();
        else {
          db = result.db;
          // Everything derived while the database was reopening.
          for (const row of rows.values()) writes.set(row.key, row);
          for (const off of failed.values()) writes.set(off.key, off);
          metaDirty = true;
          flush();
        }
      }
      settle();
      changed();
      scheduler?.wake();
    },
    cancel() {
      if (!rebuilding) return;
      parked = true;
      rebuilding = false;
      flush();
      changed();
    },
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async flushed() {
      flush();
      await chain;
    },
    dispose() {
      if (disposed) return;
      flush();
      disposed = true;
      scheduler?.dispose();
      unobserve?.();
      listeners.clear();
      const last = db;
      void chain.then(() => last?.close());
      db = null;
    },
  };
};
