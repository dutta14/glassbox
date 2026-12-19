// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
import { GLASSBOX_DIR } from "./manifest";
import {
  errorMessage,
  isNotFound,
  type AdoptionPlan,
  type SourceId,
} from "./types";

export const JOURNAL_FILE = "adoption-journal.json";
export const JOURNAL_PATH = `${GLASSBOX_DIR}/${JOURNAL_FILE}`;

export type OpKind = "manifest" | "note" | "collection" | "conversation";
export type OpStatus = "pending" | "done" | "failed";

export interface JournalOp {
  id: string;
  sourceId: SourceId;
  itemId: string;
  kind: OpKind;
  /** Relative to the workspace folder. Updated if a free name had to be picked. */
  targetPath: string;
  /** SHA-256 of the exact content to be written there. */
  checksum: string;
  status: OpStatus;
  error?: string;
  reidFrom?: string;
}

export type JournalStatus = "in-progress" | "paused" | "complete";

export interface AdoptionJournal {
  schema: 1;
  workspaceId: string;
  startedAt: string;
  updatedAt: string;
  status: JournalStatus;
  plan: AdoptionPlan;
  inventory: { sourceId: SourceId; itemCount: number; checksum: string }[];
  backup: { name: string; verifiedAt: string; fileCount: number } | null;
  operations: JournalOp[];
  /** Every item is exactly one of these. */
  accounting: { adopted: number; deferred: number; blocked: number };
}

export type JournalRead =
  | { kind: "ok"; journal: AdoptionJournal }
  | { kind: "missing" }
  | { kind: "malformed"; detail: string }
  | { kind: "unreadable"; detail: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const OP_KINDS: readonly string[] = [
  "manifest",
  "note",
  "collection",
  "conversation",
];
const OP_STATUSES: readonly string[] = ["pending", "done", "failed"];
const STATUSES: readonly string[] = ["in-progress", "paused", "complete"];

const validOp = (value: unknown): boolean =>
  isRecord(value) &&
  ["id", "sourceId", "itemId", "targetPath", "checksum"].every(
    (key) => typeof value[key] === "string",
  ) &&
  OP_KINDS.includes(String(value.kind)) &&
  OP_STATUSES.includes(String(value.status));

export const parseJournal = (text: string): JournalRead => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      kind: "malformed",
      detail: "adoption-journal.json is not valid JSON.",
    };
  }
  if (
    !isRecord(parsed) ||
    parsed.schema !== 1 ||
    typeof parsed.workspaceId !== "string" ||
    typeof parsed.startedAt !== "string" ||
    typeof parsed.updatedAt !== "string" ||
    !STATUSES.includes(String(parsed.status)) ||
    !isRecord(parsed.plan) ||
    !Array.isArray(parsed.inventory) ||
    !Array.isArray(parsed.operations) ||
    !parsed.operations.every(validOp) ||
    !isRecord(parsed.accounting)
  ) {
    return {
      kind: "malformed",
      detail:
        "adoption-journal.json is not a journal this version understands.",
    };
  }
  return { kind: "ok", journal: parsed as unknown as AdoptionJournal };
};

/** Reads only. A missing journal is not created here. */
export const readJournal = async (
  root: FileSystemDirectoryHandle,
): Promise<JournalRead> => {
  let file: File;
  try {
    const dir = await root.getDirectoryHandle(GLASSBOX_DIR);
    file = await (await dir.getFileHandle(JOURNAL_FILE)).getFile();
  } catch (error) {
    if (isNotFound(error)) return { kind: "missing" };
    return { kind: "unreadable", detail: errorMessage(error) };
  }
  try {
    const text = await file.text();
    // A write that failed right after creating the file leaves it empty. It
    // holds no progress, so it counts as no journal.
    return text.trim() === "" ? { kind: "missing" } : parseJournal(text);
  } catch (error) {
    return { kind: "unreadable", detail: errorMessage(error) };
  }
};

/** Replaces the journal file. A failed write leaves the previous one in place. */
export const writeJournal = async (
  root: FileSystemDirectoryHandle,
  journal: AdoptionJournal,
): Promise<void> => {
  const dir = await root.getDirectoryHandle(GLASSBOX_DIR, { create: true });
  const handle = await dir.getFileHandle(JOURNAL_FILE, { create: true });
  const writable = await handle.createWritable();
  try {
    await writable.write(`${JSON.stringify(journal, null, 2)}\n`);
    await writable.close();
  } catch (error) {
    await writable.abort().catch(() => undefined);
    throw error;
  }
};

/** A copy of the journal with one operation changed. */
export const withOp = (
  journal: AdoptionJournal,
  opId: string,
  patch: Partial<Omit<JournalOp, "id">>,
  now: string,
): AdoptionJournal => ({
  ...journal,
  updatedAt: now,
  operations: journal.operations.map((op) => {
    if (op.id !== opId) return op;
    const next: JournalOp = { ...op, ...patch };
    if (next.status !== "failed") delete next.error;
    return next;
  }),
});

/** Operations that still have to be done, in order. */
export const remainingOps = (journal: AdoptionJournal): JournalOp[] =>
  journal.operations.filter((op) => op.status !== "done");
