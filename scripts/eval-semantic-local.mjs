// Contract: specs/roadmap-architecture/ai-05-semantic-retrieval.md
//
// The local-only real-model run of the AI 05 candidates evaluation (D5).
//
//   node scripts/eval-semantic-local.mjs [--fetch-only] [-- <candidates flags>]
//
// 1. Installs the pinned runtime (onnxruntime-web, @huggingface/tokenizers)
//    into .cache/semantic-runtime/, outside package.json and the lockfile, so
//    CI installs never grow.
// 2. Downloads the pinned model files from the pinned Hugging Face revision
//    into .cache/semantic/, verifying each file's size and sha256. A mismatch
//    deletes the file and exits 1. Verified files are reused on later runs.
// 3. Checks the runtime's WASM binary against its pinned SRI hash.
// 4. Runs `node bench/retrieval/candidates/run.ts --embedder minilm`, passing
//    through every flag after `--`.
//
// .cache/ is gitignored. Refused when CI is set: tests and CI never download
// a model.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  planRuntimeInstall,
  RUNTIME_PINS as RUNTIME,
} from "../bench/retrieval/candidates/runtime.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const runtimeDir = resolve(root, ".cache/semantic-runtime");
const assetDir = resolve(root, ".cache/semantic");

const WASM = {
  path: "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm",
  bytes: 14_848_852,
  sri: "sha256-S4hMIDsPpI0Fe+MzLGVRP/hao8W93WlGrMD6t+zaAB0=",
};
const MODEL_REVISION = "751bff37182d3f1213fa05d7196b954e230abad9";
const MODEL_BASE = `https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/${MODEL_REVISION}/`;
const MODEL_DIR = "models/all-MiniLM-L6-v2/751bff3";
const MODEL_FILES = [
  {
    path: "onnx/model_quantized.onnx",
    bytes: 22_972_370,
    sha256: "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1",
  },
  {
    path: "tokenizer.json",
    bytes: 711_661,
    sha256: "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0",
  },
  {
    path: "config.json",
    bytes: 650,
    sha256: "7135149f7cffa1a573466c6e4d8423ed73b62fd2332c575bf738a0d033f70df7",
  },
  {
    path: "tokenizer_config.json",
    bytes: 366,
    sha256: "9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3",
  },
];

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

const fail = (message, code = 1) => {
  console.error(message);
  process.exit(code);
};

const installedVersion = async (name) => {
  try {
    const raw = await readFile(
      resolve(runtimeDir, "node_modules", name, "package.json"),
      "utf8",
    );
    return JSON.parse(raw).version;
  } catch {
    return null;
  }
};

const ensureRuntime = async () => {
  const installed = {};
  for (const name of Object.keys(RUNTIME)) {
    installed[name] = await installedVersion(name);
  }
  const plan = planRuntimeInstall(installed);
  if (plan !== null) {
    await mkdir(runtimeDir, { recursive: true });
    await writeFile(resolve(runtimeDir, "package.json"), plan.packageJson);
    const specs = Object.entries(RUNTIME).map(([n, v]) => `${n}@${v}`);
    console.log(`Installing ${specs.join(", ")} into .cache/semantic-runtime`);
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    const result = spawnSync(npm, plan.args, {
      cwd: runtimeDir,
      stdio: "inherit",
    });
    if (result.status !== 0) fail("Runtime install failed.", 2);
  }
  const wasm = await readFile(resolve(runtimeDir, WASM.path));
  const sri = `sha256-${createHash("sha256").update(wasm).digest("base64")}`;
  if (wasm.byteLength !== WASM.bytes || sri !== WASM.sri) {
    fail(
      `onnxruntime-web WASM does not match its pin: ${wasm.byteLength} B ${sri}, expected ${WASM.bytes} B ${WASM.sri}.`,
    );
  }
  console.log(
    `Runtime verified: onnxruntime-web ${RUNTIME["onnxruntime-web"]} WASM ${WASM.sri}`,
  );
};

const ensureModel = async () => {
  for (const file of MODEL_FILES) {
    const target = resolve(assetDir, MODEL_DIR, file.path);
    if (existsSync(target)) {
      const bytes = await readFile(target);
      if (bytes.byteLength === file.bytes && sha256(bytes) === file.sha256) {
        continue;
      }
      await rm(target);
    }
    const url = `${MODEL_BASE}${file.path}`;
    console.log(`Downloading ${url}`);
    const response = await fetch(url, { redirect: "follow" });
    if (!response.ok) fail(`${url}: HTTP ${response.status}`, 2);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.byteLength !== file.bytes || sha256(bytes) !== file.sha256) {
      fail(
        `${file.path} failed verification (${bytes.byteLength} B, sha256 ${sha256(bytes)}); discarded.`,
      );
    }
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
  }
  console.log(
    `Model verified: Xenova/all-MiniLM-L6-v2 @ ${MODEL_REVISION.slice(0, 7)}`,
  );
};

if (process.env.CI) {
  fail(
    "Refusing to download model assets under CI: tests and CI use the fake embedder only.",
    2,
  );
}

const argv = process.argv.slice(2);
const split = argv.indexOf("--");
const own = split === -1 ? argv : argv.slice(0, split);
const passThrough = split === -1 ? [] : argv.slice(split + 1);

await ensureRuntime();
await ensureModel();

if (!own.includes("--fetch-only")) {
  const result = spawnSync(
    process.execPath,
    [
      "bench/retrieval/candidates/run.ts",
      "--embedder",
      "minilm",
      ...passThrough,
    ],
    { cwd: root, stdio: "inherit" },
  );
  process.exitCode = result.status ?? 2;
}
