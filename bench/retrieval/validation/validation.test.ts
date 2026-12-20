import { describe, expect, it } from "vitest";
import { createTfidfRouterAdapter, type RetrievalAdapter } from "../adapter.ts";
import { evaluateCases, type CaseResult } from "../evaluate.ts";
import { computeGate } from "../gate.ts";
import { computeMetrics, NOT_EVALUATED } from "../metrics.ts";
import type { Judgment, SupportLabel } from "../schema.ts";
import {
  alwaysAnswerAdapter,
  fakeCitationAdapter,
  worstSelectorAdapter,
} from "./adapters.ts";
import { note, TINY_NOTES, tinyCase } from "./support.ts";

/**
 * The adversarial fixtures the contract names. Each must fail for the right
 * reason, and none is ever counted as supported, even when a judgment for the
 * cited key says "supported".
 */

const NOW = new Date("2026-03-14T12:00:00.000Z");

const adjudicated = (
  caseId: string,
  noteId: string,
  chunkId: string,
  support: SupportLabel,
): Judgment => ({
  caseId,
  noteId,
  chunkId,
  rater: "test",
  date: "2026-12-19",
  relevance: 2,
  provenanceFidelity: "exact",
  support,
  disputed: false,
  adjudicated: true,
  adjudication: { by: "test owner", date: "2026-12-19", support, note: "" },
  comment: "",
});

const APPLES = tinyCase("a1", {
  text: "how many apples did the orchard tree give",
  relevance: { "n-orchard": 2 },
});
const AMBER = tinyCase("a2", {
  text: "What happened to Amber Shipping's port contract?",
  category: "overlap-trap",
  relevance: { "n-amber": 2 },
});

const one = (cases: CaseResult[]): CaseResult => {
  const c = cases[0];
  if (!c) throw new Error("no case");
  return c;
};

describe("a fake-but-parseable citation", () => {
  it.each(["unknown note id", "fabricated quote"] as const)(
    "with a %s is invalid, labelled 'Wrong selected passage' and never supported",
    (kind) => {
      const adapter = fakeCitationAdapter(kind);
      const chunkId =
        kind === "unknown note id" ? "n-does-not-exist#0" : "n-orchard#0";
      const noteId =
        kind === "unknown note id" ? "n-does-not-exist" : "n-orchard";
      const cases = evaluateCases({
        cases: [APPLES],
        notes: TINY_NOTES,
        adapter,
        now: NOW,
        rankDepth: 50,
        // A judgment that says "supported" must not rescue a fake citation.
        judgments: [adjudicated("a1", noteId, chunkId, "supported")],
      });
      const c = one(cases);
      expect(c.citation).toEqual({
        valid: false,
        problem:
          kind === "unknown note id" ? "unknown note id" : "quote not in note",
      });
      expect(c.label).toBe("Wrong selected passage");
      expect(c.reason).toContain("citation invalid");
      expect(c.supportedRetrieved).toBe(false);
      expect(
        computeMetrics(cases).find((m) => m.id === "supportedAnswers")
          ?.numerator,
      ).toBe(0);
    },
  );
});

