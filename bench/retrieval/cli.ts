import {
  BaselineExistsError,
  markdownPathFor,
  recordBaseline,
  type ExclusiveWriter,
} from "../editor/baseline-files.ts";
import type { RetrievalAdapter } from "./adapter.ts";
import {
  corpusChecksum,
  EXPOSURE_LOG_PATH,
  loadCorpus,
  loadJudgments,
  loadPartition,
  type FixtureReader,
  type LoadedFile,
} from "./corpus.ts";
import { evaluateCases, type CaseResult } from "./evaluate.ts";
import {
  comparatorMismatch,
  computeGate,
  type ComparatorView,
} from "./gate.ts";
import { checkLicences, distributionLine } from "./licence.ts";
import {
  breakdownByCategory,
  computeMetrics,
  formatCount,
  formatValue,
  NOT_EVALUATED,
  withComparison,
  type Metric,
} from "./metrics.ts";
import {
  checkLeakage,
  familyLeaks,
  labelProblems,
  membershipProblems,
} from "./partition.ts";
import {
  failureCounts,
  renderMarkdown,
  REPORT_KIND,
  sampleSizeLine,
  type JudgmentStatus,
  type RetrievalReport,
} from "./report.ts";
import {
  CATEGORIES,
  parseExposureLog,
  ValidationError,
  type Category,
  type Judgment,
  type Manifest,
  type Partition,
  type QueryFile,
} from "./schema.ts";
import type { SupportStatus } from "./taxonomy.ts";

export const BASELINE_DIR = "bench/retrieval/baselines";
export const DEFAULT_OUT_DIR = "bench/retrieval/results";

export interface CliOptions {
  release: boolean;
  gate: boolean;
  /** null: no comparison. "auto": the newest matching baseline. A path: that report. */
  compare: string | null;
  /** null: do not record. "auto": the dated name in baselines/. A path: there. */
  record: string | null;
  outDir: string;
}

export class UsageError extends Error {}
/** The harness itself could not run (exit 2), as opposed to a validation failure (exit 1). */
export class HarnessError extends Error {}

export const USAGE = `Usage: node bench/retrieval/run.ts [options]

  --release          Evaluate the held-out partition. Appends to exposure-log.json
                     first; refused in pull-request CI
  --gate             Exit 1 when a gate row fails, 2 when one is Not evaluated
  --compare [path]   Compare with a baseline report (default: the newest
                     baseline in ${BASELINE_DIR} for the same partition and adapter)
  --record [path]    Also write the report as a new baseline; never overwrites
  --out <dir>        Where reports go (default ${DEFAULT_OUT_DIR}, gitignored)
  --help             Print this help

Exit codes: 0 reported (or, with --gate, the gate held); 1 a fixture failed
validation or a gate row failed; 2 the harness could not run, or with --gate,
a gate row could not be evaluated.`;

export const parseCliArgs = (argv: readonly string[]): CliOptions | "help" => {
  const options: CliOptions = {
    release: false,
    gate: false,
    compare: null,
    record: null,
    outDir: DEFAULT_OUT_DIR,
  };
  const optionalValue = (i: number): string | null => {
    const next = argv[i + 1];
    return next !== undefined && !next.startsWith("--") ? next : null;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    switch (flag) {
      case "--help":
      case "-h":
        return "help";
      case "--release":
        options.release = true;
        break;
      case "--gate":
        options.gate = true;
        break;
      case "--out": {
        const value = optionalValue(i);
        if (value === null) throw new UsageError("--out needs a directory");
        options.outDir = value;
        i += 1;
        break;
      }
      case "--compare": {
        const path = optionalValue(i);
        options.compare = path ?? "auto";
        if (path !== null) i += 1;
        break;
      }
      case "--record": {
        const path = optionalValue(i);
        options.record = path ?? "auto";
        if (path !== null) i += 1;
        break;
      }
      default:
        throw new UsageError(`Unknown option ${flag ?? ""}`);
    }
  }
  return options;
};

/** The command that reproduces a run, printed in every report. */
export const reproduceCommand = (o: CliOptions): string => {
  const parts = ["node bench/retrieval/run.ts"];
  if (o.release) parts.push("--release");
  if (o.gate) parts.push("--gate");
  if (o.compare !== null) {
    parts.push(o.compare === "auto" ? "--compare" : `--compare ${o.compare}`);
  }
  return parts.join(" ");
};

export interface GitInfo {
  commit: string;
  engineTree: string;
  engineClean: boolean | null;
  user: string | null;
}

