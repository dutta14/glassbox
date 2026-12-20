import { streamFor, type Prng } from "./prng.ts";
import { generateShapes, type ShapeId } from "./shapes.ts";
import {
  capitalise,
  countWords,
  paragraph,
  sentence,
  title,
  words,
} from "./text.ts";

/**
 * Pure, seeded corpus generation. No file system, no clock, no Math.random:
 * the same options give the same bytes, and nothing here reads anyone's notes.
 */

export interface CorpusOptions {
  seed: number;
  /** Ordinary notes. Hostile shapes and the three named documents are extra. */
  noteCount: number;
  meanWords: number;
  /** Links per 100 words in ordinary notes. */
  linkDensity: number;
  /** Deepest heading level used inside a note body (1 means only the title). */
  headingDepth: number;
  /** How many front matter variants are in play (1 to 6). */
  frontmatterVariety: number;
}

export const DEFAULT_CORPUS_OPTIONS: CorpusOptions = {
  seed: 20260301,
  noteCount: 5000,
  meanWords: 1200,
  linkDensity: 1.5,
  headingDepth: 3,
  frontmatterVariety: 6,
};

export interface CorpusFile {
  /** Relative, forward-slash path. */
  path: string;
  /** UTF-8 text. The file's bytes are `Buffer.from(content, "utf8")`. */
  content: string;
  /** Set on files that exist to exercise one hostile shape. */
  shape?: ShapeId;
}

export const LONG_DOCUMENT_WORDS = 20000;
export const OPEN_NOTE_WORDS = 5000;
export const HUB_LINKS = 500;
export const LONG_DOCUMENT_PATH = "long/long-document-20000.md";
export const OPEN_NOTE_PATH = "long/note-5000-words.md";
export const HUB_PATH = "hub/hub-500-links.md";

const pad = (value: number, width: number): string =>
  String(value).padStart(width, "0");

const slug = (value: string): string =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, "-");

const notePath = (index: number, noteTitle: string): string =>
  `notes/g${pad(index % 25, 2)}/${slug(noteTitle)}-${pad(index, 5)}.md`;

const isoDate = (rng: Prng): string =>
  `${rng.range(2012, 2025)}-${pad(rng.range(1, 12), 2)}-${pad(rng.range(1, 28), 2)}T${pad(rng.range(0, 23), 2)}:${pad(rng.range(0, 59), 2)}:00.000Z`;

const clampInt = (value: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, Math.floor(value)));

/** Titles for every ordinary note, drawn from a stream of their own. */
export const corpusTitles = (options: CorpusOptions): string[] => {
  const rng = streamFor(options.seed, "titles");
  return Array.from({ length: options.noteCount }, () => title(rng));
};

interface LinkContext {
  titles: readonly string[];
  index: number;
  density: number;
}

const linkTo = (rng: Prng, ctx: LinkContext): string => {
  let target = rng.int(ctx.titles.length);
  if (target === ctx.index) target = (target + 1) % ctx.titles.length;
  const name = ctx.titles[target] ?? "Untitled";
  const kind = rng.next();
  if (kind < 0.6) return `[[${name}]]`;
  if (kind < 0.75) return `[[${name}|${name.split(" ")[0]}]]`;
  if (kind < 0.85) return `[[${name}#${capitalise(title(rng))}]]`;
  return `[${name}](../g${pad(target % 25, 2)}/${slug(name)}-${pad(target, 5)}.md)`;
};

/** Exactly `count` words, as sentences, with links standing in for some. */
const prose = (rng: Prng, count: number, links: LinkContext | null): string => {
  const tokens = words(rng, count);
  if (links && links.titles.length > 1) {
    const p = links.density / 100;
    for (let i = 0; i < tokens.length; i++) {
      if (rng.chance(p)) tokens[i] = linkTo(rng, links);
    }
  }
  const out: string[] = [];
  let at = 0;
  while (at < tokens.length) {
    const len = Math.min(tokens.length - at, rng.range(6, 16));
    const part = tokens.slice(at, at + len);
    part[0] = capitalise(part[0] ?? "");
    part[part.length - 1] = `${part[part.length - 1]}.`;
    out.push(part.join(" "));
    at += len;
  }
  return out.join(" ");
};

const listBlock = (rng: Prng): string =>
  Array.from(
    { length: rng.range(3, 6) },
    () => `- ${sentence(rng, 3, 9)}`,
  ).join("\n");

