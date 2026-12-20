import type {
  Manifest,
  Partition,
  QueryCase,
  QueryFile,
  QueryIndexEntry,
} from "./schema.ts";

/**
 * Criterion 3. Development and held-out questions are split by family, and
 * no family or near-duplicate pair may straddle the split.
 *
 * Near-duplicate: the Jaccard similarity of two questions' normalised token
 * sets is at least 0.8. Normalised tokens are the question lowercased, with
 * apostrophes and diacritics removed, split on anything that is not a letter
 * or digit. Stopwords are kept and nothing is stemmed, so the measure is
 * independent of the engine's tokenizer.
 */
export const NEAR_DUPLICATE_JACCARD = 0.8;

export const normalisedTokens = (text: string): Set<string> =>
  new Set(
    text
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/['’]/g, "")
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean),
  );

export const jaccard = (a: string, b: string): number => {
  const ta = normalisedTokens(a);
  const tb = normalisedTokens(b);
  if (ta.size === 0 && tb.size === 0) return 1;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared += 1;
  return shared / (ta.size + tb.size - shared);
};

export interface LeakageIssue {
  kind: "family" | "near-duplicate";
  ids: string[];
  detail: string;
}

export const familyLeaks = (
  entries: readonly Pick<QueryIndexEntry, "id" | "family" | "partition">[],
): LeakageIssue[] => {
  const byFamily = new Map<string, Map<Partition, string[]>>();
  for (const e of entries) {
    const parts = byFamily.get(e.family) ?? new Map<Partition, string[]>();
    parts.set(e.partition, [...(parts.get(e.partition) ?? []), e.id]);
    byFamily.set(e.family, parts);
  }
  const issues: LeakageIssue[] = [];
  for (const [family, parts] of [...byFamily].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    if (parts.size < 2) continue;
    const dev = parts.get("dev") ?? [];
    const heldout = parts.get("heldout") ?? [];
    issues.push({
      kind: "family",
      ids: [...dev, ...heldout],
      detail: `family "${family}" has development cases ${dev.join(", ")} and held-out cases ${heldout.join(", ")}`,
    });
  }
  return issues;
};

export const nearDuplicateLeaks = (
  dev: readonly Pick<QueryCase, "id" | "text">[],
  heldout: readonly Pick<QueryCase, "id" | "text">[],
): LeakageIssue[] => {
  const issues: LeakageIssue[] = [];
  for (const d of dev) {
    for (const h of heldout) {
      const similarity = jaccard(d.text, h.text);
      if (similarity >= NEAR_DUPLICATE_JACCARD) {
        issues.push({
          kind: "near-duplicate",
          ids: [d.id, h.id],
          detail: `development case ${d.id} and held-out case ${h.id} have token Jaccard ${similarity.toFixed(2)} (limit ${NEAR_DUPLICATE_JACCARD})`,
        });
      }
    }
  }
  return issues;
};

/** Both leakage checks over two loaded partitions. Release runs and tests. */
export const checkLeakage = (
  dev: readonly QueryCase[],
  heldout: readonly QueryCase[],
): LeakageIssue[] => [
  ...familyLeaks([
    ...dev.map((c) => ({ ...c, partition: "dev" as const })),
    ...heldout.map((c) => ({ ...c, partition: "heldout" as const })),
  ]),
  ...nearDuplicateLeaks(dev, heldout),
];

/**
 * A loaded partition must agree with the manifest's membership index, field
 * for field, and hold every case the index assigns to it.
 */
export const membershipProblems = (
  manifest: Manifest,
  file: QueryFile,
): string[] => {
  const problems: string[] = [];
  const path = manifest.partitions[file.partition].path;
  const index = new Map(manifest.queries.map((q) => [q.id, q]));
  for (const c of file.queries) {
    const entry = index.get(c.id);
    if (!entry) {
      problems.push(`${path}: case ${c.id} is not in the manifest index`);
      continue;
    }
    if (entry.partition !== file.partition) {
      problems.push(
        `${path}: case ${c.id} is assigned to ${entry.partition} in the manifest`,
      );
    }
    for (const key of [
      "category",
      "family",
      "answerability",
      "dateSemantics",
    ] as const) {
      if (entry[key] !== c[key]) {
        problems.push(
          `${path}: case ${c.id} ${key} differs from the manifest index`,
        );
      }
    }
  }
  const inFile = new Set(file.queries.map((c) => c.id));
  for (const entry of manifest.queries) {
    if (entry.partition === file.partition && !inFile.has(entry.id)) {
      problems.push(`${path}: manifest case ${entry.id} is missing`);
    }
  }
  if (manifest.partitions[file.partition].count !== file.queries.length) {
    problems.push(
      `${path}: holds ${file.queries.length} cases, the manifest declares ${manifest.partitions[file.partition].count}`,
    );
  }
  return problems;
};

/** Relevance labels must point at notes that exist. */
export const labelProblems = (
  file: QueryFile,
  noteIds: ReadonlySet<string>,
  path: string,
): string[] =>
  file.queries.flatMap((c) =>
    Object.keys(c.relevance)
      .filter((id) => !noteIds.has(id))
      .map((id) => `${path}: case ${c.id} labels unknown note "${id}"`),
  );
