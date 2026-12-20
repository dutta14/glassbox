import type { BrowserChoice } from "./browser/launch.ts";
import { DEFAULT_CORPUS_OPTIONS } from "./corpus/generate.ts";
import type { Tier } from "./types.ts";

export const DEFAULT_OUT_DIR = "bench/editor/results";
export const SMOKE_CI_BASELINE = "bench/editor/baselines/smoke-ci.json";
export const SMOKE_NOTES = 200;
/**
 * The fixed gap between P1 keystrokes. 20 ms keeps the absolute tier (90
 * P1-small runs of 520 keystrokes plus one full-library P1 run per position)
 * under an hour on a laptop.
 */
export const DEFAULT_KEY_DELAY_MS = 20;

export interface CliOptions {
  tier: Tier;
  seed: number;
  /** Ordinary notes in the corpus. */
  notes: number;
  /** Overrides the runs per scenario (and per P1-small position). */
  runs: number | null;
  /** P1 runs per position over the whole corpus; null: 1 absolute, 0 smoke. */
  p1FullRuns: number | null;
  keyDelayMs: number;
  outDir: string;
  /** null: no comparison. A path: compare against that report. */
  compare: string | null;
  /** null: do not record. "auto": the dated name in baselines/. A path: there. */
  record: string | null;
  browser: BrowserChoice;
  referenceMachine: boolean;
  /** Per-scenario timeout. */
  timeoutMinutes: number;
  /** Read a corpus written earlier (under the OS temp dir) instead of generating. */
  corpusDir: string | null;
}

export class UsageError extends Error {}

const BROWSERS: readonly BrowserChoice[] = ["auto", "chrome", "chromium"];

export const USAGE = `Usage: node bench/editor/run.ts [options]

  --smoke                 Smoke tier: small corpus, small samples, regression check only
  --seed <n>              Corpus seed (default ${DEFAULT_CORPUS_OPTIONS.seed})
  --notes <n>             Ordinary notes in the corpus (default ${DEFAULT_CORPUS_OPTIONS.noteCount}, smoke ${SMOKE_NOTES})
  --runs <n>              Runs per scenario and per P1-small position (default 30, smoke 5/10)
  --p1-full-runs <n>      P1 runs per position over the whole corpus (default 1, smoke 0);
                          P1 is judged only when this is 30 or more
  --key-delay <ms>        Gap between P1 keystrokes (default ${DEFAULT_KEY_DELAY_MS})
  --out <dir>             Where reports go (default ${DEFAULT_OUT_DIR}, gitignored)
  --compare [path]        Compare with a baseline report (smoke default ${SMOKE_CI_BASELINE})
  --record [path]         Also write the report as a new baseline; never overwrites
  --browser <choice>      auto | chrome | chromium (default auto)
  --reference-machine     Assert this is the designated reference machine
  --timeout <minutes>     Per-scenario timeout (default 240, smoke 10)
  --corpus <dir>          Use a corpus written earlier under the OS temp directory
  --help                  Print this help`;

const positiveInt = (flag: string, raw: string | undefined): number => {
  const value = Number(raw);
  if (raw === undefined || !Number.isInteger(value) || value < 1) {
    throw new UsageError(`${flag} needs a positive whole number`);
  }
  return value;
};

const nonNegativeInt = (flag: string, raw: string | undefined): number => {
  const value = Number(raw);
  if (raw === undefined || !Number.isInteger(value) || value < 0) {
    throw new UsageError(`${flag} needs a whole number of 0 or more`);
  }
  return value;
};

/** Parses argv (without node and the script). Throws UsageError on bad input. */
export const parseCliArgs = (argv: readonly string[]): CliOptions | "help" => {
  const smoke = argv.includes("--smoke");
  const options: CliOptions = {
    tier: smoke ? "smoke" : "absolute",
    seed: DEFAULT_CORPUS_OPTIONS.seed,
    notes: smoke ? SMOKE_NOTES : DEFAULT_CORPUS_OPTIONS.noteCount,
    runs: null,
    p1FullRuns: null,
    keyDelayMs: DEFAULT_KEY_DELAY_MS,
    outDir: DEFAULT_OUT_DIR,
    compare: null,
    record: null,
    browser: "auto",
    referenceMachine: false,
    timeoutMinutes: smoke ? 10 : 240,
    corpusDir: null,
  };
  const optionalValue = (i: number): string | null => {
    const next = argv[i + 1];
    return next !== undefined && !next.startsWith("--") ? next : null;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    switch (flag) {
      case "--help":
      case "-h":
        return "help";
      case "--smoke":
        break;
      case "--seed": {
        const seed = Number(value);
        if (value === undefined || !Number.isInteger(seed)) {
          throw new UsageError("--seed needs a whole number");
        }
        options.seed = seed;
        i += 1;
        break;
      }
      case "--notes":
        options.notes = positiveInt(flag, value);
        i += 1;
        break;
      case "--runs":
        options.runs = positiveInt(flag, value);
        i += 1;
        break;
      case "--p1-full-runs":
        options.p1FullRuns = nonNegativeInt(flag, value);
        i += 1;
        break;
      case "--key-delay":
        options.keyDelayMs = positiveInt(flag, value);
        i += 1;
        break;
      case "--timeout":
        options.timeoutMinutes = positiveInt(flag, value);
        i += 1;
        break;
      case "--out":
        if (value === undefined)
          throw new UsageError("--out needs a directory");
        options.outDir = value;
        i += 1;
        break;
      case "--corpus":
        if (value === undefined)
          throw new UsageError("--corpus needs a directory");
        options.corpusDir = value;
        i += 1;
        break;
      case "--browser":
        if (!BROWSERS.includes(value as BrowserChoice)) {
          throw new UsageError(
            `--browser must be one of ${BROWSERS.join(", ")}`,
          );
        }
        options.browser = value as BrowserChoice;
        i += 1;
        break;
      case "--reference-machine":
        options.referenceMachine = true;
        break;
      case "--compare": {
        const path = optionalValue(i);
        options.compare = path ?? SMOKE_CI_BASELINE;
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
        throw new UsageError(`Unknown option ${flag}`);
    }
  }
  return options;
};

/** The command that reproduces a run, printed in every report. */
export const reproduceCommand = (o: CliOptions): string => {
  const parts = [
    `npm run ${o.tier === "smoke" ? "bench:editor:smoke" : "bench:editor"} --`,
  ];
  parts.push(`--seed ${o.seed}`, `--notes ${o.notes}`);
  if (o.runs !== null) parts.push(`--runs ${o.runs}`);
  if (o.p1FullRuns !== null) parts.push(`--p1-full-runs ${o.p1FullRuns}`);
  parts.push(`--key-delay ${o.keyDelayMs}`, `--browser ${o.browser}`);
  if (o.referenceMachine) parts.push("--reference-machine");
  return parts.join(" ");
};
