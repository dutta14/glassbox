import { describe, expect, it } from "vitest";
import type { Chunk, Note, ScoredChunk } from "../types";
import { systemClock } from "./clock";
import {
  decideCandidates,
  executeWith,
  fuse,
  joinHits,
  rankCandidates,
  type JoinedHit,
} from "./fusion";
import {
  chunkKeyOf,
  semanticPolicy,
  type KeywordProvider,
  type SemanticHit,
  type SemanticRanking,
} from "./providers";
import { interpret } from "./request";
import { createIndex, execute, vocabularyOf } from "./router";
import { GATE } from "./select";

const NOW = new Date("2024-06-01T12:00:00.000Z");

const mkNote = (
  id: string,
  body: string,
  title = `Title ${id}`,
  tags: string[] = [],
): Note => ({
  id,
  title,
  body,
  tags,
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z",
});

const NOTES: Note[] = [
  mkNote("a", "Postgres vacuum settings for the reporting database."),
  mkNote("b", "I handed the quarterly report to a colleague this week."),
  mkNote("c", "Sourdough starter needs feeding twice a day.", "Bread"),
  mkNote("d", "Private thoughts on the budget.", "Budget", ["ai-generated"]),
];
const INDEX = createIndex(NOTES);

const requestOf = (raw: string, notes: readonly Note[] = NOTES) =>
  interpret(raw, systemClock(NOW), undefined, vocabularyOf(notes));

const chunkOf = (noteId: string): Chunk => {
  const chunk = INDEX.chunks.find((c) => c.noteId === noteId);
  if (!chunk) throw new Error(`no chunk for ${noteId}`);
  return chunk;
};

const hitFor = (
  noteId: string,
  similarity: number,
  rank: number,
  overrides: Partial<SemanticHit> = {},
): SemanticHit => {
  const chunk = chunkOf(noteId);
  return {
    chunkKey: chunkKeyOf(chunk),
    revision: chunk.revision ?? "",
    spanHash: chunk.spanHash ?? "",
    similarity,
    rank,
    ...overrides,
  };
};

const ranking = (hits: SemanticHit[], tau = 0.5): SemanticRanking => ({
  embedderId: "test-embedder",
  policy: semanticPolicy("test", tau),
  hits,
  coverage: { indexed: INDEX.chunks.length, eligible: INDEX.chunks.length },
});

const scored = (chunk: Chunk, score: number, coverage = 1): ScoredChunk => ({
  ...chunk,
  score,
  coverage,
  matchedTerms: [],
});

const joined = (chunk: Chunk, rank: number, similarity = 0.9): JoinedHit => ({
  chunk,
  chunkKey: chunkKeyOf(chunk),
  revision: chunk.revision ?? "",
  spanHash: chunk.spanHash ?? "",
  similarity,
  rank,
});

describe("fuse (reciprocal rank fusion, k = 60)", () => {
  const [a, b, c] = ["a", "b", "c"].map(chunkOf);

  it("sums 1 / (k + rank) over each list that ranked the chunk", () => {
    const fused = fuse([scored(a, 1), scored(b, 0.5)], [joined(b, 1)]);
    const byNote = new Map(fused.map((f) => [f.chunk.noteId, f]));
    expect(byNote.get("b")?.fused).toBeCloseTo(1 / 62 + 1 / 61, 12);
    expect(byNote.get("a")?.fused).toBeCloseTo(1 / 61, 12);
    expect(fused.map((f) => f.chunk.noteId)).toEqual(["b", "a"]);
  });

  it("gives a chunk ranked by one list only that list's share", () => {
    const [only] = fuse([], [joined(c, 3)]);
    expect(only.fused).toBeCloseTo(1 / 61, 12);
    expect(only.keyword).toBeNull();
    expect(only.keywordRank).toBeNull();
    expect(only.semanticRank).toBe(1);
  });

  it("breaks equal fused values by note id, then position", () => {
    const fused = fuse([scored(b, 1)], [joined(a, 1)]);
    expect(fused.map((f) => f.chunk.noteId)).toEqual(["a", "b"]);
  });

  it("returns nothing when both lists are empty", () => {
    expect(fuse([], [])).toEqual([]);
  });
});

