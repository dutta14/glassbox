// Contract: specs/roadmap-architecture/notes-05-one-editor.md (D16)
/* The editor's words that only its lazy parts say: dialogs, Preview and
   Document details. Kept out of COPY so the first chunk does not carry them;
   COPY.editor holds the rest. */
export const EDITOR_COPY = {
  previewEmpty: "Nothing to preview yet.",
  previewLarge: "This document is large. Preview renders on request.",
  previewShow: "Show preview",
  saveDialog: "Save document",
  fileName: "File name",
  folder: "Folder",
  folderName: "notes/",
  cancel: "Cancel",
  fileNameErrors: {
    empty: "Enter a file name.",
    slash:
      "File names can't contain / or \\. Folders inside notes/ aren't supported yet.",
    characters:
      "File names can't contain : * ? \" < > | or control characters.",
    dot: "File names can't start with a dot.",
    trailing: "File names can't end with a space or a dot.",
    extension: "Use the .md extension. Glassbox reads .md files only.",
    long: "That name is too long. Use 200 characters or fewer.",
    reserved: "That name is reserved on some systems. Choose another.",
    caseOnly:
      "Glassbox can't change only the capitalisation of a file name. Rename it in your file manager, or choose a different name.",
  },
  exists: (name: string) =>
    `A file named ${name} already exists in notes/. Choose another name.`,
  suggestionLabel: (name: string) => `Use ${name}`,
  renameDialog: "Rename file",
  renameLinks: "Links to this file from other documents are not updated.",
  rename: "Rename",
  reviewOnDisk: "On disk now",
  reviewYours: "Your text",
  close: "Close",
  reloadConfirm: "Replace your text with the file on disk?",
  reloadKeepDraft: "Keep a draft and reload",
  reloadWithoutDraft: "Reload without a draft",
  leaveTitle: (name: string | null) =>
    name === null ? "Save this new document?" : `Save changes to ${name}?`,
  leaveBody: "Your changes aren't saved to the folder yet.",
  leaveKeepDraft: "Keep draft in this browser",
  tags: "Tags",
  addTag: "Add tag",
  removeTag: (tag: string) => `Remove tag ${tag}`,
  showSource: "Show metadata source",
  otherKept: "Other metadata is kept unchanged.",
  metaProtected: "Set by import. Kept unchanged.",
  tagInvalid: "Tags can use letters, numbers and hyphens.",
  readOnlyDraft: "Changes are kept as a draft in this browser.",
} as const;
