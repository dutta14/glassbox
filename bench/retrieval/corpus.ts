import { createHash } from "node:crypto";
import type { Note } from "../../src/types.ts";
import {
  parseJudgmentFile,
  parseManifest,
  parseQueryFile,
  ValidationError,
  type Attribution,
  type JudgmentFile,
  type Manifest,
  type Partition,
  type QueryFile,
} from "./schema.ts";

/** Paths are relative to bench/retrieval/. Nothing outside it is read. */
export interface FixtureReader {
  read: (path: string) => Promise<string>;
  /** File names (not paths) in a directory. */
  list: (dir: string) => Promise<string[]>;
}

export interface LoadedFile {
  path: string;
  content: string;
}

export interface NoteFixture {
  path: string;
  note: Note;
  attribution: Attribution;
}

export interface Corpus {
  manifest: Manifest;
  notes: Note[];
  noteFixtures: NoteFixture[];
  /** Every file read, for the checksum. */
  files: LoadedFile[];
}

export const MANIFEST_PATH = "manifest.json";
export const NOTES_DIR = "fixtures/notes";
export const JUDGMENTS_PATH = "judgments/judgments.json";
export const EXPOSURE_LOG_PATH = "exposure-log.json";

const scalar = (raw: string): string => {
  const value = raw.trim();
  if (value.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed === "string") return parsed;
    } catch {
      // Fall through to the raw text; the field check reports it.
    }
  }
  return value;
};

const list = (raw: string): string[] => {
  const value = raw.trim();
  if (!value.startsWith("[") || !value.endsWith("]")) return [];
  return value
    .slice(1, -1)
    .split(",")
    .map((t) => scalar(t))
    .filter(Boolean);
};

/**
 * Reads a synthetic note: `---` front matter of `key: value` lines (a quoted
 * value is JSON, a `[a, b]` value is a list), then the Markdown body.
 */
export const parseNoteFile = (raw: string, path: string): NoteFixture => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!match) {
    throw new ValidationError(`${path}: missing --- front matter`);
  }
  const fields = new Map<string, string>();
  for (const line of (match[1] ?? "").split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    fields.set(line.slice(0, colon).trim(), line.slice(colon + 1));
  }
  const required = (key: string): string => {
    const value = scalar(fields.get(key) ?? "");
    if (value === "") {
      throw new ValidationError(`${path}: front matter needs "${key}"`);
    }
    return value;
  };
  const note: Note = {
    id: required("id"),
    title: required("title"),
    body: (match[2] ?? "").replace(/^\s*\n/, "").trimEnd(),
    tags: list(fields.get("tags") ?? "[]"),
    createdAt: required("createdAt"),
    updatedAt: required("updatedAt"),
  };
  for (const key of ["createdAt", "updatedAt"] as const) {
    if (Number.isNaN(new Date(note[key]).getTime())) {
      throw new ValidationError(`${path}: ${key} "${note[key]}" is not a date`);
    }
  }
  return {
    path,
    note,
    attribution: {
      licence: scalar(fields.get("licence") ?? ""),
      author: scalar(fields.get("author") ?? ""),
      date: scalar(fields.get("date") ?? ""),
    },
  };
};

export const loadCorpus = async (reader: FixtureReader): Promise<Corpus> => {
  const manifestRaw = await reader.read(MANIFEST_PATH);
  const manifest = parseManifest(manifestRaw, MANIFEST_PATH);
  const names = (await reader.list(NOTES_DIR))
    .filter((n) => n.endsWith(".md"))
    .sort();
  const files: LoadedFile[] = [{ path: MANIFEST_PATH, content: manifestRaw }];
  const noteFixtures: NoteFixture[] = [];
  for (const name of names) {
    const path = `${NOTES_DIR}/${name}`;
    const content = await reader.read(path);
    files.push({ path, content });
    noteFixtures.push(parseNoteFile(content, path));
  }
  const ids = new Set<string>();
  for (const f of noteFixtures) {
    if (ids.has(f.note.id)) {
      throw new ValidationError(`${f.path}: duplicate note id "${f.note.id}"`);
    }
    ids.add(f.note.id);
  }
  return {
    manifest,
    notes: noteFixtures.map((f) => f.note),
    noteFixtures,
    files,
  };
};

export const loadPartition = async (
  reader: FixtureReader,
  manifest: Manifest,
  partition: Partition,
): Promise<{ file: QueryFile; loaded: LoadedFile }> => {
  const path = manifest.partitions[partition].path;
  const content = await reader.read(path);
  const file = parseQueryFile(content, path);
  if (file.partition !== partition) {
    throw new ValidationError(
      `${path}: declares partition "${file.partition}", expected "${partition}"`,
    );
  }
  return { file, loaded: { path, content } };
};

export const loadJudgments = async (
  reader: FixtureReader,
): Promise<{ file: JudgmentFile; loaded: LoadedFile }> => {
  const content = await reader.read(JUDGMENTS_PATH);
  return {
    file: parseJudgmentFile(content, JUDGMENTS_PATH),
    loaded: { path: JUDGMENTS_PATH, content },
  };
};

/** sha256 over every file read, in path order, each prefixed by its path. */
export const corpusChecksum = (files: readonly LoadedFile[]): string => {
  const hash = createHash("sha256");
  for (const f of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    hash.update(`${f.path}\n`);
    hash.update(f.content);
    hash.update("\n");
  }
  return `sha256:${hash.digest("hex")}`;
};