describe("joinHits", () => {
  it("drops a hit whose chunk changed and counts it as stale", () => {
    const { joined: hits, stale } = joinHits(
      [hitFor("a", 0.9, 1, { spanHash: "old" }), hitFor("b", 0.8, 2)],
      INDEX,
    );
    expect(stale).toBe(1);
    expect(hits.map((h) => [h.chunk.noteId, h.rank])).toEqual([["b", 1]]);
  });

  it("drops a hit for a chunk the index no longer holds", () => {
    const hit = { ...hitFor("a", 0.9, 1), chunkKey: "gone#0" };
    expect(joinHits([hit], INDEX).stale).toBe(1);
  });

  it("drops hits outside the scope without counting them stale", () => {
    const result = joinHits(
      [hitFor("a", 0.9, 1), hitFor("b", 0.8, 2)],
      INDEX,
      new Set(["b"]),
    );
    expect(result.stale).toBe(0);
    expect(result.joined.map((h) => h.chunk.noteId)).toEqual(["b"]);
  });
});

describe("decideCandidates", () => {
  const tfidf: Pick<KeywordProvider, "rejections"> = {
    rejections: (chunk) =>
      chunk.score < GATE.minScore ? ["score-below-threshold"] : [],
  };

  it("makes a semantic-only candidate eligible on similarity alone", () => {
    const [decision] = decideCandidates(
      fuse([], [joined(chunkOf("b"), 1, 0.7)]),
      ["handoff"],
      tfidf,
      0.5,
    );
    expect(decision.eligible).toBe(true);
    expect(decision.keywordRank).toBeNull();
    expect(decision.semantic).toEqual({ rank: 1, eligible: true });
    expect(decision.rejections).toEqual(["score-below-threshold"]);
  });

  it("says why a candidate both providers set aside is ineligible", () => {
    const [decision] = decideCandidates(
      fuse([scored(chunkOf("a"), 0.01)], [joined(chunkOf("a"), 1, 0.2)]),
      ["postgr"],
      tfidf,
      0.5,
    );
    expect(decision.eligible).toBe(false);
    expect(decision.rejections).toEqual(["score-below-threshold"]);
    expect(decision.semantic?.rejection).toBe("similarity-below-threshold");
  });

  it("judges only on keyword when no semantic policy is given", () => {
    const [decision] = decideCandidates(
      fuse([scored(chunkOf("a"), 1)], []),
      ["postgr"],
      tfidf,
      undefined,
    );
    expect(decision.eligible).toBe(true);
    expect(decision.semantic).toBeUndefined();
    expect(decision.fusedRank).toBe(1);
  });
});

