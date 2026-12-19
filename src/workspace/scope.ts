// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
import type {
  BookListResult,
  BookStore,
  ConversationListResult,
  ConversationStore,
  NotesStore,
} from "../storage/types";
import type { Book, Conversation, Note } from "../types";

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
  ...(store.readAsset
    ? { readAsset: (path: string) => store.readAsset!(path) }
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
