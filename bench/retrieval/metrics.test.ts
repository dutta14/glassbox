import { describe, expect, it } from "vitest";
import type { Retrieval } from "./adapter.ts";
import { evaluateCases } from "./evaluate.ts";
import { computeGate } from "./gate.ts";
import {
  breakdownByCategory,
  computeMetrics,
  NOT_EVALUATED,
  type Metric,
} from "./metrics.ts";
import { classifyCase, LIST_SUPPORT_REASON } from "./taxonomy.ts";
import { scriptedAdapter } from "./validation/adapters.ts";
import { TINY_NOTES, tinyCase } from "./validation/support.ts";

const NOW = new Date("2026-03-14T12:00:00.000Z");

const answer = (
  ranked: [string, number][],
  selected: { noteId: string; chunk: number; quote: string } | null,
): Retrieval => ({
  ranked: ranked.map(([noteId, chunk]) => ({
    noteId,
    chunkId: `${noteId}#${chunk}`,
    score: 0.5,
  })),
  selected: selected
    ? {
        noteId: selected.noteId,
        chunkId: `${selected.noteId}#${selected.chunk}`,
        quote: selected.quote,
      }
    : null,
  listed: [],
  refused: selected === null,
  route: "search",
});

const ORCHARD = "The apple tree in the orchard gave forty apples this autumn.";
const MILL = "The bike chain snapped on the hill road near the mill.";

/**
 * Five cases, worked by hand:
 * - c1 answerable: grade-2 n-orchard ranked 2nd after two n-mill passages,
 *   which de-duplicate to one note. Hit; reciprocal rank 1/2.
 * - c2 answerable (paraphrase): refused; its grade-2 note is not ranked.
 *   Miss; reciprocal rank 0; a false refusal.
 * - c3 unanswerable: answered. A false answer.
 * - c4 unanswerable (overlap-trap): refused. Correct.
 * - c5 ambiguous: answered. Reported separately, in neither error rate.
 * Recall@5 1/2, MRR (0.5 + 0)/2 = 0.25, false answers 1/2, false refusals
 * 1/2, ambiguous answered 1/1. No temporal case.
 */
const CASES = [
  tinyCase("c1", { text: "apples", relevance: { "n-orchard": 2 } }),
  tinyCase("c2", {
    text: "bicycle",
    category: "paraphrase",
    relevance: { "n-mill": 2 },
  }),
  tinyCase("c3", {
    text: "pears",
    category: "unanswerable",
    answerability: "unanswerable",
  }),
  tinyCase("c4", {
    text: "plums",
    category: "overlap-trap",
    answerability: "unanswerable",
  }),
  tinyCase("c5", {
    text: "the road",
    category: "ambiguous",
    answerability: "ambiguous",
    relevance: { "n-mill": 2 },
  }),
];

const ADAPTER = scriptedAdapter({
  apples: answer(
    [
      ["n-mill", 0],
      ["n-mill", 1],
      ["n-orchard", 0],
    ],
    { noteId: "n-orchard", chunk: 0, quote: ORCHARD },
  ),
  bicycle: answer([["n-orchard", 0]], null),
  pears: answer([["n-orchard", 0]], {
    noteId: "n-orchard",
    chunk: 0,
    quote: ORCHARD,
  }),
  plums: answer([], null),
  "the road": answer([["n-mill", 0]], {
    noteId: "n-mill",
    chunk: 0,
    quote: MILL,
  }),
});

const run = () =>
  evaluateCases({
    cases: CASES,
    notes: TINY_NOTES,
    adapter: ADAPTER,
    now: NOW,
    rankDepth: 50,
    judgments: [],
  });

const byId = (metrics: readonly Metric[], id: Metric["id"]): Metric => {
  const m = metrics.find((x) => x.id === id);
  if (!m) throw new Error(`no metric ${id}`);
  return m;
};

