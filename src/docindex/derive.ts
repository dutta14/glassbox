// Contract: specs/roadmap-architecture/editor-03-document-index.md (D5, D6, D13)
import { bodyTags } from "../document/envelope";
import { parseLooseFrontMatter } from "../document/frontmatter";
import {
  assignSlugs,
  collectHeadings,
  MAX_HEADINGS,
} from "../document/headings";
import { extractLinks, MAX_LINKS } from "../document/linkExtract";
import { fileStem, resolveTitle } from "../document/title";
import { fingerprint } from "../provenance/evidence";
import { parseTags } from "../storage/notes";
import type { Note } from "../types";
import { EXTRACTOR_VERSION, type NotIndexed, type Row } from "./types";

/** A folder document is keyed by its path, a browser record by its id (D6). */
export const keyOf = (note: Note): string =>
  note.source?.path ?? `record:${note.id}`;

/**
 * A browser record has no file, so its revision covers what the index reads
 * from it: title, tags and body (owner decision O3). `contentRevision`
 * leaves tags out, so it is not used here.
 */
export const recordRevision = (note: Note): string =>
  fingerprint(`${note.title}\n${note.tags.join(",")}\n${note.body}`);

/** The committed revision the store reported, else the one the note carries. */
export const revisionOf = (note: Note, reported?: string): string =>
  reported ?? note.source?.revision ?? recordRevision(note);

const lf = (text: string): string => text.replace(/\r\n?/g, "\n");

/** The YAML between the fences of a raw front matter block. */
const blockOf = (raw: string): string =>
  lf(raw)
    .replace(/^---\n/, "")
    .replace(/(?:^|\n)(?:---|\.\.\.)\n?$/, "");

const aliasesOf = (value: unknown): string[] => {
  const list = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? [value]
      : [];
  const seen = new Set<string>();
  for (const item of list) {
    const alias = String(item).trim();
    if (alias !== "") seen.add(alias);
  }
  return [...seen];
};

/**
 * One committed document as a row, or the reason it cannot be one. Never
 * throws: an exception is `derive-failed` for that document alone. The row
 * holds no body text.
 */
export const deriveRow = (
  note: Note,
  key: string,
  revision: string,
): Row | NotIndexed => {
  const path = note.source?.path ?? null;
  try {
    const source = note.source;
    if (source?.frontMatterState === "unclosed")
      return {
        key,
        path,
        reason: "front-matter",
        revision,
        extractor: EXTRACTOR_VERSION,
      };
    const body = note.body;
    const raw = source?.rawFrontMatter ?? null;
    /* Positions are relative to the whole file, front matter included, with
       line endings normalised so a rebuild and an incremental update agree. */
    const text = source
      ? lf(raw ?? "") + lf(raw ? (source.gap ?? "") : "") + body
      : body;
    const fields = raw ? parseLooseFrontMatter(blockOf(raw)).values : {};
    const title =
      source?.kind === "markdown"
        ? resolveTitle(fields.title, body, fileStem(source.path)).title
        : resolveTitle(note.title, body, null).title;
    const stored =
      source === undefined
        ? note.tags
        : (source.storedTags ?? (source.kind === "markdown" ? [] : note.tags));
    const options = { frontMatter: source !== undefined };
    const found = collectHeadings(text, { ...options, limit: MAX_HEADINGS });
    const outgoing = extractLinks(text, { ...options, limit: MAX_LINKS });
    return {
      key,
      noteId: note.id,
      path,
      revision,
      extractor: EXTRACTOR_VERSION,
      title,
      aliases: aliasesOf(fields.aliases),
      frontMatterTags: parseTags(stored.join(" ")),
      bodyTags: bodyTags(body),
      headings: assignSlugs(found.headings),
      links: outgoing.links,
      ...(found.truncated || outgoing.truncated ? { truncated: true } : {}),
    };
  } catch {
    return {
      key,
      path,
      reason: "derive-failed",
      revision,
      extractor: EXTRACTOR_VERSION,
    };
  }
};

export const isRow = (value: Row | NotIndexed): value is Row =>
  "headings" in value;
