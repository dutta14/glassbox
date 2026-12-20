// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (D5, D6)
/* Loaded with the identity form only (D14): nothing here runs on open or on
   an editor keystroke. */
import {
  GLASSBOX_DIR,
  MANIFEST_FILE,
  manifestText,
  parseManifest,
} from "./manifest";
import { writeManifestText } from "./manifestWrite";
import { classifyFsError, errorMessage, type WorkspaceManifest } from "./types";

export const NAME_LIMIT = 120;
export const TAGLINE_LIMIT = 240;

export type IdentityField = "name" | "tagline";

export const LIMITS: Record<IdentityField, number> = {
  name: NAME_LIMIT,
  tagline: TAGLINE_LIMIT,
};

export type FieldError =
  | { kind: "too-long"; limit: number; count: number }
  | { kind: "control" }
  | { kind: "surrogate" };

export type IdentityErrors = Partial<Record<IdentityField, FieldError>>;

export interface IdentityBase {
  workspaceId: string;
  name: string;
  tagline: unknown;
}

/** What the two fields hold, untrimmed. */
export interface IdentityDraft {
  name: string;
  tagline: string;
}

export type SaveFailure =
  "permission" | "quota" | "unavailable" | "write" | "verify";

export type SaveIdentityOutcome =
  | { kind: "saved"; name: string; tagline: unknown }
  | { kind: "invalid"; errors: IdentityErrors }
  | { kind: "changed-elsewhere"; disk: { name: string; tagline: unknown } }
  | { kind: "other-workspace" }
  | { kind: "failed"; reason: SaveFailure; detail: string };

/** The text a field starts with: a hand-edited non-string tagline shows as empty and is kept. */
export const fieldValue = (
  field: IdentityField,
  base: IdentityBase,
): string => {
  const stored = field === "name" ? base.name : base.tagline;
  return typeof stored === "string" ? stored : "";
};

export const draftOf = (base: IdentityBase): IdentityDraft => ({
  name: fieldValue("name", base),
  tagline: fieldValue("tagline", base),
});

/** Whether the owner typed anything different from what was loaded. */
export const fieldChanged = (
  field: IdentityField,
  draft: IdentityDraft,
  base: IdentityBase,
): boolean => draft[field] !== fieldValue(field, base);

export const isDirty = (draft: IdentityDraft, base: IdentityBase): boolean =>
  fieldChanged("name", draft, base) || fieldChanged("tagline", draft, base);

let segmenter: Intl.Segmenter | null = null;
let segmenterFor: unknown = null;

/** Grapheme clusters, or code points where Intl.Segmenter is missing (which can only over-count). */
export const countGraphemes = (value: string): number => {
  const Segmenter = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (typeof Segmenter !== "function") return [...value].length;
  if (segmenter === null || segmenterFor !== Segmenter) {
    segmenter = new Segmenter(undefined, { granularity: "grapheme" });
    segmenterFor = Segmenter;
  }
  let count = 0;
  for (const _ of segmenter.segment(value)) count += 1;
  return count;
};

const CONTROL = /\p{Cc}/u;
const LONE_SURROGATE = /\p{Cs}/u;

/** True when a field's stored value is over its limit, so the form explains why it is not checked. */
export const isLegacyOverLimit = (
  field: IdentityField,
  base: IdentityBase,
): boolean => countGraphemes(fieldValue(field, base).trim()) > LIMITS[field];

/**
 * Checks one field. A value that trims to what was loaded is never checked,
 * so a legacy over-limit name survives a tagline edit (D5 rule 4).
 */
export const validateField = (
  field: IdentityField,
  draft: IdentityDraft,
  base: IdentityBase,
): FieldError | null => {
  const value = draft[field].trim();
  if (value === fieldValue(field, base).trim()) return null;
  if (CONTROL.test(value)) return { kind: "control" };
  if (LONE_SURROGATE.test(value)) return { kind: "surrogate" };
  const count = countGraphemes(value);
  const limit = LIMITS[field];
  return count > limit ? { kind: "too-long", limit, count } : null;
};