/** Repository files outside bench/retrieval/fixtures: reports and baselines. */
export interface RepoFiles extends ExclusiveWriter {
  readText: (path: string) => Promise<string | null>;
  writeText: (path: string, data: string) => Promise<void>;
  list: (dir: string) => Promise<string[]>;
}

export interface CliDeps {
  reader: FixtureReader;
  /** Writes a file under bench/retrieval/ (the exposure log only). */
  writeFixture: (path: string, data: string) => Promise<void>;
  /**
   * The only way the held-out partition is read. Called only with --release,
   * after the exposure entry is written.
   */
  loadHeldout: (
    reader: FixtureReader,
    manifest: Manifest,
  ) => Promise<{ file: QueryFile; loaded: LoadedFile }>;
  makeAdapter: (revision: string) => RetrievalAdapter;
  git: () => GitInfo;
  files: RepoFiles;
  clock: () => Date;
  env: {
    githubEvent: string | undefined;
    osUser: string;
    node: string;
    platform: string;
    arch: string;
    timezone: string;
  };
  log: (line: string) => void;
  error: (line: string) => void;
}

export const defaultLoadHeldout: CliDeps["loadHeldout"] = (reader, manifest) =>
  loadPartition(reader, manifest, "heldout");

interface ParsedComparator extends ComparatorView {
  path: string;
  generatedAt: string;
  partition: Partition;
  corpusVersion: string;
}

const SUPPORT_STATUSES: readonly SupportStatus[] = [
  "supported",
  "partial",
  "unsupported",
  "not adjudicated",
  "not applicable",
];
const isSupportStatus = (v: unknown): v is SupportStatus =>
  SUPPORT_STATUSES.some((s) => s === v);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Reads only what the gate and metric comparison need, and checks it. */
export const parseComparator = (
  raw: string,
  path: string,
): ParsedComparator => {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new HarnessError(`${path}: comparator is not JSON`);
  }
  if (
    !isRecord(data) ||
    data.kind !== REPORT_KIND ||
    data.schemaVersion !== 1
  ) {
    throw new HarnessError(
      `${path}: not a schemaVersion 1 ${REPORT_KIND} report`,
    );
  }
  const adapter = data.adapter;
  const corpus = data.corpus;
  const partition = data.partition;
  if (
    !isRecord(adapter) ||
    !isRecord(corpus) ||
    typeof corpus.checksum !== "string" ||
    typeof corpus.version !== "string" ||
    typeof adapter.name !== "string" ||
    typeof adapter.revision !== "string" ||
    (partition !== "dev" && partition !== "heldout") ||
    typeof data.generatedAt !== "string" ||
    !Array.isArray(data.cases) ||
    !Array.isArray(data.metrics)
  ) {
    throw new HarnessError(`${path}: comparator report is missing fields`);
  }
  const cases: ComparatorView["cases"][number][] = [];
  for (const c of data.cases) {
    if (
      !isRecord(c) ||
      typeof c.id !== "string" ||
      typeof c.refused !== "boolean" ||
      typeof c.supportedRetrieved !== "boolean" ||
      typeof c.supportCandidate !== "boolean" ||
      !isSupportStatus(c.support) ||
      (c.answerability !== "answerable" &&
        c.answerability !== "unanswerable" &&
        c.answerability !== "ambiguous")
    ) {
      throw new HarnessError(`${path}: comparator case is malformed`);
    }
    cases.push({
      id: c.id,
      refused: c.refused,
      supportedRetrieved: c.supportedRetrieved,
      supportCandidate: c.supportCandidate,
      support: c.support,
      answerability: c.answerability,
    });
  }
  const metrics: Metric[] = [];
  for (const m of data.metrics) {
    if (
      !isRecord(m) ||
      typeof m.id !== "string" ||
      typeof m.numerator !== "number" ||
      typeof m.denominator !== "number" ||
      (typeof m.value !== "number" && m.value !== NOT_EVALUATED)
    ) {
      throw new HarnessError(`${path}: comparator metric is malformed`);
    }
    const id = m.id;
    const known = computeMetrics([]).find((x) => x.id === id);
    if (!known) continue;
    metrics.push({
      ...known,
      numerator: m.numerator,
      denominator: m.denominator,
      value: m.value,
    });
  }
  return {
    path,
    generatedAt: data.generatedAt,
    partition,
    adapterName: adapter.name,
    corpusChecksum: corpus.checksum,
    corpusVersion: corpus.version,
    revision: adapter.revision,
    cases,
    metrics,
  };
};

