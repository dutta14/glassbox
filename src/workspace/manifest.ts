// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (D3)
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
/** Written by identityChange.ts (Notes 02, D3); named here so finding one stays eager and cheap. */
export const IDENTITY_JOURNAL_FILE = "identity-journal.json";
export const IDENTITY_JOURNAL_PATH = `${GLASSBOX_DIR}/${IDENTITY_JOURNAL_FILE}`;

/** One getFileHandle: whether an independent copy was left unfinished. */
export const hasIdentityJournal = async (
  root: FileSystemDirectoryHandle,
): Promise<boolean> => {
  try {
    await (
      await root.getDirectoryHandle(GLASSBOX_DIR)
    ).getFileHandle(IDENTITY_JOURNAL_FILE);
    return true;
  } catch {
    return false;
  }
};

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
    // Notes 03 D3: a blank name is a choice, shown as "Untitled workspace".
    if (typeof value !== "string" || (value === "" && key !== "name")) {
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

export const manifestText = (manifest: WorkspaceManifest): string =>
  `${JSON.stringify(manifest, null, 2)}\n`;
