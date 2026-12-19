// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
import { createId } from "../storage/notes";
import { noteFilename } from "../storage/markdown";
import { sha256Hex } from "./checksum";
import { discoverAll, inventoryChecksum } from "./discover";
import {
  GLASSBOX_DIR,
  MANIFEST_PATH,
  manifestText,
  parseManifest,
  readManifest,
} from "./manifest";
import {
  JOURNAL_FILE,
  readJournal,
  withOp,
  writeJournal,
  type AdoptionJournal,
  type JournalOp,
} from "./journal";
import { detectConflicts, validatePlan, type BackupState } from "./plan";
import { verifyBackup } from "./backup";
import {
  asRecord,
  isSafeId,
  noteToMarkdown,
  recordToJson,
  type RawRecord,
} from "./records";
import {
  classifyFsError,
  errorMessage,
  isNotFound,
  WORKSPACE_SCHEMA,
  type AdoptionPlan,
  type BrowserSourceId,
  type PlanBlock,
  type SourceId,
  type SourceInventory,
} from "./types";

export type AdoptionErrorCode =
  | "blocked"
  | "denied"
  | "destination-mismatch"
  | "manifest-malformed"
  | "manifest-unsupported"
  | "manifest-unreadable"
  | "journal-in-progress"
  | "journal-malformed"
  | "journal-unreadable"
  | "journal-unwritable"
  | "no-journal";

/**
 * A reason adoption did not start, or could not record its progress. Every
 * message ends with what to do next. None of these initialises an empty
 * workspace in place of the one that could not be read.
 */
export class AdoptionError extends Error {
  readonly code: AdoptionErrorCode;
  readonly blocks?: PlanBlock[];
  /** The journal as far as it got, when it could not be saved. */
  readonly journal?: AdoptionJournal;
  constructor(
    code: AdoptionErrorCode,
    message: string,
    extra: { blocks?: PlanBlock[]; journal?: AdoptionJournal } = {},
  ) {
    super(message);
    this.name = "AdoptionError";
    this.code = code;
    this.blocks = extra.blocks;
    this.journal = extra.journal;
  }
}

export interface ChangedOp {
  opId: string;
  path: string;
  reason: "missing" | "changed";
}

export interface AdoptionOutcome {
  kind: "complete" | "paused";
  journal: AdoptionJournal;
  /** Completed writes that are no longer as they were recorded. Reported, never rewritten. */
  changedOps: ChangedOp[];
}

export type ResumeOutcome =
  AdoptionOutcome | { kind: "sources-changed"; changed: SourceId[] };

export interface RunAdoptionInput {
  root: FileSystemDirectoryHandle;
  inventories: SourceInventory[];
  plan: AdoptionPlan;
  /** The folder createBackup returned, which holds manifest.json. */
  backupDir: FileSystemDirectoryHandle;
  workspaceName?: string;
  now?: () => Date;
}

export interface ResumeAdoptionInput {
  root: FileSystemDirectoryHandle;
  /** Fresh inventories. When omitted the sources are discovered again. */
  inventories?: SourceInventory[];
  storage?: Storage;
  /** When given, the backup is verified again before anything is written. */
  backupDir?: FileSystemDirectoryHandle;
  workspaceName?: string;
  now?: () => Date;
}

// ------------------------------------------------------------- content

interface Context {
  /** Records of each browser source by id, parsed once from the raw payload. */
  records: Map<SourceId, Map<string, RawRecord>>;
  plan: AdoptionPlan;
  manifest: { workspaceId: string; name: string; createdAt: string };
}

const indexRecords = (inventories: SourceInventory[]): Context["records"] => {
  const out: Context["records"] = new Map();
  for (const inv of inventories) {
    if (inv.sourceId === "folder") continue;
    const byId = new Map<string, RawRecord>();
    const payload = inv.rawPayloads[0];
    let list: unknown = [];
    try {
      list = payload ? JSON.parse(payload.contents) : [];
    } catch {
      list = [];
    }
    if (Array.isArray(list)) {
      for (const item of inv.items) {
        const index = Number(/\[(\d+)\]$/.exec(item.path)?.[1]);
        const record = asRecord(list[index]);
        if (record) byId.set(item.id, record);
      }
    }
    out.set(inv.sourceId, byId);
  }
  return out;
};

type Content = { ok: true; text: string } | { ok: false; reason: string };

