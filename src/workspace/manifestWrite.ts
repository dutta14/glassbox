// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
/* Writing a manifest happens only when creating, adopting or copying a
   workspace, so it stays out of the first load (notes-02 D13). */
import {
  GLASSBOX_DIR,
  MANIFEST_FILE,
  ManifestUnavailableError,
  manifestText,
  readManifest,
} from "./manifest";
import {
  WORKSPACE_SCHEMA,
  type ManifestStatus,
  type WorkspaceManifest,
} from "./types";

/** Thrown when a manifest file is already there, whatever state it is in. */
export class ManifestExistsError extends Error {
  readonly status: ManifestStatus;
  constructor(status: ManifestStatus) {
    super(
      "This folder already has a workspace manifest. Open it as a workspace, or choose another folder. Glassbox will not replace it.",
    );
    this.name = "ManifestExistsError";
    this.status = status;
  }
}

/** Writes the manifest file as given, with no merge. */
export const writeManifestText = async (
  root: FileSystemDirectoryHandle,
  manifest: WorkspaceManifest,
): Promise<void> => {
  const dir = await root.getDirectoryHandle(GLASSBOX_DIR, { create: true });
  const handle = await dir.getFileHandle(MANIFEST_FILE, { create: true });
  const writable = await handle.createWritable();
  try {
    await writable.write(manifestText(manifest));
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
};

export interface CreateManifestOptions {
  workspaceId?: string;
  createdAt?: string;
}

/**
 * Creates the manifest for a folder that has none. Refuses when anything is
 * there already, including a malformed or newer one: replacing it would turn a
 * workspace that failed to open into an apparently empty one.
 */
export const createManifest = async (
  root: FileSystemDirectoryHandle,
  name: string,
  options: CreateManifestOptions = {},
): Promise<WorkspaceManifest> => {
  const existing = await readManifest(root);
  if (existing.kind !== "missing") throw new ManifestExistsError(existing);
  const manifest: WorkspaceManifest = {
    schema: WORKSPACE_SCHEMA,
    workspaceId: options.workspaceId ?? crypto.randomUUID(),
    name,
    createdAt: options.createdAt ?? new Date().toISOString(),
  };
  await writeManifestText(root, manifest);
  return manifest;
};

/**
 * Rewrites an existing, valid manifest. Keys on disk that the caller's object
 * does not mention are kept, so a newer minor version's fields survive an
 * edit. The workspace id never changes.
 */
export const writeManifest = async (
  root: FileSystemDirectoryHandle,
  manifest: WorkspaceManifest,
): Promise<WorkspaceManifest> => {
  const existing = await readManifest(root);
  if (existing.kind !== "ok") {
    throw new ManifestUnavailableError(
      existing,
      "The workspace manifest is missing or cannot be read, so it was not rewritten. Open the folder again to review it.",
    );
  }
  if (existing.manifest.workspaceId !== manifest.workspaceId) {
    throw new ManifestUnavailableError(
      existing,
      "This manifest belongs to a different workspace, so it was not rewritten. Open the folder again to review it.",
    );
  }
  const merged: WorkspaceManifest = {
    ...existing.manifest,
    ...manifest,
    schema: WORKSPACE_SCHEMA,
  };
  await writeManifestText(root, merged);
  return merged;
};
