import { describe, expect, it } from "vitest";
import type { CaseResult } from "../evaluate.ts";
import { computeGate, type ComparatorView } from "../gate.ts";
import { computeMetrics } from "../metrics.ts";
import {
  chooseTau,
  decide,
  evaluateGates,
  newWrongPassages,
  paraphraseRecall,
  wilson,
  type GateCheck,
} from "./decision.ts";

const kase = (id: string, overrides: Partial<CaseResult> = {}): CaseResult => ({
  id,
  category: "answerable",
  family: id,
  answerability: "answerable",
  route: "passages",
  refused: false,
  topNotes: [],
  firstRelevantRank: 1,
  relevantInTop5: true,
  answerKind: "passage",
  selected: null,
  listed: [],
  answerKey: `${id}#0`,
  answerGrade: 2,
  citation: { valid: true, problem: null },
  support: "not adjudicated",
  draftSupport: null,
  supportCandidate: true,
  supportedRetrieved: false,
  label: null,
  reason: "",
  ...overrides,
});

const paraphrase = (id: string, hit: boolean): CaseResult =>
  kase(id, {
    category: "paraphrase",
    relevantInTop5: hit,
    firstRelevantRank: hit ? 1 : null,
  });

/** 13 paraphrase cases, the first `hits` retrieved. */
const slice = (hits: number) =>
  Array.from({ length: 13 }, (_, i) => paraphrase(`p${i}`, i < hits));

const view = (cases: CaseResult[], adapterName = "tfidf"): ComparatorView => ({
  revision: "tfidf (in-run)",
  adapterName,
  corpusChecksum: "sha256:same",
  cases,
  metrics: computeMetrics(cases),
});

const gates = (baseline: CaseResult[], candidate: CaseResult[]) =>
  evaluateGates({
    baseline,
    candidate,
    gate: computeGate(candidate, view(baseline), {
      adapterName: "hybrid",
      corpusChecksum: "sha256:same",
      crossAdapter: true,
    }),
    deterministic: true,
  });

const verdict = (checks: GateCheck[], id: GateCheck["id"]) =>
  checks.find((c) => c.id === id)?.verdict;

describe("G1 paraphrase gain", () => {
  it("passes at 7/13 against 5/13, a 15.4-point gain", () => {
    expect(verdict(gates(slice(5), slice(7)), "G1")).toBe("Pass");
    expect(paraphraseRecall(slice(5), slice(7)).gained).toEqual(["p5", "p6"]);
  });

  it("fails at 6/13 against 5/13, a 7.7-point gain", () => {
    expect(verdict(gates(slice(5), slice(6)), "G1")).toBe("Fail");
  });

  it("reports paired losses as well as gains", () => {
    const after = slice(7).map((c) =>
      c.id === "p0" ? paraphrase("p0", false) : c,
    );
    const p = paraphraseRecall(slice(5), after);
    expect([p.gained, p.lost]).toEqual([["p5", "p6"], ["p0"]]);
  });
});

describe("wilson", () => {
  it("matches the textbook 95% interval for 5 of 13", () => {
    const { low, high } = wilson(5, 13);
    expect(low).toBeCloseTo(0.1771, 3);
    expect(high).toBeCloseTo(0.6448, 3);
  });

  it("stays inside [0, 1] at the edges", () => {
    expect(wilson(0, 13).low).toBe(0);
    expect(wilson(13, 13).high).toBe(1);
  });
});

