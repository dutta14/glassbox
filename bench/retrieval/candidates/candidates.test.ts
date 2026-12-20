import { describe, expect, it } from "vitest";
import { fakeEmbedder } from "../../../src/semantic/embedder/fake.ts";
import type { Embedder } from "../../../src/semantic/embedder/types.ts";
import { createTfidfRouterAdapter } from "../adapter.ts";
import { loadCorpus, loadJudgments, loadPartition } from "../corpus.ts";
import { evaluateCases } from "../evaluate.ts";
import { memoryHarness, type MemoryHarness } from "../validation/support.ts";
import {
  CHECKSUM_MISMATCH,
  DECISIONS_DIR,
  DEFAULT_OUT_DIR,
  FAKE_BANNER,
  FAKE_RECORD_REFUSAL,
  main,
  parseCandidatesArgs,
  RELEASE_REFUSAL,
  UsageError,
  type CandidatesDeps,
  type CandidatesReport,
} from "./cli.ts";

const HELDOUT = "fixtures/heldout.json";

interface Run {
  h: MemoryHarness;
  deps: CandidatesDeps;
  embedders: string[];
}

const harness = (
  options: {
    ci?: boolean;
    embedder?: () => Embedder;
    existing?: Record<string, string>;
  } = {},
): Run => {
  const h = memoryHarness({ existing: options.existing });
  const embedders: string[] = [];
  const deps: CandidatesDeps = {
    reader: h.deps.reader,
    makeEmbedder: async (kind) => {
      embedders.push(kind);
      return options.embedder ? options.embedder() : fakeEmbedder;
    },
    git: h.deps.git,
    files: h.deps.files,
    clock: h.deps.clock,
    timer: () => 0,
    env: {
      ci: options.ci ?? false,
      node: "v22.0.0",
      platform: "test",
      arch: "test",
      timezone: "UTC",
      runtime: {},
    },
    log: h.deps.log,
    error: h.deps.error,
  };
  return { h, deps, embedders };
};

const reportOf = (h: MemoryHarness): CandidatesReport => {
  const path = [...h.written.keys()].find(
    (p) =>
      p.startsWith(`${DEFAULT_OUT_DIR}/candidates-`) && p.endsWith(".json"),
  );
  const raw = path ? h.written.get(path) : undefined;
  if (raw === undefined) throw new Error("no candidates report written");
  return JSON.parse(raw) as CandidatesReport;
};

describe("parseCandidatesArgs", () => {
  it("defaults to the fake embedder, the τ grid and no recording", () => {
    expect(parseCandidatesArgs([])).toMatchObject({
      embedder: "fake",
      tau: null,
      record: false,
      outDir: DEFAULT_OUT_DIR,
    });
  });

  it("refuses --release with the held-out message", () => {
    expect(() => parseCandidatesArgs(["--release"])).toThrow(RELEASE_REFUSAL);
  });

  it("rejects an unknown embedder and an out-of-range τ", () => {
    expect(() => parseCandidatesArgs(["--embedder", "bert"])).toThrow(
      UsageError,
    );
    expect(() => parseCandidatesArgs(["--tau", "1.5"])).toThrow(UsageError);
  });
});

describe("the candidates runner", () => {
  it("exits 2 on --release and never reads the held-out partition", async () => {
    const { h, deps } = harness();
    expect(await main(["--release"], deps)).toBe(2);
    expect(h.stderr[0]).toBe(RELEASE_REFUSAL);
    expect(h.reads).toEqual([]);
  });

  it("refuses the real model under CI before loading anything", async () => {
    const { h, deps, embedders } = harness({ ci: true });
    expect(await main(["--embedder", "minilm"], deps)).toBe(2);
    expect(embedders).toEqual([]);
    expect(h.reads).toEqual([]);
  });

  it("runs four candidates on dev only, with the fake banner first", async () => {
    const { h, deps } = harness();
    expect(await main([], deps)).toBe(0);
    expect(h.reads).not.toContain(HELDOUT);
    expect(h.stdout[0]).toBe(FAKE_BANNER);
    const report = reportOf(h);
    expect(report.banner).toBe(FAKE_BANNER);
    expect(report.arms.map((a) => a.name)).toEqual([
      "tfidf",
      "bm25",
      "dense",
      "hybrid",
    ]);
    expect(report.grid.map((g) => g.tau)).toEqual([0.3, 0.35, 0.4, 0.45, 0.5]);
    expect(report.arms.every((a) => a.deterministic)).toBe(true);
    const md = [...h.written.entries()].find(([p]) => p.endsWith(".md"))?.[1];
    expect(md?.split("\n")[0]).toBe(FAKE_BANNER);
    expect(md).toContain("## Decision");
  });

  it("gives the tfidf arm exactly the case results eval:retrieval gives", async () => {
    const { h, deps } = harness();
    await main([], deps);
    const corpus = await loadCorpus(deps.reader);
    const dev = await loadPartition(deps.reader, corpus.manifest, "dev");
    const judgments = await loadJudgments(deps.reader);
    const expected = evaluateCases({
      cases: dev.file.queries,
      notes: corpus.notes,
      adapter: createTfidfRouterAdapter("abc1234"),
      now: new Date(corpus.manifest.dateSemantics.now),
      rankDepth: corpus.manifest.runner.rankDepth,
      judgments: judgments.file.judgments,
    });
    const tfidf = reportOf(h).arms.find((a) => a.name === "tfidf");
    expect(tfidf?.cases.map((c) => [c.id, c.refused, c.selected])).toEqual(
      expected.map((c) => [c.id, c.refused, c.answerKey]),
    );
  });

  it("exits 2 when two embedding runs differ", async () => {
    let call = 0;
    const unstable: Embedder = {
      id: "unstable",
      dimensions: 2,
      embed: async (texts) => {
        call += 1;
        return texts.map(() => Float32Array.of(call, 0));
      },
    };
    const { h, deps } = harness({ embedder: () => unstable });
    expect(await main([], deps)).toBe(2);
    expect(h.stderr.join("\n")).toContain(CHECKSUM_MISMATCH);
  });

  it("refuses --record with the fake embedder and writes nothing", async () => {
    expect(() => parseCandidatesArgs(["--record"])).toThrow(
      "a fake run is not decision evidence",
    );
    const { h, deps, embedders } = harness();
    expect(await main(["--embedder", "fake", "--record"], deps)).toBe(2);
    expect(h.stderr.join("\n")).toContain(FAKE_RECORD_REFUSAL);
    expect(embedders).toEqual([]);
    expect(h.written.size).toBe(0);
  });

  it("records a decision once and refuses to overwrite it", async () => {
    const { h, deps } = harness();
    expect(await main(["--embedder", "minilm", "--record"], deps)).toBe(0);
    const recorded = [...h.written.keys()].filter((p) =>
      p.startsWith(DECISIONS_DIR),
    );
    expect(recorded).toEqual([
      `${DECISIONS_DIR}/ai-05-semantic-abc1234-20261219-dev.json`,
      `${DECISIONS_DIR}/ai-05-semantic-abc1234-20261219-dev.md`,
    ]);
    const again = harness({
      existing: Object.fromEntries(recorded.map((p) => [p, "x"])),
    });
    expect(await main(["--embedder", "minilm", "--record"], again.deps)).toBe(
      2,
    );
  });
});
