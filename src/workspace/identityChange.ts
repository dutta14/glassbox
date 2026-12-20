// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D3)
import { CHATS_DIR } from "../storage/conversationStore";
import { PROVENANCE_FILE } from "../provenance/store";
import {
  GLASSBOX_DIR,
  IDENTITY_JOURNAL_FILE,
  ManifestUnavailableError,
  readManifest,
} from "./manifest";
import { writeManifestText } from "./manifestWrite";
import type { FolderProblem } from "./flow";
import { errorMessage, isNotFound, type WorkspaceManifest } from "./types";

export { IDENTITY_JOURNAL_FILE, IDENTITY_JOURNAL_PATH } from "./manifest";

export interface IdentityJournal {
  schema: 1;
  kind: "independent-copy";
  fromId: string;
  /** Fixed when the journal is first written, so a resume reuses it. */
  toId: string;
  startedAt: string;
  done: { conversations: boolean; provenance: boolean; manifest: boolean };
}

export class IdentityJournalError extends Error {
  constructor(detail: string) {
    super(`The identity journal cannot be used: ${detail}`);
    this.name = "IdentityJournalError";
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const parseJournal = (text: string): IdentityJournal => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new IdentityJournalError("it is not valid JSON.");
  }
  if (
    !isRecord(parsed) ||
    parsed.schema !== 1 ||
    parsed.kind !== "independent-copy" ||
    typeof parsed.fromId !== "string" ||
    typeof parsed.toId !== "string" ||
    !isRecord(parsed.done)
  )
    throw new IdentityJournalError("its fields are not recognised.");
  const done = parsed.done;
  return {
    schema: 1,
    kind: "independent-copy",
    fromId: parsed.fromId,
    toId: parsed.toId,
    startedAt: typeof parsed.startedAt === "string" ? parsed.startedAt : "",
    done: {
      conversations: done.conversations === true,
      provenance: done.provenance === true,
      manifest: done.manifest === true,
    },
  };
};

