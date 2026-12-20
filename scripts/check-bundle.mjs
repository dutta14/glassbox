// P7 guard: fails when the initial route's gzip size grows past the last
// recorded baseline. `--update "<justification>"` appends a new entry.
// Logic lives in bench/editor/bundle.ts; this file only does the I/O.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  appendEntry,
  checkAgainst,
  emptyBaseline,
  gzipSize,
  initialAssets,
  parseBaseline,
  summariseFiles,
} from "../bench/editor/bundle.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const baselinePath = join(root, "bench/editor/baselines/bundle.json");

const args = process.argv.slice(2);
const updateAt = args.indexOf("--update");
const justification = updateAt >= 0 ? (args[updateAt + 1] ?? "") : null;

if (!existsSync(join(dist, "index.html"))) {
  console.error("dist/index.html not found. Run `npm run build` first.");
  process.exit(2);
}

const html = readFileSync(join(dist, "index.html"), "utf8");
const files = initialAssets(html).map((path) => {
  const file = join(dist, path);
  if (!existsSync(file)) {
    console.error(`index.html references ${path}, which is not in dist/.`);
    process.exit(2);
  }
  return { path, gzipBytes: gzipSize(readFileSync(file)) };
});
const sizes = summariseFiles(files);

const baseline = existsSync(baselinePath)
  ? parseBaseline(readFileSync(baselinePath, "utf8"))
  : emptyBaseline();

console.log("Initial route, gzip level 9:");
for (const f of files) console.log(`  ${f.path}  ${f.gzipBytes} B`);
console.log(`  total  ${sizes.totalGzipBytes} B`);

if (justification !== null) {
  if (justification.trim().length === 0) {
    console.error('--update needs a justification: --update "<reason>"');
    process.exit(2);
  }
  let commit = null;
  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
  } catch {
    commit = null;
  }
  const next = appendEntry(baseline, {
    date: new Date().toISOString(),
    commit,
    node: process.version,
    justification: justification.trim(),
    ...sizes,
    files,
  });
  writeFileSync(baselinePath, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`Appended entry ${next.entries.length} to ${baselinePath}`);
  process.exit(0);
}

const result = checkAgainst(sizes, baseline);
console.log(result.message);
process.exit(result.ok ? 0 : 1);
