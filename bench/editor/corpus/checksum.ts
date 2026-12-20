import { createHash } from "node:crypto";
import type { CorpusFile } from "./generate.ts";

/**
 * sha256 over the ordered (path, bytes) list. Each entry is framed with its
 * path and byte length, so moving a byte from one file to the next changes
 * the digest.
 */
export const corpusChecksum = (files: readonly CorpusFile[]): string => {
  const hash = createHash("sha256");
  for (const file of files) {
    const bytes = Buffer.from(file.content, "utf8");
    hash.update(`${file.path}\n${bytes.length}\n`);
    hash.update(bytes);
  }
  return hash.digest("hex");
};