const resolveComparator = async (
  option: string | null,
  partition: Partition,
  adapterName: string,
  files: RepoFiles,
): Promise<ParsedComparator | null> => {
  if (option === null) return null;
  if (option !== "auto") {
    const raw = await files.readText(option);
    if (raw === null) throw new HarnessError(`Comparator ${option} not found`);
    const parsed = parseComparator(raw, option);
    if (parsed.partition !== partition) {
      throw new HarnessError(
        `Comparator ${option} is a ${parsed.partition} report; this run is ${partition}`,
      );
    }
    return parsed;
  }
  const names = (await files.list(BASELINE_DIR)).filter((n) =>
    n.endsWith(".json"),
  );
  const candidates: ParsedComparator[] = [];
  for (const name of names) {
    const path = `${BASELINE_DIR}/${name}`;
    const raw = await files.readText(path);
    if (raw === null) continue;
    const parsed = parseComparator(raw, path);
    if (parsed.partition === partition && parsed.adapterName === adapterName) {
      candidates.push(parsed);
    }
  }
  candidates.sort(
    (a, b) =>
      b.generatedAt.localeCompare(a.generatedAt) ||
      b.path.localeCompare(a.path),
  );
  return candidates[0] ?? null;
};

/** `tfidf-<shortsha>-<YYYYMMDD>-<partition>.json`, from the report itself. */
export const baselineName = (report: RetrievalReport): string => {
  const day = report.generatedAt.slice(0, 10).replace(/-/g, "");
  return `${report.adapter.name}-${report.app.commit}-${day}-${report.partition}.json`;
};

export const resultName = (report: RetrievalReport): string =>
  `${report.partition}-${report.generatedAt.replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}.json`;

const judgmentStatus = (
  judgments: readonly Judgment[],
  cases: readonly CaseResult[],
): JudgmentStatus => {
  const inRun = new Set(cases.map((c) => c.id));
  const relevant = judgments.filter((j) => inRun.has(j.caseId));
  const adjudicated = relevant.filter((j) => j.adjudicated).length;
  const disputedCaseIds = relevant
    .filter((j) => j.disputed)
    .map((j) => j.caseId);
  const unjudgedCaseIds = cases
    .filter(
      (c) =>
        c.answerKey !== null &&
        !relevant.some((j) => j.caseId === c.id && j.chunkId === c.answerKey),
    )
    .map((c) => c.id);
  const line =
    relevant.length === 0
      ? "Human judgment: no judgments cover this run's cases, so support is Not evaluated."
      : adjudicated === 0
        ? `Human judgment: ${relevant.length} judgments cover this run's selected passages, all drafts marked "ai-assisted draft, needs owner review" and none adjudicated. Support and the supported-case gate are Not evaluated until the owner adjudicates (README, "Adjudicating judgments").`
        : `Human judgment: ${adjudicated} of ${relevant.length} judgments adjudicated.`;
  return {
    total: relevant.length,
    adjudicated,
    disputedCaseIds,
    unjudgedCaseIds,
    line,
  };
};

const casesByCategory = (
  cases: readonly { category: Category }[],
): Record<Category, number> => {
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<
    Category,
    number
  >;
  for (const c of cases) counts[c.category] += 1;
  return counts;
};

const stdoutMetric = (m: Metric): string =>
  `${m.label}: ${formatValue(m.value)} (${formatCount(m.numerator)}/${m.denominator}, ${m.direction})${
    m.comparison
      ? ` · comparator ${formatValue(m.comparison.value)} (${formatCount(m.comparison.numerator)}/${m.comparison.denominator}) at ${m.comparison.revision}`
      : ""
  }`;

/**
 * Runs one evaluation and returns the exit code. Every side effect is a dep,
 * so tests can assert that the held-out loader is never called without
 * --release, and that recording never overwrites.
 */
export const main = async (
  argv: readonly string[],
  deps: CliDeps,
): Promise<number> => {
  let options: CliOptions;
  try {
    const parsed = parseCliArgs(argv);
    if (parsed === "help") {
      deps.log(USAGE);
      return 0;
    }
    options = parsed;
  } catch (e) {
    deps.error(e instanceof Error ? e.message : String(e));
    deps.error(USAGE);
    return 2;
  }

  try {
    return await run(options, argv, deps);
  } catch (e) {
    if (e instanceof ValidationError) {
      deps.error(`Validation failed: ${e.message}`);
      return 1;
    }
    if (e instanceof BaselineExistsError) {
      deps.error(e.message);
      return 2;
    }
    deps.error(
      `Harness failure: ${e instanceof Error ? e.message : String(e)}`,
    );
    return 2;
  }
};

