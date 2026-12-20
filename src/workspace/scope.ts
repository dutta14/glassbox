// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
import type {
  BookListResult,
  BookStore,
  ConversationListResult,
  ConversationStore,
  NotesStore,
} from "../storage/types";
import type { Book, Conversation, Note } from "../types";
import type { ProvenanceStore } from "../provenance/store";
import type { MetaChange } from "../document/metaPatch";

/**
 * Workspace identity for async work. A scope is a workspace plus the
 * generation of the store swap that created it. The guard says which scope is
 * current; anything that resolves for another scope is dropped, never shown.
 */
export interface WorkspaceScope {
  readonly workspaceId: string;
  readonly generation: number;
}

export interface WorkspaceGuard {
  current(): WorkspaceScope;
  /** Call on every store swap, including re-opening the same workspace. */
  advance(workspaceId: string): WorkspaceScope;
  isCurrent(scope: WorkspaceScope): boolean;
}

export class StaleWorkspaceError extends Error {
  readonly scope: WorkspaceScope;
  constructor(scope: WorkspaceScope) {
    super(
      "The workspace changed while this was loading, so the result was discarded.",
    );
    this.name = "StaleWorkspaceError";
    this.scope = scope;
  }
}

export const createWorkspaceGuard = (
  initialWorkspaceId: string,
): WorkspaceGuard => {
  let scope: WorkspaceScope = {
    workspaceId: initialWorkspaceId,
    generation: 0,
  };
  return {
    current: () => scope,
    advance: (workspaceId) => {
      scope = { workspaceId, generation: scope.generation + 1 };
      return scope;
    },
    isCurrent: (candidate) =>
      candidate.workspaceId === scope.workspaceId &&
      candidate.generation === scope.generation,
  };
};

/** A cache or index key that cannot be shared between scopes. */
export const scopeKey = (scope: WorkspaceScope): string =>
  `${scope.workspaceId}#${scope.generation}`;

export type Scoped<T> = T & { readonly scope: WorkspaceScope };

/**
 * Writes go to the store the wrapper was built around, so a save queued
 * while workspace A was open still lands in A after the app moves to B. Reads
 * are the other half: a list that resolves after the swap is thrown away
 * rather than handed to a screen that now shows another workspace.
 */
export const scopeNotesStore = (
  store: NotesStore,
  scope: WorkspaceScope,
  guard: WorkspaceGuard,
): Scoped<NotesStore> => ({
  kind: store.kind,
  label: store.label,
  scope,
  isAvailable: () => store.isAvailable(),
  list: async (onBatch?: (notes: Note[]) => void): Promise<Note[]> => {
    const notes = await store.list(
      onBatch
        ? (batch) => {
            if (guard.isCurrent(scope)) onBatch(batch);
          }
        : undefined,
    );
    if (!guard.isCurrent(scope)) throw new StaleWorkspaceError(scope);
    return notes;
  },
  put: (note) => store.put(note),
  remove: (id) => store.remove(id),
  ...(store.createDocument
    ? {
        createDocument: (note: Note, name: string) =>
          store.createDocument!(note, name),
      }
    : {}),
  ...(store.putMeta
    ? {
        putMeta: (note: Note, change: MetaChange) =>
          store.putMeta!(note, change),
      }
    : {}),
  ...(store.renameDocument
    ? {
        renameDocument: (note: Note, name: string) =>
          store.renameDocument!(note, name),
      }
    : {}),
  ...(store.readDocument
    ? { readDocument: (note: Note) => store.readDocument!(note) }
    : {}),
  ...(store.readAsset
    ? { readAsset: (path: string) => store.readAsset!(path) }
    : {}),
  ...(store.lastDiagnostics
    ? { lastDiagnostics: () => store.lastDiagnostics!() }
    : {}),
  ...(store.lastLoadReport
    ? { lastLoadReport: () => store.lastLoadReport!() }
    : {}),
});

export const scopeBookStore = (
  store: BookStore,
  scope: WorkspaceScope,
  guard: WorkspaceGuard,
): Scoped<BookStore> => ({
  kind: store.kind,
  scope,
  list: async (): Promise<BookListResult> => {
    const result = await store.list();
    if (!guard.isCurrent(scope)) throw new StaleWorkspaceError(scope);
    return { ...result, scope };
  },
  put: (book: Book) => store.put(book),
  remove: (id) => store.remove(id),
});

/**
 * Conversations carry their workspace on the record. A thread stamped for a
 * different workspace, for instance a file copied between folders by hand, is
 * counted as skipped instead of listed.
 */
export const scopeConversationStore = (
  store: ConversationStore,
  scope: WorkspaceScope,
  guard: WorkspaceGuard,
): Scoped<ConversationStore> => ({
  kind: store.kind,
  scope,
  list: async (): Promise<ConversationListResult> => {
    const result = await store.list();
    if (!guard.isCurrent(scope)) throw new StaleWorkspaceError(scope);
    const conversations = result.conversations.filter(
      (c) => c.workspaceId === undefined || c.workspaceId === scope.workspaceId,
    );
    return {
      conversations,
      skipped:
        result.skipped + (result.conversations.length - conversations.length),
      scope,
    };
  },
  put: (conversation: Conversation) =>
    store.put({ ...conversation, workspaceId: scope.workspaceId }),
  remove: (id) => store.remove(id),
});

/**
 * AI 03 (specs/roadmap-architecture/ai-03-safe-archive-import.md, D4). A load
 * that resolves after a swap is dropped like any other read. A commit lands in
 * the workspace the wrapper was built for, like every other write here.
 */
export const scopeProvenanceStore = (
  store: ProvenanceStore,
  scope: WorkspaceScope,
  guard: WorkspaceGuard,
): Scoped<ProvenanceStore> => ({
  kind: store.kind,
  scope,
  load: async () => {
    const doc = await store.load();
    if (!guard.isCurrent(scope)) throw new StaleWorkspaceError(scope);
    return doc;
  },
  commit: (expectedRevision, mutate) => store.commit(expectedRevision, mutate),
});