describe("metrics on a hand-checked corpus", () => {
  const metrics = computeMetrics(run());

  it("counts Recall@5 on note ids after de-duplicating ranked passages", () => {
    expect(byId(metrics, "recallAt5")).toMatchObject({
      numerator: 1,
      denominator: 2,
      value: 0.5,
      direction: "higher is better",
    });
  });

  it("scores MRR as 1/rank of the first grade-2 note, 0 when none is ranked", () => {
    expect(byId(metrics, "mrr")).toMatchObject({
      numerator: 0.5,
      denominator: 2,
      value: 0.25,
    });
  });

  it("counts answers to unanswerable questions as false answers", () => {
    expect(byId(metrics, "falseAnswerRate")).toMatchObject({
      numerator: 1,
      denominator: 2,
      value: 0.5,
      direction: "lower is better",
    });
  });

  it("counts refusals of answerable questions as false refusals", () => {
    expect(byId(metrics, "falseRefusalRate")).toMatchObject({
      numerator: 1,
      denominator: 2,
      value: 0.5,
    });
  });

  it("keeps ambiguous questions out of both error rates and reports them apart", () => {
    expect(byId(metrics, "ambiguousAnswered")).toMatchObject({
      numerator: 1,
      denominator: 1,
    });
  });

  it("reports support as Not evaluated, never 0, when nothing is adjudicated", () => {
    expect(byId(metrics, "supportedAnswers")).toMatchObject({
      numerator: 0,
      denominator: 0,
      value: NOT_EVALUATED,
    });
  });

  it("checks citations separately: every quote here is verbatim", () => {
    expect(byId(metrics, "citationValidity")).toMatchObject({
      numerator: 3,
      denominator: 3,
      value: 1,
    });
  });
});

describe("a missing required category", () => {
  const cases = run();

  it("reports Not evaluated for every metric in that category", () => {
    const temporal = breakdownByCategory(cases).find(
      (b) => b.category === "temporal",
    );
    expect(temporal?.cases).toBe(0);
    expect(temporal?.metrics.map((m) => m.value)).toEqual(
      temporal?.metrics.map(() => NOT_EVALUATED),
    );
  });

  it("leaves its gate row unevaluated, so --gate exits 2 rather than passing", () => {
    const gate = computeGate(
      cases,
      {
        revision: "prior",
        adapterName: "scripted",
        corpusChecksum: "sha256:same",
        cases: cases.map((c) => ({ ...c })),
        metrics: computeMetrics(cases),
      },
      { adapterName: "scripted", corpusChecksum: "sha256:same" },
    );
    expect(gate.rows.find((r) => r.id === "category:temporal")?.verdict).toBe(
      NOT_EVALUATED,
    );
    expect(gate.exitCode).toBe(2);
  });
});

describe("failure taxonomy", () => {
  const labels = Object.fromEntries(run().map((c) => [c.id, c.label]));

  it("labels a refused answerable question 'No supporting passage'", () => {
    expect(labels.c2).toBe("No supporting passage");
  });

  it("labels an answered unanswerable question 'Wrong selected passage'", () => {
    expect(labels.c3).toBe("Wrong selected passage");
  });

  it("passes a refused unanswerable question", () => {
    expect(labels.c4).toBeNull();
  });

  it("labels an ambiguous question 'Needs human judgment'", () => {
    expect(labels.c5).toBe("Needs human judgment");
  });

  it("labels an unadjudicated answer 'Needs human judgment', not supported", () => {
    expect(labels.c1).toBe("Needs human judgment");
  });

  it("labels a refusal with the grade-2 note ranked below the top five 'Missed supporting passage'", () => {
    expect(
      classifyCase({
        answerability: "answerable",
        refused: true,
        answerKind: null,
        selectedNoteId: null,
        selectedGrade: null,
        citation: null,
        support: "not applicable",
        firstRelevantRank: 9,
      }).label,
    ).toBe("Missed supporting passage");
  });

  it("labels a grade-1 answer with the grade-2 note ranked 6th 'Missed supporting passage'", () => {
    expect(
      classifyCase({
        answerability: "answerable",
        refused: false,
        answerKind: "passage",
        selectedNoteId: "n-related",
        selectedGrade: 1,
        citation: { valid: true, problem: null },
        support: "not adjudicated",
        firstRelevantRank: 6,
      }).label,
    ).toBe("Missed supporting passage");
  });
});