const run = async (
  options: CliOptions,
  argv: readonly string[],
  deps: CliDeps,
): Promise<number> => {
  const partition: Partition = options.release ? "heldout" : "dev";
  if (options.release && deps.env.githubEvent === "pull_request") {
    deps.error(
      "Refusing --release in pull-request CI: held-out reads are local, logged and deliberate.",
    );
    return 2;
  }

  const corpus = await loadCorpus(deps.reader);
  const { manifest } = corpus;
  const git = deps.git();
  const problems: string[] = [];

  const judgments = await loadJudgments(deps.reader);
  const dev = await loadPartition(deps.reader, manifest, "dev");
  const files: LoadedFile[] = [...corpus.files, dev.loaded, judgments.loaded];
  let evaluated: QueryFile = dev.file;

  if (options.release) {
    const raw = await deps.reader.read(EXPOSURE_LOG_PATH);
    const log = parseExposureLog(raw, EXPOSURE_LOG_PATH);
    log.entries.push({
      at: deps.clock().toISOString(),
      partition: "heldout",
      who: git.user ?? deps.env.osUser,
      command: ["node bench/retrieval/run.ts", ...argv].join(" "),
      commit: git.commit,
    });
    await deps.writeFixture(
      EXPOSURE_LOG_PATH,
      `${JSON.stringify(log, null, 2)}\n`,
    );
    deps.log(`Held-out read logged in bench/retrieval/${EXPOSURE_LOG_PATH}.`);
    const heldout = await deps.loadHeldout(deps.reader, manifest);
    files.push(heldout.loaded);
    evaluated = heldout.file;
    problems.push(
      ...checkLeakage(dev.file.queries, heldout.file.queries).map(
        (l) => `Leakage (${l.kind}): ${l.detail}`,
      ),
      ...membershipProblems(manifest, heldout.file),
    );
  } else {
    problems.push(
      ...familyLeaks(manifest.queries).map(
        (l) => `Leakage (${l.kind}): ${l.detail}`,
      ),
    );
  }
  problems.push(...membershipProblems(manifest, dev.file));

  const noteIds = new Set(corpus.notes.map((n) => n.id));
  problems.push(
    ...labelProblems(evaluated, noteIds, manifest.partitions[partition].path),
    ...checkLicences({
      manifest,
      notes: corpus.noteFixtures,
      documents: [
        { path: dev.loaded.path, attribution: dev.file },
        { path: "judgments/judgments.json", attribution: judgments.file },
        ...(options.release
          ? [
              {
                path: manifest.partitions.heldout.path,
                attribution: evaluated,
              },
            ]
          : []),
      ],
    }).map((p) => p.message),
  );
  if (problems.length > 0) {
    for (const p of problems) deps.error(p);
    deps.error(`Validation failed: ${problems.length} problems.`);
    return 1;
  }

  const adapter = deps.makeAdapter(git.commit);
  const now = new Date(manifest.dateSemantics.now);
  const input = {
    cases: evaluated.queries,
    notes: corpus.notes,
    adapter,
    now,
    rankDepth: manifest.runner.rankDepth,
    judgments: judgments.file.judgments,
  };
  const runs: CaseResult[][] = [];
  for (let i = 0; i < Math.max(1, manifest.runner.repeats); i += 1) {
    runs.push(evaluateCases(input));
  }
  const first = JSON.stringify(runs[0]);
  const deterministic = runs.every((r) => JSON.stringify(r) === first);
  if (!deterministic) {
    deps.error(
      `Harness failure: ${runs.length} in-process runs differed; a deterministic adapter must give identical results.`,
    );
    return 2;
  }
  const cases = runs[0] ?? [];

  const comparator = await resolveComparator(
    options.compare,
    partition,
    adapter.name,
    deps.files,
  );
  const checksum = corpusChecksum(files);
  const metrics = withComparison(computeMetrics(cases), comparator);
  const mismatch = comparator
    ? comparatorMismatch(comparator, {
        adapterName: adapter.name,
        corpusChecksum: checksum,
      })
    : null;
  const gate = computeGate(cases, comparator, {
    adapterName: adapter.name,
    corpusChecksum: checksum,
  });
  const failures = failureCounts(cases);
  const status = judgmentStatus(judgments.file.judgments, cases);
  const byCategory = casesByCategory(cases);
  const emptyCategories = CATEGORIES.filter((c) => byCategory[c] === 0);

  const limitations = [
    sampleSizeLine(cases.length, partition),
    distributionLine(manifest),
    status.line,
    status.disputedCaseIds.length > 0
      ? `Disputed judgments: ${status.disputedCaseIds.join(", ")}.`
      : "Disputed judgments: none.",
    status.unjudgedCaseIds.length > 0
      ? `Selected passages with no judgment yet: ${status.unjudgedCaseIds.join(", ")}.`
      : "Every selected passage in this run has a judgment (draft or adjudicated).",
    emptyCategories.length > 0
      ? `Categories with no cases, Not evaluated: ${emptyCategories.join(", ")}.`
      : "Every required category has cases.",
    comparator
      ? `Comparator: ${comparator.revision} (${comparator.path}).`
      : "No comparator baseline, so the regression gate rows are Not evaluated.",
    ...(comparator && mismatch !== null
      ? [
          `Not like-for-like: ${mismatch} (comparator corpus version ${comparator.corpusVersion}, this run ${manifest.version}). The regression gate rows are Not evaluated, and comparator figures are shown for orientation only. Record a new baseline.`,
        ]
      : []),
    "The corpus is synthetic, short and English; it is a decision instrument, not a claim about real libraries.",
    "Held-out labels are public in this repository. The held-out partition is protected by procedure (logged reads, never in PR CI), not secrecy; an exposed set is replaced before another tuning round.",
    `Temporal cases are labelled with calendar meanings at the fixed now (${manifest.dateSemantics.now}, ${manifest.dateSemantics.timezone}); the router's rolling windows may differ, and that difference is measured, not hidden.`,
  ];

  const report: RetrievalReport = {
    schemaVersion: 1,
    kind: REPORT_KIND,
    generatedAt: deps.clock().toISOString(),
    partition,
    command: reproduceCommand(options),
    app: {
      commit: git.commit,
      engineTree: git.engineTree,
      engineClean: git.engineClean,
    },
    adapter: {
      name: adapter.name,
      revision: adapter.revision,
      description: adapter.description,
    },
    corpus: {
      name: manifest.name,
      version: manifest.version,
      language: manifest.language,
      checksum,
      files: files.length,
      notes: corpus.notes.length,
      cases: cases.length,
      casesByCategory: byCategory,
      now: manifest.dateSemantics.now,
      timezone: manifest.dateSemantics.timezone,
    },
    runner: {
      repeats: runs.length,
      seeds: manifest.runner.seeds,
      rankDepth: manifest.runner.rankDepth,
      deterministic,
      node: deps.env.node,
      platform: deps.env.platform,
      arch: deps.env.arch,
      timezone: deps.env.timezone,
    },
    comparator: comparator
      ? {
          path: comparator.path,
          revision: comparator.revision,
          generatedAt: comparator.generatedAt,
        }
      : null,
    metrics,
    categories: breakdownByCategory(cases),
    failures,
    passes: cases.filter((c) => c.label === null).length,
    judgments: status,
    gate,
    limitations,
    cases,
  };

  const json = `${JSON.stringify(report, null, 2)}\n`;
  const markdown = renderMarkdown(report);
  const outPath = `${options.outDir}/${resultName(report)}`;
  await deps.files.writeText(outPath, json);
  await deps.files.writeText(markdownPathFor(outPath), markdown);

  deps.log(
    `Retrieval evaluation · ${adapter.name} at ${git.commit} · ${partition} · ${cases.length} cases · corpus ${report.corpus.checksum.slice(0, 19)}`,
  );
  for (const m of metrics) deps.log(stdoutMetric(m));
  for (const label of Object.keys(failures) as (keyof typeof failures)[]) {
    const ids = cases.filter((c) => c.label === label);
    deps.log(
      `${label}: ${failures[label]}${ids.length > 0 ? ` · ${ids.map((c) => `${c.id} (${c.category})`).join(", ")}` : ""}`,
    );
  }
  deps.log(gate.summary);
  deps.log(`Report: ${outPath} and ${markdownPathFor(outPath)}`);

  if (options.record !== null) {
    const path =
      options.record === "auto"
        ? `${BASELINE_DIR}/${baselineName(report)}`
        : options.record;
    const written = await recordBaseline(path, json, markdown, deps.files);
    deps.log(`Recorded baseline: ${written.join(" and ")}`);
  }

  return options.gate ? gate.exitCode : 0;
};
