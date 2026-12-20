// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (Validation)
//
// What the initial route needs to know about folders, without the folder store
// itself: the store and the document reader behind it load on first use.

export const isFolderStoreSupported = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.showDirectoryPicker === "function";

export const NOTES_DIR = "notes";
