// Contract: specs/roadmap-architecture/notes-02-switch-workspaces.md (D7)
import type { UnsavedNote, WriteFailure } from "./useNotes";
import type { DecisionContext } from "./useWorkspaceSwitch";
import type { RecoveryDraft } from "../storage/workspaceDb";
import { COPY } from "../engine/copy";

const FAILURE_TEXT: Record<WriteFailure, string> = {
  quota: "There is no room left to save it.",
  permission: "Folder access is unavailable.",
  other: "The write did not finish.",
};

const errorText = (err: unknown): string =>
  err instanceof Error && err.message
    ? err.message
    : "The write did not finish.";

const titleOf = (note: UnsavedNote): string =>
  note.title.trim() || COPY.untitled;

/** Switches only once every unsaved note is confirmed written. */
export const saveThenSwitch = async (ctx: DecisionContext): Promise<void> => {
  const o = ctx.options();
  // A failed note has nothing queued, so it is written again first.
  for (const n of o.unsavedNotes()) if (n.failed) o.retrySave(n.id);
  const { failed } = await o.flushPending();
  if (!ctx.isCurrent()) return;
  const now = ctx.options();
  const still = now.unsavedNotes();
  if (failed.length === 0 && still.length === 0) {
    await ctx.finish();
    return;
  }
  const first = still.find((n) => n.failed) ?? still[0];
  const reason =
    (first && now.saveMessageFor(first.id)) ??
    FAILURE_TEXT[failed.find((f) => f.id === first?.id)?.reason ?? "other"];
  ctx.update((d) => ({
    ...d,
    phase: "idle",
    unsaved: still.length > 0 ? still : d.unsaved,
    saveError: `${first ? titleOf(first) : COPY.untitled} could not be saved, so ${d.workspaceName} is still open. ${reason}`,
  }));
};

/** Switches only once every unsaved note has a confirmed recovery draft. */
export const keepDraftThenSwitch = async (
  ctx: DecisionContext,
): Promise<void> => {
  const o = ctx.options();
  const unsaved = o.unsavedNotes();
  // Paused, not dropped: a draft can still fail and the switch can still not
  // happen, and then these edits must save as usual.
  const settle = o.holdPending(unsaved.map((n) => n.id));
  const db = await o.workspaceDb();
  try {
    if (db === null)
      throw new Error("This browser cannot keep recovery copies.");
    const savedAt = new Date().toISOString();
    // One transaction: a refusal leaves every earlier draft as it was.
    await db.putDrafts(
      unsaved.map((n): RecoveryDraft => ({
        schema: 1,
        workspaceId: o.workspaceId,
        noteId: n.id,
        workspaceName: o.workspaceName,
        title: n.note.title,
        body: n.note.body,
        format: n.note.format ?? "prose",
        baseRevision: n.savedRevision,
        baseUpdatedAt: Date.parse(n.savedUpdatedAt ?? n.note.createdAt),
        savedAt,
      })),
    );
  } catch (err) {
    settle(false);
    if (!ctx.isCurrent()) return;
    ctx.update((d) => ({
      ...d,
      phase: "idle",
      draftDisabled: true,
      draftError: `This browser could not keep a recovery copy, so ${d.workspaceName} is still open. ${errorText(err)}`,
    }));
    return;
  }
  // Dropped only once the next workspace is open; the drafts hold them now.
  settle((await ctx.finish()) === "committed");
};
