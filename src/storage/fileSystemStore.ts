import type { Note } from "../types";
import { errorName } from "../workspace/types";
import type { LoadReport, NotePutResult, NotesStore } from "./types";
import { noteFilename, normaliseDate, serialiseNote } from "./markdown";
import {
  MAX_DOCUMENT_BYTES,
  bytesFingerprint,
  decodeDocument,
  noteFromEnvelope,
  readEnvelope,
  type DocumentEnvelope,
} from "../document/envelope";
import {
  REGISTRY_WRITE_FAILED,
  openRegistry,
  type DocumentRegistry,
} from "../document/registry";
import {
  DocumentChangedOnDisk,
  MarkdownDocumentNotReplaceable,
  serialiseDocument,
} from "../document/write";
import type {
  Diagnostic,
  DocumentSource,
  FileDiagnostic,
} from "../document/types";

/**
 * NotesStore over a FileSystemDirectoryHandle. One `.md` file per note,
 * identity carried in the frontmatter `id`, filename is a human-friendly
 * slug plus id. See glassbox-storage-architecture.md.
 *
 * Notes live in a `notes/` subfolder of the folder the user picked, and
 * conversations live beside them in `chats/`. Keeping them apart is not
 * tidiness. Every `.md` file in the scanned directory is read as a note, so a
 * transcript sharing that directory would be indexed and the retrieval engine
 * would start quoting the app's own past answers back as though the user had
 * written them.
 *
 * Two invariants that matter and are easy to break:
 *
 * 1. Writes must be serialised per file. `useNotes` already serialises per
 *    id; this store also handles the rename case: if a title changes, the
 *    new write goes to the new filename and the old file is deleted only
 *    AFTER the new write closes. A crash between them leaves both files;
 *    the next list() will union them and the newer wins.
 *
 * 2. Adoption is unioned, never blind-overwritten. A folder pre-populated by
 *    Obsidian, a git checkout, or the user's own editor is honoured. Every
 *    `.md` file is a document (notes-04): a strict Glassbox file keeps the
 *    legacy model, anything else is ordinary Markdown whose bytes outside the
 *    body are never changed. Two files claiming one id are both shown; the
 *    newer keeps the id and the other is given one from the registry.
 *
 * Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D1-D6)
 */

import { NOTES_DIR, isFolderStoreSupported } from "./folderSupport";

export { NOTES_DIR, isFolderStoreSupported };

export interface FolderStoreOptions {
  /** Opens directories without creating them and never writes the registry. */
  readOnly?: boolean;
}

/* A read-only workspace has nothing to create, so a missing notes/ reads as
   no notes. Any other error is a load error, never an empty list. */
const missingWhenReadOnly = (readOnly: boolean, error: unknown): boolean =>
  readOnly && errorName(error) === "NotFoundError";

