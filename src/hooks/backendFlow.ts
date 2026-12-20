// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D3, D4, D6, D13)
// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (D2)
/* Everything between "this folder was chosen" and "this workspace is open":
   reading the folder, choosing the next screen and remembering the location.
   It loads the first time a folder is opened, so a writer who never opens one
   does not download it (D13). The hook keeps the state; this module only reads
   it through the kit and sets it. */
import { inspectFolder, type Inspection } from "../workspace/flow";
import { hasIdentityJournal, readManifest } from "../workspace/manifest";
import { folderIsGone, queryAccess } from "../workspace/access";
import { classifyOpen } from "../workspace/recents";
import { identityOf, type StoredIdentity } from "../workspace/displayName";
import {
  openedLocation,
  type LocationEntry,
  type WorkspaceDb,
} from "../storage/workspaceDb";
import type {
  FolderState,
  IdentityQuestion,
  PendingSwitch,
  Resolving,
  SwitchOutcome,
  SwitchTarget,
  UnavailableReason,
  WorkspaceGate,
} from "./useStorageBackend";

interface Ref<T> {
  current: T;
}

/** The hook's state and refs, handed over once and stable for its life. */
export interface FlowKit {
  /** Bumped by every switch request and cancel; only the latest may commit. */
  request: Ref<number>;
  active: Ref<{ entryId: string | null } | null>;
  locations: Ref<LocationEntry[]>;
  handle: Ref<FileSystemDirectoryHandle | null>;
  entryId: Ref<string | null>;
  resolving: Ref<Resolving | null>;
  activate: (
    workspaceId: string,
    handle: FileSystemDirectoryHandle,
    entryId: string,
    identity: StoredIdentity,
    readOnly: boolean,
  ) => void;
  refreshLocations: () => Promise<void>;
  db: () => Promise<WorkspaceDb | null>;
  setGate: (gate: WorkspaceGate) => void;
  setPending: (pending: PendingSwitch | null) => void;
  setFolderName: (name: string | null) => void;
  setFolderState: (state: FolderState) => void;
  setConnectError: (message: string | null) => void;
  setRemembers: (remembers: boolean) => void;
  setRememberError: (message: string | null) => void;
  setIdentityQuestion: (question: IdentityQuestion) => void;
}

const REMEMBER_FAILED =
  "Glassbox could not remember this folder for next time.";

const unavailable = (
  kit: FlowKit,
  reason: UnavailableReason,
  folderName: string | null,
): void => kit.setGate({ kind: "unavailable", reason, folderName });

/* Phase 2 (D6): synchronous up to the first render. The location is
   written and made current only once the workspace is open. */
const commitFolder = async (
  kit: FlowKit,
  resolving: Resolving,
  workspaceId: string,
  identity: StoredIdentity,
): Promise<void> => {
  const { handle, access: granted } = resolving;
  const { name } = identity;
  const entryId = resolving.entryId ?? crypto.randomUUID();
  kit.handle.current = handle;
  kit.entryId.current = entryId;
  kit.setFolderName(handle.name);
  kit.setFolderState("connected");
  kit.setConnectError(null);
  kit.activate(workspaceId, handle, entryId, identity, granted === "read");
  const db = await kit.db();
  if (db === null) {
    kit.setRemembers(false);
    return;
  }
  try {
    await db.commitOpen(
      openedLocation(
        kit.locations.current.find((e) => e.entryId === entryId),
        { entryId, workspaceId, name, handle },
      ),
    );
    kit.setRememberError(null);
  } catch {
    kit.setRememberError(REMEMBER_FAILED);
  }
  await kit.refreshLocations();
};

/* Turns what a folder holds into the next screen. It reads and decides;
   the only way into the workspace is a manifest that is already valid. */
export const present = async (
  kit: FlowKit,
  resolving: Resolving,
  request?: number,
): Promise<SwitchOutcome> => {
  const { handle } = resolving;
  const stale = () => request !== undefined && request !== kit.request.current;
  // An unfinished independent copy is finished before anything is read.
  const problem =
    (await hasIdentityJournal(handle)) && !stale()
      ? await (
          await import("../workspace/identityChange")
        ).finishIdentityChange(handle)
      : null;
  const result: Inspection = problem
    ? { kind: "problem", problem }
    : await inspectFolder(handle);
  if (stale()) return "superseded";
  kit.resolving.current = resolving;
  kit.setPending(null);
  switch (result.kind) {
    case "open":
      await commitFolder(
        kit,
        resolving,
        result.manifest.workspaceId,
        identityOf(result.manifest),
      );
      return "committed";
    case "review":
      kit.setGate({
        kind: "adoption",
        root: handle,
        folderName: handle.name,
        workspaceId:
          result.manifest.kind === "ok"
            ? result.manifest.manifest.workspaceId
            : crypto.randomUUID(),
        hasManifest: result.manifest.kind === "ok",
        inventories: result.inventories,
        journal: null,
      });
      return "gated";
    case "resume":
      kit.setGate({
        kind: "adoption",
        root: handle,
        folderName: handle.name,
        workspaceId: result.journal.workspaceId,
        hasManifest: result.manifest.kind === "ok",
        inventories: [],
        journal: result.journal,
      });
      return "gated";
    case "problem":
      kit.setGate({
        kind: "folder-problem",
        root: handle,
        problem: result.problem,
      });
      return "gated";
  }
};

