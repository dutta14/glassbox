import { HYBRID_POLICY, policyId, RRF } from "../../../src/engine/providers.ts";
import {
  KEYWORD_POLICY,
  semanticPolicy,
} from "../../../src/engine/providers.ts";
import type { Embedder } from "../../../src/semantic/embedder/types.ts";
import {
  BaselineExistsError,
  markdownPathFor,
  recordBaseline,
} from "../../editor/baseline-files.ts";
import { createTfidfRouterAdapter, type RetrievalAdapter } from "../adapter.ts";
import type { GitInfo, RepoFiles } from "../cli.ts";
import {
  corpusChecksum,
  loadCorpus,
  loadJudgments,
  loadPartition,
  type FixtureReader,
} from "../corpus.ts";
import { evaluateCases, type CaseResult } from "../evaluate.ts";
import { computeGate, type ComparatorView, type GateResult } from "../gate.ts";
import { computeMetrics, type Metric } from "../metrics.ts";
import { labelProblems, membershipProblems } from "../partition.ts";
import { ValidationError } from "../schema.ts";
import {
  createBm25Adapter,
  createSemanticAdapter,
  embedCorpus,
  type SemanticVectors,
} from "./adapters.ts";
import {
  chooseTau,
  decide,
  evaluateGates,
  paraphraseRecall,
  TAU_GRID,
  type GateCheck,
  type Outcome,
  type ParaphraseRecall,
  type TauChoice,
} from "./decision.ts";
import { renderCandidatesMarkdown } from "./render.ts";

export const DECISIONS_DIR = "bench/retrieval/decisions";
export const DEFAULT_OUT_DIR = "bench/retrieval/results";
export const FAKE_BANNER =
  "Fake embedder: these numbers test the harness, not semantic retrieval.";
export const FAKE_RECORD_REFUSAL =
  "Refusing --record with the fake embedder: a fake run is not decision evidence. Use --embedder minilm.";
export const RELEASE_REFUSAL =
  "The candidates runner never reads the held-out partition.";
export const CHECKSUM_MISMATCH = "Embeddings differed between two runs.";
export const CANDIDATES_KIND = "glassbox-retrieval-candidates";

export type EmbedderKind = "fake" | "minilm";

export interface CandidatesOptions {
  embedder: EmbedderKind;
  /** null: chosen from the grid by D6 step 1. */
  tau: number | null;
  outDir: string;
  record: boolean;
  modelDir: string;
  runtimeDir: string;
}

export class UsageError extends Error {}

export const USAGE = `Usage: node bench/retrieval/candidates/run.ts [options]

Runs tfidf, bm25, dense and hybrid over the dev partition, once corpus load,
and applies the AI 05 decision thresholds (G1–G7) against the in-run tfidf arm.

  --embedder fake|minilm  Default fake. minilm needs the local runtime and model
                          (npm run eval:retrieval:semantic-local); refused under CI
  --tau <n>               The frozen similarity floor. Default: chosen from the
                          grid ${TAU_GRID.join(", ")} by D6 step 1
  --out <dir>             Where reports go (default ${DEFAULT_OUT_DIR}, gitignored)
  --record                Also write ${DECISIONS_DIR}/ai-05-semantic-<sha>-<YYYYMMDD>-dev.{json,md};
                          never overwrites
  --model-dir <dir>       Default .cache/semantic/models/all-MiniLM-L6-v2/751bff3
  --runtime-dir <dir>     Default .cache/semantic-runtime
  --help                  Print this help

There is no --release: this runner never reads the held-out partition.
Exit codes: 0 reported; 1 a fixture failed validation; 2 the harness could not run.`;

