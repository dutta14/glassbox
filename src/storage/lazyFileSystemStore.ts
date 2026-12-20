// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (Validation)
import { isFolderStoreSupported } from "./folderSupport";
import type { NotesStore } from "./types";

/**
 * The folder store, fetched on first use. Reading ordinary Markdown brings a
 * front matter reader, title rules and the id registry, none of which a
 * browser-only workspace needs, so they stay out of the initial route the way
 * the provenance store does (src/provenance/lazy.ts). Every call is already
 * async; the two report getters are read only after a `list()` has resolved,
 * by which time the store is loaded.
 */
export const lazyFileSystemStore = (
  root: FileSystemDirectoryHandle,
  options: { readOnly?: boolean } = {},
): NotesStore => {
  let loaded: NotesStore | null = null;
  let pending: Promise<NotesStore> | null = null;
  const get = () =>
    (pending ??= import("./fileSystemStore").then((m) => {
      loaded = m.createFileSystemStore(root, options);
      return loaded;
    }));
  return {
    kind: "folder",
    label: root.name,
    isAvailable: isFolderStoreSupported,
    list: async (onBatch) => (await get()).list(onBatch),
    put: async (note) => (await get()).put(note),
    remove: async (id) => (await get()).remove(id),
    readAsset: async (path) => (await get()).readAsset?.(path) ?? null,
    lastDiagnostics: () => loaded?.lastDiagnostics?.() ?? [],
    lastLoadReport: () =>
      loaded?.lastLoadReport?.() ?? {
        files: [],
        otherIgnored: 0,
        notice: null,
      },
  };
};
