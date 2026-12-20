// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D4, D6)
// Eager: opening and switching need these. The rest of recents.ts loads later.
import { isNotFound } from "./types";

/* Permission can read "granted" for a folder that was deleted or moved, so
   listing one entry stands in for the first real read. Only "not found" counts
   as gone; anything else is left to the inspection. */
export const folderIsGone = async (
  handle: FileSystemDirectoryHandle,
): Promise<boolean> => {
  try {
    await handle.values().next();
    return false;
  } catch (err) {
    return isNotFound(err);
  }
};

export type Access = "readwrite" | "read" | "unavailable";

const PERMISSION_TIMEOUT_MS = 2000;

const query = async (
  handle: FileSystemDirectoryHandle,
  mode: "read" | "readwrite",
): Promise<PermissionState> => {
  try {
    return await handle.queryPermission({ mode });
  } catch {
    return "prompt";
  }
};

/** No gesture, so never a prompt: what this browser already grants. */
export const queryAccess = (
  handle: FileSystemDirectoryHandle,
  timeoutMs = PERMISSION_TIMEOUT_MS,
): Promise<Access> => {
  const check = (async (): Promise<Access> => {
    if ((await query(handle, "readwrite")) === "granted") return "readwrite";
    return (await query(handle, "read")) === "granted" ? "read" : "unavailable";
  })();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<Access>((resolve) => {
    timer = setTimeout(() => resolve("unavailable"), timeoutMs);
  });
  return Promise.race([check, timeout]).finally(() => clearTimeout(timer));
};