export const parseCandidatesArgs = (
  argv: readonly string[],
): CandidatesOptions | "help" => {
  const options: CandidatesOptions = {
    embedder: "fake",
    tau: null,
    outDir: DEFAULT_OUT_DIR,
    record: false,
    modelDir: ".cache/semantic/models/all-MiniLM-L6-v2/751bff3",
    runtimeDir: ".cache/semantic-runtime",
  };
  const value = (i: number, flag: string): string => {
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--"))
      throw new UsageError(`${flag} needs a value`);
    return next;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    switch (flag) {
      case "--help":
      case "-h":
        return "help";
      case "--release":
        throw new UsageError(RELEASE_REFUSAL);
      case "--embedder": {
        const kind = value(i, flag);
        if (kind !== "fake" && kind !== "minilm")
          throw new UsageError(
            `--embedder must be fake or minilm, not ${kind}`,
          );
        options.embedder = kind;
        i += 1;
        break;
      }
      case "--tau": {
        const tau = Number(value(i, flag));
        if (!Number.isFinite(tau) || tau <= 0 || tau >= 1)
          throw new UsageError("--tau must be a number between 0 and 1");
        options.tau = tau;
        i += 1;
        break;
      }
      case "--out":
        options.outDir = value(i, flag);
        i += 1;
        break;
      case "--model-dir":
        options.modelDir = value(i, flag);
        i += 1;
        break;
      case "--runtime-dir":
        options.runtimeDir = value(i, flag);
        i += 1;
        break;
      case "--record":
        options.record = true;
        break;
      default:
        throw new UsageError(`Unknown option ${flag ?? ""}`);
    }
  }
  if (options.record && options.embedder !== "minilm")
    throw new UsageError(FAKE_RECORD_REFUSAL);
  return options;
};

export interface CandidatesDeps {
  reader: FixtureReader;
  makeEmbedder: (
    kind: EmbedderKind,
    options: CandidatesOptions,
  ) => Promise<Embedder>;
  git: () => GitInfo;
  files: RepoFiles;
  clock: () => Date;
  /** Milliseconds, for preparation timing only. */
  timer: () => number;
  env: {
    ci: boolean;
    node: string;
    platform: string;
    arch: string;
    timezone: string;
    /** Installed runtime package versions, for a model run. */
    runtime: Record<string, string>;
  };
  log: (line: string) => void;
  error: (line: string) => void;
}

/** One case, compactly, for a committed decision record. */
export interface CaseRow {
  id: string;
  category: string;
  answerability: string;
  route: string;
  refused: boolean;
  firstRelevantRank: number | null;
  selected: string | null;
  grade: number | null;
  label: string | null;
}

export interface ArmReport {
  name: string;
  description: string;
  policies: string[];
  deterministic: boolean;
  metrics: Metric[];
  gate: GateResult | null;
  checks: GateCheck[] | null;
  paraphrase: ParaphraseRecall | null;
  cases: CaseRow[];
}

export interface TauRow {
  tau: number;
  dense: { recallAt5: string; paraphrase: string; newFalseAnswers: number };
  hybrid: {
    recallAt5: string;
    paraphrase: string;
    newFalseAnswers: number;
    newWrong: number;
    checks: Record<string, string>;
  };
}

export interface CandidatesReport {
  schemaVersion: 1;
  kind: typeof CANDIDATES_KIND;
  banner: string | null;
  generatedAt: string;
  partition: "dev";
  command: string;
  app: { commit: string; engineTree: string; engineClean: boolean | null };
  corpus: { checksum: string; notes: number; cases: number; now: string };
  embedder: {
    kind: EmbedderKind;
    id: string;
    vectorChecksum: string;
    /** Always true in a written report: a mismatch stops the run (exit 2). */
    vectorsMatched: true;
    passages: number;
    queries: number;
    prepareMs: number[];
    licence: string;
    runtime: Record<string, string>;
  };
  rrf: { k: number; depth: number };
  tau: TauChoice & { source: "flag" | "grid" };
  grid: TauRow[];
  arms: ArmReport[];
  outcome: Outcome;
  limitations: string[];
  runner: {
    repeats: number;
    rankDepth: number;
    node: string;
    platform: string;
    arch: string;
    timezone: string;
  };
}

const MINILM_LICENCE =
  "Model Xenova/all-MiniLM-L6-v2 @ 751bff3 (ONNX export of sentence-transformers/all-MiniLM-L6-v2): Apache-2.0 per its model card; upstream training-data terms need owner review before any release. ONNX Runtime Web: MIT. Tokenizers.js: Apache-2.0.";
const FAKE_LICENCE = "fake-hash-v1: this repository's own test double.";

const rowOf = (c: CaseResult): CaseRow => ({
  id: c.id,
  category: c.category,
  answerability: c.answerability,
  route: c.route,
  refused: c.refused,
  firstRelevantRank: c.firstRelevantRank,
  selected: c.answerKey,
  grade: c.answerGrade,
  label: c.label,
});

const ratio = (hits: number, n: number) => `${hits}/${n}`;

