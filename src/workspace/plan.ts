// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
import type {
  AdoptionPlan,
  BrowserSourceId,
  Conflict,
  ItemKind,
  NoteReference,
  PlanBlock,
  SourceId,
  SourceInventory,
} from "./types";

export type BackupState = "none" | "unverified" | "verified";

const KIND_OF: Record<BrowserSourceId, ItemKind> = {
  "browser-notes": "note",
  "browser-collections": "collection",
  "browser-conversations": "conversation",
};

export const conflictId = (kind: ItemKind, id: string): string =>
  `${kind}:${id}`;

const isBrowser = (inventory: SourceInventory): boolean =>
  inventory.sourceId !== "folder";

/**
 * A record id found both in the folder and in the matching browser source.
 * Matching ids are only a reason to ask: titles and file names never match
 * anything, and no two records are treated as the same writing.
 */
export const detectConflicts = (inventories: SourceInventory[]): Conflict[] => {
  const folder = inventories.find((inv) => inv.sourceId === "folder");
  if (!folder) return [];
  const conflicts: Conflict[] = [];
  for (const inv of inventories.filter(isBrowser)) {
    const kind = KIND_OF[inv.sourceId as BrowserSourceId];
    const folderIds = new Set(
      folder.items.filter((item) => item.kind === kind).map((item) => item.id),
    );
    for (const item of inv.items) {
      if (folderIds.has(item.id)) {
        conflicts.push({
          id: conflictId(kind, item.id),
          noteId: item.id,
          kind,
          between: ["folder", inv.sourceId],
        });
      }
    }
  }
  return conflicts;
};

const sourceOfConflict = (conflict: Conflict): SourceId =>
  conflict.between.find((id) => id !== "folder") ?? "folder";

/**
 * Whether adopting this reference would keep pointing at the same writing. It
 * does only when the note is in the browser notes, those notes are being
 * adopted, and no other source holds a note under that id. A reference that
 * could land on the folder's note instead is ambiguous, even when it would
 * happen to work.
 */
const isUnambiguous = (
  ref: NoteReference,
  notes: SourceInventory | undefined,
  plan: AdoptionPlan,
  conflicts: Conflict[],
): boolean =>
  notes !== undefined &&
  plan.decisions["browser-notes"] === "adopt" &&
  notes.items.some((item) => item.id === ref.noteId) &&
  !conflicts.some((c) => c.kind === "note" && c.noteId === ref.noteId);

const named = (names: string[], limit = 3): string =>
  names.length <= limit
    ? names.join(", ")
    : `${names.slice(0, limit).join(", ")} and ${names.length - limit} more`;

/**
 * Everything that stops "Create backup and adopt" from being confirmed. An
 * empty list means it can be confirmed. A block on one source never blocks
 * another: the writer can export or leave the source that is in the way.
 */
export const validatePlan = (
  inventories: SourceInventory[],
  plan: AdoptionPlan,
  backup: boolean | BackupState,
): PlanBlock[] => {
  const blocks: PlanBlock[] = [];
  const conflicts = detectConflicts(inventories);
  const notes = inventories.find((inv) => inv.sourceId === "browser-notes");

  for (const inv of inventories.filter(isBrowser)) {
    const sourceId = inv.sourceId as BrowserSourceId;
    const decision = plan.decisions[sourceId];
    const hasData = inv.items.length > 0 || inv.corrupt.length > 0;

    if (hasData && decision === undefined) {
      blocks.push({
        code: "undecided-source",
        sourceId,
        message: `${inv.label} has no decision yet. Choose This workspace, Export for later, or Leave untouched.`,
      });
      continue;
    }
    if (decision !== "adopt") continue;

    if (inv.corrupt.length > 0) {
      blocks.push({
        code: "corrupt-in-adopted-source",
        sourceId,
        message: `${inv.label} has ${inv.corrupt.length} record${inv.corrupt.length === 1 ? "" : "s"} that cannot be adopted exactly (${named(inv.corrupt.map((c) => c.path))}). Export or leave this source instead.`,
      });
    }

    for (const conflict of conflicts.filter(
      (c) => sourceOfConflict(c) === sourceId,
    )) {
      if (plan.conflictResolutions[conflict.id] === undefined) {
        blocks.push({
          code: "unresolved-conflict",
          sourceId,
          message: `${conflict.kind} id ${conflict.noteId} is in both the folder and ${inv.label}. Choose to keep the existing one or keep both.`,
        });
      }
    }

    const ambiguous = inv.references.filter(
      (ref) => !isUnambiguous(ref, notes, plan, conflicts),
    );
    if (ambiguous.length > 0) {
      blocks.push({
        code: "ambiguous-relationship",
        sourceId,
        message: `${ambiguous.length} reference${ambiguous.length === 1 ? "" : "s"} in ${inv.label} point at notes that would not be adopted from the same source (${named([...new Set(ambiguous.map((r) => r.noteId))])}). Adopt the browser notes without a conflict, or export or leave this source.`,
      });
    }

    const foreign = inv.items.filter(
      (item) =>
        item.claimedWorkspaceId !== undefined &&
        item.claimedWorkspaceId !== plan.destinationWorkspaceId,
    );
    if (foreign.length > 0) {
      blocks.push({
        code: "ambiguous-relationship",
        sourceId,
        message: `${foreign.length} conversation${foreign.length === 1 ? " is" : "s are"} already marked as belonging to another workspace (${named(foreign.map((i) => i.id))}). Export or leave this source.`,
      });
    }
  }

  const state: BackupState =
    typeof backup === "boolean" ? (backup ? "verified" : "none") : backup;
  if (state === "none") {
    blocks.push({
      code: "no-backup",
      message:
        "No backup yet. Choose a backup location outside the workspace folder.",
    });
  } else if (state === "unverified") {
    blocks.push({
      code: "backup-unverified",
      message:
        "The backup has not been checked. Review the backup, or create it again.",
    });
  }
  return blocks;
};
