import type { Browser } from "@playwright/test";
import { a11yNotMeasured, runA11yMatrix } from "./a11y/matrix.ts";
import { BUDGETS, budgetById, DIAGNOSTICS, notMeasured } from "./budgets.ts";
import type { BrowserChoice, Launched } from "./browser/launch.ts";
import { noteForPath, toNotes, type BenchNote } from "./browser/library.ts";
import { LIBRARY_ROUTE, P1_LIBRARY_ROUTE } from "./browser/server.ts";
import { CHECKLIST } from "./checklist.ts";
import { reproduceCommand, type CliOptions } from "./cli-args.ts";
import {
  COMPARED,
  compareToBaseline,
  comparabilityProblem,
  metricLabel,
} from "./compare.ts";
import { corpusChecksum } from "./corpus/checksum.ts";
import {
  DEFAULT_CORPUS_OPTIONS,
  HUB_LINKS,
  LONG_DOCUMENT_PATH,
  LONG_DOCUMENT_WORDS,
  OPEN_NOTE_PATH,
  OPEN_NOTE_WORDS,
  type CorpusFile,
  type CorpusOptions,
} from "./corpus/generate.ts";
import { SHAPE_IDS } from "./corpus/shapes.ts";
import type { Revision } from "./environment.ts";
import { computeGate } from "./gate.ts";
import { imeNotMeasured, runImeMatrix } from "./ime/scenarios.ts";
import type { ManualTable } from "./manual.ts";
import { absentBudgets } from "./scenarios/absent.ts";
import type { ScenarioContext } from "./scenarios/context.ts";
import {
  P1_LIBRARY_NOTES,
  p1LibraryNotes,
  runP1,
  runP1Small,
} from "./scenarios/p1-keystroke.ts";
import { runP2 } from "./scenarios/p2-open.ts";
import { runP3a } from "./scenarios/p3-documents.ts";
import { runP3b } from "./scenarios/p3-index.ts";
import { runP4 } from "./scenarios/p4-reindex.ts";
import {
  SCHEMA_VERSION,
  type A11yRow,
  type BenchReport,
  type BrowserInfo,
  type BudgetResult,
  type BundleSummary,
  type InputMethodResult,
  type MachineInfo,
  type RegressionResult,
  type SampleSizes,
} from "./types.ts";

export interface LoadedCorpus {
  options: CorpusOptions;
  files: CorpusFile[];
}

export interface Served {
  origin: string;
  close: () => Promise<void>;
}

type BudgetScenario = (ctx: ScenarioContext) => Promise<BudgetResult>;

export interface Scenarios {
  P1: BudgetScenario;
  "P1-small": BudgetScenario;
  P2: BudgetScenario;
  P3a: BudgetScenario;
  P3b: BudgetScenario;
  P4: BudgetScenario;
  ime: (
    browser: Browser,
    origin: string,
    manual: ManualTable | null,
    log: (line: string) => void,
  ) => Promise<InputMethodResult[]>;
  a11y: (
    browser: Browser,
    origin: string,
    manual: ManualTable | null,
    log: (line: string) => void,
  ) => Promise<A11yRow[]>;
}

export const REAL_SCENARIOS: Scenarios = {
  P1: runP1,
  "P1-small": runP1Small,
  P2: runP2,
  P3a: runP3a,
  P3b: runP3b,
  P4: runP4,
  ime: runImeMatrix,
  a11y: runA11yMatrix,
};

/**
 * Everything the runner touches outside itself. The CLI wires real ones;
 * tests inject fakes to drive every failure state without a browser.
 */
export interface RunnerDeps {
  /** Why dist/ cannot be measured, or null. */
  buildProblem: () => string | null;
  loadCorpus: (options: CorpusOptions) => Promise<LoadedCorpus>;
  launch: (choice: BrowserChoice) => Promise<Launched>;
  /** Serves dist/ plus each library route (path to JSON body) from memory. */
  serve: (libraries: Record<string, string>) => Promise<Served>;
  scenarios: Scenarios;
  revision: () => Revision;
  machine: (referenceMachine: boolean) => MachineInfo;
  bundle: () => BundleSummary | null;
  /** File contents, or null when the file does not exist. */
  readText: (path: string) => Promise<string | null>;
  manual: { ime: ManualTable | null; a11y: ManualTable | null };
  now: () => Date;
  log: (line: string) => void;
}

export interface RunOutcome {
  report: BenchReport;
  /** Messages for CI, such as the missing-baseline notice. */
  notices: string[];
}