export const reproduceCommand = (o: CandidatesOptions): string =>
  [
    o.embedder === "minilm"
      ? "node scripts/eval-semantic-local.mjs --"
      : "node bench/retrieval/candidates/run.ts",
    ...(o.tau !== null ? [`--tau ${o.tau}`] : []),
  ].join(" ");

export const main = async (
  argv: readonly string[],
  deps: CandidatesDeps,
): Promise<number> => {
  let options: CandidatesOptions;
  try {
    const parsed = parseCandidatesArgs(argv);
    if (parsed === "help") {
      deps.log(USAGE);
      return 0;
    }
    options = parsed;
  } catch (e) {
    deps.error(e instanceof Error ? e.message : String(e));
    if (!(e instanceof UsageError && e.message === RELEASE_REFUSAL))
      deps.error(USAGE);
    return 2;
  }
  if (options.embedder === "minilm" && deps.env.ci) {
    deps.error(
      "Refusing --embedder minilm under CI: CI and unit tests use the fake embedder only.",
    );
    return 2;
  }
  try {
    return await run(options, deps);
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

interface Arm {
  adapter: RetrievalAdapter;
  cases: CaseResult[];
  deterministic: boolean;
}

const run = async (
  options: CandidatesOptions,
  deps: CandidatesDeps,
): Promise<number> => {
  const corpus = await loadCorpus(deps.reader);
  const { manifest } = corpus;
  const judgments = await loadJudgments(deps.reader);
  const dev = await loadPartition(deps.reader, manifest, "dev");
  const problems = [
    ...membershipProblems(manifest, dev.file),
    ...labelProblems(
      dev.file,
      new Set(corpus.notes.map((n) => n.id)),
      manifest.partitions.dev.path,
    ),
  ];
  if (problems.length > 0) {
    for (const p of problems) deps.error(p);
    deps.error(`Validation failed: ${problems.length} problems.`);
    return 1;
  }

  const git = deps.git();
  const checksum = corpusChecksum([
    ...corpus.files,
    dev.loaded,
    judgments.loaded,
  ]);
  const now = new Date(manifest.dateSemantics.now);
  const rankDepth = manifest.runner.rankDepth;
  const repeats = Math.max(1, manifest.runner.repeats);
  const retrievalCorpus = { notes: corpus.notes, rankDepth };
  const queries = dev.file.queries.map((q) => q.text);
  const banner = options.embedder === "fake" ? FAKE_BANNER : null;
  if (banner) deps.log(banner);

  const evaluate = (adapter: RetrievalAdapter): Arm => {
    const runs: CaseResult[][] = [];
    for (let i = 0; i < repeats; i += 1)
      runs.push(
        evaluateCases({
          cases: dev.file.queries,
          notes: corpus.notes,
          adapter,
          now,
          rankDepth,
          judgments: judgments.file.judgments,
        }),
      );
    const first = JSON.stringify(runs[0]);
    return {
      adapter,
      cases: runs[0] ?? [],
      deterministic: runs.every((r) => JSON.stringify(r) === first),
    };
  };

  const tfidf = evaluate(createTfidfRouterAdapter(git.commit));
  const bm25 = evaluate(createBm25Adapter(git.commit));

  const embedder = await deps.makeEmbedder(options.embedder, options);
  let vectors: SemanticVectors | null = null;
  const prepares = [];
  for (let i = 0; i < 2; i += 1) {
    const prepared = await embedCorpus(
      embedder,
      retrievalCorpus,
      queries,
      now,
      deps.timer,
    );
    prepares.push(prepared.report);
    vectors ??= prepared.vectors;
  }
  const [prep1, prep2] = prepares;
  if (!vectors || !prep1 || !prep2) throw new Error("preparation did not run");
  if (prep1.vectorChecksum !== prep2.vectorChecksum) {
    deps.error(
      `Harness failure: ${CHECKSUM_MISMATCH} (${prep1.vectorChecksum} vs ${prep2.vectorChecksum})`,
    );
    return 2;
  }
  const shared = vectors;
  const embedderName = embedder.id.split("@")[0] ?? embedder.id;

  const view = (arm: Arm): ComparatorView => ({
    revision: `${arm.adapter.name} (in-run)`,
    adapterName: arm.adapter.name,
    corpusChecksum: checksum,
    cases: arm.cases,
    metrics: computeMetrics(arm.cases),
  });
  const baselineView = view(tfidf);
  const gateOf = (arm: Arm) =>
    computeGate(arm.cases, baselineView, {
      adapterName: arm.adapter.name,
      corpusChecksum: checksum,
      crossAdapter: true,
    });
  const checksOf = (arm: Arm, gate: GateResult) =>
    evaluateGates({
      baseline: tfidf.cases,
      candidate: arm.cases,
      gate,
      deterministic: arm.deterministic && tfidf.deterministic,
    });

  const semanticArm = (mode: "semantic-only" | "hybrid", tau: number) =>
    evaluate(
      createSemanticAdapter({
        revision: git.commit,
        mode,
        policy: semanticPolicy(embedderName, tau),
        vectors: () => shared,
      }),
    );

  const taus = [
    ...new Set([...TAU_GRID, ...(options.tau !== null ? [options.tau] : [])]),
  ].sort((a, b) => a - b);
  const byTau = new Map<number, { dense: Arm; hybrid: Arm }>();
  const grid: TauRow[] = [];
  for (const tau of taus) {
    const dense = semanticArm("semantic-only", tau);
    const hybrid = semanticArm("hybrid", tau);
    byTau.set(tau, { dense, hybrid });
    const hybridChecks = checksOf(hybrid, gateOf(hybrid));
    const denseGate = gateOf(dense);
    const r = (cases: readonly CaseResult[]) => {
      const answerable = cases.filter((c) => c.answerability === "answerable");
      return ratio(
        answerable.filter((c) => c.relevantInTop5).length,
        answerable.length,
      );
    };
    const p = (arm: Arm) => {
      const para = paraphraseRecall(tfidf.cases, arm.cases);
      return ratio(para.candidate.hits, para.candidate.n);
    };
    const fresh = (g: GateResult) =>
      g.rows.find((row) => row.id === "no-new-false-answers")?.caseIds.length ??
      0;
    grid.push({
      tau,
      dense: {
        recallAt5: r(dense.cases),
        paraphrase: p(dense),
        newFalseAnswers: fresh(denseGate),
      },
      hybrid: {
        recallAt5: r(hybrid.cases),
        paraphrase: p(hybrid),
        newFalseAnswers:
          hybridChecks.find((c) => c.id === "G2")?.caseIds.length ?? 0,
        newWrong: hybridChecks.find((c) => c.id === "G3")?.caseIds.length ?? 0,
        checks: Object.fromEntries(hybridChecks.map((c) => [c.id, c.verdict])),
      },
    });
  }

  const choice = chooseTau(
    grid
      .filter((row) => (TAU_GRID as readonly number[]).includes(row.tau))
      .map((row) => ({
        tau: row.tau,
        newFalseAnswers: row.hybrid.newFalseAnswers,
      })),
  );
  const tau = options.tau ?? choice.chosen;
  const chosen = byTau.get(tau);
  if (!chosen) throw new Error(`no run at τ ${tau}`);

  const armReport = (
    arm: Arm,
    policies: string[],
    compared: boolean,
  ): ArmReport => {
    const gate = compared ? gateOf(arm) : null;
    const checks = gate
      ? evaluateGates({
          baseline: tfidf.cases,
          candidate: arm.cases,
          gate,
          deterministic: arm.deterministic && tfidf.deterministic,
        })
      : null;
    return {
      name: arm.adapter.name,
      description: arm.adapter.description,
      policies,
      deterministic: arm.deterministic,
      metrics: computeMetrics(arm.cases),
      gate,
      checks,
      paraphrase: compared ? paraphraseRecall(tfidf.cases, arm.cases) : null,
      cases: arm.cases.map(rowOf),
    };
  };

  const semanticId = policyId(semanticPolicy(embedderName, tau));
  const arms = [
    armReport(tfidf, [policyId(KEYWORD_POLICY)], false),
    armReport(bm25, ["keyword-bm25@1"], true),
    armReport(chosen.dense, [semanticId], true),
    armReport(
      chosen.hybrid,
      [policyId(KEYWORD_POLICY), semanticId, policyId(HYBRID_POLICY)],
      true,
    ),
  ];
  const checksFor = (name: string) =>
    arms.find((a) => a.name === name)?.checks ?? [];
  const outcome = decide(checksFor("hybrid"), checksFor("bm25"));

  const limitations = [
    ...(banner ? [banner] : []),
    `${dev.file.queries.length} development cases; the paraphrase slice is ${arms[3]?.paraphrase?.baseline.n ?? 0} cases, so one case moves its Recall@5 by ${(100 / Math.max(1, arms[3]?.paraphrase?.baseline.n ?? 1)).toFixed(1)} points. A dev result is not a held-out result.`,
    "Support is not adjudicated (49 drafts), so G7 is reported, never passed; G3 (no new grade-0 answer) is the proxy.",
    "τ was chosen on dev by D6 step 1; every row of the grid is reported so the choice can be checked.",
    "The corpus is synthetic, short and English; it is a decision instrument, not a claim about real libraries.",
  ];

  const generatedAt = deps.clock().toISOString();
  const report: CandidatesReport = {
    schemaVersion: 1,
    kind: CANDIDATES_KIND,
    banner,
    generatedAt,
    partition: "dev",
    command: reproduceCommand(options),
    app: {
      commit: git.commit,
      engineTree: git.engineTree,
      engineClean: git.engineClean,
    },
    corpus: {
      checksum,
      notes: corpus.notes.length,
      cases: dev.file.queries.length,
      now: manifest.dateSemantics.now,
    },
    embedder: {
      kind: options.embedder,
      id: embedder.id,
      vectorChecksum: prep1.vectorChecksum,
      vectorsMatched: true,
      passages: prep1.passages,
      queries: prep1.queries,
      prepareMs: prepares.map((p) => p.ms),
      licence: options.embedder === "minilm" ? MINILM_LICENCE : FAKE_LICENCE,
      runtime: deps.env.runtime,
    },
    rrf: { k: RRF.k, depth: RRF.depth },
    tau: {
      ...choice,
      chosen: tau,
      source: options.tau !== null ? "flag" : "grid",
    },
    grid,
    arms,
    outcome,
    limitations,
    runner: {
      repeats,
      rankDepth,
      node: deps.env.node,
      platform: deps.env.platform,
      arch: deps.env.arch,
      timezone: deps.env.timezone,
    },
  };

  const json = `${JSON.stringify(report, null, 2)}\n`;
  const markdown = renderCandidatesMarkdown(report);
  const stamp = generatedAt.replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const outPath = `${options.outDir}/candidates-${options.embedder}-${stamp}.json`;
  await deps.files.writeText(outPath, json);
  await deps.files.writeText(markdownPathFor(outPath), markdown);

  deps.log(
    `Retrieval candidates · ${embedder.id} · dev · ${report.corpus.cases} cases · corpus ${checksum.slice(0, 19)} · vectors ${prep1.vectorChecksum.slice(0, 19)}`,
  );
  deps.log(
    `τ ${tau} (${report.tau.source}; D6 rule ${choice.qualified ? `qualified, highest ${choice.chosen}` : "none qualified"}; lowest qualifying ${choice.lowestQualifying ?? "none"})`,
  );
  for (const arm of arms) {
    const m = (id: Metric["id"]) => arm.metrics.find((x) => x.id === id);
    const recall = m("recallAt5");
    const fa = m("falseAnswerRate");
    const fr = m("falseRefusalRate");
    deps.log(
      `${arm.name}: Recall@5 ${recall?.numerator}/${recall?.denominator} · false answers ${fa?.numerator}/${fa?.denominator} · false refusals ${fr?.numerator}/${fr?.denominator}${arm.paraphrase ? ` · paraphrase ${arm.paraphrase.candidate.hits}/${arm.paraphrase.candidate.n} (tfidf ${arm.paraphrase.baseline.hits}/${arm.paraphrase.baseline.n})` : ""}${arm.checks ? ` · ${arm.checks.map((c) => `${c.id} ${c.verdict}`).join(" ")}` : ""}`,
    );
  }
  deps.log(`Decision: ${outcome.verdict}`);
  for (const reason of outcome.reasons) deps.log(`  ${reason}`);
  deps.log(`Report: ${outPath} and ${markdownPathFor(outPath)}`);

  if (options.record) {
    const day = generatedAt.slice(0, 10).replace(/-/g, "");
    const path = `${DECISIONS_DIR}/ai-05-semantic-${git.commit}-${day}-dev.json`;
    const written = await recordBaseline(path, json, markdown, deps.files);
    deps.log(`Recorded decision: ${written.join(" and ")}`);
  }
  return 0;
};
