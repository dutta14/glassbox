import {
  DraftNotConfirmedError,
  DuplicateWorkspaceError,
  type LocationEntry,
  type RecoveryDraft,
  type WorkspaceDb,
} from "../storage/workspaceDb";

export interface MemoryWorkspaceDb extends WorkspaceDb {
  locations: Map<string, LocationEntry>;
  drafts: Map<string, RecoveryDraft>;
  current: string | null;
  /** Every mutating call, in order, for assertions. */
  calls: string[];
  /** The next draft writes reject with this error name. */
  failDrafts(
    name: "QuotaExceededError" | "DraftNotConfirmedError" | null,
  ): void;
  failCommit(fail: boolean): void;
}

const draftKey = (workspaceId: string, noteId: string) =>
  `${workspaceId}\u0000${noteId}`;

/** The same contract as the IndexedDB store, held in maps. */
export const createMemoryWorkspaceDb = (
  seed: { locations?: LocationEntry[]; current?: string | null } = {},
): MemoryWorkspaceDb => {
  let draftFailure: string | null = null;
  let commitFails = false;
  const db: MemoryWorkspaceDb = {
    locations: new Map(seed.locations?.map((e) => [e.entryId, e]) ?? []),
    drafts: new Map(),
    current: seed.current ?? null,
    calls: [],
    failDrafts: (name) => {
      draftFailure = name;
    },
    failCommit: (fail) => {
      commitFails = fail;
    },
    listLocations: async () => [...db.locations.values()],
    putLocation: async (entry) => {
      db.calls.push(`putLocation:${entry.entryId}`);
      assertUnique(entry);
      db.locations.set(entry.entryId, entry);
    },
    removeLocation: async (entryId) => {
      db.calls.push(`removeLocation:${entryId}`);
      db.locations.delete(entryId);
      if (db.current === entryId) db.current = null;
    },
    getCurrent: async () => db.current,
    setCurrent: async (entryId) => {
      db.calls.push(`setCurrent:${entryId}`);
      db.current = entryId;
    },
    commitOpen: async (entry) => {
      db.calls.push(`commitOpen:${entry.entryId}`);
      if (commitFails) throw new DOMException("no", "UnknownError");
      assertUnique(entry);
      db.locations.set(entry.entryId, entry);
      db.current = entry.entryId;
    },
    putDrafts: async (drafts) => {
      db.calls.push(
        `putDrafts:${drafts.map((d) => `${d.workspaceId}/${d.noteId}`).join(",")}`,
      );
      // All or none, like the IndexedDB transaction.
      if (draftFailure === "DraftNotConfirmedError")
        throw new DraftNotConfirmedError();
      if (draftFailure !== null)
        throw new DOMException("The quota has been exceeded.", draftFailure);
      for (const draft of drafts)
        db.drafts.set(draftKey(draft.workspaceId, draft.noteId), { ...draft });
    },
    listDrafts: async (workspaceId) =>
      [...db.drafts.values()].filter((d) => d.workspaceId === workspaceId),
    countDrafts: async (workspaceId) =>
      [...db.drafts.values()].filter((d) => d.workspaceId === workspaceId)
        .length,
    removeDraft: async (workspaceId, noteId) => {
      db.calls.push(`removeDraft:${workspaceId}/${noteId}`);
      db.drafts.delete(draftKey(workspaceId, noteId));
    },
  };
  const assertUnique = (entry: LocationEntry) => {
    if (entry.workspaceId === null) return;
    for (const other of db.locations.values())
      if (
        other.entryId !== entry.entryId &&
        other.workspaceId === entry.workspaceId
      )
        throw new DuplicateWorkspaceError(entry.workspaceId);
  };
  return db;
};

/** A remembered location for a memoryFs folder. */
export const locationFor = (
  handle: FileSystemDirectoryHandle,
  overrides: Partial<LocationEntry> = {},
): LocationEntry => ({
  schema: 1,
  entryId: `entry-${handle.name}-${Math.random().toString(36).slice(2, 8)}`,
  workspaceId: null,
  name: handle.name,
  folderName: handle.name,
  handle,
  addedAt: "2026-03-01T10:00:00.000Z",
  lastOpenedAt: null,
  ...overrides,
});