export const validateIdentity = (
  draft: IdentityDraft,
  base: IdentityBase,
): IdentityErrors => {
  const errors: IdentityErrors = {};
  const name = validateField("name", draft, base);
  const tagline = validateField("tagline", draft, base);
  if (name) errors.name = name;
  if (tagline) errors.tagline = tagline;
  return errors;
};

export const hasErrors = (errors: IdentityErrors): boolean =>
  errors.name !== undefined || errors.tagline !== undefined;

type DiskRead =
  | { kind: "ok"; manifest: WorkspaceManifest; text: string }
  | { kind: "failed"; reason: "permission" | "unavailable"; detail: string };

/* readManifest folds a refusal into "unreadable"; a save needs to tell a lost
   permission apart so the Notes 02 reconnect path can appear. */
const readForSave = async (
  root: FileSystemDirectoryHandle,
): Promise<DiskRead> => {
  let text: string;
  try {
    const dir = await root.getDirectoryHandle(GLASSBOX_DIR);
    const handle = await dir.getFileHandle(MANIFEST_FILE);
    text = await (await handle.getFile()).text();
  } catch (error) {
    return {
      kind: "failed",
      reason:
        classifyFsError(error) === "denied" ? "permission" : "unavailable",
      detail: errorMessage(error),
    };
  }
  const status = parseManifest(text);
  if (status.kind !== "ok") {
    return {
      kind: "failed",
      reason: "unavailable",
      detail:
        status.kind === "malformed"
          ? status.detail
          : status.kind === "unsupported"
            ? "workspace.json uses a newer schema."
            : "workspace.json could not be read.",
    };
  }
  return { kind: "ok", manifest: status.manifest, text };
};

const sameValue = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Re-reads, compares the identity with what the form loaded, patches only the
 * fields that were edited, writes the one file and reads it back (D6). It
 * never creates, replaces or re-identifies a manifest.
 */
export const saveIdentity = async (
  root: FileSystemDirectoryHandle,
  base: IdentityBase,
  draft: IdentityDraft,
): Promise<SaveIdentityOutcome> => {
  const errors = validateIdentity(draft, base);
  if (hasErrors(errors)) return { kind: "invalid", errors };

  const disk = await readForSave(root);
  if (disk.kind === "failed") return disk;
  const onDisk = disk.manifest;
  if (onDisk.workspaceId !== base.workspaceId)
    return { kind: "other-workspace" };
  if (onDisk.name !== base.name || !sameValue(onDisk.tagline, base.tagline)) {
    return {
      kind: "changed-elsewhere",
      disk: { name: onDisk.name, tagline: onDisk.tagline },
    };
  }

  // Starts from everything on disk, in its order, so unknown keys survive.
  const next: WorkspaceManifest = { ...onDisk };
  if (fieldChanged("name", draft, base)) next.name = draft.name.trim();
  if (fieldChanged("tagline", draft, base)) {
    const tagline = draft.tagline.trim();
    if (tagline === "") delete next.tagline;
    else next.tagline = tagline;
  }
  // Nothing to change after trimming: the file is left exactly as it is.
  if (manifestText(next) === manifestText(onDisk)) {
    return { kind: "saved", name: next.name, tagline: next.tagline };
  }

  try {
    await writeManifestText(root, next);
  } catch (error) {
    const kind = classifyFsError(error);
    return {
      kind: "failed",
      reason:
        kind === "denied" ? "permission" : kind === "quota" ? "quota" : "write",
      detail: errorMessage(error),
    };
  }

  const back = await readForSave(root);
  if (back.kind === "failed") {
    return back.reason === "permission"
      ? back
      : { kind: "failed", reason: "verify", detail: back.detail };
  }
  if (back.text !== manifestText(next)) {
    return {
      kind: "failed",
      reason: "verify",
      detail: "workspace.json did not read back as written.",
    };
  }
  return { kind: "saved", name: next.name, tagline: next.tagline };
};
