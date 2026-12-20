// Contract: specs/roadmap-architecture/notes-03-workspace-identity.md (D13)
/* Loaded with the identity form, so none of it is in the first load. */
import type {
  FieldError,
  IdentityField,
  SaveFailure,
} from "../workspace/identityEdit";

const FIELD_NAME: Record<IdentityField, string> = {
  name: "workspace name",
  tagline: "tagline",
};

export const IDENTITY_COPY = {
  heading: "Workspace identity",
  intro: "A name for this notebook, wherever its folder goes.",
  nameLabel: "Workspace name",
  taglineLabel: "Tagline (optional)",
  helper:
    "Changes the name shown in Glassbox. Your folder name stays the same.",
  locationEyebrow: "Folder location · unchanged",
  duplicates:
    "Names do not have to be unique. Location hints distinguish workspaces with the same name.",
  preview: "Preview",
  save: "Save identity",
  saving: "Saving…",
  cancel: "Cancel",
  dirty: "Unsaved identity changes · only this workspace",
  previewLabel: "Preview only · not applied",
  previewFootnote:
    "Only the name and tagline change. Files, collection order, conversations and workspace ownership stay the same. The masthead changes only when the save succeeds.",
  fallbackNote:
    'An empty name displays "Untitled workspace". An empty tagline leaves no placeholder line.',
  saved: "Workspace identity saved.",
  failed: "Could not save workspace identity. Reconnect or try again.",
  conflictHeading: "Workspace identity changed elsewhere",
  useSaved: "Use the saved identity",
  keepMine: "Keep my changes",
  otherWorkspace:
    "This folder now holds a different workspace, so nothing was saved. Your changes are still in the form. Open the folder again from Workspaces.",
  browserOnly:
    "The Browser-only workspace keeps this name, so it is never mistaken for a folder. Open a folder workspace to give it a name of its own.",
  leaveHeading: "Save your identity changes?",
  discard: "Discard changes",
  keepEditing: "Keep editing",
  reconnect: "Reconnect folder",
} as const;

export const FAILED_DETAIL: Record<SaveFailure, string> = {
  permission: "Glassbox no longer has access to this folder.",
  quota: "There is no space left to save the change.",
  unavailable: "The workspace file could not be read, so nothing was written.",
  write:
    "The change could not be confirmed on disk, so the previous identity is kept.",
  verify:
    "The change could not be confirmed on disk, so the previous identity is kept.",
};

export const counterText = (field: IdentityField, count: number): string =>
  `${count} / ${field === "name" ? 120 : 240} characters`;

export const fieldErrorText = (
  field: IdentityField,
  error: FieldError,
): string => {
  switch (error.kind) {
    case "too-long":
      return field === "name"
        ? `Workspace name can be up to ${error.limit} characters. It has ${error.count}.`
        : `Tagline can be up to ${error.limit} characters. It has ${error.count}.`;
    case "control":
      return `Remove line breaks and control characters from the ${FIELD_NAME[field]}.`;
    case "surrogate":
      return `The ${FIELD_NAME[field]} contains a character that cannot be saved. Delete it and type it again.`;
  }
};

export const legacyNotice = (field: IdentityField): string =>
  field === "name"
    ? "This name is longer than 120 characters. It is kept as it is unless you edit it."
    : "This tagline is longer than 240 characters. It is kept as it is unless you edit it.";

export const pendingText = (name: string): string =>
  `Opening ${name}. Identity can be edited once it is open.`;

export const leaveBody = (name: string): string =>
  `The name and tagline you edited for ${name} have not been saved.`;
