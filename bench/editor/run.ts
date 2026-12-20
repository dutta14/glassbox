import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BASELINE_DIR,
  baselineName,
  markdownPathFor,
  recordBaseline,
  recordBlockers,
  resultName,
} from "./baseline-files.ts";
import { launchBrowser } from "./browser/launch.ts";
import { startServer } from "./browser/server.ts";
import { parseCliArgs, USAGE, UsageError } from "./cli-args.ts";
import { generateBenchCorpus } from "./corpus/generate.ts";
import { readCorpus } from "./corpus/write.ts";
import {
  buildProblem,
  bundleSummary,
  gitRevision,
  machineInfo,
} from "./environment.ts";
import { parseManualTable, type ManualTable } from "./manual.ts";
import { renderMarkdown } from "./report.ts";
import { REAL_SCENARIOS, runBench, type RunnerDeps } from "./runner.ts";

/**
 * The editor benchmark CLI. Measures the production build in dist/ (run
 * `npm run build` first). Exit codes: 0 gate held, 1 a budget, scenario or
 * regression failed, 2 something that should have been measured was not.
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const at = (path: string) => resolve(root, path);

const readText = async (path: string): Promise<string | null> => {
  try {
    return await readFile(at(path), "utf8");
  } catch {
    return null;
  }
};

const loadManual = async (path: string): Promise<ManualTable | null> => {
  const raw = await readText(path);
  return raw === null ? null : parseManualTable(raw);
};

const main = async (): Promise<number> => {
  let parsed;
  try {
    parsed = parseCliArgs(process.argv.slice(2));
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(`${error.message}\n\n${USAGE}`);
      return 2;
    }
    throw error;
  }
  if (parsed === "help") {
    console.log(USAGE);
    return 0;
  }
  const options = parsed;
  const log = (line: string) =>
    console.log(`[${new Date().toISOString().slice(11, 19)}] ${line}`);

  const deps: RunnerDeps = {
    buildProblem: () => buildProblem(root),
    loadCorpus: async (corpusOptions) => {
      if (options.corpusDir !== null) {
        const { manifest, files } = await readCorpus(options.corpusDir);
        return { options: manifest.options, files };
      }
      return {
        options: corpusOptions,
        files: generateBenchCorpus(corpusOptions).files,
      };
    },
    launch: launchBrowser,
    serve: async (libraries) => {
      const server = await startServer({ "/": at("dist") });
      for (const [route, body] of Object.entries(libraries)) {
        server.setRoute(route, {
          contentType: "application/json; charset=utf-8",
          body,
        });
      }
      return server;
    },
    scenarios: REAL_SCENARIOS,
    revision: () => gitRevision(root),
    machine: machineInfo,
    bundle: () => bundleSummary(root),
    readText,
    manual: {
      ime: await loadManual("bench/editor/ime/manual-passes.json"),
      a11y: await loadManual("bench/editor/a11y/manual-passes.json"),
    },
    now: () => new Date(),
    log,
  };

  log(
    `Editor benchmark, ${options.tier} tier, ${options.notes} notes, seed ${options.seed}`,
  );
  const { report, notices } = await runBench(options, deps);
  const json = `${JSON.stringify(report, null, 2)}\n`;
  const markdown = renderMarkdown(report);

  const outDir = at(options.outDir);
  await mkdir(outDir, { recursive: true });
  const outJson = join(outDir, resultName(report));
  await writeFile(outJson, json);
  await writeFile(markdownPathFor(outJson), markdown);
  log(
    `Report: ${relative(root, outJson)} and ${relative(root, markdownPathFor(outJson))}`,
  );

  const blockers = recordBlockers(report);
  if (options.record !== null && blockers.length > 0) {
    console.error(
      `Not recording a baseline: ${blockers.join(" ")} could not be measured.`,
    );
    return 2;
  }
  if (options.record !== null) {
    const target = at(
      options.record === "auto"
        ? join(BASELINE_DIR, baselineName(report))
        : options.record,
    );
    await mkdir(dirname(target), { recursive: true });
    try {
      const written = await recordBaseline(target, json, markdown, {
        exists: existsSync,
        createNew: (path, data) => writeFile(path, data, { flag: "wx" }),
      });
      log(
        `Recorded baseline: ${written.map((p) => relative(root, p)).join(" and ")}`,
      );
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      return 2;
    }
  }

  for (const notice of notices) {
    console.log(
      process.env.GITHUB_ACTIONS ? `::notice::${notice}` : `Notice: ${notice}`,
    );
  }
  console.log(report.gate.summary);
  return report.gate.exitCode;
};

process.exitCode = await main();
