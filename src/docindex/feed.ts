// Contract: specs/roadmap-architecture/editor-03-document-index.md (D8, D9)
import type { NotesStore } from "../storage/types";
import type { Note } from "../types";
import { scopeKey, type Scoped } from "../workspace/scope";
import type { CommitEvent } from "./types";

/**
 * The only way a revision reaches the document index: the store's own
 * resolved results. Eager and tiny; it never awaits the indexer and never
 * throws into a store call, so an index failure cannot fail a save.
 */
export interface FeedSink {
  emit(event: CommitEvent): void;
  /** A store write started (+1) or settled (-1); the scheduler pauses meanwhile. */
  writing(delta: 1 | -1): void;
}

type Listener = (event: CommitEvent) => void;

export interface DocumentIndexFeed extends FeedSink {
  /**
   * Routes one scope's events to the lazy indexer, replaying what was
   * buffered for it first. Returns the detach function.
   */
  attach(scope: string, listener: Listener): () => void;
  /** The open workspace's scope. Buffered events of any other scope are dropped. */
  activate(scope: string): void;
  /** Called whenever writes in flight drop to zero. */
  observe(listener: () => void): () => void;
  inFlight(): number;
}

export const createIndexFeed = (): DocumentIndexFeed => {
  let buffer: CommitEvent[] = [];
  let target: { scope: string; listener: Listener } | null = null;
  let active: string | null = null;
  let writes = 0;
  const observers = new Set<() => void>();
  return {
    emit(event) {
      if (target?.scope === event.scope) return target.listener(event);
      if (active !== null && event.scope !== active) return;
      /* Only the newest snapshot is kept, with the writes that resolved
         after it started, so a feed nobody reads holds one library at most. */
      if (event.type === "snapshot") {
        const newer = buffer.some(
          (e) =>
            e.type === "snapshot" &&
            e.scope === event.scope &&
            e.seq > event.seq,
        );
        if (newer) return;
        buffer = buffer.filter(
          (e) => e.scope !== event.scope || e.seq > event.seq,
        );
      }
      buffer.push(event);
    },
    writing(delta) {
      writes = Math.max(0, writes + delta);
      if (writes === 0) observers.forEach((o) => o());
    },
    attach(scope, listener) {
      const mine = { scope, listener };
      target = mine;
      const replay = buffer.filter((e) => e.scope === scope);
      buffer = buffer.filter((e) => e.scope !== scope);
      replay.forEach(listener);
      return () => {
        if (target === mine) target = null;
      };
    },
    activate(scope) {
      active = scope;
      buffer = buffer.filter((e) => e.scope === scope);
    },
    observe(o) {
      observers.add(o);
      return () => {
        observers.delete(o);
      };
    },
    inFlight: () => writes,
  };
};

export const documentIndexFeed = createIndexFeed();

let sequence = 0;

/**
 * Wraps a scoped notes store so every committed write and every completed
 * list becomes a commit event. A rejected call, or a metadata patch that was
 * refused or changed nothing, emits nothing.
 */
export const indexFeedStore = <S extends Scoped<NotesStore>>(
  store: S,
  sink: FeedSink = documentIndexFeed,
): S => {
  const scope = scopeKey(store.scope);
  const send = (event: CommitEvent) => {
    try {
      sink.emit(event);
    } catch {
      // The index is a cache; the store call's result stands.
    }
  };
  const track = (delta: 1 | -1) => {
    try {
      sink.writing(delta);
    } catch {
      // As above.
    }
  };
  const write = async <T>(
    run: () => Promise<T>,
    after: (result: T, seq: number, at: number) => void,
  ): Promise<T> => {
    track(1);
    try {
      const result = await run();
      // Stamped on resolve, not start: see `CommitEvent`.
      const seq = ++sequence;
      try {
        after(result, seq, performance.now());
      } catch {
        // As above.
      }
      return result;
    } finally {
      track(-1);
    }
  };
  const upsert = (note: Note, seq: number, at: number, revision?: string) =>
    send({ type: "upsert", scope, seq, at, note, revision });

  const wrapped: S = {
    ...store,
    list: async (onBatch?: (notes: Note[]) => void) => {
      const seq = ++sequence;
      const notes = await store.list(onBatch);
      try {
        send({
          type: "snapshot",
          scope,
          seq,
          at: performance.now(),
          notes,
          diagnostics: store.lastDiagnostics?.() ?? [],
        });
      } catch {
        // As above.
      }
      return notes;
    },
    put: (note: Note) =>
      write(
        () => store.put(note),
        (result, seq, at) =>
          upsert(note, seq, at, result ? result.revision : undefined),
      ),
    remove: (id: string) =>
      write(
        () => store.remove(id),
        (_, seq, at) => send({ type: "remove", scope, seq, at, noteId: id }),
      ),
  };
  if (store.createDocument) {
    const create = store.createDocument.bind(store);
    wrapped.createDocument = (note, name) =>
      write(
        () => create(note, name),
        (created, seq, at) =>
          upsert(created, seq, at, created.source?.revision),
      );
  }
  if (store.putMeta) {
    const putMeta = store.putMeta.bind(store);
    wrapped.putMeta = (note, change) =>
      write(
        () => putMeta(note, change),
        (result, seq, at) => {
          if (result.ok && result.changed)
            upsert(result.note, seq, at, result.note.source?.revision);
        },
      );
  }
  if (store.renameDocument) {
    const rename = store.renameDocument.bind(store);
    wrapped.renameDocument = (note, name) =>
      write(
        () => rename(note, name),
        (result, seq, at) => {
          const from = note.source?.path;
          if (result.oldRemoved && from && from !== result.note.source?.path)
            send({ type: "remove", scope, seq, at, key: from });
          upsert(result.note, seq, at, result.note.source?.revision);
        },
      );
  }
  return wrapped;
};

export const INDEX_DB_PREFIX = "glassbox-index:";

/** Best effort: the index is derived, so failing to delete it loses nothing. */
export const deleteDocumentIndex = (workspaceId: string): Promise<boolean> =>
  new Promise((resolve) => {
    try {
      const request = indexedDB.deleteDatabase(INDEX_DB_PREFIX + workspaceId);
      request.onsuccess = () => resolve(true);
      request.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
