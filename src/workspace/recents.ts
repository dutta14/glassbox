// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D2, D3, D4, D12)
// Contract: specs/roadmap-architecture/editor-03-document-index.md (D9)
// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (D2, D10)
import type { LocationEntry, WorkspaceDb } from "../storage/workspaceDb";
import { hasIdentityJournal, readManifest } from "./manifest";
import { isNotFound } from "./types";
import { displayName } from "./displayName";
import { deleteDocumentIndex } from "../docindex/feed";
import { folderIsGone, queryAccess, type Access } from "./access";

export { folderIsGone, queryAccess, type Access } from "./access";

export type LocationMatch =
  | { kind: "same"; entry: LocationEntry }
  | { kind: "none" }
  /** isSameEntry threw for these entries, and none matched. */
  | { kind: "unknown"; entries: LocationEntry[] };

/** Identity comes from the handle, never from the folder's name. */
export const matchLocation = async (
  picked: FileSystemDirectoryHandle,
  entries: readonly LocationEntry[],
): Promise<LocationMatch> => {
  const results = await Promise.all(
    entries.map(async (entry) => {
      try {
        return (await entry.handle.isSameEntry(picked)) ? "same" : "no";
      } catch {
        return "threw";
      }
    }),
  );
  const index = results.indexOf("same");
  if (index >= 0) return { kind: "same", entry: entries[index] };
  const unknown = entries.filter((_, i) => results[i] === "threw");
  return unknown.length > 0
    ? { kind: "unknown", entries: unknown }
    : { kind: "none" };
};

export type PriorLocation = "missing" | "elsewhere" | "present" | "unverified";

/**
 * What became of a known workspace's previous location, judged only from what
 * can be checked without a prompt.
 */
export const priorLocation = async (
  entry: LocationEntry,
  workspaceId: string,
  match: LocationMatch,
): Promise<PriorLocation> => {
  if (match.kind === "unknown") return "unverified";
  if ((await queryAccess(entry.handle)) === "unavailable") return "unverified";
  try {
    await entry.handle.values().next();
  } catch (err) {
    return isNotFound(err) ? "missing" : "unverified";
  }
  const manifest = await readManifest(entry.handle);
  if (manifest.kind === "missing") return "elsewhere";
  if (manifest.kind !== "ok") return "unverified";
  return manifest.manifest.workspaceId === workspaceId
    ? "present"
    : "elsewhere";
};

/** Current first, then most recently opened, then by name. */
export const sortLocations = (
  entries: readonly LocationEntry[],
  currentId: string | null,
): LocationEntry[] =>
  [...entries].sort((a, b) => {
    if (a.entryId === currentId) return -1;
    if (b.entryId === currentId) return 1;
    const byOpened = (b.lastOpenedAt ?? "").localeCompare(a.lastOpenedAt ?? "");
    return byOpened !== 0
      ? byOpened
      : displayName(a.name).localeCompare(displayName(b.name));
  });

const formatDate = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
};

/**
 * Sets apart rows the browser can only name, since it exposes no absolute
 * path. Same-name rows always carry the id and dates; others only what they
 * need.
 */
export const locationHint = (
  entry: LocationEntry,
  all: readonly LocationEntry[],
): string => {
  const parts: string[] = [];
  const name = displayName(entry.name);
  if (entry.folderName !== name) parts.push(`Folder "${entry.folderName}"`);
  const sameName = all.some(
    (other) =>
      other.entryId !== entry.entryId && displayName(other.name) === name,
  );
  if (sameName) {
    if (entry.workspaceId !== null)
      parts.push(`ID ${entry.workspaceId.replace(/-/g, "").slice(0, 4)}`);
    parts.push(
      entry.lastOpenedAt === null
        ? `Added ${formatDate(entry.addedAt)}`
        : `Last opened ${formatDate(entry.lastOpenedAt)}`,
    );
  }
  return parts.join(" · ");
};

export type LocationStatus = Access | "missing";