/* Without a workspace open, a folder that is gone is a gate (D6). */
export const openIfPresent = async (
  kit: FlowKit,
  resolving: Resolving,
): Promise<void> => {
  const { handle } = resolving;
  kit.handle.current = handle;
  kit.entryId.current = resolving.entryId;
  kit.setFolderName(handle.name);
  if (await folderIsGone(handle)) {
    kit.setFolderState("needs-reconnect");
    unavailable(kit, "missing", handle.name);
    return;
  }
  await present(kit, resolving);
};

/* Phase 1 of a switch to a folder: find it, check access and that it is
   still there. With a workspace open, a folder that cannot be reached fails
   the switch and the open workspace stays (D6). */
export const switchFolder = async (
  kit: FlowKit,
  target: Exclude<SwitchTarget, { browserOnly: true }>,
  request: number,
  open: { entryId: string | null } | null,
): Promise<SwitchOutcome> => {
  const latest = () => request === kit.request.current;
  if (!latest()) return "superseded";
  let handle: FileSystemDirectoryHandle;
  let entryId: string | null;
  let name: string;
  if ("picked" in target) {
    handle = target.picked;
    entryId = target.entryId ?? null;
    name = handle.name;
  } else {
    const entry = kit.locations.current.find(
      (e) => e.entryId === target.entryId,
    );
    if (!entry) return "failed";
    // Clicking the open workspace only cancels a switch away from it.
    if (open !== null && open.entryId === entry.entryId) {
      kit.setPending(null);
      return "cancelled";
    }
    handle = entry.handle;
    entryId = entry.entryId;
    name = entry.name;
  }
  kit.setPending({ key: entryId ?? "picked", name });

  const unreachable = (
    reason: "needs-reconnect" | "missing",
  ): SwitchOutcome => {
    kit.setPending(null);
    if (open !== null) return "failed";
    kit.setFolderName(handle.name);
    kit.setFolderState("needs-reconnect");
    unavailable(kit, reason, name);
    return "gated";
  };
  const granted = await queryAccess(handle);
  if (!latest()) return "superseded";
  if (granted === "unavailable") return unreachable("needs-reconnect");
  if (await folderIsGone(handle)) {
    if (!latest()) return "superseded";
    return unreachable("missing");
  }
  if (!latest()) return "superseded";
  return present(kit, { handle, entryId, access: granted }, request);
};

/* From a gate, where nothing is open. Nothing is saved or swapped here: the
   location is remembered and the workspace opened only once the folder has a
   valid manifest and the writer has decided about the browser data. */
export const connectPicked = async (
  kit: FlowKit,
  picked: FileSystemDirectoryHandle,
): Promise<void> => {
  const classification = await classifyOpen(picked, kit.locations.current);
  if (classification.kind === "known") {
    kit.setIdentityQuestion({ picked, classification });
    return;
  }
  const entryId =
    classification.kind === "same" ? classification.entry.entryId : null;
  kit.request.current += 1;
  await present(kit, { handle: picked, entryId, access: "readwrite" });
};

/** Opens the folder an adoption review just finished with. */
export const openAdopted = async (
  kit: FlowKit,
  root: FileSystemDirectoryHandle,
  workspaceId: string,
): Promise<void> => {
  const resolving = kit.resolving.current;
  const manifest = await readManifest(root);
  // Adoption has just written the manifest; the folder name stands in only if it cannot be read back.
  const identity: StoredIdentity =
    manifest.kind === "ok"
      ? identityOf(manifest.manifest)
      : { name: root.name, tagline: undefined };
  await commitFolder(
    kit,
    resolving !== null && resolving.handle === root
      ? resolving
      : { handle: root, entryId: null, access: "readwrite" },
    workspaceId,
    identity,
  );
};
