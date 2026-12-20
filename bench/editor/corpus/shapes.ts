import type { CorpusFile } from "./generate.ts";
import { streamFor, type Prng } from "./prng.ts";
import { paragraph, sentence } from "./text.ts";

/**
 * Every hostile shape the editor lane will meet, labelled so a failure names
 * the shape rather than "the corpus".
 */
export const HOSTILE_SHAPES = [
  { id: "crlf", description: "CRLF line endings throughout" },
  { id: "bom", description: "UTF-8 byte order mark before the front matter" },
  {
    id: "yaml-comment",
    description: "YAML comments inside and beside the front matter",
  },
  { id: "long-line", description: "One unbroken line of 60,000 characters" },
  { id: "deep-nesting", description: "A list nested 32 levels deep" },
  { id: "table-1000-rows", description: "A Markdown table of 1,000 rows" },
  {
    id: "duplicate-filename",
    description: "The same filename in two different folders",
  },
  {
    id: "near-duplicate-title",
    description: "Titles that differ only by case or spacing",
  },
  { id: "cjk-ja", description: "Japanese text without word spaces" },
  { id: "cjk-zh", description: "Chinese text without word spaces" },
  { id: "cjk-ko", description: "Korean Hangul text" },
  { id: "arabic", description: "Right-to-left Arabic text" },
  {
    id: "emoji-heavy",
    description: "Emoji, including joined and skin-tone sequences",
  },
] as const;

export type ShapeId = (typeof HOSTILE_SHAPES)[number]["id"];

export const SHAPE_IDS: readonly ShapeId[] = HOSTILE_SHAPES.map((s) => s.id);

const shaped = (shape: ShapeId, path: string, content: string): CorpusFile => ({
  path,
  content,
  shape,
});

const front = (title: string): string => `---\ntitle: ${title}\n---\n\n`;

const JA = [
  "今日は静かな朝で、窓の外では雨が降っていた。",
  "言葉を選びながら、ゆっくりと手紙の続きを書いた。",
  "変換候補の中から、いちばん近い漢字を選ぶ。",
  "長い文章でも、入力は途切れずに続かなければならない。",
];
const ZH = [
  "今天早上很安静，窗外下着小雨。",
  "我一边挑选词语，一边慢慢地写完这封信。",
  "从候选词里选出最接近的那一个汉字。",
  "即使是很长的文章，输入也不应该中断。",
];
const KO = [
  "오늘 아침은 조용했고 창밖에는 비가 내리고 있었다.",
  "단어를 고르며 천천히 편지의 나머지를 써 내려갔다.",
  "조합 중인 글자는 줄이 바뀌어도 끊기지 않아야 한다.",
  "긴 문장이라도 입력은 멈추지 않고 이어져야 한다.",
];
const AR = [
  "كان الصباح هادئا والمطر يتساقط خارج النافذة.",
  "اخترت كلماتي ببطء وأكملت كتابة الرسالة.",
  "يجب ألا تضيع أي حروف أثناء الكتابة الطويلة.",
  "النص من اليمين إلى اليسار ويحتوي على أرقام 123 وكلمات latin.",
];
const EMOJI = [
  "📝",
  "🌧️",
  "👩🏽‍💻",
  "👨‍👩‍👧‍👦",
  "🇯🇵",
  "✅",
  "🧪",
  "🎹",
  "🌱",
  "🔥",
  "1️⃣",
  "🏳️‍🌈",
];

const repeatLines = (lines: readonly string[], count: number): string => {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    out.push(lines[i % lines.length] ?? "");
    if (i % 4 === 3) out.push("");
  }
  return out.join("\n");
};

const nested = (depth: number, rng: Prng): string => {
  const out: string[] = [];
  for (let level = 0; level < depth; level++) {
    out.push(`${"  ".repeat(level)}- ${sentence(rng, 3, 6)}`);
  }
  return out.join("\n");
};

const table = (rows: number, rng: Prng): string => {
  const out = ["| Row | Name | Value | Note |", "| --- | --- | --- | --- |"];
  for (let i = 1; i <= rows; i++) {
    out.push(
      `| ${i} | ${sentence(rng, 1, 2)} | ${rng.range(0, 99999)} | ${sentence(rng, 2, 4)} |`,
    );
  }
  return out.join("\n");
};