const contentFor = (op: JournalOp, ctx: Context): Content => {
  if (op.kind === "manifest") {
    return {
      ok: true,
      text: manifestText({
        schema: WORKSPACE_SCHEMA,
        workspaceId: ctx.manifest.workspaceId,
        name: ctx.manifest.name,
        createdAt: ctx.manifest.createdAt,
      }),
    };
  }
  const originalId = op.reidFrom ?? op.itemId;
  const record = ctx.records.get(op.sourceId)?.get(originalId);
  if (!record) {
    return {
      ok: false,
      reason: `${op.kind} ${originalId} is no longer in ${op.sourceId}`,
    };
  }
  const id = op.reidFrom === undefined ? undefined : op.itemId;
  if (op.kind === "note") return noteToMarkdown(record, id);
  if (op.kind === "collection")
    return { ok: true, text: recordToJson(record, id) };
  return {
    ok: true,
    text: recordToJson(
      { ...record, workspaceId: ctx.plan.destinationWorkspaceId },
      id,
    ),
  };
};

const targetFor = (
  kind: JournalOp["kind"],
  id: string,
  title: string,
): string => {
  if (kind === "note") {
    return `notes/${noteFilename({ id, title, body: "", tags: [], createdAt: "", updatedAt: "" })}`;
  }
  return `${kind === "collection" ? "books" : "chats"}/${id}.json`;
};

const withSuffix = (path: string, n: number): string => {
  const dot = path.lastIndexOf(".");
  return `${path.slice(0, dot)}-${n}${path.slice(dot)}`;
};

const KIND_OF: Record<BrowserSourceId, "note" | "collection" | "conversation"> =
  {
    "browser-notes": "note",
    "browser-collections": "collection",
    "browser-conversations": "conversation",
  };

const buildOperations = async (
  inventories: SourceInventory[],
  plan: AdoptionPlan,
  ctx: Context,
  needManifest: boolean,
): Promise<JournalOp[]> => {
  const ops: JournalOp[] = [];
  const taken = new Set(
    inventories.flatMap((inv) =>
      inv.sourceId === "folder" ? inv.rawPayloads.map((p) => p.path) : [],
    ),
  );
  const conflicts = detectConflicts(inventories);

  const push = async (
    draft: Omit<JournalOp, "checksum" | "status">,
  ): Promise<void> => {
    const op: JournalOp = { ...draft, checksum: "", status: "pending" };
    const content = contentFor(op, ctx);
    if (!content.ok) {
      throw new AdoptionError(
        "blocked",
        `${draft.kind} ${draft.itemId} cannot be adopted exactly: ${content.reason}. Export or leave this source instead.`,
      );
    }
    ops.push({ ...op, checksum: await sha256Hex(content.text) });
  };

  if (needManifest) {
    await push({
      id: "manifest",
      sourceId: "folder",
      itemId: plan.destinationWorkspaceId,
      kind: "manifest",
      targetPath: MANIFEST_PATH,
    });
  }

  for (const inv of inventories) {
    if (inv.sourceId === "folder") continue;
    const sourceId = inv.sourceId as BrowserSourceId;
    if (plan.decisions[sourceId] !== "adopt") continue;
    const kind = KIND_OF[sourceId];
    for (const item of inv.items) {
      const conflict = conflicts.find(
        (c) =>
          c.kind === kind &&
          c.noteId === item.id &&
          c.between.includes(sourceId),
      );
      const resolution = conflict
        ? plan.conflictResolutions[conflict.id]
        : undefined;
      if (conflict && resolution !== "keep-both") continue;
      const itemId = conflict ? createId() : item.id;
      // Discovery already reports unsafe ids; this keeps a hand-built or
      // stale inventory from turning one into a path.
      if (!isSafeId(itemId) || !isSafeId(item.id)) {
        throw new AdoptionError(
          "blocked",
          `${kind} ${JSON.stringify(item.id)} has an id that cannot be used in a file name, so it was not adopted. Export or leave this source instead.`,
        );
      }
      let targetPath = targetFor(kind, itemId, item.title);
      for (let n = 2; taken.has(targetPath); n++) {
        targetPath = withSuffix(targetFor(kind, itemId, item.title), n);
      }
      taken.add(targetPath);
      await push({
        id: `${sourceId}:${item.id}`,
        sourceId,
        itemId,
        kind,
        targetPath,
        ...(conflict ? { reidFrom: item.id } : {}),
      });
    }
  }
  return ops;
};

