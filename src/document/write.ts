// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D3)

import type { DocumentEnvelope } from "./envelope";

export class DocumentChangedOnDisk extends Error {
  constructor(path: string) {
    super(
      `This file changed outside Glassbox. Your edit wasn't saved. (${path})`,
    );
    this.name = "DocumentChangedOnDisk";
  }
}

/** A note without its file's source tried to replace an ordinary Markdown file. */
export class MarkdownDocumentNotReplaceable extends Error {
  constructor(path: string) {
    super(
      `This Markdown file can only be changed by editing its text. Nothing was saved. (${path})`,
    );
    this.name = "MarkdownDocumentNotReplaceable";
  }
}

export const CHANGED_ON_DISK_MESSAGE =
  "This file changed outside Glassbox. Your edit wasn't saved.";
export const NEWLINES_NORMALISED_MESSAGE =
  "Line endings were normalised to LF in this document.";

/** A file name Glassbox would have to overwrite. Nothing was written. */
export class DocumentExists extends Error {
  readonly fileName: string;
  constructor(fileName: string) {
    super(`A file named ${fileName} already exists.`);
    this.name = "DocumentExists";
    this.fileName = fileName;
  }
}

/** Front matter to write in place of the file's own: a metadata commit (Notes 05 D10). */
export interface FrontMatterOverride {
  raw: string;
  gap: string;
}

/**
 * The file with only its body replaced. BOM, front matter, the separator after
 * it and the final newline are the original bytes. A mixed-newline body that
 * did not change is written back exactly as it was read. A metadata commit
 * passes the patched block as `frontMatter` and the body it read from disk.
 */
export const serialiseDocument = (
  envelope: Pick<
    DocumentEnvelope,
    | "bom"
    | "frontMatter"
    | "gap"
    | "newline"
    | "finalNewline"
    | "body"
    | "rawBody"
  >,
  nextBody: string,
  frontMatter?: FrontMatterOverride,
): string => {
  const prefix =
    (envelope.bom ? "\ufeff" : "") +
    (frontMatter
      ? frontMatter.raw + frontMatter.gap
      : (envelope.frontMatter?.raw ?? "") + envelope.gap);
  if (envelope.rawBody !== undefined && nextBody === envelope.body)
    return prefix + envelope.rawBody;
  const crlf = envelope.newline === "crlf";
  const nl = crlf ? "\r\n" : "\n";
  return (
    prefix +
    (crlf ? nextBody.replace(/\n/g, nl) : nextBody) +
    (envelope.finalNewline ? nl : "")
  );
};