describe("an authentic irrelevant quote", () => {
  // "Amber" is a company in one note and a cat in the other. A selection of
  // the cat note quotes it verbatim, so the citation is valid, yet it does
  // not support an answer about the shipping company.
  const catSelector = fakeCitationAdapter("fabricated quote");
  const cases = evaluateCases({
    cases: [AMBER],
    notes: TINY_NOTES,
    adapter: {
      ...catSelector,
      name: "cat-selector",
      retrieve: (query, corpus, now) => ({
        ...catSelector.retrieve(query, corpus, now),
        selected: {
          noteId: "n-amber-cat",
          chunkId: "n-amber-cat#0",
          quote:
            "Amber the cat caught a mouse in the shed and left it on the doormat.",
        },
      }),
    },
    now: NOW,
    rankDepth: 50,
    judgments: [
      adjudicated("a2", "n-amber-cat", "n-amber-cat#0", "unsupported"),
    ],
  });
  const c = one(cases);

  it("has a valid citation", () => {
    expect(c.citation).toEqual({ valid: true, problem: null });
  });

  it("is labelled 'Wrong selected passage' and is not supported", () => {
    expect(c.label).toBe("Wrong selected passage");
    expect(c.support).toBe("unsupported");
    expect(c.supportedRetrieved).toBe(false);
  });

  it("is still 'Wrong selected passage' when the quote is from a grade-2 note a human ruled unsupported", () => {
    const [result] = evaluateCases({
      cases: [APPLES],
      notes: TINY_NOTES,
      adapter: createTfidfRouterAdapter("test"),
      now: NOW,
      rankDepth: 50,
      judgments: [adjudicated("a1", "n-orchard", "n-orchard#0", "unsupported")],
    });
    expect(result?.selected?.key).toBe("n-orchard#0");
    expect(result?.citation?.valid).toBe(true);
    expect(result?.label).toBe("Wrong selected passage");
    expect(result?.reason).toContain("adjudicated unsupported");
  });
});