export const createFileSystemStore = (
  root: FileSystemDirectoryHandle,
  { readOnly = false }: FolderStoreOptions = {},
): NotesStore => {
  const filenamesById = new Map<string, string>();
  /* Ids that belong to an ordinary Markdown file. A note without its source
     must never be written over one of these: the legacy path would write a
     new file and delete the user's original. */
  const markdownIds = new Set<string>();

  /* One registry for the store's whole session (D4), opened on first use.
     Ids handed out but not yet saved stay put across loads, and only those
     are retried. Opening never throws: an unreadable file starts empty. */
  let registryOpen: Promise<DocumentRegistry> | null = null;
  const sessionRegistry = (): Promise<DocumentRegistry> =>
    (registryOpen ??= openRegistry(root, readOnly));

  /* Resolved once and kept. Concurrent callers may each ask for it before the
     first resolves, which is harmless: getDirectoryHandle with create is
     idempotent. Caching the handle rather than the promise means a failure
     (permission revoked mid-session) is retried on the next call instead of
     being memoised forever. */
  let notesDir: FileSystemDirectoryHandle | null = null;
  const dir = async (): Promise<FileSystemDirectoryHandle> => {
    if (notesDir) return notesDir;
    notesDir = await root.getDirectoryHandle(NOTES_DIR, { create: !readOnly });
    return notesDir;
  };

  /* What each loaded file was: the envelope a body edit is written back
     through, holding the fingerprint of the bytes it was read from for the
     write guard (D3). Keyed by the note's source object, which useNotes
     carries unchanged through every edit, so a focus reload that reads the
     file again cannot quietly move the guard to bytes the edit never saw. */
  const loadedFrom = new WeakMap<DocumentSource, DocumentEnvelope>();
  let report: LoadReport = { files: [], otherIgnored: 0, notice: null };

  type Read =
    | { ok: true; envelope: DocumentEnvelope; lastModified: number }
    | { ok: false; diagnostic: FileDiagnostic };

  const failed = (
    path: string,
    code: FileDiagnostic["code"],
    byteOffset?: number,
  ): Read => ({
    ok: false,
    diagnostic: {
      path,
      code,
      message:
        code === "not-utf8"
          ? "This file is not supported UTF-8 Markdown"
          : code === "too-large"
            ? "File exceeds the current editor limit"
            : "This file could not be read",
      ...(byteOffset === undefined ? {} : { byteOffset }),
    },
  });

  /** Never throws: a file that cannot be loaded comes back as a diagnostic. */
  const readFile = async (fileHandle: FileSystemFileHandle): Promise<Read> => {
    const path = fileHandle.name;
    let file: File;
    try {
      file = await fileHandle.getFile();
    } catch {
      return failed(path, "unreadable");
    }
    // Checked before a byte is read, so a huge file costs nothing.
    if (file.size > MAX_DOCUMENT_BYTES) return failed(path, "too-large");
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
    } catch {
      return failed(path, "unreadable");
    }
    if (bytes.length > MAX_DOCUMENT_BYTES) return failed(path, "too-large");
    const decoded = decodeDocument(bytes);
    if (!decoded.ok) return failed(path, "not-utf8", decoded.byteOffset);
    return {
      ok: true,
      envelope: readEnvelope(
        path,
        decoded.text,
        decoded.bom,
        bytesFingerprint(bytes),
      ),
      lastModified: file.lastModified,
    };
  };

  /** The `updatedAt` a file declares, for choosing who keeps a shared id. */
  const declaredUpdatedAt = (envelope: DocumentEnvelope): string => {
    if (envelope.meta.legacy) return envelope.meta.legacy.updatedAt;
    const fields = envelope.frontMatter?.fields ?? {};
    for (const key of ["updatedat", "updated", "modified"]) {
      const value = fields[key];
      if (typeof value === "string") return normaliseDate(value) ?? "";
    }
    return "";
  };

  const READ_BATCH = 24;

  const listOnce = async (
    onBatch?: (notes: Note[]) => void,
  ): Promise<Note[]> => {
    let handle: FileSystemDirectoryHandle;
    try {
      handle = await dir();
    } catch (error) {
      if (!missingWhenReadOnly(readOnly, error)) throw error;
      report = { files: [], otherIgnored: 0, notice: null };
      return [];
    }
    // Opened first, so ids handed out in a batch are the ones the list keeps.
    const registry = await sessionRegistry();

    const entries: FileSystemFileHandle[] = [];
    let otherIgnored = 0;
    for await (const entry of handle.values()) {
      if (entry.kind !== "file") continue;
      const name = entry.name.toLowerCase();
      if (name.endsWith(".markdown")) otherIgnored += 1;
      if (!name.endsWith(".md")) continue;
      entries.push(entry as FileSystemFileHandle);
    }

    type Loaded = {
      envelope: DocumentEnvelope;
      lastModified: number;
      id: string;
    };
    const loaded: Loaded[] = [];
    const files: FileDiagnostic[] = [];
    const idOf = (envelope: DocumentEnvelope) =>
      envelope.declaredId ?? registry.idFor(envelope.path);
    const toNote = (item: Loaded, extra: Diagnostic[] = []) =>
      noteFromEnvelope(
        item.envelope,
        item.id,
        item.id === item.envelope.declaredId ? "source" : "registry",
        item.lastModified,
        extra,
      );

    // Read in parallel batches rather than one file at a time. Every note is
    // read on open, so with a library of several hundred the per-file latency
    // was multiplying by the size of the collection and showing up as a pause
    // before anything appeared. The batch is bounded because a few hundred
    // simultaneous file handles is its own kind of rude.
    for (let i = 0; i < entries.length; i += READ_BATCH) {
      const batch = await Promise.all(
        entries.slice(i, i + READ_BATCH).map(readFile),
      );
      const fresh: Loaded[] = [];
      for (const read of batch) {
        // One file that cannot be loaded never costs the reader the others.
        if (!read.ok) {
          files.push(read.diagnostic);
          continue;
        }
        fresh.push({ ...read, id: idOf(read.envelope) });
      }
      loaded.push(...fresh);

      // Hand the batch over before reading the next one. Measured in Chrome
      // over 570 notes, opening the file handles is 61% of the cost and the
      // bytes are nearly free, so the read is paced by the number of files
      // rather than their size. Reporting progress turns a 67ms wait for the
      // whole library into roughly 3ms for the first screenful.
      //
      // A throwing callback must not cost the reader their library, so the
      // read continues and the resolved array is unaffected.
      if (onBatch && fresh.length > 0) {
        try {
          onBatch(fresh.map((item) => toNote(item)));
        } catch {
          /* Progress is advisory. The authoritative list is still returned. */
        }
      }
    }

    /* Files sharing an id are all shown. The newest by declared updatedAt,
       then the first by path, keeps it: the file a crashed legacy rename
       meant to keep. Each other one is given an id from the registry. */
    const byId = new Map<string, Loaded[]>();
    for (const item of loaded) {
      const group = byId.get(item.id);
      if (group) group.push(item);
      else byId.set(item.id, [item]);
    }
    const extras = new Map<Loaded, Diagnostic[]>();
    for (const [id, group] of byId) {
      if (group.length < 2) continue;
      group.sort((a, b) => {
        const ua = declaredUpdatedAt(a.envelope);
        const ub = declaredUpdatedAt(b.envelope);
        if (ua !== ub) return ua < ub ? 1 : -1;
        return a.envelope.path < b.envelope.path ? -1 : 1;
      });
      const keeper = group[0];
      for (const item of group.slice(1)) {
        item.id = registry.idFor(item.envelope.path);
        const message = `Duplicate id ${id}, also used by ${keeper.envelope.path}. Both files are shown; edit one file's id to resolve.`;
        extras.set(item, [{ code: "duplicate-id", message }]);
        extras.set(keeper, [
          ...(extras.get(keeper) ?? []),
          {
            code: "duplicate-id",
            message: `Duplicate id ${id}, also used by ${item.envelope.path}. Both files are shown; edit one file's id to resolve.`,
          },
        ]);
      }
    }

    const saved = await registry.save();

    filenamesById.clear();
    markdownIds.clear();
    const notes: Note[] = [];
    for (const item of loaded) {
      const note = toNote(item, extras.get(item));
      filenamesById.set(item.id, item.envelope.path);
      if (item.envelope.kind === "markdown") markdownIds.add(item.id);
      if (note.source) loadedFrom.set(note.source, item.envelope);
      notes.push(note);
    }
    report = {
      files,
      otherIgnored,
      notice: saved ? null : REGISTRY_WRITE_FAILED,
    };
    return notes;
  };

  /* Loads run one after another. Two overlapping loads would otherwise race
     to save the registry and to rebuild the maps above from different
     snapshots of the folder. */
  let listQueue: Promise<unknown> = Promise.resolve();
  const list = (onBatch?: (notes: Note[]) => void): Promise<Note[]> => {
    const run = listQueue.then(() => listOnce(onBatch));
    listQueue = run.catch(() => undefined);
    return run;
  };

  const writeFile = async (name: string, contents: string): Promise<void> => {
    const fileHandle = await (
      await dir()
    ).getFileHandle(name, { create: true });
    const writable = await fileHandle.createWritable();
    try {
      await writable.write(contents);
    } finally {
      await writable.close();
    }
  };

  /** The bytes on disk now, or null when the file is gone or unreadable. */
  const currentBytes = async (path: string): Promise<Uint8Array | null> => {
    try {
      const file = await (await dir()).getFileHandle(path);
      return new Uint8Array(await (await file.getFile()).arrayBuffer());
    } catch {
      return null;
    }
  };

  /** The envelope a body edit is written through. Read fresh if the cache is cold. */
  const envelopeFor = async (
    note: Note & { source: DocumentSource },
  ): Promise<DocumentEnvelope> => {
    const cached = loadedFrom.get(note.source);
    if (cached) return cached;
    const path = note.source.path;
    const bytes = await currentBytes(path);
    const decoded = bytes ? decodeDocument(bytes) : null;
    if (!bytes || !decoded?.ok) throw new DocumentChangedOnDisk(path);
    const envelope = readEnvelope(
      path,
      decoded.text,
      decoded.bom,
      bytesFingerprint(bytes),
    );
    // Without the bytes from load, the decoded text's revision stands in.
    if (envelope.revision !== note.source.revision)
      throw new DocumentChangedOnDisk(path);
    return envelope;
  };

  /* An ordinary Markdown file (D3): only the body changes, at its own path,
     and only if the file is still exactly what was read. */
  const putDocument = async (
    note: Note & { source: DocumentSource },
  ): Promise<NotePutResult> => {
    const envelope = await envelopeFor(note);
    const bytes = await currentBytes(envelope.path);
    if (!bytes || bytesFingerprint(bytes) !== envelope.bytesFingerprint)
      throw new DocumentChangedOnDisk(envelope.path);

    const written = serialiseDocument(envelope, note.body);
    await writeFile(envelope.path, written);
    const text = envelope.bom ? written.slice(1) : written;
    const next = readEnvelope(
      envelope.path,
      text,
      envelope.bom,
      bytesFingerprint(new TextEncoder().encode(written)),
    );
    loadedFrom.set(note.source, next);
    filenamesById.set(note.id, envelope.path);
    return { revision: next.revision };
  };

  const put = async (note: Note): Promise<void | NotePutResult> => {
    if (note.source?.kind === "markdown")
      return putDocument({ ...note, source: note.source });
    if (markdownIds.has(note.id))
      throw new MarkdownDocumentNotReplaceable(
        filenamesById.get(note.id) ?? note.id,
      );

    /* A legacy note whose stored title is empty shows its first heading.
       Saving it unchanged keeps the title empty, so the heading still leads. */
    const loadedAs = note.source ? loadedFrom.get(note.source) : undefined;
    const keepEmptyTitle =
      note.source?.titleSource === "first heading" &&
      loadedAs?.meta.legacy?.title === "" &&
      note.title === loadedAs.title;
    const stored = keepEmptyTitle ? { ...note, title: "" } : note;

    const newName = noteFilename(stored);
    const oldName = filenamesById.get(note.id);
    const contents = serialiseNote(stored);

    await writeFile(newName, contents);
    filenamesById.set(note.id, newName);

    if (oldName && oldName !== newName) {
      try {
        await (await dir()).removeEntry(oldName);
      } catch {
        // The old file may already be gone (external delete, or a previous
        // rename that finished halfway). Nothing to do.
      }
    }
  };

  const remove = async (id: string): Promise<void> => {
    let name = filenamesById.get(id);
    if (!name) {
      // Cache cold: scan and populate. Cheaper on the second call. Read-only,
      // so finding a file never records an id for it.
      const registry = await sessionRegistry();
      for await (const entry of (await dir()).values()) {
        if (entry.kind !== "file") continue;
        if (!entry.name.toLowerCase().endsWith(".md")) continue;
        const read = await readFile(entry as FileSystemFileHandle);
        if (!read.ok) continue;
        const known = read.envelope.declaredId ?? registry.peek(entry.name);
        if (known === id) {
          name = entry.name;
          break;
        }
      }
    }
    if (!name) return;

    try {
      await (await dir()).removeEntry(name);
    } catch {
      // Unknown id or already deleted. Silent by contract.
    }
    filenamesById.delete(id);
    markdownIds.delete(id);
  };

  /**
   * Resolve a path written inside a note, relative to the notes folder, and
   * hand back its bytes. Image paths in the archive look like
   * `images/handdrawn-001.jpg`, sitting in a subfolder beside the notes.
   *
   * A note is a text file the user, or anything else on their disk, can edit
   * by hand, so the path is untrusted input. A segment of `..` would climb out
   * of the notes folder and read anything else the granted directory can
   * reach, so it is refused rather than normalised: there is no legitimate
   * note that needs to escape upwards.
   */
  const readAsset = async (path: string): Promise<Blob | null> => {
    const segments = path
      .split("/")
      .filter((part) => part !== "" && part !== ".");
    if (segments.length === 0 || segments.includes("..")) return null;

    try {
      let folder = await dir();
      for (const part of segments.slice(0, -1)) {
        folder = await folder.getDirectoryHandle(part);
      }
      const fileHandle = await folder.getFileHandle(
        segments[segments.length - 1],
      );
      return await fileHandle.getFile();
    } catch {
      // Missing, renamed, or permission withdrawn. All the same to the caller.
      return null;
    }
  };

  return {
    kind: "folder",
    /* The folder the user picked, not the notes/ subfolder inside it. This is
       the name shown back to them as the connected folder. */
    label: root.name,
    isAvailable: isFolderStoreSupported,
    list,
    put,
    remove,
    readAsset,
    lastDiagnostics: () => report.files,
    lastLoadReport: () => report,
  };
};