const SUBJECT = "textarea";
/** In the order they run: P1-small first, because it is quick. */
const AVAILABLE = ["P1-small", "P1", "P2", "P3a", "P3b", "P4"] as const;
type AvailableId = (typeof AVAILABLE)[number];

export const sampleSizes = (o: CliOptions, noteCount: number): SampleSizes => {
  const smoke = o.tier === "smoke";
  return {
    p1FullRunsPerPosition: o.p1FullRuns ?? (smoke ? 0 : 1),
    p1RunsPerPosition: o.runs ?? (smoke ? 5 : 30),
    p1SmallLibraryNotes: Math.min(P1_LIBRARY_NOTES, noteCount),
    p1Keystrokes: smoke ? 100 : 500,
    p1WarmupKeystrokes: smoke ? 10 : 20,
    p1KeyDelayMs: o.keyDelayMs,
    p2Runs: o.runs ?? (smoke ? 10 : 30),
    p3Runs: o.runs ?? (smoke ? 10 : 30),
    p3NoteCount: noteCount,
  };
};

const message = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).split("\n")[0] ??
  "unknown error";

export class ScenarioTimeoutError extends Error {}

/** Rejects with ScenarioTimeoutError once `ms` passes. */
export const withTimeout = <T>(
  work: Promise<T>,
  ms: number,
  label: string,
): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new ScenarioTimeoutError(
            `${label} timed out after ${ms >= 60_000 ? `${Math.round(ms / 60_000)} min` : `${Math.round(ms / 1000)} s`}`,
          ),
        ),
      ms,
    );
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
};

const limitations = (tier: CliOptions["tier"], machine: MachineInfo) => [
  "IME scenarios are scripted with Chrome DevTools Protocol composition events (Input.imeSetComposition / Input.insertText). They exercise the composition event path, not a native input method; each also needs the manual pass in its column.",
  "The Escape scenario presses Escape through Playwright during composition; a native IME consumes that Escape and marks it isComposing, which a scripted key cannot reproduce exactly.",
  "One browser family (Chromium-based), headless, on one machine. Safari and Firefox are not measured.",
  "The corpus is synthetic and seeded. Real libraries have different shapes; P1 types lowercase ASCII prose only.",
  "P1 is measured over the whole corpus, as the budget defines, but by default with 1 run per position, not 30: today's app re-renders every rail item on each keystroke, so 30 full-library runs take hours on a laptop. P1 is therefore Not measured unless a run uses --p1-full-runs 30. P1-small, the same scenario over a 200-note library, is shown beside it as a diagnostic and is never a P1 verdict.",
  "P3a serves the corpus from memory through the app's own localStorage.getItem, because 5,000 notes are far past the localStorage quota; the hand-over time is measured and subtracted.",
  "P3b and P4 time the document index over Browser-only records, the path the harness can inject; folder workspaces, file reads and file diagnostics are not timed (Editor 03, R4). P1 is not measured while P3b runs; P1-small opens a fresh page, so its first keystrokes overlap the 200-note index build.",
  "Text contrast is measured on rendered text runs; placeholder text and non-text UI contrast are not checked.",
  ...(machine.referenceMachine
    ? []
    : [
        "Not the reference machine: numbers here describe this machine only and are not evidence for the reference-machine budgets.",
      ]),
  ...(tier === "smoke"
    ? [
        "Smoke tier: small corpus and small samples on a shared runner; it only checks for regressions against the CI baseline.",
      ]
    : []),
];

/**
 * A corpus read with --corpus must be the one this run's options describe,
 * or the report's seed, note count and reproduce command would be wrong.
 */
export const corpusMismatch = (
  loaded: CorpusOptions,
  requested: CorpusOptions,
): string | null => {
  const keys = Object.keys(requested) as (keyof CorpusOptions)[];
  const differ = keys.filter((k) => loaded[k] !== requested[k]);
  if (differ.length === 0) return null;
  return `The corpus read with --corpus was generated with ${differ.map((k) => `${k} ${String(loaded[k])}`).join(", ")}, but this run asked for ${differ.map((k) => `${k} ${String(requested[k])}`).join(", ")}; pass the matching --seed and --notes`;
};