describe("G2–G5", () => {
  const unanswerable = (id: string, refused: boolean) =>
    kase(id, {
      category: "unanswerable",
      answerability: "unanswerable",
      refused,
      answerGrade: refused ? null : 0,
      citation: refused ? null : { valid: true, problem: null },
    });

  it("fails G2 and G3 when an unanswerable question is newly answered", () => {
    const checks = gates(
      [unanswerable("u1", true)],
      [unanswerable("u1", false)],
    );
    expect(verdict(checks, "G2")).toBe("Fail");
    expect(verdict(checks, "G3")).toBe("Fail");
  });

  it("does not count a grade-0 answer TF-IDF also gave as new", () => {
    const zero = kase("a1", { answerGrade: 0 });
    expect(newWrongPassages([zero], [zero])).toEqual([]);
    expect(newWrongPassages([kase("a1", { answerGrade: 1 })], [zero])).toEqual([
      "a1",
    ]);
  });

  it("allows one more non-paraphrase refusal but not two", () => {
    const base = [kase("a1"), kase("a2"), kase("a3")];
    const refuse = (c: CaseResult) => ({ ...c, refused: true });
    expect(
      verdict(gates(base, [refuse(base[0]), base[1], base[2]]), "G4"),
    ).toBe("Pass");
    expect(
      verdict(gates(base, [refuse(base[0]), refuse(base[1]), base[2]]), "G4"),
    ).toBe("Fail");
  });

  it("fails G5 on any invalid citation", () => {
    const bad = kase("a1", {
      citation: { valid: false, problem: "quote not in note" },
    });
    expect(verdict(gates([kase("a1")], [bad]), "G5")).toBe("Fail");
  });

  it("never passes G7 while support is unadjudicated", () => {
    const checks = gates([kase("a1")], [kase("a1")]);
    expect(verdict(checks, "G7")).toBe("Not evaluated");
    expect(checks.find((c) => c.id === "G7")?.blocks).toBe(false);
  });
});

describe("cross-adapter comparison", () => {
  it("skips only the adapter-name check; a corpus mismatch still blocks", () => {
    const cases = [kase("a1")];
    const same = computeGate(cases, view(cases), {
      adapterName: "hybrid",
      corpusChecksum: "sha256:same",
      crossAdapter: true,
    });
    const other = computeGate(cases, view(cases), {
      adapterName: "hybrid",
      corpusChecksum: "sha256:other",
      crossAdapter: true,
    });
    const row = (g: typeof same) =>
      g.rows.find((r) => r.id === "no-new-false-answers")?.reason ?? "";
    expect(row(same)).not.toContain("differs");
    expect(row(other)).toContain("comparator corpus differs");
    expect(row(other)).not.toContain("adapter differs");
  });
});

describe("chooseTau (D6 step 1)", () => {
  it("chooses the highest τ with zero new false answers", () => {
    expect(
      chooseTau([
        { tau: 0.3, newFalseAnswers: 2 },
        { tau: 0.35, newFalseAnswers: 0 },
        { tau: 0.4, newFalseAnswers: 0 },
      ]),
    ).toEqual({ chosen: 0.4, qualified: true, lowestQualifying: 0.35 });
  });

  it("falls back to 0.5 when none qualifies", () => {
    expect(chooseTau([{ tau: 0.3, newFalseAnswers: 1 }])).toEqual({
      chosen: 0.5,
      qualified: false,
      lowestQualifying: null,
    });
  });
});

describe("decide", () => {
  const refusedUnanswerable = kase("u1", {
    category: "unanswerable",
    answerability: "unanswerable",
    refused: true,
    answerGrade: null,
    citation: null,
  });
  const run = (hits: number) => [...slice(hits), refusedUnanswerable];
  const passing = gates(run(5), run(7));
  const flat = gates(run(5), run(5));

  it("is a dev go when hybrid passes and BM25 alone does not", () => {
    expect(decide(passing, flat)).toEqual({
      verdict: "Go (dev)",
      reasons: ["Dev go. Held-out confirmation pending (owner)."],
    });
  });

  it("is a no-go for dense when BM25 alone meets G1–G5", () => {
    const outcome = decide(passing, passing);
    expect(outcome.verdict).toBe("No-go");
    expect(outcome.reasons.join(" ")).toContain("BM25");
  });

  it("names each failing hybrid gate", () => {
    expect(decide(flat, flat).reasons[0]).toMatch(/^Hybrid G1 Fail/);
  });
});
