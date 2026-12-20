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

/**
 * The file with only its body replaced. BOM, front matter, the separator after
 * it and the final newline are the original bytes. A mixed-newline body that
 * did not change is written back exactly as it was read.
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
): string => {
  const prefix =
    (envelope.bom ? "\ufeff" : "") +
    (envelope.frontMatter?.raw ?? "") +
    envelope.gap;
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
