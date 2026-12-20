import type { CorpusFile } from "../corpus/generate.ts";

/** Mirrors `Note` in src/types.ts; kept local so the harness never imports app code. */
export interface BenchNote {
  id: string;
  title: string;
  body: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export const NOTES_KEY = "glassbox.notes.v1";

const FIXED_TIME = "2026-01-01T09:00:00.000Z";

const titleOf = (content: string, path: string): string => {
  const frontmatter = /^title:\s*"?(.+?)"?\s*$/m.exec(
    /^---\r?\n([\s\S]*?)\r?\n---/.exec(content.replace(/^\uFEFF/, ""))?.[1] ??
      "",
  )?.[1];
  const heading = /^# (.+)$/m.exec(content)?.[1];
  const stem = path.split("/").pop()?.replace(/\.md$/, "") ?? path;
  return (frontmatter ?? heading ?? stem).trim().slice(0, 120);
};

/**
 * Turns corpus files into the notes the app stores. Ids are stable and every
 * note shares the harness's fixed time, so the whole library lands in one
 * year group and the rail renders every row.
 */
export const toNotes = (files: readonly CorpusFile[]): BenchNote[] =>
  files.map((file, index) => ({
    id: `bench-${index.toString().padStart(5, "0")}`,
    title: titleOf(file.content, file.path),
    body: file.content,
    tags: [],
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
  }));

export const noteForPath = (
  files: readonly CorpusFile[],
  notes: readonly BenchNote[],
  path: string,
): BenchNote => {
  const index = files.findIndex((f) => f.path === path);
  const note = notes[index];
  if (index < 0 || !note) throw new Error(`Corpus has no file ${path}`);
  return note;
};
