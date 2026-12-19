// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
import { bytesToBase64, sha256Hex } from "./checksum";
import {
  classifyFsError,
  errorMessage,
  isNotFound,
  type RawPayload,
  type SourceInventory,
} from "./types";

export type BackupErrorCode =
  "same-location" | "denied" | "quota" | "write-failed" | "verify-failed";

export class BackupError extends Error {
  readonly code: BackupErrorCode;
  /** A half-written backup folder that was left in place. Nothing is deleted. */
  readonly partialName?: string;
  constructor(code: BackupErrorCode, message: string, partialName?: string) {
    super(message);
    this.name = "BackupError";
    this.code = code;
    this.partialName = partialName;
  }
}

export interface BackupFileEntry {
  path: string;
  sha256: string;
  bytes: number;
}

export interface BackupManifest {
  schema: 1;
  createdAt: string;
  files: BackupFileEntry[];
}

export interface BackupFileResult {
  path: string;
  ok: boolean;
  reason?: "missing" | "changed" | "unreadable" | "not-in-backup" | "stale";
}

export interface BackupVerification {
  ok: boolean;
  fileCount: number;
  files: BackupFileResult[];
  /** Set when the backup as a whole cannot be read, e.g. no manifest. */
  problem?: string;
}

export interface BackupResult {
  name: string;
  dir: FileSystemDirectoryHandle;
  createdAt: string;
  fileCount: number;
  verification: BackupVerification;
}

export const BACKUP_MANIFEST = "manifest.json";
export const BACKUP_PREFIX = "glassbox-backup-";

const encoder = new TextEncoder();

export const backupPathFor = (
  sourceId: SourceInventory["sourceId"],
  payload: RawPayload,
): string =>
  sourceId === "folder"
    ? `folder/${payload.path}`
    : `browser/${payload.path}.json`;

const payloadBytes = (payload: RawPayload): Uint8Array<ArrayBuffer> => {
  if (payload.encoding === "base64") {
    const binary = atob(payload.contents);
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  }
  return encoder.encode(payload.contents);
};

const bufferOf = (bytes: Uint8Array<ArrayBuffer>): ArrayBuffer =>
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

const writeError = (error: unknown, partialName?: string): BackupError => {
  const kind = classifyFsError(error);
  if (kind === "denied") {
    return new BackupError(
      "denied",
      "Permission to write the backup was denied. Choose the backup location again and allow access.",
      partialName,
    );
  }
  if (kind === "quota") {
    return new BackupError(
      "quota",
      "There is not enough space for the backup. Free some space or choose another location, then create the backup again.",
      partialName,
    );
  }
  return new BackupError(
    "write-failed",
    `The backup could not be written: ${errorMessage(error)}. Choose another location and create the backup again.`,
    partialName,
  );
};

