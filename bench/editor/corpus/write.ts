import { promises as fs, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { corpusChecksum } from "./checksum.ts";
import type { CorpusFile, CorpusOptions } from "./generate.ts";
import type { ShapeId } from "./shapes.ts";

/**
 * The only file system code in the corpus. It writes under the OS temp
 * directory and nowhere else, and reads back only what it wrote.
 */

export interface CorpusManifest {
  schemaVersion: 1;
  options: CorpusOptions;
  checksum: string;
  fileCount: number;
  /** In generation order, which is the order the checksum covers. */
  entries: { path: string; shape?: ShapeId }[];
}

export class CorpusMissingError extends Error {}
export class CorpusMismatchError extends Error {}

const MANIFEST = "manifest.json";
const FILES = "files";

const tmpRoot = (): string => realpathSync(os.tmpdir());

/** Throws unless `dir` is inside the OS temp directory. */
export const assertInsideTmp = (dir: string): string => {
  const root = tmpRoot();
  const resolved = path.resolve(dir);
  // The directory may not exist yet, so resolve the nearest existing parent.
  let existing = resolved;
  const tail: string[] = [];
  for (;;) {
    try {
      existing = realpathSync(existing);
      break;
    } catch {
      const parent = path.dirname(existing);
      if (parent === existing) break;
      tail.unshift(path.basename(existing));
      existing = parent;
    }
  }
  const real = path.join(existing, ...tail);
  const relative = path.relative(root, real);
  if (
    relative === "" ||
    relative.startsWith("..") ||
    path.isAbsolute(relative)
  ) {
    throw new Error(
      `Refusing to touch ${dir}: the corpus only lives under ${root}`,
    );
  }
  return real;
};

const safeJoin = (root: string, relative: string): string => {
  const target = path.resolve(root, relative);
  if (!target.startsWith(root + path.sep)) {
    throw new Error(`Corpus path escapes its directory: ${relative}`);
  }
  return target;
};

export interface WrittenCorpus {
  dir: string;
  checksum: string;
}

/** Writes the corpus and its manifest to a fresh directory under the temp dir. */
export const writeCorpus = async (
  files: readonly CorpusFile[],
  options: CorpusOptions,
  dir?: string,
): Promise<WrittenCorpus> => {
  const target = dir
    ? assertInsideTmp(dir)
    : await fs.mkdtemp(path.join(tmpRoot(), "glassbox-bench-corpus-"));
  const filesRoot = path.join(target, FILES);
  for (const file of files) {
    const out = safeJoin(filesRoot, file.path);
    await fs.mkdir(path.dirname(out), { recursive: true });
    await fs.writeFile(out, Buffer.from(file.content, "utf8"));
  }
  const checksum = corpusChecksum(files);
  const manifest: CorpusManifest = {
    schemaVersion: 1,
    options,
    checksum,
    fileCount: files.length,
    entries: files.map((f) => ({
      path: f.path,
      ...(f.shape === undefined ? {} : { shape: f.shape }),
    })),
  };
  await fs.writeFile(
    path.join(target, MANIFEST),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  return { dir: target, checksum };
};

/**
 * Reads a corpus back in manifest order and verifies its checksum. A missing
 * directory or manifest is `CorpusMissingError`; changed bytes are
 * `CorpusMismatchError`.
 */
export const readCorpus = async (
  dir: string,
): Promise<{ manifest: CorpusManifest; files: CorpusFile[] }> => {
  const target = assertInsideTmp(dir);
  let manifest: CorpusManifest;
  try {
    manifest = JSON.parse(
      await fs.readFile(path.join(target, MANIFEST), "utf8"),
    ) as CorpusManifest;
    if (!Array.isArray(manifest.entries)) throw new Error("bad manifest");
  } catch {
    throw new CorpusMissingError(`No corpus manifest at ${target}`);
  }
  const files: CorpusFile[] = [];
  for (const entry of manifest.entries) {
    try {
      const bytes = await fs.readFile(
        safeJoin(path.join(target, FILES), entry.path),
      );
      files.push({
        path: entry.path,
        content: bytes.toString("utf8"),
        ...(entry.shape === undefined ? {} : { shape: entry.shape }),
      });
    } catch {
      throw new CorpusMissingError(`Corpus file missing: ${entry.path}`);
    }
  }
  if (corpusChecksum(files) !== manifest.checksum) {
    throw new CorpusMismatchError(
      `Corpus at ${target} does not match its recorded checksum`,
    );
  }
  return { manifest, files };
};

export const removeCorpus = async (dir: string): Promise<void> => {
  await fs.rm(assertInsideTmp(dir), { recursive: true, force: true });
};