/** One or more labelled files for each shape. Deterministic for a seed. */
export const generateShapes = (seed: number): CorpusFile[] => {
  const rng = streamFor(seed, "shapes");
  const files: CorpusFile[] = [];

  const crlfBody = [
    "---",
    "title: Windows line endings",
    "---",
    "",
    "# Windows line endings",
    "",
    paragraph(rng, 3),
    "",
    paragraph(rng, 3),
    "",
  ].join("\r\n");
  files.push(shaped("crlf", "shapes/crlf.md", crlfBody));

  files.push(
    shaped(
      "bom",
      "shapes/bom.md",
      `\uFEFF${front("Byte order mark")}# Byte order mark\n\n${paragraph(rng, 3)}\n`,
    ),
  );

  files.push(
    shaped(
      "yaml-comment",
      "shapes/yaml-comment.md",
      [
        "---",
        "# a comment above the first key",
        "title: Commented front matter # trailing comment",
        "tags: [alpha, beta] # inline comment",
        "# a comment between keys",
        "aliases:",
        "  - Commented alias # on a list item",
        "---",
        "",
        "# Commented front matter",
        "",
        paragraph(rng, 2),
        "",
      ].join("\n"),
    ),
  );

  const longLine = Array.from({ length: 9000 }, () => sentence(rng, 1, 1))
    .join(" ")
    .slice(0, 60000);
  files.push(
    shaped(
      "long-line",
      "shapes/long-line.md",
      `${front("A very long line")}${longLine}\n`,
    ),
  );

  files.push(
    shaped(
      "deep-nesting",
      "shapes/deep-nesting.md",
      `${front("Deeply nested list")}${nested(32, rng)}\n`,
    ),
  );

  files.push(
    shaped(
      "table-1000-rows",
      "shapes/table-1000-rows.md",
      `${front("A thousand-row table")}${table(1000, rng)}\n`,
    ),
  );

  files.push(
    shaped(
      "duplicate-filename",
      "shapes/one/duplicate.md",
      `${front("Duplicate filename one")}${paragraph(rng, 2)}\n`,
    ),
    shaped(
      "duplicate-filename",
      "shapes/two/duplicate.md",
      `${front("Duplicate filename two")}${paragraph(rng, 2)}\n`,
    ),
  );

  files.push(
    shaped(
      "near-duplicate-title",
      "shapes/near-duplicate-a.md",
      `${front("Project Plan")}${paragraph(rng, 2)}\n`,
    ),
    shaped(
      "near-duplicate-title",
      "shapes/near-duplicate-b.md",
      `${front("Project plan")}${paragraph(rng, 2)}\n`,
    ),
    shaped(
      "near-duplicate-title",
      "shapes/near-duplicate-c.md",
      `${front("Project  Plan ")}${paragraph(rng, 2)}\n`,
    ),
  );

  files.push(
    shaped(
      "cjk-ja",
      "shapes/cjk-ja.md",
      `${front("日本語の段落")}${repeatLines(JA, 24)}\n`,
    ),
    shaped(
      "cjk-zh",
      "shapes/cjk-zh.md",
      `${front("中文段落")}${repeatLines(ZH, 24)}\n`,
    ),
    shaped(
      "cjk-ko",
      "shapes/cjk-ko.md",
      `${front("한국어 문단")}${repeatLines(KO, 24)}\n`,
    ),
    shaped(
      "arabic",
      "shapes/arabic.md",
      `${front("فقرة عربية")}${repeatLines(AR, 24)}\n`,
    ),
  );

  const emoji: string[] = [];
  for (let i = 0; i < 40; i++) {
    const row: string[] = [];
    for (let j = 0; j < 12; j++) row.push(rng.pick(EMOJI));
    emoji.push(row.join(" "));
  }
  files.push(
    shaped(
      "emoji-heavy",
      "shapes/emoji-heavy.md",
      `${front("Emoji everywhere")}${emoji.join("\n")}\n`,
    ),
  );

  return files;
};
