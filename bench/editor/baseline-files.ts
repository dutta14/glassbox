import type { BenchReport } from "./types.ts";

export const BASELINE_DIR = "bench/editor/baselines";

/** `textarea-<shortsha>-<YYYYMMDD>-<tier>.json`, from the report itself. */
export const baselineName = (report: BenchReport): string => {
  const day = report.generatedAt.slice(0, 10).replace(/-/g, "");
  return `${report.app.subject}-${report.app.commit}-${day}-${report.tier}.json`;
};

/** The Markdown file that sits beside a JSON report. */
export const markdownPathFor = (jsonPath: string): string =>
  jsonPath.endsWith(".json") ? `${jsonPath.slice(0, -5)}.md` : `${jsonPath}.md`;

/** A run's output name in --out: tier plus a sortable UTC timestamp. */
export const resultName = (report: BenchReport): string =>
  `${report.tier}-${report.generatedAt.replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}.json`;

export class BaselineExistsError extends Error {}

export interface ExclusiveWriter {
  exists: (path: string) => boolean;
  /** Creates the file; must fail if it already exists (flag "wx"). */
  createNew: (path: string, data: string) => Promise<void>;
}

/**
 * Baselines are append-only: recording refuses to touch an existing file,
 * checking both files before writing either, and writing each with "wx" so a
 * race cannot overwrite one either.
 */
export const recordBaseline = async (
  jsonPath: string,
  json: string,
  markdown: string,
  fs: ExclusiveWriter,
): Promise<string[]> => {
  const mdPath = markdownPathFor(jsonPath);
  const taken = [jsonPath, mdPath].filter((p) => fs.exists(p));
  if (taken.length > 0) {
    throw new BaselineExistsError(
      `Refusing to overwrite ${taken.join(" and ")}: baselines are append-only. Record under a new name or delete the file in its own reviewed commit.`,
    );
  }
  await fs.createNew(jsonPath, json);
  await fs.createNew(mdPath, markdown);
  return [jsonPath, mdPath];
};

/**
 * What stops a run being recorded as a baseline: anything that should have
 * been measured and produced no numbers (no browser, timeout, missing corpus).
 * A budget with numbers but too few runs, such as P1 with one full-library
 * run, is recorded: its Not measured verdict and reason travel with it.
 */
export const recordBlockers = (report: BenchReport): string[] =>
  report.gate.harnessFailureIds.filter((id) => {
    const budget = report.budgets.find((b) => b.id === id);
    return !budget || budget.stats === null;
  });