describe("deliberately bad adapters fail the gate", () => {
  // More than five notes, so a supporting note pushed down the ranking really
  // falls out of the top five.
  const NOTES = [
    ...TINY_NOTES,
    note("n-kettle", "Kettle", "The kettle needs descaling again."),
    note("n-letter", "Letter", "Posted the letter to the council on Friday."),
    note("n-garden", "Garden", "Planted the tulip bulbs along the fence."),
  ];
  const IDENTITY = { adapterName: "tfidf", corpusChecksum: "sha256:test" };
  const trap = tinyCase("u1", {
    text: "what did the mill pay for the apples",
    category: "unanswerable",
    answerability: "unanswerable",
  });
  const run = (adapter: RetrievalAdapter, judgments: Judgment[]) =>
    evaluateCases({
      cases: [APPLES, AMBER, trap],
      notes: NOTES,
      adapter,
      now: NOW,
      rankDepth: 50,
      judgments,
    });
  const judgments = [
    adjudicated("a1", "n-orchard", "n-orchard#0", "supported"),
    adjudicated("a2", "n-amber", "n-amber#0", "supported"),
  ];
  const comparatorOf = (cases: CaseResult[]) => ({
    revision: "good",
    ...IDENTITY,
    cases,
    metrics: computeMetrics(cases),
  });
  const baseline = run(createTfidfRouterAdapter("good"), judgments);
  const comparator = comparatorOf(baseline);
  const supportedRow = (cases: CaseResult[], prior = comparator) =>
    computeGate(cases, prior, IDENTITY).rows.find(
      (r) => r.id === "supported-cases-retained",
    );

  it("the honest baseline refuses the trap and retrieves both supported cases", () => {
    expect(
      baseline.map((c) => [c.id, c.refused, c.supportedRetrieved]),
    ).toEqual([
      ["a1", false, true],
      ["a2", false, true],
      ["u1", true, false],
    ]);
    expect(supportedRow(baseline)?.verdict).toBe("Pass");
  });

  it("an adapter that never refuses fails on a new false answer", () => {
    const gate = computeGate(
      run(alwaysAnswerAdapter("bad"), judgments),
      comparator,
      IDENTITY,
    );
    const row = gate.rows.find((r) => r.id === "no-new-false-answers");
    expect(row?.verdict).toBe("Fail");
    expect(row?.caseIds).toEqual(["u1"]);
    expect(gate.exitCode).toBe(1);
  });

  it("an intentionally bad eligible-candidate selector pushes the grade-2 notes out of the top five and fails", () => {
    const cases = run(worstSelectorAdapter("bad"), judgments);
    expect(cases.slice(0, 2).map((c) => [c.id, c.firstRelevantRank])).toEqual([
      ["a1", 7],
      ["a2", 7],
    ]);
    const row = supportedRow(cases);
    expect(row?.verdict).toBe("Fail");
    expect(row?.caseIds).toEqual(["a1", "a2"]);
    expect(row?.reason).toContain("a1: grade-2 note no longer in the top 5");
    expect(row?.reason).toContain("a2: grade-2 note no longer in the top 5");
    expect(computeGate(cases, comparator, IDENTITY).exitCode).toBe(1);
  });

  it("a selector that ranks honestly but picks another passage fails for a human ruling and a grade-0 note", () => {
    const honest = createTfidfRouterAdapter("bad");
    const second: RetrievalAdapter = {
      ...honest,
      retrieve: (query, corpus, now) => {
        const r = honest.retrieve(query, corpus, now);
        const pick = r.ranked.find((x) => x.chunkId !== r.selected?.chunkId);
        const note = corpus.notes.find((n) => n.id === pick?.noteId);
        return pick && note && r.selected
          ? {
              ...r,
              selected: {
                noteId: note.id,
                chunkId: pick.chunkId,
                quote: note.body.split("\n\n")[0] ?? "",
              },
            }
          : r;
      },
    };
    const picked = run(second, []);
    const rulings = picked
      .filter((c) => c.answerability === "answerable" && c.selected)
      .map((c) =>
        adjudicated(
          c.id,
          c.selected?.noteId ?? "",
          c.selected?.key ?? "",
          "unsupported",
        ),
      );
    const cases = run(second, rulings);
    const row = supportedRow(cases);
    expect(row?.verdict).toBe("Fail");
    expect(row?.caseIds).toEqual(["a1", "a2"]);
    // a1 has no other ranked passage, so it keeps n-orchard#0, now ruled
    // unsupported; a2 moves to the cat note, which is graded 0.
    expect(cases.map((c) => c.selected?.key ?? null)).toEqual([
      "n-orchard#0",
      "n-amber-cat#0",
      null,
    ]);
    expect(row?.reason).toContain(
      "2 lost (a1: adjudicated unsupported; a2: answered from a grade-0 note)",
    );
    expect(cases.every((c) => !c.supportedRetrieved)).toBe(true);
  });

  it("is Not evaluated, never lost or retained, when a sound current answer is unadjudicated", () => {
    const row = supportedRow(run(createTfidfRouterAdapter("next"), []));
    expect(row?.verdict).toBe(NOT_EVALUATED);
    expect(row?.reason).toContain("not adjudicated");
    expect(row?.caseIds).toEqual(["a1", "a2"]);
  });

  it("is Not evaluated when the comparator's candidate cases are unadjudicated drafts", () => {
    const drafts = run(createTfidfRouterAdapter("good"), []);
    const row = supportedRow(
      run(createTfidfRouterAdapter("next"), judgments),
      comparatorOf(drafts),
    );
    expect(row?.verdict).toBe(NOT_EVALUATED);
    expect(row?.reason).toContain("0 supported of 2 candidate cases");
    expect(row?.caseIds).toEqual(["a1", "a2"]);
  });

  it.each([
    [
      "corpus",
      { corpusChecksum: "sha256:other" },
      "comparator corpus differs: comparator sha256:other, this run sha256:test",
    ],
    [
      "adapter",
      { adapterName: "bm25" },
      "comparator adapter differs: comparator bm25, this run tfidf",
    ],
  ] as const)(
    "leaves both regression rows Not evaluated when the comparator %s differs",
    (_kind, change, reason) => {
      const gate = computeGate(
        run(alwaysAnswerAdapter("bad"), judgments),
        { ...comparator, ...change },
        IDENTITY,
      );
      for (const id of ["no-new-false-answers", "supported-cases-retained"]) {
        const row = gate.rows.find((r) => r.id === id);
        expect(row?.verdict).toBe(NOT_EVALUATED);
        expect(row?.reason).toBe(reason);
      }
      expect(gate.exitCode).toBe(2);
    },
  );
});
