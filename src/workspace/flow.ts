// Contract: specs/roadmap-architecture/notes-01-workspace-adoption.md
import { discoverAll, discoverBrowser } from "./discover";
import { JOURNAL_PATH, readJournal, type AdoptionJournal } from "./journal";
import { MANIFEST_PATH, readManifest } from "./manifest";
import { settledSources, undecidedSources } from "./identity";
import {
  WorkspaceAccessError,
  errorMessage,
  type BrowserSourceId,
  type ManifestStatus,
  type SourceInventory,
  type WorkspaceManifest,
} from "./types";

/**
 * Why a folder was not opened, in words that name what happened and what to
 * do. A problem never leads to an empty replacement workspace.
 */
export interface FolderProblem {
  subject: "manifest" | "journal" | "folder" | "identity";
  kind: "malformed" | "unsupported" | "unreadable" | "denied";
  folderName: string;
  /** The recovery sentence, shown as the lead. */
  message: string;
  /** Technical detail, shown under a disclosure. */
  detail: string;
}

export type Inspection =
  | { kind: "open"; manifest: WorkspaceManifest }
  | {
      kind: "review";
      manifest: Extract<ManifestStatus, { kind: "missing" | "ok" }>;
      inventories: SourceInventory[];
    }
  | { kind: "resume"; journal: AdoptionJournal; manifest: ManifestStatus }
  | { kind: "problem"; problem: FolderProblem };

const problem = (
  folderName: string,
  subject: FolderProblem["subject"],
  kind: FolderProblem["kind"],
  message: string,
  detail: string,
): Inspection => ({
  kind: "problem",
  problem: { subject, kind, folderName, message, detail },
});

const manifestProblem = (
  folderName: string,
  status: Exclude<ManifestStatus, { kind: "ok" | "missing" }>,
): Inspection => {
  if (status.kind === "unsupported") {
    return problem(
      folderName,
      "manifest",
      "unsupported",
      `The workspace file in "${folderName}" was written by a newer version of Glassbox. Glassbox did not open the folder and did not change it. Update Glassbox to open it, or choose another folder.`,
      `${MANIFEST_PATH} has schema ${JSON.stringify(status.schema)}; this version reads schema 1.`,
    );
  }
  if (status.kind === "malformed") {
    return problem(
      folderName,
      "manifest",
      "malformed",
      `The workspace file in "${folderName}" is damaged. Glassbox did not open the folder and did not replace the file. Restore ${MANIFEST_PATH} from a backup or version history, then try again, or choose another folder.`,
      status.detail,
    );
  }
  return problem(
    folderName,
    "manifest",
    "unreadable",
    `The workspace file in "${folderName}" could not be read. Glassbox did not open the folder and did not change it. Check that the folder is still available and allowed, then try again, or choose another folder.`,
    status.detail,
  );
};

const accessProblem = (folderName: string, error: unknown): Inspection =>
  error instanceof WorkspaceAccessError && error.code === "denied"
    ? problem(
        folderName,
        "folder",
        "denied",
        `Permission to read "${folderName}" was denied. Nothing was changed. Choose Try again and allow access, or choose another folder.`,
        error.message,
      )
    : problem(
        folderName,
        "folder",
        "unreadable",
        `Some files in "${folderName}" could not be read. Nothing was changed. Check that the folder is still available, then try again, or choose another folder.`,
        errorMessage(error),
      );

/**
 * Reads a folder and decides what the app does with it. Writes nothing, not
 * even a directory: opening or previewing a folder never changes it.
 */
export const inspectFolder = async (
  root: FileSystemDirectoryHandle,
  storage: Storage = localStorage,
): Promise<Inspection> => {
  const folderName = root.name;
  const found = await readManifest(root);
  const journal = await readJournal(root);
  const emptyManifest = found.kind === "malformed" && found.empty === true;

  /* A manifest write that fails after the file was created leaves it empty,
     and a read of that file says damaged. An empty file holds nothing to lose,
     so it counts as no manifest: an unfinished adoption is then resumed (its
     manifest operation fills the file), and one that was discarded is
     reviewed again. A manifest with content that does not parse is never
     treated this way and is never overwritten. */
  const manifest: ManifestStatus = emptyManifest ? { kind: "missing" } : found;

  if (
    manifest.kind === "malformed" ||
    manifest.kind === "unsupported" ||
    manifest.kind === "unreadable"
  ) {
    return manifestProblem(folderName, manifest);
  }

  if (journal.kind === "malformed" || journal.kind === "unreadable") {
    return problem(
      folderName,
      "journal",
      journal.kind,
      `The adoption record in "${folderName}" ${journal.kind === "malformed" ? "is damaged" : "could not be read"}, so Glassbox cannot tell how far adoption got. It did not open the folder and did not change the record. Restore ${JOURNAL_PATH} from a backup, or choose another folder. Your original sources have not been removed.`,
      journal.detail,
    );
  }
  if (journal.kind === "ok" && journal.journal.status !== "complete") {
    return { kind: "resume", journal: journal.journal, manifest };
  }

  try {
    if (manifest.kind === "missing") {
      return {
        kind: "review",
        manifest,
        inventories: await discoverAll(root, storage),
      };
    }
    const browser = await discoverBrowser(storage);
    if (
      undecidedSources(manifest.manifest.workspaceId, browser, storage)
        .length === 0
    ) {
      return { kind: "open", manifest: manifest.manifest };
    }
    const settled = settledSources(
      manifest.manifest.workspaceId,
      browser,
      storage,
    );
    return {
      kind: "review",
      manifest,
      inventories: (await discoverAll(root, storage)).filter(
        (inv) =>
          inv.sourceId === "folder" ||
          !settled.has(inv.sourceId as BrowserSourceId),
      ),
    };
  } catch (error) {
    return accessProblem(folderName, error);
  }
};
