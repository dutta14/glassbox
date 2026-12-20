import type { CaseResult } from "./evaluate.ts";
import type { GateResult } from "./gate.ts";
import {
  formatCount,
  formatValue,
  NOT_EVALUATED,
  type CategoryBreakdown,
  type Metric,
} from "./metrics.ts";
import type { Category, Partition } from "./schema.ts";
import { FAILURE_LABELS, type FailureLabel } from "./taxonomy.ts";

export const REPORT_KIND = "glassbox-retrieval-eval";

/** Exactly these, in this order (contract decision 10). */
export const SECTION_HEADINGS = [
  "Corpus and revision",
  "Ranking quality",
  "Answer and refusal errors",
  "Known limitations",
  "Reproduce this run",
] as const;

export interface JudgmentStatus {
  total: number;
  adjudicated: number;
  disputedCaseIds: string[];
  /** Selected passages in this run with no judgment at all. */
  unjudgedCaseIds: string[];
  line: string;
}

export interface RetrievalReport {
  schemaVersion: 1;
  kind: typeof REPORT_KIND;
  generatedAt: string;
  partition: Partition;
  command: string;
  app: {
    commit: string;
    /** `git rev-parse HEAD:src/engine`, so a report pins the engine bytes. */
    engineTree: string;
    /** False when src/engine or src/types.ts had uncommitted changes. */
    engineClean: boolean | null;
  };
  adapter: { name: string; revision: string; description: string };
  corpus: {
    name: string;
    version: string;
    language: string;
    checksum: string;
    files: number;
    notes: number;
    cases: number;
    casesByCategory: Record<Category, number>;
    now: string;
    timezone: string;
  };
  runner: {
    repeats: number;
    seeds: number[] | null;
    rankDepth: number;
    deterministic: boolean;
    node: string;
    platform: string;
    arch: string;
    timezone: string;
  };
  comparator: { path: string; revision: string; generatedAt: string } | null;
  metrics: Metric[];
  categories: CategoryBreakdown[];
  failures: Record<FailureLabel, number>;
  passes: number;
  judgments: JudgmentStatus;
  gate: GateResult;
  limitations: string[];
  cases: CaseResult[];
}

export const failureCounts = (
  cases: readonly CaseResult[],
): Record<FailureLabel, number> => {
  const counts = Object.fromEntries(
    FAILURE_LABELS.map((l) => [l, 0]),
  ) as Record<FailureLabel, number>;
  for (const c of cases) if (c.label) counts[c.label] += 1;
  return counts;
};

/** One case moves a rate over n cases by 100/n points. */
export const sampleSizeLine = (n: number, partition: Partition): string =>
  n === 0
    ? `No ${partition} cases were evaluated.`
    : `${n} ${partition === "heldout" ? "held-out" : "development"} cases: one case moves a rate over all of them by ${(100 / n).toFixed(1)} points, and a category rate by more. Differences of a case or two are noise, not evidence.`;

const pct = (value: Metric["value"]): string =>
  value === NOT_EVALUATED ? NOT_EVALUATED : `${(value * 100).toFixed(1)}%`;

const metricValue = (m: Metric): string =>
  m.id === "mrr" ? formatValue(m.value) : pct(m.value);

const comparisonCell = (m: Metric): string => {
  if (!m.comparison) return "no comparator";
  const c = m.comparison;
  const v = m.id === "mrr" ? formatValue(c.value) : pct(c.value);
  return `${v} (${formatCount(c.numerator)}/${c.denominator}) at ${c.revision}`;
};

const metricTable = (metrics: readonly Metric[]): string[] => [
  "| Metric | Value | Numerator / denominator | Direction | Counted over | Comparator |",
  "| --- | --- | --- | --- | --- | --- |",
  ...metrics.map(
    (m) =>
      `| ${m.label} | ${metricValue(m)} | ${formatCount(m.numerator)} / ${m.denominator} | ${m.direction} | ${m.eligibility} | ${comparisonCell(m)} |`,
  ),
];

const categoryTable = (
  categories: readonly CategoryBreakdown[],
  ids: readonly Metric["id"][],
): string[] => {
  const labels = ids.map(
    (id) => categories[0]?.metrics.find((m) => m.id === id)?.label ?? id,
  );
  return [
    `| Category | Cases | ${labels.join(" | ")} |`,
    `| --- | --- | ${labels.map(() => "---").join(" | ")} |`,
    ...categories.map((cat) => {
      const cells = ids.map((id) => {
        const m = cat.metrics.find((x) => x.id === id);
        return m
          ? `${metricValue(m)} (${formatCount(m.numerator)}/${m.denominator})`
          : NOT_EVALUATED;
      });
      return `| ${cat.category} | ${cat.cases} | ${cells.join(" | ")} |`;
    }),
  ];
};

/** Escape a synthetic quote for a table cell and keep it short. */
const cell = (text: string, max = 80): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  const cut = flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
  return cut.replace(/\|/g, "\\|");
};

const answerCell = (c: CaseResult): string =>
  c.selected
    ? `${c.selected.key} (grade ${c.selected.grade})`
    : c.listed.length > 0
      ? `list of ${c.listed.length}: ${c.listed.map((l) => `${l.noteId} (${l.grade})`).join(", ")}`
      : "refused";

const answerQuote = (c: CaseResult): string =>
  c.selected ? c.selected.quote : c.listed.map((l) => l.quote).join("; ");

