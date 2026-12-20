// Contract: specs/roadmap-architecture/notes-04-ordinary-markdown.md (D5)
// Lazy chunk only: imported by MarkdownView, which is loaded with React.lazy.

import type { Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

/* Tables, task lists, strikethrough and autolinks. Footnotes are turned off:
   their constructs are disabled, so `[^1]` stays the text it was written as. */
const NO_FOOTNOTES = {
  disable: {
    null: [
      "gfmFootnoteDefinition",
      "gfmFootnoteCall",
      "gfmPotentialFootnoteCall",
    ],
  },
};

export const parseMarkdown = (source: string): Root =>
  fromMarkdown(source, {
    extensions: [gfm(), NO_FOOTNOTES],
    mdastExtensions: [gfmFromMarkdown()],
  });