const describeCorpus = (o: CorpusOptions, fileCount: number): string =>
  `Synthetic corpus from seed ${o.seed}: ${o.noteCount} ordinary notes (mean ${o.meanWords} words, ${o.linkDensity} links per 100 words, headings to depth ${o.headingDepth}, ${o.frontmatterVariety} front matter variants), the hostile shapes, a ${LONG_DOCUMENT_WORDS.toLocaleString("en-US")}-word document (P1), a ${OPEN_NOTE_WORDS.toLocaleString("en-US")}-word note (P2) and a ${HUB_LINKS}-link hub note: ${fileCount} files, every one loaded into the app as a note.`;

const unavailableBrowser: BrowserInfo = {
  name: "none",
  version: "n/a",
  channel: "chromium",
  headless: true,
};

interface Measurements {
  budgets: Map<AvailableId, BudgetResult>;
  /** Set when a scenario timed out: why measuring stopped. */
  stopped: string | null;
}

/** Why the rows after a timed-out scenario have no numbers. */
const stoppedReason = (timeout: string): string =>
  `Not run: ${timeout}, so measuring stopped and the browser was closed rather than overlap with its leftover work`;

/**
 * Runs P1-small, P1, P2, P3a, P3b and P4, each under its own timeout. A timeout cannot
 * cancel the scenario's own promise, so after one nothing else is measured:
 * the remaining rows are Not measured and the caller closes the browser.
 */
const measureBudgets = async (
  ctx: ScenarioContext,
  scenarios: Scenarios,
  timeoutMs: number,
): Promise<Measurements> => {
  const budgets = new Map<AvailableId, BudgetResult>();
  let stopped: string | null = null;
  for (const id of AVAILABLE) {
    if (stopped !== null) {
      budgets.set(
        id,
        notMeasured(budgetById(id), "failure", stoppedReason(stopped)),
      );
      continue;
    }
    ctx.log(`${id}: starting`);
    try {
      budgets.set(
        id,
        await withTimeout(scenarios[id](ctx), timeoutMs, `${id} scenario`),
      );
    } catch (error) {
      if (error instanceof ScenarioTimeoutError) stopped = message(error);
      budgets.set(
        id,
        notMeasured(
          budgetById(id),
          "failure",
          error instanceof ScenarioTimeoutError
            ? message(error)
            : `The scenario could not run: ${message(error)}`,
        ),
      );
    }
    ctx.log(`${id}: ${budgets.get(id)?.verdict ?? "missing"}`);
  }
  return { budgets, stopped };
};

/** The budgets in spec order, with each diagnostic after its budget. */
const orderedBudgets = (measured: Map<AvailableId, BudgetResult>) => {
  const absent = absentBudgets();
  const row = (def: (typeof BUDGETS)[number]) =>
    measured.get(def.id as AvailableId) ??
    absent.find((b) => b.id === def.id) ??
    notMeasured(def, "failure", "Not run");
  return BUDGETS.flatMap((def) => [
    row(def),
    ...DIAGNOSTICS.filter((d) => d.budget === def.id).map(row),
  ]);
};

const allFailed = (reason: string): Map<AvailableId, BudgetResult> =>
  new Map(
    AVAILABLE.map((id) => [id, notMeasured(budgetById(id), "failure", reason)]),
  );

interface Comparison {
  regressions: RegressionResult[];
  note: string | null;
  comparator: BenchReport["comparator"];
  notices: string[];
}

const NO_COMPARISON: Comparison = {
  regressions: [],
  note: null,
  comparator: null,
  notices: [],
};

const parseReport = (raw: string): BenchReport => {
  const data: unknown = JSON.parse(raw);
  if (
    typeof data !== "object" ||
    data === null ||
    !("schemaVersion" in data) ||
    !("budgets" in data) ||
    !Array.isArray(data.budgets)
  ) {
    throw new Error("not a benchmark report");
  }
  return data as BenchReport;
};

const compareWith = async (
  draft: BenchReport,
  options: CliOptions,
  deps: RunnerDeps,
): Promise<Comparison> => {
  if (options.tier === "absolute") {
    return {
      ...NO_COMPARISON,
      note: "Not measured: the absolute tier is judged against the budgets, not a baseline.",
    };
  }
  if (options.compare === null) {
    return {
      ...NO_COMPARISON,
      note: "Not measured: run with --compare to check for regressions.",
    };
  }
  const raw = await deps.readText(options.compare);
  if (raw === null) {
    return {
      ...NO_COMPARISON,
      note: `Not measured: no CI baseline recorded (${options.compare}). Record one with the bench-baselines workflow.`,
      notices: [
        `No CI baseline recorded at ${options.compare}; the regression check did not run. Record one with the bench-baselines workflow.`,
      ],
    };
  }
  let baseline: BenchReport;
  try {
    baseline = parseReport(raw);
  } catch (error) {
    return failedComparison(
      draft,
      `${options.compare} is unreadable: ${message(error)}`,
    );
  }
  const comparator = {
    file: options.compare,
    commit: baseline.app.commit,
    tier: baseline.tier,
    corpusChecksum: baseline.corpus.checksum,
  };
  const problem = comparabilityProblem(draft, baseline);
  if (problem) {
    return { ...failedComparison(draft, problem), comparator };
  }
  return {
    regressions: compareToBaseline(draft, baseline),
    note: null,
    comparator,
    notices: [],
  };
};

