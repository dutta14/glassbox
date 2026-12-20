// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D4)
import type { ProvenanceStore } from "../provenance/store";
import type {
  BookStore,
  ConversationStore,
  NotesStore,
} from "../storage/types";

export const READ_ONLY_REASON =
  "This folder is open read-only. Reconnect with write access to make changes.";

/** A write refused before any I/O because the workspace is read-only. */
export class ReadOnlyWorkspaceError extends Error {
  constructor() {
    super(READ_ONLY_REASON);
    this.name = "ReadOnlyWorkspaceError";
  }
}

const refuse = (): Promise<never> =>
  Promise.reject(new ReadOnlyWorkspaceError());

export const readOnlyNotesStore = <T extends NotesStore>(store: T): T => ({
  ...store,
  put: refuse,
  remove: refuse,
});

export const readOnlyBookStore = <T extends BookStore>(store: T): T => ({
  ...store,
  put: refuse,
  remove: refuse,
});

export const readOnlyConversationStore = <T extends ConversationStore>(
  store: T,
): T => ({ ...store, put: refuse, remove: refuse });

export const readOnlyProvenanceStore = <T extends ProvenanceStore>(
  store: T,
): T => ({ ...store, commit: refuse });
