// Contract: specs/roadmap-architecture/editor-03-document-index.md (Validation, R1)
// Shared by the scanner's tests and the renderer parity test, so the
// headings the index records and the headings the reader shows cannot drift.

export interface HeadingFixture {
  name: string;
  text: string;
  /** Top-level headings as [level, text]. */
  headings: [number, string][];
  /** The renderer is not asked: its parser has no front matter rule. */
  frontMatter?: true;
}

export const HEADING_FIXTURES: HeadingFixture[] = [
  {
    name: "ATX levels 1-6",
    text: "# One\n## Two\n### Three\n#### Four\n##### Five\n###### Six\n####### Seven",
    headings: [
      [1, "One"],
      [2, "Two"],
      [3, "Three"],
      [4, "Four"],
      [5, "Five"],
      [6, "Six"],
    ],
  },
  {
    name: "closing hashes",
    text: "# Title ##\n## Sub #####   \n### Keep #hash",
    headings: [
      [1, "Title"],
      [2, "Sub"],
      [3, "Keep #hash"],
    ],
  },
  {
    name: "setext = and -",
    text: "Big\n===\n\nSmall\n---\n",
    headings: [
      [1, "Big"],
      [2, "Small"],
    ],
  },
  {
    name: "front matter decoy",
    text: "---\ntitle: x\n# not a heading\n---\n# Real",
    headings: [[1, "Real"]],
    frontMatter: true,
  },
  {
    name: "backtick fence decoy",
    text: "```\n# no\n```\n# yes",
    headings: [[1, "yes"]],
  },
  {
    name: "tilde fence with a longer closing fence",
    text: "~~~md\n# no\n~~~~~\n## yes",
    headings: [[2, "yes"]],
  },
  {
    name: "unclosed fence runs to the end",
    text: "# before\n```\n# no",
    headings: [[1, "before"]],
  },
  {
    name: "indented code decoy",
    text: "    # no\n\n# yes",
    headings: [[1, "yes"]],
  },
  {
    name: "blockquote decoy",
    text: "> # quoted\n> still\n\n# out",
    headings: [[1, "out"]],
  },
  {
    name: "lazy quote continuation is not setext",
    text: "> quote\nlazy\n===\n\n# after",
    headings: [[1, "after"]],
  },
  {
    name: "list item decoy",
    text: "- # in item\n\n# out",
    headings: [[1, "out"]],
  },
  {
    name: "list continuation decoy",
    text: "1. item\n\n   # continued\n\n# out",
    headings: [[1, "out"]],
  },
  {
    name: "single-line HTML block decoy",
    text: "<div># no</div>\n\n# yes",
    headings: [[1, "yes"]],
  },
  {
    name: "multi-line HTML block decoy",
    text: "<div>\n# no\n</div>\n\n# yes",
    headings: [[1, "yes"]],
  },
  {
    name: "HTML comment block decoy",
    text: "<!--\n# no\n-->\n# yes",
    headings: [[1, "yes"]],
  },
  {
    name: "empty headings",
    text: "#\n## \n### ###\n# x",
    headings: [
      [1, ""],
      [2, ""],
      [3, ""],
      [1, "x"],
    ],
  },
  {
    name: "inline markup is flattened",
    text: "# A *b* `c` [d](e.md) &amp; f",
    headings: [[1, "A b c d & f"]],
  },
  {
    name: "CRLF",
    text: "# One\r\n\r\nTwo\r\n---\r\n",
    headings: [
      [1, "One"],
      [2, "Two"],
    ],
  },
  {
    name: "no space after the hashes is not a heading",
    text: "#tag\n# yes",
    headings: [[1, "yes"]],
  },
];