const quoteBlock = (rng: Prng): string => `> ${sentence(rng, 8, 18)}`;

const codeBlock = (rng: Prng): string =>
  [
    "```",
    ...Array.from(
      { length: rng.range(3, 8) },
      () => `${words(rng, 1)[0]}(${words(rng, 2).join(", ")});`,
    ),
    "```",
  ].join("\n");

const frontMatter = (
  variant: number,
  noteTitle: string,
  index: number,
  rng: Prng,
): { head: string; h1: boolean } => {
  const tags = `[${words(rng, rng.range(1, 3)).join(", ")}]`;
  switch (variant) {
    case 0:
      return { head: "", h1: true };
    case 1:
      return { head: `---\ntitle: ${noteTitle}\n---\n\n`, h1: false };
    case 2:
      return {
        head: `---\ntitle: ${noteTitle}\ntags: ${tags}\n---\n\n`,
        h1: true,
      };
    case 3:
      return {
        head: `---\ntitle: ${noteTitle}\naliases:\n  - ${capitalise(words(rng, 1)[0] ?? "")}\ntags: ${tags}\n---\n\n`,
        h1: true,
      };
    case 4:
      return {
        head: `---\nid: bench-${pad(index, 5)}\ntitle: ${noteTitle}\ntags: ${tags}\ncreatedAt: ${isoDate(rng)}\nupdatedAt: ${isoDate(rng)}\n---\n\n`,
        h1: false,
      };
    default:
      return {
        head: `---\n# quoted on purpose\ntitle: "${noteTitle}: a note"\ntags: ${tags} # inline comment\n---\n\n`,
        h1: true,
      };
  }
};

const noteContent = (
  rng: Prng,
  options: CorpusOptions,
  titles: readonly string[],
  index: number,
): string => {
  const noteTitle = titles[index] ?? "Untitled";
  const variant = rng.int(clampInt(options.frontmatterVariety, 1, 6));
  const { head, h1 } = frontMatter(variant, noteTitle, index, rng);
  const target = Math.max(
    20,
    Math.round(options.meanWords * (0.4 + rng.next() * 1.2)),
  );
  const links: LinkContext = {
    titles,
    index,
    density: options.linkDensity,
  };

  const blocks: string[] = [];
  if (h1) blocks.push(`# ${noteTitle}`);
  let remaining = target;
  let sinceHeading = 0;
  while (remaining > 0) {
    if (options.headingDepth >= 2 && sinceHeading >= 3 && remaining > 40) {
      const level = rng.range(2, clampInt(options.headingDepth, 2, 6));
      const heading = title(rng);
      blocks.push(`${"#".repeat(level)} ${heading}`);
      remaining -= countWords(heading);
      sinceHeading = 0;
    }
    const roll = rng.next();
    if (roll < 0.08 && remaining > 30) {
      const block = listBlock(rng);
      blocks.push(block);
      remaining -= countWords(block);
    } else if (roll < 0.12 && remaining > 30) {
      const block = quoteBlock(rng);
      blocks.push(block);
      remaining -= countWords(block);
    } else if (roll < 0.14 && remaining > 30) {
      const block = codeBlock(rng);
      blocks.push(block);
      remaining -= countWords(block);
    } else {
      const size = Math.min(remaining, rng.range(40, 130));
      blocks.push(prose(rng, size, links));
      remaining -= size;
    }
    sinceHeading += 1;
  }
  return `${head}${blocks.join("\n\n")}\n`;
};

/** Ordinary notes, then (unless disabled) one or more files per hostile shape. */
export const generateCorpus = (
  options: CorpusOptions,
  { includeShapes = true }: { includeShapes?: boolean } = {},
): CorpusFile[] => {
  const titles = corpusTitles(options);
  const files: CorpusFile[] = [];
  for (let i = 0; i < options.noteCount; i++) {
    const rng = streamFor(options.seed, `note:${i}`);
    files.push({
      path: notePath(i, titles[i] ?? "untitled"),
      content: noteContent(rng, options, titles, i),
    });
  }
  if (includeShapes) files.push(...generateShapes(options.seed));
  return files;
};

const JAPANESE_PARAGRAPH =
  "今日は静かな朝で、窓の外では雨が降っていた。言葉を選びながら、ゆっくりと手紙の続きを書いた。変換候補の中から、いちばん近い漢字を選ぶ。";

