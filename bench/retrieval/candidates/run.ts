import "../resolve-hooks.ts";

/**
 * The AI 05 candidates runner: tfidf, bm25, dense and hybrid over the dev
 * partition, judged by the D6 thresholds. Dev only; it never reads the
 * held-out partition. Exit codes: see USAGE in cli.ts.
 */

// The same pinned zone as bench/retrieval/run.ts, so windows match CI.
process.env.TZ = "UTC";

const { execFileSync } = await import("node:child_process");
const { existsSync } = await import("node:fs");
const { mkdir, readFile, readdir, writeFile } =
  await import("node:fs/promises");
const { dirname, resolve } = await import("node:path");
const { fileURLToPath } = await import("node:url");
const { main } = await import("./cli.ts");
const { fakeEmbedder } = await import("../../../src/semantic/embedder/fake.ts");

const here = dirname(fileURLToPath(import.meta.url));
const harness = resolve(here, "..");
const root = resolve(here, "../../..");
const inRepo = (path: string) => resolve(root, path);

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

const versionOf = async (
  runtimeDir: string,
  name: string,
): Promise<string | null> => {
  try {
    const raw = await readFile(
      resolve(inRepo(runtimeDir), "node_modules", name, "package.json"),
      "utf8",
    );
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" &&
      parsed !== null &&
      "version" in parsed &&
      typeof parsed.version === "string"
      ? parsed.version
      : null;
  } catch {
    return null;
  }
};

const argv = process.argv.slice(2);
const runtimeArg = argv.indexOf("--runtime-dir");
const runtimeDir =
  runtimeArg === -1
    ? ".cache/semantic-runtime"
    : (argv[runtimeArg + 1] ?? ".cache/semantic-runtime");
const runtime: Record<string, string> = {};
if (argv.includes("minilm")) {
  for (const name of ["onnxruntime-web", "@huggingface/tokenizers"]) {
    const version = await versionOf(runtimeDir, name);
    if (version) runtime[name] = version;
  }
}

const code = await main(argv, {
  reader: {
    read: (path) => readFile(resolve(harness, path), "utf8"),
    list: (dir) => readdir(resolve(harness, dir)),
  },
  makeEmbedder: async (kind, options) => {
    if (kind === "fake") return fakeEmbedder;
    const { createMinilmEmbedder } = await import("./minilm.ts");
    return createMinilmEmbedder({
      modelDir: inRepo(options.modelDir),
      runtimeDir: inRepo(options.runtimeDir),
    });
  },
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
  timer: () => performance.now(),
  env: {
    ci: Boolean(process.env.CI),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    timezone: process.env.TZ ?? "unset",
    runtime,
  },
  log: (line) => console.log(line),
  error: (line) => console.error(line),
});

process.exitCode = code;