describe("list answers", () => {
  /** A dated-list answer: notes listed in order, each cited by its title. */
  const list = (items: [string, string][]): Retrieval => ({
    ranked: items.map(([noteId]) => ({ noteId, chunkId: null, score: null })),
    selected: null,
    listed: items.map(([noteId, quote]) => ({ noteId, chunkId: null, quote })),
    refused: items.length === 0,
    route: "recent",
  });
  const MILL_ITEM: [string, string] = ["n-mill", "Mill road"];
  const ORCHARD_ITEM: [string, string] = ["n-orchard", "Orchard"];
  const CAT_ITEM: [string, string] = ["n-amber-cat", "The cat"];
  const listRun = (
    c: ReturnType<typeof tinyCase>,
    items: [string, string][],
    judgments: Parameters<typeof evaluateCases>[0]["judgments"] = [],
  ) => {
    const [result] = evaluateCases({
      cases: [c],
      notes: TINY_NOTES,
      adapter: scriptedAdapter({ [c.text]: list(items) }),
      now: NOW,
      rankDepth: 50,
      judgments,
    });
    if (!result) throw new Error("no result");
    return result;
  };
  const wrote = tinyCase("l1", {
    text: "what did I write about apples",
    relevance: { "n-orchard": 2, "n-mill": 1 },
  });

  it("evaluates the whole list, with a citation check per listed note", () => {
    const c = listRun(wrote, [MILL_ITEM, ORCHARD_ITEM]);
    expect(c.answerKind).toBe("list");
    expect(c.selected).toBeNull();
    expect(c.answerKey).toBe("list:n-mill,n-orchard");
    expect(c.listed.map((l) => [l.key, l.grade, l.citation.valid])).toEqual([
      ["n-mill#title", 1, true],
      ["n-orchard#title", 2, true],
    ]);
    expect(c.answerGrade).toBe(2);
  });

  it("does not call a list with a grade-2 note a wrong selected passage, even when that note is not first", () => {
    const c = listRun(wrote, [MILL_ITEM, ORCHARD_ITEM]);
    expect(c.label).toBe("Needs human judgment");
    expect(c.reason).toContain(LIST_SUPPORT_REASON);
    expect(c.supportedRetrieved).toBe(false);
  });

  it("labels a list in which no note is graded 1 or more 'Wrong selected passage'", () => {
    const c = listRun(wrote, [CAT_ITEM]);
    expect(c.label).toBe("Wrong selected passage");
    expect(c.reason).toContain("no note is graded 1 or more");
  });

  it("labels a list with only a grade-1 note 'No supporting passage', not wrong", () => {
    const c = listRun(wrote, [MILL_ITEM, CAT_ITEM]);
    expect(c.label).toBe("No supporting passage");
  });

  it("labels a list with an invented title 'Wrong selected passage' for its citation", () => {
    const c = listRun(wrote, [ORCHARD_ITEM, ["n-mill", "Mill pond"]]);
    expect(c.citation).toEqual({ valid: false, problem: "quote not in note" });
    expect(c.label).toBe("Wrong selected passage");
    expect(c.supportCandidate).toBe(false);
  });

  it("counts any list returned for an unanswerable question as a false answer", () => {
    const trap = tinyCase("l2", {
      text: "what did I write about the harbour",
      category: "unanswerable",
      answerability: "unanswerable",
    });
    const c = listRun(trap, [ORCHARD_ITEM]);
    expect(c.refused).toBe(false);
    expect(c.label).toBe("Wrong selected passage");
    const rate = computeMetrics([c]).find((m) => m.id === "falseAnswerRate");
    expect([rate?.numerator, rate?.denominator]).toEqual([1, 1]);
  });

  it("counts a list as supported only through an adjudicated judgment of the whole list", () => {
    const judged = (chunkId: string) => ({
      caseId: "l1",
      noteId: "n-mill",
      chunkId,
      rater: "test",
      date: "2026-12-19",
      relevance: 2 as const,
      provenanceFidelity: "exact" as const,
      support: "supported" as const,
      disputed: false,
      adjudicated: true,
      adjudication: {
        by: "test owner",
        date: "2026-12-19",
        support: "supported" as const,
        note: "",
      },
      comment: "",
    });
    expect(
      listRun(wrote, [MILL_ITEM, ORCHARD_ITEM], [judged("n-mill#title")])
        .supportedRetrieved,
    ).toBe(false);
    const c = listRun(
      wrote,
      [MILL_ITEM, ORCHARD_ITEM],
      [judged("list:n-mill,n-orchard")],
    );
    expect(c.label).toBeNull();
    expect(c.supportedRetrieved).toBe(true);
  });
});