const caseTable = (cases: readonly CaseResult[]): string[] => [
  "| Case | Category | Label | Selected | Valid citation | Support | Reason |",
  "| --- | --- | --- | --- | --- | --- | --- |",
  ...cases.map(
    (c) =>
      `| ${c.id} | ${c.category} | ${c.label ?? "Pass"} | ${cell(answerCell(c), 120)} | ${c.citation ? (c.citation.valid ? "yes" : `no: ${c.citation.problem ?? ""}`) : "n/a"} | ${c.support}${c.draftSupport ? ` (draft: ${c.draftSupport})` : ""} | ${cell(c.reason, 120)} |`,
  ),
];

export const renderMarkdown = (r: RetrievalReport): string => {
  const rankIds = ["recallAt5", "mrr"] as const;
  const errorIds = [
    "falseAnswerRate",
    "falseRefusalRate",
    "ambiguousAnswered",
    "citationValidity",
    "supportedAnswers",
  ] as const;
  const pick = (ids: readonly Metric["id"][]) =>
    r.metrics.filter((m) => ids.includes(m.id));
  const failing = r.cases.filter((c) => c.label !== null);
  const wrongQuotes = r.cases.filter(
    (c) => c.label === "Wrong selected passage" && c.answerKey !== null,
  );

  const lines = [
    `# Retrieval evaluation: ${r.adapter.name} at ${r.app.commit}, ${r.partition}`,
    "",
    `Generated ${r.generatedAt}. ${r.gate.summary}.`,
    "",
    "This is a measurement, not a claim that retrieval is accurate. There is no composite score.",
    "",
    `## ${SECTION_HEADINGS[0]}`,
    "",
    `- App commit: \`${r.app.commit}\`; engine tree \`${r.app.engineTree}\`; engine working tree ${r.app.engineClean === null ? "unknown" : r.app.engineClean ? "clean" : "**modified**"}.`,
    `- Adapter: ${r.adapter.name} (revision ${r.adapter.revision}). ${r.adapter.description}.`,
    `- Corpus: ${r.corpus.name} ${r.corpus.version} (${r.corpus.language}), ${r.corpus.notes} notes, ${r.corpus.files} files, checksum \`${r.corpus.checksum}\`.`,
    `- Partition: ${r.partition}, ${r.corpus.cases} cases: ${Object.entries(
      r.corpus.casesByCategory,
    )
      .map(([k, v]) => `${k} ${v}`)
      .join(", ")}.`,
    `- Fixed now: ${r.corpus.now} (${r.corpus.timezone}). Every run treats this instant as the present.`,
    `- Comparator: ${r.comparator ? `\`${r.comparator.path}\` (${r.comparator.revision}, generated ${r.comparator.generatedAt})` : "none"}.`,
    "",
    `## ${SECTION_HEADINGS[1]}`,
    "",
    "A grade-2 note directly answers the question. Ranks count notes, after de-duplicating the ranked passages by note.",
    "",
    ...metricTable(pick([...rankIds])),
    "",
    ...categoryTable(r.categories, [...rankIds]),
    "",
    `## ${SECTION_HEADINGS[2]}`,
    "",
    "A valid citation means the note exists and the quote is verbatim. It never means the passage supports the answer; only an adjudicated human label does.",
    "",
    ...metricTable(pick([...errorIds])),
    "",
    ...categoryTable(r.categories, ["falseAnswerRate", "falseRefusalRate"]),
    "",
    "### Failure taxonomy",
    "",
    "| Label | Cases |",
    "| --- | --- |",
    ...FAILURE_LABELS.map((l) => `| ${l} | ${r.failures[l]} |`),
    `| Pass | ${r.passes} |`,
    "",
    "### Gate",
    "",
    "| Row | Verdict | Reason | Cases |",
    "| --- | --- | --- | --- |",
    ...r.gate.rows.map(
      (g) =>
        `| ${g.label} | ${g.verdict} | ${cell(g.reason, 140)} | ${g.caseIds.join(" ") || "none"} |`,
    ),
    "",
    "### Cases that did not pass",
    "",
    ...(failing.length === 0 ? ["None."] : caseTable(failing)),
    "",
    "### Wrong selected passages, quoted",
    "",
    "Quotes come from the synthetic fixtures only.",
    "",
    ...(wrongQuotes.length === 0
      ? ["None."]
      : [
          "| Case | Selected | Quote |",
          "| --- | --- | --- |",
          ...wrongQuotes.map(
            (c) =>
              `| ${c.id} | ${cell(c.answerKey ?? "")} | ${cell(answerQuote(c))} |`,
          ),
        ]),
    "",
    `## ${SECTION_HEADINGS[3]}`,
    "",
    ...r.limitations.map((l) => `- ${l}`),
    "",
    `## ${SECTION_HEADINGS[4]}`,
    "",
    "```sh",
    "git checkout " + r.app.commit,
    "npm ci",
    r.command,
    "```",
    "",
    `Runner: ${r.runner.repeats} in-process runs compared for identical results (${r.runner.deterministic ? "identical" : "**differed**"}); seeds ${r.runner.seeds === null ? "none (deterministic adapter)" : r.runner.seeds.join(", ")}; rank depth ${r.runner.rankDepth}; Node ${r.runner.node} on ${r.runner.platform}/${r.runner.arch}; TZ ${r.runner.timezone}.`,
    "",
  ];
  return lines.join("\n");
};
