import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import {
  checkAgainst,
  emptyBaseline,
  gzipSize,
  initialAssets,
  lastEntry,
  parseBaseline,
  summariseFiles,
} from "./bundle.ts";
import type { BundleSummary, MachineInfo } from "./types.ts";

/** Everything that builds the app. A diff here means dist/ is not the commit. */
export const APP_PATHS = [
  "src",
  "public",
  "index.html",
  "package-lock.json",
  "vite.config.ts",
  "tsconfig.app.json",
] as const;

const git = (root: string, args: string[]): string | null => {
  try {
    return execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
};

export interface Revision {
  commit: string;
  appTreeClean: boolean;
  /** Changed app paths judged not to affect the build, and why. */
  ignoredChanges: string[];
}

/** 1-based inclusive line range of the top-level `test: {` block, or null. */
export const testBlockLines = (
  text: string,
): { start: number; end: number } | null => {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => /^\s*test:\s*\{/.test(l));
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < lines.length; i += 1) {
    for (const ch of lines[i] ?? "") {
      if (ch === "{") depth += 1;
      else if (ch === "}") depth -= 1;
    }
    if (depth === 0) return { start: start + 1, end: i + 1 };
  }
  return null;
};

/** Whether every hunk of a `git diff -U0` lies strictly inside a range. */
const hunksInside = (
  diff: string,
  side: "old" | "new",
  block: { start: number; end: number },
): boolean => {
  const headers = [
    ...diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm),
  ];
  if (headers.length === 0) return false;
  return headers.every((h) => {
    const from = Number(side === "old" ? h[1] : h[3]);
    const count = Number((side === "old" ? h[2] : h[4]) ?? "1");
    // A zero count is a pure insertion or deletion after line `from`.
    const first = count === 0 ? from + 1 : from;
    const last = count === 0 ? from : from + count - 1;
    return first > block.start && last < block.end;
  });
};

/**
 * True when a vite.config.ts diff only touches the vitest `test` block, which
 * configures the unit tests and cannot change what `vite build` emits.
 */
export const onlyTestBlockChanged = (
  before: string,
  after: string,
  diff: string,
): boolean => {
  const old = testBlockLines(before);
  const now = testBlockLines(after);
  return (
    old !== null &&
    now !== null &&
    hunksInside(diff, "old", old) &&
    hunksInside(diff, "new", now)
  );
};

/** Paths from `git diff --name-only` and `git ls-files --others` output. */
export const changedPaths = (tracked: string, untracked: string): string[] =>
  [...tracked.split("\n"), ...untracked.split("\n")]
    .map((l) => l.trim())
    .filter((l) => l !== "");

export const gitRevision = (root: string): Revision => {
  const commit = git(root, ["rev-parse", "--short", "HEAD"]) ?? "unknown";
  // Name-only listings: porcelain status lines start with a space that the
  // trimmed output would eat from the first line.
  const tracked = git(root, [
    "diff",
    "--name-only",
    "HEAD",
    "--",
    ...APP_PATHS,
  ]);
  const untracked = git(root, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "--",
    ...APP_PATHS,
  ]);
  if (tracked === null || untracked === null) {
    return { commit, appTreeClean: false, ignoredChanges: [] };
  }
  const changed = changedPaths(tracked, untracked);
  const ignoredChanges: string[] = [];
  const remaining = changed.filter((path) => {
    if (path !== "vite.config.ts") return true;
    const before = git(root, ["show", "HEAD:vite.config.ts"]);
    const diff = git(root, ["diff", "-U0", "HEAD", "--", "vite.config.ts"]);
    const after = existsSync(join(root, path))
      ? readFileSync(join(root, path), "utf8")
      : null;
    if (
      before !== null &&
      diff !== null &&
      after !== null &&
      onlyTestBlockChanged(before, after, diff)
    ) {
      ignoredChanges.push(
        "vite.config.ts: only its vitest test block differs, which does not change the build",
      );
      return false;
    }
    return true;
  });
  return { commit, appTreeClean: remaining.length === 0, ignoredChanges };
};

export const machineInfo = (referenceMachine: boolean): MachineInfo => {
  const cpus = os.cpus();
  return {
    os: `${os.platform()} ${os.release()}`,
    arch: os.arch(),
    cpuModel: cpus[0]?.model.trim() ?? "unknown",
    cores: cpus.length,
    memoryGiB: Math.round(os.totalmem() / 2 ** 30),
    referenceMachine,
  };
};

const newestMtime = (path: string): number => {
  if (!existsSync(path)) return 0;
  const info = statSync(path);
  if (!info.isDirectory()) return info.mtimeMs;
  let newest = info.mtimeMs;
  for (const entry of readdirSync(path)) {
    newest = Math.max(newest, newestMtime(join(path, entry)));
  }
  return newest;
};

/**
 * The harness measures the production build and does not build it: run
 * `npm run build` first. Returns why dist/ cannot be used, or null.
 */
export const buildProblem = (root: string): string | null => {
  const index = join(root, "dist", "index.html");
  if (!existsSync(index)) {
    return "dist/index.html not found: run `npm run build` first";
  }
  const built = statSync(index).mtimeMs;
  const sources = Math.max(
    newestMtime(join(root, "src")),
    newestMtime(join(root, "index.html")),
  );
  return sources > built
    ? "dist/ is older than src/: run `npm run build` so the harness measures this revision"
    : null;
};

/** P7's recorded half: the initial route's gzip size against bundle.json. */
export const bundleSummary = (root: string): BundleSummary | null => {
  const dist = join(root, "dist");
  const index = join(dist, "index.html");
  if (!existsSync(index)) return null;
  const files = initialAssets(readFileSync(index, "utf8")).flatMap((path) => {
    const file = join(dist, path);
    return existsSync(file)
      ? [{ path, gzipBytes: gzipSize(readFileSync(file)) }]
      : [];
  });
  const sizes = summariseFiles(files);
  const baselinePath = join(root, "bench/editor/baselines/bundle.json");
  const baseline = existsSync(baselinePath)
    ? parseBaseline(readFileSync(baselinePath, "utf8"))
    : emptyBaseline();
  const last = lastEntry(baseline);
  return {
    ...sizes,
    files,
    comparator: last
      ? { date: last.date, totalGzipBytes: last.totalGzipBytes }
      : null,
    growthBytes: last ? checkAgainst(sizes, baseline).growthBytes : null,
  };
};