/** A row's state for the panel, without prompting: access, then existence. */
export const checkLocation = async (
  entry: LocationEntry,
): Promise<LocationStatus> => {
  const access = await queryAccess(entry.handle);
  if (access === "unavailable") return access;
  return (await folderIsGone(entry.handle)) ? "missing" : access;
};

export type OpenClassification =
  | { kind: "same"; entry: LocationEntry }
  | { kind: "new" }
  | {
      kind: "known";
      entry: LocationEntry;
      workspaceId: string;
      prior: PriorLocation;
      canWrite: boolean;
    };

/** What opening a picked folder means against the known locations (D2, D3). */
export const classifyOpen = async (
  picked: FileSystemDirectoryHandle,
  entries: readonly LocationEntry[],
): Promise<OpenClassification> => {
  const match = await matchLocation(picked, entries);
  if (match.kind === "same") return { kind: "same", entry: match.entry };
  // A half-made independent copy still carries the old id on disk. Opening it
  // as new lets present() finish the copy; it is never offered as a relocate.
  if (await hasIdentityJournal(picked)) return { kind: "new" };
  const manifest = await readManifest(picked);
  if (manifest.kind !== "ok") return { kind: "new" };
  const workspaceId = manifest.manifest.workspaceId;
  const known = entries.find((e) => e.workspaceId === workspaceId);
  if (!known) return { kind: "new" };
  const [prior, canWrite] = await Promise.all([
    priorLocation(known, workspaceId, match),
    queryAccess(picked).then((a) => a === "readwrite"),
  ]);
  return { kind: "known", entry: known, workspaceId, prior, canWrite };
};

export type CreateClassification =
  | { kind: "same"; entry: LocationEntry }
  | { kind: "empty" }
  | { kind: "workspace" }
  | { kind: "not-empty" }
  | { kind: "unreadable" };

/** Whether a picked folder can become a new workspace as it is (D12). */
export const classifyCreate = async (
  picked: FileSystemDirectoryHandle,
  entries: readonly LocationEntry[],
): Promise<CreateClassification> => {
  const match = await matchLocation(picked, entries);
  if (match.kind === "same") return { kind: "same", entry: match.entry };
  let empty = true;
  try {
    for await (const _ of picked.values()) {
      empty = false;
      break;
    }
  } catch {
    // Never treated as empty: an unreadable folder may hold anything.
    return { kind: "unreadable" };
  }
  if (empty) return { kind: "empty" };
  const manifest = await readManifest(picked);
  return manifest.kind === "ok" ? { kind: "workspace" } : { kind: "not-empty" };
};

/* In a click only, and the first await there: asks for write access, then
   settles for read if that is all the browser grants (D4). */
export const requestAccess = async (
  handle: FileSystemDirectoryHandle,
): Promise<Access> => {
  let permission: PermissionState = "prompt";
  try {
    permission = await handle.requestPermission({ mode: "readwrite" });
  } catch {
    permission = "prompt";
  }
  if (permission === "granted") return "readwrite";
  try {
    return (await handle.queryPermission({ mode: "read" })) === "granted"
      ? "read"
      : "unavailable";
  } catch {
    return "unavailable";
  }
};

/**
 * Removes a location from this browser's list. The folder is never touched,
 * and the open workspace is never forgotten: that would be a switch (D8).
 */
export const forgetLocation = async (
  db: WorkspaceDb,
  entry: LocationEntry,
  {
    currentEntryId,
    discardDrafts,
  }: { currentEntryId: string | null; discardDrafts: boolean },
): Promise<void> => {
  if (entry.entryId === currentEntryId) return;
  await db.removeLocation(entry.entryId);
  // Editor 03 D9: the derived index goes with it, best effort.
  if (entry.workspaceId) void deleteDocumentIndex(entry.workspaceId);
  if (discardDrafts && entry.workspaceId) {
    for (const draft of await db.listDrafts(entry.workspaceId))
      await db.removeDraft(draft.workspaceId, draft.noteId);
  }
};
