import type { KeywordProvider } from "../../../src/engine/providers.ts";
import { GATE, POOL_SIZE } from "../../../src/engine/select.ts";
import type { TfIdfIndex } from "../../../src/engine/tfidf.ts";
import { tokenize } from "../../../src/engine/tokenize.ts";
import type { Rejection, ScoredChunk } from "../../../src/types.ts";

/** Okapi BM25 constants, the textbook defaults. Predeclared, never tuned. */
export const BM25 = { k1: 1.2, b: 0.75 } as const;

/**
 * BM25 over exactly the chunks and terms TF-IDF scores (title folded in,
 * the app's tokenizer), so the only difference measured is the ranking
 * function. Evaluation only; never shipped (AI 05 D2, D6).
 *
 * Its scores are unbounded, so the policy gates on coverage alone: at least
 * half of the question's distinct words, the same coverage floor as TF-IDF.
 */
export const createBm25 = (index: TfIdfIndex): KeywordProvider => {
  const docs = index.chunks.map((chunk) => {
    const terms = tokenize(`${chunk.noteTitle} ${chunk.text}`);
    const tf = new Map<string, number>();
    for (const term of terms) tf.set(term, (tf.get(term) ?? 0) + 1);
    return { chunk, tf, length: terms.length };
  });
  const n = docs.length;
  const avgLength = n === 0 ? 0 : docs.reduce((s, d) => s + d.length, 0) / n;
  const df = new Map<string, number>();
  for (const doc of docs)
    for (const term of doc.tf.keys()) df.set(term, (df.get(term) ?? 0) + 1);
  const idf = (term: string): number => {
    const d = df.get(term) ?? 0;
    return Math.log(1 + (n - d + 0.5) / (d + 0.5));
  };

  return {
    policy: {
      id: "keyword-bm25",
      version: 1,
      pool: POOL_SIZE,
      eligibility: `coverage ≥ ${GATE.minCoverage} (BM25 k1 ${BM25.k1}, b ${BM25.b})`,
      abstention: "none eligible → no-match",
    },
    rank: (terms, noteIds, depth) => {
      const unique = [...new Set(terms)];
      if (unique.length === 0 || n === 0) return [];
      const scored: ScoredChunk[] = [];
      for (const doc of docs) {
        if (noteIds && !noteIds.has(doc.chunk.noteId)) continue;
        let score = 0;
        const matchedTerms: string[] = [];
        for (const term of unique) {
          const f = doc.tf.get(term);
          if (f === undefined) continue;
          const norm = 1 - BM25.b + (BM25.b * doc.length) / avgLength;
          score += (idf(term) * f * (BM25.k1 + 1)) / (f + BM25.k1 * norm);
          matchedTerms.push(term);
        }
        if (score > 0)
          scored.push({
            ...doc.chunk,
            score,
            matchedTerms,
            coverage: matchedTerms.length / unique.length,
          });
      }
      return scored
        .sort(
          (a, b) => b.score - a.score || a.noteTitle.localeCompare(b.noteTitle),
        )
        .slice(0, depth);
    },
    rejections: (chunk): Rejection[] =>
      chunk.coverage < GATE.minCoverage ? ["coverage-below-threshold"] : [],
  };
};
