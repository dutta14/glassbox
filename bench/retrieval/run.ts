import "./resolve-hooks.ts";

/**
 * The retrieval evaluation CLI. Headless: it imports the app's engine
 * read-only and reads nothing outside bench/retrieval/ except the baselines
 * and reports it writes. Exit codes: see USAGE in cli.ts.
 */

// The router's recent windows use local midnight; pin the zone so every
// machine measures the same windows as CI (which also sets TZ=UTC).
process.env.TZ = "UTC";

const { execFileSync } = await import("node:child_process");
const { existsSync } = await import("node:fs");
const { mkdir, readFile, readdir, writeFile } =
  await import("node:fs/promises");
const { userInfo } = await import("node:os");
const { dirname, resolve } = await import("node:path");
const { fileURLToPath } = await import("node:url");
const { createTfidfRouterAdapter } = await import("./adapter.ts");
const { defaultLoadHeldout, main } = await import("./cli.ts");

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const inRepo = (path: string) => resolve(root, path);
const inHarness = (path: string) => resolve(here, path);

const git = (args: string[]): string | null => {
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

const osUser = (): string => {
  try {
    return userInfo().username;
  } catch {
    return "unknown";
  }
};

const code = await main(process.argv.slice(2), {
  reader: {
    read: (path) => readFile(inHarness(path), "utf8"),
    list: (dir) => readdir(inHarness(dir)),
  },
  writeFixture: (path, data) => writeFile(inHarness(path), data),
  loadHeldout: defaultLoadHeldout,
  makeAdapter: createTfidfRouterAdapter,
  git: () => {
    const status = git([
      "status",
      "--porcelain",
      "--",
      "src/engine",
      "src/types.ts",
    ]);
    const user = git(["config", "user.name"]);
    return {
      commit: git(["rev-parse", "--short", "HEAD"]) ?? "unknown",
      engineTree: git(["rev-parse", "HEAD:src/engine"]) ?? "unknown",
      engineClean: status === null ? null : status === "",
      user: user === null || user === "" ? null : user,
    };
  },
  files: {
    exists: (path) => existsSync(inRepo(path)),
    createNew: async (path, data) => {
      await mkdir(dirname(inRepo(path)), { recursive: true });
      await writeFile(inRepo(path), data, { flag: "wx" });
    },
    readText: async (path) => {
      try {
        return await readFile(inRepo(path), "utf8");
      } catch {
        return null;
      }
    },
    writeText: async (path, data) => {
      await mkdir(dirname(inRepo(path)), { recursive: true });
      await writeFile(inRepo(path), data);
    },
    list: async (dir) => {
      try {
        return (await readdir(inRepo(dir))).sort();
      } catch {
        return [];
      }
    },
  },
  clock: () => new Date(),
  env: {
    githubEvent: process.env.GITHUB_EVENT_NAME,
    osUser: osUser(),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    timezone: process.env.TZ ?? "unset",
  },
  log: (line) => console.log(line),
  error: (line) => console.error(line),
});

process.exitCode = code;