const featureBlocks = (rng: Prng): string[] => {
  const rows = ["| Step | Name | Value |", "| --- | --- | --- |"];
  for (let i = 1; i <= 20; i++) {
    rows.push(`| ${i} | ${sentence(rng, 1, 2)} | ${rng.range(0, 9999)} |`);
  }
  return [
    JAPANESE_PARAGRAPH,
    rows.join("\n"),
    codeBlock(rng),
    listBlock(rng),
    quoteBlock(rng),
  ];
};

/**
 * One document of exactly `words` whitespace-separated words, with a Japanese
 * paragraph, a table, a fenced code block, a list and a quote spread through it.
 */
export const generateLongDocument = ({
  seed,
  words: target,
  path = LONG_DOCUMENT_PATH,
}: {
  seed: number;
  words: number;
  path?: string;
}): CorpusFile => {
  const rng = streamFor(seed, `long:${target}`);
  const docTitle = `${title(rng)} (${target} words)`;
  const head = `---\ntitle: ${docTitle}\n---\n\n# ${docTitle}`;
  const features = featureBlocks(rng);

  let remaining =
    target -
    countWords(head) -
    features.reduce((sum, block) => sum + countWords(block), 0);
  if (remaining < 0) throw new Error("word target too small for the features");

  const filler: string[] = [];
  let sinceHeading = 0;
  while (remaining > 0) {
    if (sinceHeading >= 4) {
      const heading = `## ${title(rng)}`;
      const cost = countWords(heading);
      if (cost < remaining) {
        filler.push(heading);
        remaining -= cost;
        sinceHeading = 0;
        continue;
      }
    }
    const size = Math.min(remaining, rng.range(60, 140));
    filler.push(prose(rng, size, null));
    remaining -= size;
    sinceHeading += 1;
  }

  // Features go at roughly the quarter points, so typing at the start, middle
  // and end of the document meets different content.
  const blocks = [...filler];
  features.forEach((block, i) => {
    const at = Math.floor(((i + 1) / (features.length + 1)) * blocks.length);
    blocks.splice(at + i, 0, block);
  });
  const content = `${head}\n\n${blocks.join("\n\n")}\n`;
  return { path, content };
};

/** One note holding exactly `links` wikilinks, spread over short sections. */
export const generateHubNote = ({
  seed,
  links = HUB_LINKS,
  titles,
}: {
  seed: number;
  links?: number;
  titles: readonly string[];
}): CorpusFile => {
  const rng = streamFor(seed, "hub");
  const pool = titles.length > 0 ? titles : ["Hub target"];
  const blocks = ["---\ntitle: Hub note\n---\n\n# Hub note"];
  let made = 0;
  let section = 1;
  while (made < links) {
    blocks.push(`## Section ${section}`);
    const lines: string[] = [];
    const inSection = Math.min(25, links - made);
    for (let i = 0; i < inSection; i++) {
      const target = pool[(made * 7 + i) % pool.length] ?? "Hub target";
      lines.push(`- ${sentence(rng, 2, 5)} [[${target}]]`);
      made += 1;
    }
    blocks.push(lines.join("\n"));
    blocks.push(paragraph(rng, 2));
    section += 1;
  }
  return { path: HUB_PATH, content: `${blocks.join("\n\n")}\n` };
};

export interface BenchCorpus {
  files: CorpusFile[];
  longDocumentPath: string;
  openNotePath: string;
  hubPath: string;
}

/**
 * The whole benchmark corpus: ordinary notes, hostile shapes, the 20,000-word
 * document, a 5,000-word note to open, and the 500-link hub note.
 */
export const generateBenchCorpus = (options: CorpusOptions): BenchCorpus => {
  const titles = corpusTitles(options);
  const files = generateCorpus(options);
  files.push(
    generateLongDocument({
      seed: options.seed,
      words: LONG_DOCUMENT_WORDS,
      path: LONG_DOCUMENT_PATH,
    }),
    generateLongDocument({
      seed: options.seed,
      words: OPEN_NOTE_WORDS,
      path: OPEN_NOTE_PATH,
    }),
    generateHubNote({ seed: options.seed, titles }),
  );
  return {
    files,
    longDocumentPath: LONG_DOCUMENT_PATH,
    openNotePath: OPEN_NOTE_PATH,
    hubPath: HUB_PATH,
  };
};