describe("executeWith", () => {
  const questions = [
    "postgres vacuum",
    "hello",
    "what did I write last week",
    "#work",
    "the and of",
    "why did I hand off the report",
    "sourdough",
    "something nobody wrote about",
  ];

  it.each(questions)(
    "returns exactly execute's answer with no options: %s",
    (raw) => {
      const request = requestOf(raw);
      expect(executeWith(request, NOTES, INDEX)).toEqual(
        execute(request, NOTES, INDEX),
      );
    },
  );

  it("leaves commands, lists and empty questions untouched in hybrid", () => {
    for (const raw of ["hello", "what did I write last week", "the and of"]) {
      const request = requestOf(raw);
      expect(
        executeWith(request, NOTES, INDEX, undefined, undefined, {
          semantic: ranking([hitFor("b", 0.9, 1)]),
        }),
      ).toEqual(execute(request, NOTES, INDEX));
    }
  });

  it("answers a paraphrase keyword search refuses, citing the indexed chunk", () => {
    const request = requestOf("delegating the quarterly handoff");
    expect(execute(request, NOTES, INDEX).kind).toBe("no-match");
    const result = executeWith(request, NOTES, INDEX, undefined, undefined, {
      semantic: ranking([hitFor("b", 0.8, 1), hitFor("c", 0.2, 2)]),
    });
    expect(result.kind).toBe("passages");
    expect(result.sources[0].noteId).toBe("b");
    expect(result.sources[0].text).toBe(chunkOf("b").text);
    expect(result.retrieval).toMatchObject({
      mode: "hybrid",
      lead: "semantic",
      embedderId: "test-embedder",
      policies: ["keyword-tfidf@1", "semantic-test@1", "hybrid-rrf60@1"],
    });
  });

  it("refuses when semantic similarity is below the floor", () => {
    const request = requestOf("delegating the quarterly handoff");
    const result = executeWith(request, NOTES, INDEX, undefined, undefined, {
      semantic: ranking([hitFor("b", 0.3, 1)]),
    });
    expect(result.kind).toBe("no-match");
    expect(result.decisions?.[0].semantic?.rejection).toBe(
      "similarity-below-threshold",
    );
  });

  it("never cites an excluded note, even when semantic ranks it first", () => {
    const request = requestOf("private budget thoughts");
    const ranked = rankCandidates(request, NOTES, INDEX, undefined, {
      semantic: ranking([hitFor("b", 0.9, 1)]),
    });
    expect(ranked.fused.every((f) => f.chunk.noteId !== "d")).toBe(true);
  });

  it("drops stale hits and reduces indexed coverage by them", () => {
    const request = requestOf("delegating the quarterly handoff");
    const result = executeWith(request, NOTES, INDEX, undefined, undefined, {
      semantic: ranking([hitFor("b", 0.9, 1, { revision: "old" })]),
    });
    expect(result.kind).toBe("no-match");
    expect(result.retrieval?.coverage?.indexed).toBe(INDEX.chunks.length - 1);
  });

  it("asks which meaning on an explanation question in every mode", () => {
    const request = requestOf("why did I hand off the report");
    for (const mode of ["hybrid", "semantic-only"] as const) {
      const result = executeWith(request, NOTES, INDEX, undefined, undefined, {
        semantic: ranking([hitFor("b", 0.9, 1)]),
        mode,
      });
      expect(result.kind).toBe("clarify-meaning");
      expect(result.sources).toEqual([]);
    }
  });

  it("does not ask which meaning over semantic-only runners-up", () => {
    const request = requestOf("delegating the quarterly handoff");
    const result = executeWith(request, NOTES, INDEX, undefined, undefined, {
      semantic: ranking([hitFor("b", 0.9, 1), hitFor("c", 0.9, 2)]),
    });
    expect(result.kind).toBe("passages");
  });

  it("ranks by semantic alone in semantic-only mode", () => {
    const request = requestOf("postgres vacuum");
    const result = executeWith(request, NOTES, INDEX, undefined, undefined, {
      semantic: ranking([hitFor("c", 0.9, 1)]),
      mode: "semantic-only",
    });
    expect(result.sources.map((s) => s.noteId)).toEqual(["c"]);
    expect(result.retrieval?.policies).toEqual(["semantic-test@1"]);
  });

  it("says semantic was unavailable when hybrid is asked for without it", () => {
    const request = requestOf("postgres vacuum");
    const result = executeWith(request, NOTES, INDEX, undefined, undefined, {
      mode: "hybrid",
    });
    expect(result.retrieval).toEqual({
      mode: "keyword",
      fallback: "unavailable",
      policies: ["keyword-tfidf@1"],
    });
    expect(result.sources).toEqual(execute(request, NOTES, INDEX).sources);
  });

  it("runs a replacement keyword provider under its own policy", () => {
    const provider: KeywordProvider = {
      policy: {
        id: "keyword-test",
        version: 2,
        pool: 5,
        eligibility: "always",
        abstention: "never",
      },
      rank: (_terms, noteIds) =>
        INDEX.chunks
          .filter((c) => c.noteId === "c" && (noteIds?.has("c") ?? true))
          .map((c) => scored(c, 0)),
      rejections: () => [],
    };
    const result = executeWith(
      requestOf("postgres vacuum"),
      NOTES,
      INDEX,
      undefined,
      undefined,
      { keyword: provider },
    );
    expect(result.sources.map((s) => s.noteId)).toEqual(["c"]);
    expect(result.retrieval).toMatchObject({
      mode: "keyword",
      lead: "keyword",
      policies: ["keyword-test@2"],
    });
  });
});