const writeFileAt = async (
  root: FileSystemDirectoryHandle,
  path: string,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<void> => {
  const parts = path.split("/");
  const fileName = parts.pop() as string;
  let dir = root;
  for (const part of parts) {
    dir = await dir.getDirectoryHandle(part, { create: true });
  }
  const handle = await dir.getFileHandle(fileName, { create: true });
  const writable = await handle.createWritable();
  try {
    await writable.write(bufferOf(bytes));
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
};

const readFileAt = async (
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<ArrayBuffer> => {
  let dir = root;
  const parts = path.split("/");
  const fileName = parts.pop() as string;
  for (const part of parts) dir = await dir.getDirectoryHandle(part);
  const handle = await dir.getFileHandle(fileName);
  return (await handle.getFile()).arrayBuffer();
};

/** The destination is the workspace folder, or lives inside it. */
const isInsideWorkspace = async (
  dest: FileSystemDirectoryHandle,
  workspace: FileSystemDirectoryHandle,
): Promise<boolean> => {
  if (await dest.isSameEntry(workspace)) return true;
  return (await workspace.resolve(dest)) !== null;
};

const freeName = async (
  dest: FileSystemDirectoryHandle,
  base: string,
): Promise<string> => {
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    try {
      await dest.getDirectoryHandle(name);
    } catch (error) {
      if (isNotFound(error)) return name;
      throw error;
    }
  }
};

export interface BackupOptions {
  now?: () => Date;
}

/**
 * Writes a recovery copy of every raw payload into a new folder inside
 * `destRoot`, then reads it all back and checks it. Throws before anything in
 * the workspace is touched; a half-written backup folder is reported, never
 * deleted.
 */
export const createBackup = async (
  destRoot: FileSystemDirectoryHandle,
  workspaceRoot: FileSystemDirectoryHandle,
  inventories: SourceInventory[],
  options: BackupOptions = {},
): Promise<BackupResult> => {
  try {
    if (await isInsideWorkspace(destRoot, workspaceRoot)) {
      throw new BackupError(
        "same-location",
        "The backup location is the workspace folder or inside it, so it would not protect the originals. Choose a different folder outside the workspace.",
      );
    }
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError(
      "same-location",
      "Glassbox could not confirm that the backup location is separate from the workspace folder. Choose a different folder outside the workspace.",
    );
  }

  const createdAt = (options.now?.() ?? new Date()).toISOString();
  let name: string;
  let dir: FileSystemDirectoryHandle;
  try {
    name = await freeName(
      destRoot,
      `${BACKUP_PREFIX}${createdAt.replace(/:/g, "-")}`,
    );
    dir = await destRoot.getDirectoryHandle(name, { create: true });
  } catch (error) {
    throw writeError(error);
  }

  const files: BackupFileEntry[] = [];
  try {
    for (const inv of inventories) {
      for (const payload of inv.rawPayloads) {
        const bytes = payloadBytes(payload);
        const path = backupPathFor(inv.sourceId, payload);
        await writeFileAt(dir, path, bytes);
        files.push({
          path,
          sha256: await sha256Hex(bufferOf(bytes)),
          bytes: bytes.byteLength,
        });
      }
    }
    const manifest: BackupManifest = { schema: 1, createdAt, files };
    await writeFileAt(
      dir,
      BACKUP_MANIFEST,
      encoder.encode(`${JSON.stringify(manifest, null, 2)}\n`),
    );
  } catch (error) {
    throw writeError(error, name);
  }

  const verification = await verifyBackup(dir, inventories);
  if (!verification.ok) {
    throw new BackupError(
      "verify-failed",
      "The backup was written but does not match the originals when read back. Choose another location and create the backup again.",
      name,
    );
  }
  return { name, dir, createdAt, fileCount: files.length, verification };
};

const readBackupManifest = async (
  dir: FileSystemDirectoryHandle,
): Promise<BackupManifest | string> => {
  let text: string;
  try {
    text = new TextDecoder().decode(await readFileAt(dir, BACKUP_MANIFEST));
  } catch (error) {
    return isNotFound(error)
      ? "The backup has no manifest.json."
      : `The backup manifest could not be read: ${errorMessage(error)}.`;
  }
  try {
    const parsed = JSON.parse(text) as BackupManifest;
    if (parsed.schema !== 1 || !Array.isArray(parsed.files)) {
      return "The backup manifest is not in a format this version understands.";
    }
    return parsed;
  } catch {
    return "The backup manifest is not valid JSON.";
  }
};

/**
 * Re-reads every file in the backup and compares its SHA-256 with the
 * manifest. With `inventories`, also requires that every payload being
 * adopted is in the backup with identical bytes, so a backup made from an
 * earlier look at the sources cannot stand in for the current ones.
 */
export const verifyBackup = async (
  dir: FileSystemDirectoryHandle,
  inventories?: SourceInventory[],
): Promise<BackupVerification> => {
  const manifest = await readBackupManifest(dir);
  if (typeof manifest === "string") {
    return { ok: false, fileCount: 0, files: [], problem: manifest };
  }

  const files: BackupFileResult[] = [];
  const present = new Map<string, string>();
  for (const entry of manifest.files) {
    try {
      const buffer = await readFileAt(dir, entry.path);
      const sha = await sha256Hex(buffer);
      const ok = sha === entry.sha256 && buffer.byteLength === entry.bytes;
      present.set(entry.path, sha);
      files.push(
        ok
          ? { path: entry.path, ok }
          : { path: entry.path, ok, reason: "changed" },
      );
    } catch (error) {
      files.push({
        path: entry.path,
        ok: false,
        reason: isNotFound(error) ? "missing" : "unreadable",
      });
    }
  }

  if (inventories) {
    for (const inv of inventories) {
      for (const payload of inv.rawPayloads) {
        const path = backupPathFor(inv.sourceId, payload);
        const sha = present.get(path);
        if (sha === undefined) {
          files.push({ path, ok: false, reason: "not-in-backup" });
        } else if (sha !== (await sha256Hex(bufferOf(payloadBytes(payload))))) {
          files.push({ path, ok: false, reason: "stale" });
        }
      }
    }
  }
  return {
    ok: files.every((file) => file.ok),
    fileCount: manifest.files.length,
    files,
  };
};

/**
 * Reads the payloads back out of a backup, the way a restore would. Folder
 * files return under their original relative path, browser records under
 * their localStorage key.
 */
export const readBackupPayloads = async (
  dir: FileSystemDirectoryHandle,
): Promise<{ folder: RawPayload[]; browser: RawPayload[] }> => {
  const manifest = await readBackupManifest(dir);
  if (typeof manifest === "string") {
    throw new BackupError(
      "verify-failed",
      `${manifest} Choose another backup, or create the backup again.`,
    );
  }
  const folder: RawPayload[] = [];
  const browser: RawPayload[] = [];
  for (const entry of manifest.files) {
    const bytes = new Uint8Array(await readFileAt(dir, entry.path));
    let contents: string;
    let encoding: RawPayload["encoding"];
    try {
      contents = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      contents = bytesToBase64(bytes);
      encoding = "base64";
    }
    const extra = encoding ? { encoding } : {};
    if (entry.path.startsWith("folder/")) {
      folder.push({
        path: entry.path.slice("folder/".length),
        contents,
        ...extra,
      });
    } else {
      browser.push({
        path: entry.path.slice("browser/".length).replace(/\.json$/, ""),
        contents,
        ...extra,
      });
    }
  }
  return { folder, browser };
};