const failedComparison = (draft: BenchReport, reason: string): Comparison => ({
  regressions: COMPARED.map((id) => ({
    id,
    metric: metricLabel(id),
    cause: "failure",
    baseline: null,
    current: draft.budgets.find((b) => b.id === id)?.stats?.p95 ?? null,
    deltaPercent: null,
    verdict: "Not measured",
    reason,
  })),
  note: null,
  comparator: null,
  notices: [],
});

/**
 * One benchmark run: corpus, browser, scenarios, comparison, gate. Never
 * throws for a measurement problem; every one becomes a Not measured row with
 * its reason and a nonzero exit code in the report's gate.
 */
export const runBench = async (
  options: CliOptions,
  deps: RunnerDeps,
): Promise<RunOutcome> => {
  const corpusOptions: CorpusOptions = {
    ...DEFAULT_CORPUS_OPTIONS,
    seed: options.seed,
    noteCount: options.notes,
  };
  const machine = deps.machine(options.referenceMachine);
  const timeoutMs = options.timeoutMinutes * 60_000;
  let browserInfo = unavailableBrowser;
  let budgets: Map<AvailableId, BudgetResult>;
  let inputMethods: InputMethodResult[];
  let accessibility: A11yRow[];
  let files: CorpusFile[] = [];
  let retried = false;
  let draftCtx: ScenarioContext | null = null;
  const cleanup: (() => Promise<void>)[] = [];

  const fail = (reason: string) => {
    budgets = allFailed(reason);
    inputMethods = imeNotMeasured(reason, deps.manual.ime);
    accessibility = a11yNotMeasured(reason, deps.manual.a11y);
  };

  budgets = new Map();
  inputMethods = [];
  accessibility = [];
  try {
    const build = deps.buildProblem();
    if (build) {
      fail(`No production build to measure: ${build}`);
    } else {
      let corpus: LoadedCorpus | null = null;
      try {
        corpus = await deps.loadCorpus(corpusOptions);
      } catch (error) {
        fail(`The corpus is missing or unreadable: ${message(error)}`);
      }
      const mismatch = corpus
        ? corpusMismatch(corpus.options, corpusOptions)
        : null;
      if (mismatch) {
        fail(mismatch);
        corpus = null;
      }
      if (corpus) {
        files = corpus.files;
        const notes = toNotes(files);
        let p1Notes: BenchNote[] = [];
        try {
          p1Notes = p1LibraryNotes(
            notes,
            noteForPath(files, notes, LONG_DOCUMENT_PATH),
          );
        } catch {
          // An incomplete corpus is reported once the browser is up, below.
        }
        const served = await deps.serve({
          [LIBRARY_ROUTE]: JSON.stringify(notes),
          [P1_LIBRARY_ROUTE]: JSON.stringify(p1Notes),
        });
        cleanup.push(served.close);
        let launched: Launched | null = null;
        try {
          launched = await deps.launch(options.browser);
        } catch (error) {
          fail(`No browser available: ${message(error)}`);
        }
        if (launched) {
          const { browser } = launched;
          cleanup.push(() => browser.close());
          browserInfo = launched.info;
          let named: { longDocument: BenchNote; openNote: BenchNote } | null =
            null;
          try {
            named = {
              longDocument: noteForPath(files, notes, LONG_DOCUMENT_PATH),
              openNote: noteForPath(files, notes, OPEN_NOTE_PATH),
            };
          } catch (error) {
            fail(`The corpus is incomplete: ${message(error)}`);
          }
          if (named) {
            draftCtx = {
              browser,
              origin: served.origin,
              tier: options.tier,
              sizes: sampleSizes(options, notes.length),
              notes,
              ...named,
              library: { kind: "memory", url: LIBRARY_ROUTE },
              p1Library: { kind: "memory", url: P1_LIBRARY_ROUTE },
              p1LibraryNoteCount: p1Notes.length,
              log: deps.log,
            };
            const measured = await measureBudgets(
              draftCtx,
              deps.scenarios,
              timeoutMs,
            );
            budgets = measured.budgets;
            let stopped = measured.stopped;
            if (stopped === null) {
              try {
                inputMethods = await withTimeout(
                  deps.scenarios.ime(
                    browser,
                    served.origin,
                    deps.manual.ime,
                    deps.log,
                  ),
                  timeoutMs,
                  "Input-method matrix",
                );
              } catch (error) {
                if (error instanceof ScenarioTimeoutError) {
                  stopped = message(error);
                }
                inputMethods = imeNotMeasured(message(error), deps.manual.ime);
              }
            } else {
              inputMethods = imeNotMeasured(
                stoppedReason(stopped),
                deps.manual.ime,
              );
            }
            if (stopped === null) {
              try {
                accessibility = await withTimeout(
                  deps.scenarios.a11y(
                    browser,
                    served.origin,
                    deps.manual.a11y,
                    deps.log,
                  ),
                  timeoutMs,
                  "Accessibility matrix",
                );
              } catch (error) {
                if (error instanceof ScenarioTimeoutError) {
                  stopped = message(error);
                }
                accessibility = a11yNotMeasured(
                  message(error),
                  deps.manual.a11y,
                );
              }
            } else {
              accessibility = a11yNotMeasured(
                stoppedReason(stopped),
                deps.manual.a11y,
              );
            }
            if (stopped !== null) {
              // The timed-out work may still be driving pages; closing the
              // browser ends it, and no retry may measure alongside it.
              deps.log(`Stopped measuring: ${stopped}`);
              await browser.close().catch(() => undefined);
              draftCtx = null;
            }
          }
        }
      }
    }

    const draftReport = (): BenchReport => {
      const report: BenchReport = {
        schemaVersion: SCHEMA_VERSION,
        tier: options.tier,
        generatedAt: deps.now().toISOString(),
        app: {
          ...deps.revision(),
          subject: SUBJECT,
          servedBuild:
            "dist/ (production build), served by the harness on 127.0.0.1",
        },
        corpus: {
          options: corpusOptions,
          checksum: files.length > 0 ? corpusChecksum(files) : "n/a",
          fileCount: files.length,
          noteCount: corpusOptions.noteCount,
          shapes: [...SHAPE_IDS],
          description: describeCorpus(corpusOptions, files.length),
        },
        machine,
        browser: browserInfo,
        node: process.version,
        sampleSizes: sampleSizes(options, files.length),
        comparator: null,
        budgets: orderedBudgets(budgets),
        regressions: [],
        regressionNote: null,
        bundle: deps.bundle(),
        inputMethods,
        accessibility,
        checklist: [...CHECKLIST],
        limitations: limitations(options.tier, machine),
        reproduce: { command: reproduceCommand(options) },
        gate: computeGate({
          tier: options.tier,
          budgets: [],
          regressions: [],
          inputMethods: [],
          accessibility: [],
        }),
      };
      return report;
    };

    let draft = draftReport();
    let comparison = await compareWith(draft, options, deps);
    // A regression gets one retry: shared runners are noisy, and a real
    // regression fails twice.
    if (draftCtx && comparison.regressions.some((r) => r.verdict === "Fail")) {
      deps.log(
        "Regression on the first attempt; measuring P1-small, P1, P2, P3a, P3b and P4 once more",
      );
      retried = true;
      budgets = (await measureBudgets(draftCtx, deps.scenarios, timeoutMs))
        .budgets;
      draft = draftReport();
      comparison = await compareWith(draft, options, deps);
    }
    const report: BenchReport = {
      ...draft,
      comparator: comparison.comparator,
      regressions: comparison.regressions,
      regressionNote: comparison.note,
      limitations: retried
        ? [
            ...draft.limitations,
            "The first attempt regressed against the baseline, so P1-small, P1, P2, P3a, P3b and P4 were measured once more; these are the second attempt's numbers.",
          ]
        : draft.limitations,
    };
    report.gate = computeGate({
      tier: report.tier,
      budgets: report.budgets,
      regressions: report.regressions,
      inputMethods: report.inputMethods,
      accessibility: report.accessibility,
    });
    return { report, notices: comparison.notices };
  } finally {
    for (const close of cleanup.reverse()) {
      await close().catch(() => undefined);
    }
  }
};
