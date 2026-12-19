// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
import {
  errorMessage,
  errorName,
  isNotFound,
  WORKSPACE_SCHEMA,
  type ManifestStatus,
  type WorkspaceManifest,
} from "./types";

export const GLASSBOX_DIR = ".glassbox";
export const MANIFEST_FILE = "workspace.json";
export const MANIFEST_PATH = `${GLASSBOX_DIR}/${MANIFEST_FILE}`;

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

/** Thrown when a manifest cannot be rewritten because there is nothing safe to rewrite. */
export class ManifestUnavailableError extends Error {
  readonly status: ManifestStatus;
  constructor(status: ManifestStatus, message: string) {
    super(message);
    this.name = "ManifestUnavailableError";
    this.status = status;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const parseManifest = (text: string): ManifestStatus => {
  if (text.trim() === "") {
    return {
      kind: "malformed",
      detail: "workspace.json is empty.",
      empty: true,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: "malformed", detail: "workspace.json is not valid JSON." };
  }
  if (!isRecord(parsed)) {
    return {
      kind: "malformed",
      detail: "workspace.json is not a JSON object.",
    };
  }
  if (!("schema" in parsed)) {
    return { kind: "malformed", detail: "workspace.json has no schema." };
  }
  if (parsed.schema !== WORKSPACE_SCHEMA) {
    return { kind: "unsupported", schema: parsed.schema };
  }
  for (const key of ["workspaceId", "name", "createdAt"] as const) {
    const value = parsed[key];
    if (typeof value !== "string" || value === "") {
      return {
        kind: "malformed",
        detail: `workspace.json has no usable ${key}.`,
      };
    }
  }
  return { kind: "ok", manifest: parsed as WorkspaceManifest };
};

/** Reads only. Never creates the folder, the file, or anything else. */
export const readManifest = async (
  root: FileSystemDirectoryHandle,
): Promise<ManifestStatus> => {
  let file: File;
  try {
    const dir = await root.getDirectoryHandle(GLASSBOX_DIR);
    const handle = await dir.getFileHandle(MANIFEST_FILE);
    file = await handle.getFile();
  } catch (error) {
    if (isNotFound(error)) return { kind: "missing" };
    if (errorName(error) === "TypeMismatchError") {
      return {
        kind: "malformed",
        detail: `${MANIFEST_PATH} is not a file.`,
      };
    }
    return { kind: "unreadable", detail: errorMessage(error) };
  }
  let text: string;
  try {
    text = await file.text();
  } catch (error) {
    return { kind: "unreadable", detail: errorMessage(error) };
  }
  return parseManifest(text);
};

const writeText = async (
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

export const manifestText = (manifest: WorkspaceManifest): string =>
  `${JSON.stringify(manifest, null, 2)}\n`;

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
  await writeText(root, manifest);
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
  await writeText(root, merged);
  return merged;
};
