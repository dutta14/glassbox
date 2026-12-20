import {
  formatCount,
  formatValue,
  NOT_EVALUATED,
  type Metric,
} from "../metrics.ts";
import { SECTION_HEADINGS } from "../report.ts";
import type { CandidatesReport } from "./cli.ts";
import { MIN_PARAPHRASE_GAIN, TAU_GRID } from "./decision.ts";

const value = (m: Metric | undefined): string => {
  if (!m) return NOT_EVALUATED;
  const v =
    m.value === NOT_EVALUATED
      ? NOT_EVALUATED
      : m.id === "mrr"
        ? formatValue(m.value)
        : `${(m.value * 100).toFixed(1)}%`;
  return `${v} (${formatCount(m.numerator)}/${m.denominator})`;
};

const cell = (text: string): string =>
  text.replace(/\s+/g, " ").trim().replace(/\|/g, "\\|");

/**
 * AI 02's section headings, then one section per candidate, the τ grid and
 * the Decision. Every number is a count over a stated denominator.
 */
export const renderCandidatesMarkdown = (r: CandidatesReport): string => {
  const metricIds: Metric["id"][] = [
    "recallAt5",
    "mrr",
    "falseAnswerRate",
    "falseRefusalRate",
    "ambiguousAnswered",
    "citationValidity",
    "supportedAnswers",
  ];
  const labelOf = (id: Metric["id"]) =>
    r.arms[0]?.metrics.find((m) => m.id === id)?.label ?? id;
  const metricTable = (ids: readonly Metric["id"][]) => [
    `| Candidate | ${ids.map(labelOf).join(" | ")} |`,
    `| --- | ${ids.map(() => "---").join(" | ")} |`,
    ...r.arms.map(
      (a) =>
        `| ${a.name} | ${ids.map((id) => value(a.metrics.find((m) => m.id === id))).join(" | ")} |`,
    ),
  ];
  const labels = [
    ...new Set(r.arms.flatMap((a) => a.cases.map((c) => c.label))),
  ].filter((l): l is string => l !== null);

  const lines = [
    ...(r.banner ? [r.banner, ""] : []),
    `# Retrieval candidates (AI 05): ${r.embedder.id} at ${r.app.commit}, dev`,
    "",
    `Generated ${r.generatedAt}. Decision: **${r.outcome.verdict}**.`,
    "",
    "Every candidate is compared with the TF-IDF arm of the same run, over the same notes, cases, fixed now, rank depth and judgments. There is no composite score.",
    "",
    `## ${SECTION_HEADINGS[0]}`,
    "",
    `- App commit: \`${r.app.commit}\`; engine tree \`${r.app.engineTree}\`; engine working tree ${r.app.engineClean === null ? "unknown" : r.app.engineClean ? "clean" : "**modified**"}.`,
    `- Corpus checksum \`${r.corpus.checksum}\`; ${r.corpus.notes} notes; ${r.corpus.cases} dev cases; fixed now ${r.corpus.now}.`,
    `- Embedder: \`${r.embedder.id}\` (${r.embedder.kind}); ${r.embedder.passages} passages and ${r.embedder.queries} query texts embedded twice in ${r.embedder.prepareMs.join(" ms and ")} ms; vector checksum \`${r.embedder.vectorChecksum}\` (both runs identical).`,
    `- Runtime: ${
      Object.keys(r.embedder.runtime).length > 0
        ? Object.entries(r.embedder.runtime)
            .map(([k, v]) => `${k} ${v}`)
            .join(", ")
        : "none (pure TypeScript)"
    }.`,
    `- Licences: ${r.embedder.licence}`,
    `- Policies: ${[...new Set(r.arms.flatMap((a) => a.policies))].join(", ")}; RRF k ${r.rrf.k}, depth ${r.rrf.depth}; τ ${r.tau.chosen}.`,
    "",
    `## ${SECTION_HEADINGS[1]}`,
    "",
    ...metricTable(["recallAt5", "mrr"]),
    "",
    "Paraphrase slice (answerable paraphrase cases), Recall@5 with Wilson 95% intervals:",
    "",
    "| Candidate | TF-IDF | Candidate | Gain | Gained | Lost |",
    "| --- | --- | --- | --- | --- | --- |",
    ...r.arms
      .filter((a) => a.paraphrase)
      .map((a) => {
        const p = a.paraphrase;
        if (!p) return "";
        const iv = (x: { low: number; high: number }) =>
          `[${(x.low * 100).toFixed(1)}%, ${(x.high * 100).toFixed(1)}%]`;
        return `| ${a.name} | ${p.baseline.hits}/${p.baseline.n} ${iv(p.baseline.interval)} | ${p.candidate.hits}/${p.candidate.n} ${iv(p.candidate.interval)} | ${(p.gain * 100).toFixed(1)} pp | ${p.gained.join(" ") || "none"} | ${p.lost.join(" ") || "none"} |`;
      }),
    "",
    `## ${SECTION_HEADINGS[2]}`,
    "",
    ...metricTable(metricIds.slice(2)),
    "",
    "| Label | " + r.arms.map((a) => a.name).join(" | ") + " |",
    "| --- | " + r.arms.map(() => "---").join(" | ") + " |",
    ...labels.map(
      (l) =>
        `| ${l} | ${r.arms.map((a) => a.cases.filter((c) => c.label === l).length).join(" | ")} |`,
    ),
    "",
    ...r.arms.flatMap((a) => [
      `## Candidate: ${a.name}`,
      "",
      `${a.description}. Policies: ${a.policies.join(", ")}. Double run ${a.deterministic ? "identical" : "**differed**"}.`,
      "",
      ...(a.checks
        ? [
            "| Gate | Verdict | Blocks | Detail | Cases |",
            "| --- | --- | --- | --- | --- |",
            ...a.checks.map(
              (c) =>
                `| ${c.id} ${cell(c.label)} | ${c.verdict} | ${c.blocks ? "yes" : "no (reported)"} | ${cell(c.detail)} | ${c.caseIds.join(" ") || "none"} |`,
            ),
          ]
        : ["The comparator arm. Every other candidate is judged against it."]),
      "",
    ]),
    "## τ grid",
    "",
    `D6 step 1, as written: the highest τ in {${TAU_GRID.join(", ")}} at which hybrid has zero new false answers on dev. ${r.tau.qualified ? `Highest qualifying: ${r.tau.chosen}` : "None qualified, so τ = 0.5 and G2 fails"}; lowest qualifying: ${r.tau.lowestQualifying ?? "none"}. Used: **${r.tau.chosen}** (${r.tau.source === "flag" ? "--tau" : "grid rule"}).`,
    "",
    "| τ | Dense Recall@5 | Dense paraphrase | Dense new false answers | Hybrid Recall@5 | Hybrid paraphrase | Hybrid new false answers | Hybrid new grade-0 | Hybrid G1–G6 |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...r.grid.map(
      (g) =>
        `| ${g.tau} | ${g.dense.recallAt5} | ${g.dense.paraphrase} | ${g.dense.newFalseAnswers} | ${g.hybrid.recallAt5} | ${g.hybrid.paraphrase} | ${g.hybrid.newFalseAnswers} | ${g.hybrid.newWrong} | ${["G1", "G2", "G3", "G4", "G5", "G6"].map((id) => `${id} ${g.hybrid.checks[id] ?? NOT_EVALUATED}`).join(", ")} |`,
    ),
    "",
    "## Decision",
    "",
    `**${r.outcome.verdict}.** Hybrid is the selected candidate (the only one that could ship); it needs G1–G6 to pass, with G1 a paraphrase Recall@5 gain of at least ${MIN_PARAPHRASE_GAIN * 100} points. If BM25 alone meets G1–G5, the outcome is no-go for dense.`,
    "",
    ...r.outcome.reasons.map((reason) => `- ${cell(reason)}`),
    "",
    `## ${SECTION_HEADINGS[3]}`,
    "",
    ...r.limitations.map((l) => `- ${l}`),
    "",
    `## ${SECTION_HEADINGS[4]}`,
    "",
    "```sh",
    `git checkout ${r.app.commit}`,
    "npm ci",
    r.command,
    "```",
    "",
    `Runner: ${r.runner.repeats} in-process runs per candidate; rank depth ${r.runner.rankDepth}; Node ${r.runner.node} on ${r.runner.platform}/${r.runner.arch}; TZ ${r.runner.timezone}.`,
    "",
  ];
  return lines.join("\n");
};