/** Every item is adopted, deferred, or blocked: exactly one. */
export const computeAccounting = (
  inventories: SourceInventory[],
  plan: AdoptionPlan,
  ops: JournalOp[],
): AdoptionJournal["accounting"] => {
  const byId = new Map(ops.map((op) => [op.id, op]));
  const manifest = byId.get("manifest");
  const tally = { adopted: 0, deferred: 0, blocked: 0 };
  for (const inv of inventories) {
    if (inv.sourceId === "folder") {
      const key =
        manifest && manifest.status !== "done" ? "blocked" : "adopted";
      tally[key] += inv.items.length;
      continue;
    }
    const adopting =
      plan.decisions[inv.sourceId as BrowserSourceId] === "adopt";
    for (const item of inv.items) {
      const op = byId.get(`${inv.sourceId}:${item.id}`);
      if (!adopting || !op) tally.deferred += 1;
      else tally[op.status === "done" ? "adopted" : "blocked"] += 1;
    }
  }
  return tally;
};

// ------------------------------------------------------------- file IO

const splitPath = (path: string): { dirs: string[]; name: string } => {
  const parts = path.split("/");
  return { dirs: parts.slice(0, -1), name: parts[parts.length - 1] };
};

/** Null when the file or any folder above it is not there. */
const readText = async (
  root: FileSystemDirectoryHandle,
  path: string,
): Promise<string | null> => {
  const { dirs, name } = splitPath(path);
  try {
    let dir = root;
    for (const part of dirs) dir = await dir.getDirectoryHandle(part);
    return await (await (await dir.getFileHandle(name)).getFile()).text();
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
};

const writeText = async (
  root: FileSystemDirectoryHandle,
  path: string,
  text: string,
): Promise<void> => {
  const { dirs, name } = splitPath(path);
  let dir = root;
  for (const part of dirs)
    dir = await dir.getDirectoryHandle(part, { create: true });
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

const describeFailure = (error: unknown, path: string): string => {
  if (error instanceof AdoptionError) return error.message;
  const kind = classifyFsError(error);
  if (kind === "denied") {
    return "Permission to write to the workspace folder was denied. Reconnect the folder, then choose Resume adoption.";
  }
  if (kind === "quota") {
    return "There is not enough space to finish writing. Free some space, then choose Resume adoption.";
  }
  return `${path} could not be written: ${errorMessage(error)}. Choose Resume adoption to try again.`;
};

/**
 * Where an operation's file goes. An existing file is never overwritten: if
 * the target holds something else, the next free `-2`, `-3` name is used. A
 * file holding exactly the expected bytes means the write already landed. An
 * empty file is what a write that failed after creating the file leaves, so
 * it is filled rather than skipped.
 */
const resolveTarget = async (
  root: FileSystemDirectoryHandle,
  op: JournalOp,
): Promise<{ path: string; landed: boolean }> => {
  for (let n = 1; ; n++) {
    const path = n === 1 ? op.targetPath : withSuffix(op.targetPath, n);
    const existing = await readText(root, path);
    if (existing === null || existing === "") return { path, landed: false };
    if ((await sha256Hex(existing)) === op.checksum)
      return { path, landed: true };
  }
};

/** Writes the manifest unless this adoption's own manifest is already there. */
const performManifest = async (
  root: FileSystemDirectoryHandle,
  op: JournalOp,
  text: string,
  workspaceId: string,
): Promise<string> => {
  const existing = await readText(root, op.targetPath);
  if (existing !== null && existing !== "") {
    const status = parseManifest(existing);
    if (status.kind === "ok" && status.manifest.workspaceId === workspaceId) {
      return sha256Hex(existing);
    }
    throw new AdoptionError(
      "manifest-malformed",
      "The folder already has a different workspace manifest, so it was left as it is. Choose another folder, or open this one to review it.",
    );
  }
  await writeText(root, op.targetPath, text);
  const back = await readText(root, op.targetPath);
  const checksum = await sha256Hex(text);
  if (back === null || (await sha256Hex(back)) !== checksum) {
    throw new Error("the manifest reads back differently than it was written");
  }
  return checksum;
};

const executeOps = async (
  root: FileSystemDirectoryHandle,
  initial: AdoptionJournal,
  ctx: Context,
  inventories: SourceInventory[],
  now: () => Date,
): Promise<AdoptionJournal> => {
  let journal = initial;
  const save = async (next: AdoptionJournal): Promise<void> => {
    journal = {
      ...next,
      accounting: computeAccounting(inventories, next.plan, next.operations),
    };
    try {
      await writeJournal(root, journal);
    } catch (error) {
      throw new AdoptionError(
        "journal-unwritable",
        `Adoption progress could not be saved: ${describeFailure(error, `${GLASSBOX_DIR}/${JOURNAL_FILE}`)} Your original sources have not been removed. Choose Resume adoption to continue.`,
        { journal },
      );
    }
  };

  for (const original of journal.operations) {
    if (original.status === "done") continue;
    const stamp = (): string => now().toISOString();
    let op = original;
    try {
      const content = contentFor(op, ctx);
      if (!content.ok) throw new Error(content.reason);
      if (
        op.kind !== "manifest" &&
        (await sha256Hex(content.text)) !== op.checksum
      ) {
        throw new Error("the source changed since adoption started");
      }
      if (op.kind === "manifest") {
        op = {
          ...op,
          checksum: await performManifest(
            root,
            op,
            content.text,
            ctx.manifest.workspaceId,
          ),
        };
      } else {
        const target = await resolveTarget(root, op);
        if (target.path !== op.targetPath) {
          op = { ...op, targetPath: target.path };
          await save(
            withOp(journal, op.id, { targetPath: op.targetPath }, stamp()),
          );
        }
        if (!target.landed) {
          await writeText(root, op.targetPath, content.text);
          const back = await readText(root, op.targetPath);
          if (back === null || (await sha256Hex(back)) !== op.checksum) {
            throw new Error(
              `${op.targetPath} was written but reads back differently`,
            );
          }
        }
      }
    } catch (error) {
      if (
        error instanceof AdoptionError &&
        error.code === "journal-unwritable"
      ) {
        throw error;
      }
      await save({
        ...withOp(
          journal,
          op.id,
          {
            status: "failed",
            targetPath: op.targetPath,
            checksum: op.checksum,
            error: describeFailure(error, op.targetPath),
          },
          stamp(),
        ),
        status: "paused",
      });
      return journal;
    }
    await save(
      withOp(
        journal,
        op.id,
        { status: "done", targetPath: op.targetPath, checksum: op.checksum },
        stamp(),
      ),
    );
  }
  await save({
    ...journal,
    status: "complete",
    updatedAt: now().toISOString(),
  });
  return journal;
};

// ------------------------------------------------------------- preconditions

const ensureWritable = async (
  root: FileSystemDirectoryHandle,
): Promise<void> => {
  let state: PermissionState = "granted";
  try {
    state = await root.queryPermission({ mode: "readwrite" });
  } catch {
    state = "denied";
  }
  if (state !== "granted") {
    throw new AdoptionError(
      "denied",
      "Permission to write to the folder was not granted. Reconnect the folder and allow access, then try again.",
    );
  }
};

const manifestProblem = (
  status: Awaited<ReturnType<typeof readManifest>>,
): AdoptionError | null => {
  if (status.kind === "malformed") {
    return new AdoptionError(
      "manifest-malformed",
      `${status.detail} The manifest was left untouched. Choose another folder, or repair the file and open this folder again.`,
    );
  }
  if (status.kind === "unsupported") {
    return new AdoptionError(
      "manifest-unsupported",
      `This workspace uses manifest version ${String(status.schema)}, which this version of Glassbox does not support. Update Glassbox, or choose another folder.`,
    );
  }
  if (status.kind === "unreadable") {
    return new AdoptionError(
      "manifest-unreadable",
      `The workspace manifest could not be read: ${status.detail}. Reconnect the folder, then try again.`,
    );
  }
  return null;
};

const backupState = async (
  backupDir: FileSystemDirectoryHandle,
  inventories: SourceInventory[],
): Promise<{ state: BackupState; fileCount: number }> => {
  const verification = await verifyBackup(backupDir, inventories);
  return {
    state: verification.ok ? "verified" : "unverified",
    fileCount: verification.fileCount,
  };
};

// ------------------------------------------------------------- run

/**
 * Writes the adopted records into the workspace. Everything before the first
 * write can refuse with an AdoptionError and has touched nothing. A failure
 * after that point pauses the adoption with the remaining work recorded in
 * the journal; nothing already written is removed, and no source is ever
 * deleted.
 */
export const runAdoption = async (
  input: RunAdoptionInput,
): Promise<AdoptionOutcome> => {
  const { root, inventories, plan, backupDir } = input;
  const now = input.now ?? (() => new Date());

  const backup = await backupState(backupDir, inventories);
  const blocks = validatePlan(inventories, plan, backup.state);
  if (blocks.length > 0) {
    throw new AdoptionError(
      "blocked",
      "Adoption cannot start yet. Resolve each item listed, then try again.",
      { blocks },
    );
  }

  await ensureWritable(root);

  const manifest = await readManifest(root);
  const problem = manifestProblem(manifest);
  if (problem) throw problem;
  if (
    manifest.kind === "ok" &&
    manifest.manifest.workspaceId !== plan.destinationWorkspaceId
  ) {
    throw new AdoptionError(
      "destination-mismatch",
      "This folder is already a different workspace than the one chosen as the destination. Open it as its own workspace, or choose another destination.",
    );
  }

  const existing = await readJournal(root);
  if (existing.kind === "malformed" || existing.kind === "unreadable") {
    throw new AdoptionError(
      existing.kind === "malformed"
        ? "journal-malformed"
        : "journal-unreadable",
      `The adoption journal could not be used: ${existing.detail} It was left untouched. Review ${GLASSBOX_DIR}/${JOURNAL_FILE}, or choose another folder.`,
    );
  }
  if (existing.kind === "ok" && existing.journal.status !== "complete") {
    throw new AdoptionError(
      "journal-in-progress",
      "An earlier adoption in this folder has not finished. Choose Resume adoption to continue it.",
      { journal: existing.journal },
    );
  }

  const startedAt = now().toISOString();
  const ctx: Context = {
    records: indexRecords(inventories),
    plan,
    manifest: {
      workspaceId: plan.destinationWorkspaceId,
      name: input.workspaceName ?? root.name,
      createdAt: startedAt,
    },
  };
  const operations = await buildOperations(
    inventories,
    plan,
    ctx,
    manifest.kind === "missing",
  );
  const journal: AdoptionJournal = {
    schema: 1,
    workspaceId: plan.destinationWorkspaceId,
    startedAt,
    updatedAt: startedAt,
    status: "in-progress",
    plan,
    inventory: inventories.map((inv) => ({
      sourceId: inv.sourceId,
      itemCount: inv.items.length,
      checksum: inv.checksum,
    })),
    backup: {
      name: backupDir.name,
      verifiedAt: startedAt,
      fileCount: backup.fileCount,
    },
    operations,
    accounting: computeAccounting(inventories, plan, operations),
  };

  try {
    await writeJournal(root, journal);
  } catch (error) {
    throw new AdoptionError(
      classifyFsError(error) === "denied" ? "denied" : "journal-unwritable",
      `Adoption has not started, and nothing was changed. ${describeFailure(error, `${GLASSBOX_DIR}/${JOURNAL_FILE}`)}`,
    );
  }

  const done = await executeOps(root, journal, ctx, inventories, now);
  return {
    kind: done.status === "complete" ? "complete" : "paused",
    journal: done,
    changedOps: [],
  };
};

// ------------------------------------------------------------- resume

/** The folder as it was before adoption: without the files adoption wrote. */
const withoutOwnWrites = async (
  inv: SourceInventory,
  written: ReadonlySet<string>,
): Promise<SourceInventory> => {
  if (inv.sourceId !== "folder") return inv;
  const dropped = new Set(
    inv.items
      .filter((item) => written.has(item.path))
      .map((i) => `${i.kind}:${i.id}`),
  );
  const rawPayloads = inv.rawPayloads.filter((p) => !written.has(p.path));
  return {
    ...inv,
    items: inv.items.filter((item) => !written.has(item.path)),
    corrupt: inv.corrupt.filter((c) => !written.has(c.path)),
    references: inv.references.filter(
      (r) => !dropped.has(`${r.fromKind}:${r.fromId}`),
    ),
    unresolved: inv.unresolved.filter(
      (r) => !dropped.has(`${r.fromKind}:${r.fromId}`),
    ),
    rawPayloads,
    checksum: await inventoryChecksum(rawPayloads),
  };
};

const verifyDoneOps = async (
  root: FileSystemDirectoryHandle,
  journal: AdoptionJournal,
): Promise<ChangedOp[]> => {
  const changed: ChangedOp[] = [];
  for (const op of journal.operations) {
    if (op.status !== "done") continue;
    let text: string | null = null;
    try {
      text = await readText(root, op.targetPath);
    } catch {
      text = null;
    }
    if (text === null) {
      changed.push({ opId: op.id, path: op.targetPath, reason: "missing" });
    } else if ((await sha256Hex(text)) !== op.checksum) {
      changed.push({ opId: op.id, path: op.targetPath, reason: "changed" });
    }
  }
  return changed;
};

/**
 * Continues an adoption that paused or was interrupted. If any source is no
 * longer what the journal recorded, nothing is written and the changed
 * sources are returned. Otherwise finished operations are checked and left
 * alone, and the rest are retried: a write that actually landed is recorded
 * rather than repeated.
 */
export const resumeAdoption = async (
  input: ResumeAdoptionInput,
): Promise<ResumeOutcome> => {
  const { root } = input;
  const now = input.now ?? (() => new Date());

  const read = await readJournal(root);
  if (read.kind === "missing") {
    throw new AdoptionError(
      "no-journal",
      "There is no adoption to resume in this folder. Choose Set up this workspace to start one.",
    );
  }
  if (read.kind !== "ok") {
    throw new AdoptionError(
      read.kind === "malformed" ? "journal-malformed" : "journal-unreadable",
      `The adoption journal could not be used: ${read.detail} It was left untouched. Review ${GLASSBOX_DIR}/${JOURNAL_FILE}, or choose another folder.`,
    );
  }
  const journal = read.journal;

  await ensureWritable(root);

  const manifest = await readManifest(root);
  const manifestOp = journal.operations.find((op) => op.kind === "manifest");
  const manifestPending =
    manifestOp !== undefined && manifestOp.status !== "done";
  // A missing or half-written manifest is completed by its own operation,
  // which refuses anything that is not empty.
  const manifestOpen =
    manifestPending &&
    (manifest.kind === "missing" || manifest.kind === "malformed");
  const problem = manifestOpen ? null : manifestProblem(manifest);
  if (problem) throw problem;
  if (
    !manifestOpen &&
    !(
      manifest.kind === "ok" &&
      manifest.manifest.workspaceId === journal.workspaceId
    )
  ) {
    throw new AdoptionError(
      "destination-mismatch",
      "This folder's manifest does not match the adoption that was started. Open the folder to review it, or choose another folder.",
    );
  }

  const written = new Set(journal.operations.map((op) => op.targetPath));
  const fresh = input.inventories ?? (await discoverAll(root, input.storage));
  // Only the sources this adoption was planned over. One that was settled
  // earlier, or that began to hold data later, was not part of the plan.
  const planned = fresh.filter((inv) =>
    journal.inventory.some((recorded) => recorded.sourceId === inv.sourceId),
  );
  const inventories = await Promise.all(
    planned.map((inv) => withoutOwnWrites(inv, written)),
  );

  const changed = journal.inventory
    .filter((recorded) => {
      const current = inventories.find(
        (inv) => inv.sourceId === recorded.sourceId,
      );
      return !current || current.checksum !== recorded.checksum;
    })
    .map((recorded) => recorded.sourceId);
  if (changed.length > 0) return { kind: "sources-changed", changed };

  let backup: BackupState = journal.backup ? "verified" : "none";
  if (input.backupDir) {
    backup = (await backupState(input.backupDir, inventories)).state;
  }
  const blocks = validatePlan(inventories, journal.plan, backup);
  if (blocks.length > 0) {
    throw new AdoptionError(
      "blocked",
      "Adoption cannot continue yet. Resolve each item listed, then try again.",
      { blocks },
    );
  }

  const changedOps = await verifyDoneOps(root, journal);
  const ctx: Context = {
    records: indexRecords(inventories),
    plan: journal.plan,
    manifest: {
      workspaceId: journal.workspaceId,
      name: input.workspaceName ?? root.name,
      createdAt: journal.startedAt,
    },
  };

  if (journal.status === "complete") {
    return { kind: "complete", journal, changedOps };
  }
  const restarted: AdoptionJournal = {
    ...journal,
    status: "in-progress",
    updatedAt: now().toISOString(),
  };
  try {
    await writeJournal(root, restarted);
  } catch (error) {
    throw new AdoptionError(
      classifyFsError(error) === "denied" ? "denied" : "journal-unwritable",
      `Adoption has not resumed, and nothing was changed. ${describeFailure(error, `${GLASSBOX_DIR}/${JOURNAL_FILE}`)}`,
    );
  }
  const done = await executeOps(root, restarted, ctx, inventories, now);
  return {
    kind: done.status === "complete" ? "complete" : "paused",
    journal: done,
    changedOps,
  };
};