/* createWritable commits only on close, so an abort leaves the old bytes. */
const writeFile = async (
  dir: FileSystemDirectoryHandle,
  name: string,
  text: string,
): Promise<void> => {
  const handle = await dir.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  try {
    await writable.write(text);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
};

const readText = async (
  dir: FileSystemDirectoryHandle,
  name: string,
): Promise<string | null> => {
  try {
    return await (await (await dir.getFileHandle(name)).getFile()).text();
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
};

const glassboxDir = (root: FileSystemDirectoryHandle) =>
  root.getDirectoryHandle(GLASSBOX_DIR, { create: true });

const readJournal = async (
  root: FileSystemDirectoryHandle,
): Promise<IdentityJournal | null> => {
  let dir: FileSystemDirectoryHandle;
  try {
    dir = await root.getDirectoryHandle(GLASSBOX_DIR);
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
  const text = await readText(dir, IDENTITY_JOURNAL_FILE);
  return text === null ? null : parseJournal(text);
};

const saveJournal = async (
  root: FileSystemDirectoryHandle,
  journal: IdentityJournal,
): Promise<void> =>
  writeFile(
    await glassboxDir(root),
    IDENTITY_JOURNAL_FILE,
    `${JSON.stringify(journal, null, 2)}\n`,
  );

/* Rewrites only the workspace id, keeping every other key and the file's own
   trailing newline. Unstamped threads and other ids are left alone. */
const restamp = (text: string, fromId: string, toId: string): string | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.workspaceId !== fromId) return null;
  const next = JSON.stringify({ ...parsed, workspaceId: toId }, null, 2);
  return text.endsWith("\n") ? `${next}\n` : next;
};

const restampConversations = async (
  root: FileSystemDirectoryHandle,
  { fromId, toId }: IdentityJournal,
): Promise<void> => {
  let chats: FileSystemDirectoryHandle;
  try {
    chats = await root.getDirectoryHandle(CHATS_DIR);
  } catch (error) {
    if (isNotFound(error)) return;
    throw error;
  }
  for await (const entry of chats.values()) {
    if (entry.kind !== "file" || !entry.name.toLowerCase().endsWith(".json"))
      continue;
    const text = await readText(chats, entry.name);
    if (text === null) continue;
    const next = restamp(text, fromId, toId);
    if (next !== null) await writeFile(chats, entry.name, next);
  }
};

const restampProvenance = async (
  root: FileSystemDirectoryHandle,
  { fromId, toId }: IdentityJournal,
): Promise<void> => {
  const dir = await glassboxDir(root);
  const text = await readText(dir, PROVENANCE_FILE);
  if (text === null) return;
  const next = restamp(text, fromId, toId);
  if (next !== null) await writeFile(dir, PROVENANCE_FILE, next);
};

const run = async (
  root: FileSystemDirectoryHandle,
  journal: IdentityJournal,
): Promise<string> => {
  let state = journal;
  const mark = async (step: keyof IdentityJournal["done"]) => {
    state = { ...state, done: { ...state.done, [step]: true } };
    await saveJournal(root, state);
  };
  if (!state.done.conversations) {
    await restampConversations(root, state);
    await mark("conversations");
  }
  if (!state.done.provenance) {
    await restampProvenance(root, state);
    await mark("provenance");
  }
  if (!state.done.manifest) {
    await reidentifyManifest(root, {
      from: state.fromId,
      to: state.toId,
      copiedAt: state.startedAt || undefined,
    });
    await mark("manifest");
  }
  await (await glassboxDir(root)).removeEntry(IDENTITY_JOURNAL_FILE);
  return state.toId;
};

/**
 * Gives a copied folder its own workspace id. Only the places that carry the
 * id change; Markdown, books, the document registry and backups are never
 * touched. Journalled, so an interrupted copy resumes with the same new id.
 */
export const makeIndependentCopy = async (
  root: FileSystemDirectoryHandle,
  fromId: string,
): Promise<string> => {
  const existing = await readJournal(root);
  if (existing !== null) return run(root, existing);
  const journal: IdentityJournal = {
    schema: 1,
    kind: "independent-copy",
    fromId,
    toId: crypto.randomUUID(),
    startedAt: new Date().toISOString(),
    done: { conversations: false, provenance: false, manifest: false },
  };
  await saveJournal(root, journal);
  return run(root, journal);
};

/** Finishes an interrupted copy before the folder is inspected. */
export const resumeIdentityChange = async (
  root: FileSystemDirectoryHandle,
): Promise<"none" | "resumed"> => {
  const journal = await readJournal(root);
  if (journal === null) return "none";
  await run(root, journal);
  return "resumed";
};

/** Finishes an interrupted copy, or says why the folder cannot open yet. */
export const finishIdentityChange = async (
  root: FileSystemDirectoryHandle,
): Promise<FolderProblem | null> => {
  try {
    await resumeIdentityChange(root);
    return null;
  } catch (error) {
    return {
      subject: "identity",
      kind: "unreadable",
      folderName: root.name,
      message: "Making this folder an independent copy did not finish.",
      detail: errorMessage(error),
    };
  }
};

export interface Reidentify {
  from: string;
  to: string;
  copiedAt?: string;
}

/**
 * Gives a copied folder its own workspace id. The only exception to the fixed
 * id in manifest.ts, and only `identityChange.ts` (Notes 02, D3) may call it, inside its
 * journal. Refuses unless the id on disk is `from`, or already `to`, so a
 * resumed copy is idempotent and an unrelated manifest is never relabelled.
 */
export const reidentifyManifest = async (
  root: FileSystemDirectoryHandle,
  { from, to, copiedAt }: Reidentify,
): Promise<WorkspaceManifest> => {
  const existing = await readManifest(root);
  if (existing.kind !== "ok") {
    throw new ManifestUnavailableError(
      existing,
      "The workspace manifest is missing or cannot be read, so its id was not changed.",
    );
  }
  const onDisk = existing.manifest;
  if (onDisk.workspaceId === to) return onDisk;
  if (onDisk.workspaceId !== from) {
    throw new ManifestUnavailableError(
      existing,
      "This manifest belongs to a different workspace, so its id was not changed.",
    );
  }
  const next: WorkspaceManifest = {
    ...onDisk,
    workspaceId: to,
    copiedFrom: from,
    copiedAt: copiedAt ?? new Date().toISOString(),
  };
  await writeManifestText(root, next);
  return next;
};
