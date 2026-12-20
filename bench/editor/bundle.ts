import { gzipSync } from "node:zlib";

export interface BundleFile {
  path: string;
  gzipBytes: number;
}

export interface BundleEntry {
  date: string;
  commit: string | null;
  node: string;
  justification: string;
  jsGzipBytes: number;
  cssGzipBytes: number;
  totalGzipBytes: number;
  files: BundleFile[];
}

export interface BundleBaseline {
  schemaVersion: 1;
  /** Append-only. The last entry is the one the check compares against. */
  entries: BundleEntry[];
}

export const gzipSize = (data: Uint8Array | string): number =>
  gzipSync(data, { level: 9 }).length;

/**
 * Every asset the initial route needs: scripts, modulepreloads and
 * stylesheets named in index.html. Lazy chunks are excluded because they are
 * not downloaded on first load.
 */
export const initialAssets = (html: string): string[] => {
  const found = new Set<string>();
  const tags = html.match(/<(script|link)\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const isScript = /^<script/i.test(tag);
    const rel = /\brel=["']([^"']+)["']/i.exec(tag)?.[1] ?? "";
    const wanted = isScript || rel === "modulepreload" || rel === "stylesheet";
    if (!wanted) continue;
    const ref = /\b(?:src|href)=["']([^"']+)["']/i.exec(tag)?.[1];
    if (ref && !/^https?:/i.test(ref)) {
      found.add(ref.replace(/^\.?\//, "").replace(/^\/+/, ""));
    }
  }
  return [...found].sort();
};

export const emptyBaseline = (): BundleBaseline => ({
  schemaVersion: 1,
  entries: [],
});

export const lastEntry = (baseline: BundleBaseline): BundleEntry | null =>
  baseline.entries.at(-1) ?? null;

export interface BundleCheck {
  ok: boolean;
  growthBytes: number | null;
  message: string;
}

/** Any growth over the last recorded entry fails; shrinking passes. */
export const checkAgainst = (
  current: Pick<BundleEntry, "totalGzipBytes">,
  baseline: BundleBaseline,
): BundleCheck => {
  const last = lastEntry(baseline);
  if (!last) {
    return {
      ok: false,
      growthBytes: null,
      message:
        'No bundle baseline recorded. Run: node scripts/check-bundle.mjs --update "<justification>"',
    };
  }
  const growthBytes = current.totalGzipBytes - last.totalGzipBytes;
  return growthBytes > 0
    ? {
        ok: false,
        growthBytes,
        message: `Initial route grew by ${growthBytes} bytes gzip (${last.totalGzipBytes} to ${current.totalGzipBytes}). Shrink it, or justify it with --update "<reason>".`,
      }
    : {
        ok: true,
        growthBytes,
        message: `Initial route ${current.totalGzipBytes} bytes gzip, ${growthBytes === 0 ? "unchanged from" : `${-growthBytes} bytes under`} the recorded ${last.totalGzipBytes}.`,
      };
};

/** Appends; never rewrites an earlier entry. */
export const appendEntry = (
  baseline: BundleBaseline,
  entry: BundleEntry,
): BundleBaseline => {
  if (entry.justification.trim().length === 0) {
    throw new Error("A bundle baseline entry needs a justification");
  }
  return { ...baseline, entries: [...baseline.entries, entry] };
};

export const parseBaseline = (raw: string): BundleBaseline => {
  const data: unknown = JSON.parse(raw);
  if (
    typeof data !== "object" ||
    data === null ||
    !("entries" in data) ||
    !Array.isArray(data.entries)
  ) {
    throw new Error("bundle.json is not a bundle baseline");
  }
  return data as BundleBaseline;
};

export const summariseFiles = (
  files: BundleFile[],
): Pick<BundleEntry, "jsGzipBytes" | "cssGzipBytes" | "totalGzipBytes"> => {
  const sum = (ext: string) =>
    files
      .filter((f) => f.path.endsWith(ext))
      .reduce((total, f) => total + f.gzipBytes, 0);
  const jsGzipBytes = sum(".js");
  const cssGzipBytes = sum(".css");
  return {
    jsGzipBytes,
    cssGzipBytes,
    totalGzipBytes: files.reduce((t, f) => t + f.gzipBytes, 0),
  };
};
