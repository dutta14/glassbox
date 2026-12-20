import type {
  A11yRow,
  BenchReport,
  BudgetResult,
  InputMethodResult,
  ManualPass,
} from "./types.ts";

/**
 * The honest-claims rule, printed in every report's Known limitations.
 */
export const CLAIMS_RULE =
  'Honest-claims rule: "Obsidian-grade for writing" may appear in public material only after Editor 10 passes, with the corpus, machine and budgets attached. Until then use measured statements such as "p95 keystroke latency of N ms on the reference machine", quoting the number, tier and machine from a report. Anything marked Not measured is not a claim.';

/** The fixed section headings, in order. Tests pin them. */
export const SECTION_HEADINGS = [
  "Corpus and revision",
  "Budgets",
  "Input methods",
  "Accessibility",
  "Checklist status",
  "Known limitations",
  "Reproduce this run",
] as const;

const ms = (n: number | null | undefined): string =>
  n === null || n === undefined ? "n/a" : `${n.toFixed(1)}`;

const cell = (text: string): string =>
  text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

const table = (header: string[], rows: string[][]): string[] => [
  `| ${header.join(" | ")} |`,
  `| ${header.map(() => "---").join(" | ")} |`,
  ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`),
];

const manualText = (m: ManualPass | null): string =>
  !m
    ? "n/a"
    : m.status === "Not tested"
      ? "Not tested"
      : `${m.status}: ${m.tester ?? "unknown"}, ${m.tool ?? "unknown"}, ${m.date ?? "undated"}`;

const verdictCell = (b: BudgetResult): string =>
  b.verdict === "Not measured"
    ? `Not measured: ${b.reason ?? "no reason recorded"}`
    : b.verdict === "Fail"
      ? `Fail: ${b.reason ?? ""}`
      : "Pass";

const budgetRows = (report: BenchReport): string[][] =>
  report.budgets.map((b) => [
    b.id,
    b.name,
    b.budget,
    b.stats ? ms(b.stats.p50) : "n/a",
    b.stats ? ms(b.stats.p95) : "n/a",
    b.stats ? ms(b.stats.p99) : "n/a",
    b.runs > 0 ? String(b.runs) : "0",
    verdictCell(b),
  ]);

const breakdownLines = (budgets: readonly BudgetResult[]): string[] => {
  const lines: string[] = [];
  for (const b of budgets) {
    if (b.breakdown.length === 0 && !b.runP95 && b.notes.length === 0) {
      continue;
    }
    lines.push("", `**${b.id} detail**`, "");
    lines.push(`Markers: start = ${b.markers.start}; end = ${b.markers.end}.`);
    if (b.samplesPerRun !== null) {
      lines.push(`Samples per run: ${b.samplesPerRun}.`);
    }
    if (b.runP95) {
      lines.push(
        `Per-run p95 across ${b.runP95.count} runs: min ${ms(b.runP95.min)}, mean ${ms(b.runP95.mean)}, max ${ms(b.runP95.max)}, variance ${b.runP95.variance.toFixed(2)}, stdev ${ms(b.runP95.stdev)} ms.`,
      );
    }
    if (b.breakdown.length > 0) {
      lines.push(
        "",
        ...table(
          ["Position", "Runs", "p50 ms", "p95 ms", "p99 ms"],
          b.breakdown.map((x) => [
            x.label,
            String(x.runs),
            ms(x.stats.p50),
            ms(x.stats.p95),
            ms(x.stats.p99),
          ]),
        ),
      );
    }
    for (const note of b.notes) lines.push("", `- ${note}`);
  }
  return lines;
};

const inputRows = (rows: readonly InputMethodResult[]): string[][] =>
  rows.map((r) => [
    r.name,
    r.verdict === "Not measured"
      ? `Not measured: ${r.reason ?? "no reason recorded"}`
      : r.verdict === "Fail"
        ? `Fail: ${r.reason ?? ""}`
        : "Pass",
    manualText(r.manual),
  ]);

const a11yRows = (rows: readonly A11yRow[]): string[][] =>
  rows.map((r) => [
    r.requirement,
    r.method,
    r.status === "Not measured" || r.status === "Fail"
      ? `${r.status}: ${r.detail}`
      : r.status === "Not tested"
        ? "Not tested"
        : `Pass${r.detail ? `: ${r.detail}` : ""}`,
    manualText(r.manual),
  ]);

export const renderMarkdown = (report: BenchReport): string => {
  const out: string[] = [];
  const { machine, browser, app } = report;
  out.push(
    "# Writing-quality report",
    "",
    `Tier: ${report.tier} · Subject: ${app.subject} · Generated: ${report.generatedAt}`,
    "",
    `**${report.gate.summary}**`,
    "",
  );
  if (!machine.referenceMachine) {
    out.push(
      "> This run was not made on the designated reference machine. Its numbers describe this machine only and are not evidence that the reference-machine budgets hold.",
      "",
    );
  }
  if (report.tier === "smoke") {
    out.push(
      "> Smoke tier: a small corpus and small samples, for catching regressions on a shared runner. It never claims an absolute budget pass.",
      "",
    );
  }

  out.push("## Corpus and revision", "");
  out.push(
    ...table(
      ["Item", "Value"],
      [
        [
          "Commit",
          `${app.commit}${app.appTreeClean ? "" : " (app files differ from this commit)"}${app.ignoredChanges.map((c) => `; ignored: ${c}`).join("")}`,
        ],
        ["Served build", app.servedBuild],
        ["Corpus seed", String(report.corpus.options.seed)],
        ["Corpus checksum (sha256)", report.corpus.checksum],
        [
          "Corpus size",
          `${report.corpus.noteCount} notes, ${report.corpus.fileCount} files incl. hostile shapes`,
        ],
        ["Hostile shapes", report.corpus.shapes.join(", ")],
        [
          "Browser",
          `${browser.name} ${browser.version} (${browser.channel}, ${browser.headless ? "headless" : "headed"})`,
        ],
        [
          "Machine",
          `${machine.cpuModel}, ${machine.cores} cores, ${machine.memoryGiB} GiB, ${machine.os} ${machine.arch}`,
        ],
        [
          "Reference machine",
          machine.referenceMachine ? "Yes (asserted by the operator)" : "No",
        ],
        ["Node", report.node],
        [
          "Sample sizes",
          `P1 ${report.sampleSizes.p1FullRunsPerPosition} run(s) × 3 positions × ${report.sampleSizes.p1Keystrokes} keystrokes over the whole corpus; P1-small ${report.sampleSizes.p1RunsPerPosition} runs × 3 positions over ${report.sampleSizes.p1SmallLibraryNotes} notes (${report.sampleSizes.p1WarmupKeystrokes} warm-up keystrokes, ${report.sampleSizes.p1KeyDelayMs} ms apart); P2 ${report.sampleSizes.p2Runs} runs; P3 ${report.sampleSizes.p3Runs} runs over ${report.sampleSizes.p3NoteCount} notes`,
        ],
        [
          "Compared with",
          report.comparator
            ? `${report.comparator.file} (commit ${report.comparator.commit ?? "unknown"}, ${report.comparator.tier})`
            : "No comparator",
        ],
      ],
    ),
    "",
    report.corpus.description,
    "",
  );

  out.push("## Budgets", "");
  out.push(
    ...table(
      [
        "ID",
        "Budget",
        "Threshold",
        "p50 ms",
        "p95 ms",
        "p99 ms",
        "Runs",
        "Verdict",
      ],
      budgetRows(report),
    ),
  );
  out.push(...breakdownLines(report.budgets));
  if (report.bundle) {
    const b = report.bundle;
    out.push(
      "",
      `**P7 initial-route size**: ${b.totalGzipBytes} B gzip (${b.jsGzipBytes} B script, ${b.cssGzipBytes} B styles)${
        b.comparator
          ? `; baseline ${b.comparator.totalGzipBytes} B, growth ${b.growthBytes ?? 0} B`
          : "; no bundle baseline"
      }. The 300 KB lazy editor chunk budget is Not measured because no lazy chunk exists.`,
    );
  }
  out.push("", "### Regression check", "");
  if (report.regressions.length === 0) {
    out.push(report.regressionNote ?? "Not measured: no regression check ran.");
  } else {
    out.push(
      ...table(
        ["Metric", "Baseline ms", "This run ms", "Change", "Verdict"],
        report.regressions.map((r) => [
          r.metric,
          ms(r.baseline),
          ms(r.current),
          r.deltaPercent === null ? "n/a" : `${r.deltaPercent.toFixed(0)}%`,
          r.verdict === "Pass" ? "Pass" : `${r.verdict}: ${r.reason ?? ""}`,
        ]),
      ),
    );
  }
  out.push("");

  out.push("## Input methods", "");
  out.push(
    ...table(
      ["Scenario", "Scripted (CDP)", "Manual pass"],
      inputRows(report.inputMethods),
    ),
  );
  for (const m of report.inputMethods) {
    const failing = m.checks.filter((c) => !c.pass);
    for (const c of failing)
      out.push("", `- ${m.name}: ${c.name}: ${c.detail}`);
  }
  out.push("");

  out.push("## Accessibility", "");
  out.push(
    ...table(
      ["Requirement", "Method", "Automated result", "Manual pass"],
      a11yRows(report.accessibility),
    ),
    "",
  );

  out.push("## Checklist status", "");
  out.push(
    ...table(
      ["Capability", "Status", "Milestone"],
      report.checklist.map((c) => [c.capability, c.status, c.milestone]),
    ),
    "",
  );

  out.push("## Known limitations", "");
  for (const l of [...report.limitations, CLAIMS_RULE]) out.push(`- ${l}`);
  out.push("");

  out.push(
    "## Reproduce this run",
    "",
    "```sh",
    report.reproduce.command,
    "```",
    "",
  );
  return out.join("\n");
};
