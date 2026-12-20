import { describe, expect, it } from "vitest";
import {
  BASELINE_DIR,
  DEFAULT_OUT_DIR,
  main,
  parseCliArgs,
  UsageError,
} from "./cli.ts";
import { SECTION_HEADINGS, type RetrievalReport } from "./report.ts";
import { alwaysAnswerAdapter, unstableAdapter } from "./validation/adapters.ts";
import {
  memoryHarness,
  readCommitted,
  reportsIn,
  type MemoryHarness,
} from "./validation/support.ts";

const HELDOUT = "fixtures/heldout.json";

const report = (h: MemoryHarness, path: string): RetrievalReport => {
  const raw = h.written.get(path);
  if (raw === undefined) throw new Error(`no report at ${path}`);
  return JSON.parse(raw) as RetrievalReport;
};

const onlyReport = (h: MemoryHarness): RetrievalReport => {
  const [path] = reportsIn(h, DEFAULT_OUT_DIR);
  if (!path) throw new Error("no report written");
  return report(h, path);
};

describe("parseCliArgs", () => {
  it("defaults to a development run with no comparison or recording", () => {
    expect(parseCliArgs([])).toEqual({
      release: false,
      gate: false,
      compare: null,
      record: null,
      outDir: DEFAULT_OUT_DIR,
    });
  });

  it("takes --compare and --record with or without a path", () => {
    expect(parseCliArgs(["--compare", "--record", "x.json"])).toMatchObject({
      compare: "auto",
      record: "x.json",
    });
  });

  it("rejects an unknown flag", () => {
    expect(() => parseCliArgs(["--heldout"])).toThrow(UsageError);
  });
});

describe("the held-out guard", () => {
  it("never calls the held-out loader or reads heldout.json without --release", async () => {
    const h = memoryHarness();
    expect(await main([], h.deps)).toBe(0);
    expect(h.heldoutLoads).toBe(0);
    expect(h.reads).not.toContain(HELDOUT);
    expect(onlyReport(h).partition).toBe("dev");
  });

  it("with --release, appends the exposure entry before loading the held-out set", async () => {
    const h = memoryHarness();
    expect(await main(["--release"], h.deps)).toBe(0);
    expect(h.heldoutLoads).toBe(1);
    expect(h.events).toEqual(["write exposure-log.json", "load heldout"]);
    const log = JSON.parse(
      h.fixtureWrites.get("exposure-log.json") ?? "{}",
    ) as {
      entries: { who: string; command: string; commit: string }[];
    };
    expect(log.entries.at(-1)).toMatchObject({
      who: "Test Runner",
      command: "node bench/retrieval/run.ts --release",
      commit: "abc1234",
    });
    expect(onlyReport(h)).toMatchObject({
      partition: "heldout",
      corpus: { cases: 40 },
    });
  });

  it("refuses --release in pull-request CI without reading anything", async () => {
    const h = memoryHarness({ githubEvent: "pull_request" });
    expect(await main(["--release"], h.deps)).toBe(2);
    expect(h.heldoutLoads).toBe(0);
    expect(h.reads).toEqual([]);
  });
});

describe("validation failures", () => {
  it("exits 1 and names the file when a fixture has no licence", async () => {
    const path = "fixtures/notes/n-juno-vet.md";
    const h = memoryHarness({
      overrides: {
        [path]: readCommitted(path).replace(/^licence: .*\n/m, ""),
      },
    });
    expect(await main([], h.deps)).toBe(1);
    expect(h.stderr.join("\n")).toContain(`${path}: missing licence`);
    expect(reportsIn(h, DEFAULT_OUT_DIR)).toEqual([]);
  });

  it("exits 1 when a family straddles the partitions in the manifest", async () => {
    const manifest = readCommitted("manifest.json").replace(
      '"family": "f-dentist"',
      '"family": "f-boiler"',
    );
    const h = memoryHarness({ overrides: { "manifest.json": manifest } });
    expect(await main([], h.deps)).toBe(1);
    expect(h.stderr.join("\n")).toContain(
      'Leakage (family): family "f-boiler"',
    );
  });
});

describe("reproducibility and harness failures", () => {
  it("writes byte-identical reports for two runs at the same moment", async () => {
    const a = memoryHarness();
    const b = memoryHarness();
    await main([], a.deps);
    await main([], b.deps);
    const [path] = reportsIn(a, DEFAULT_OUT_DIR);
    expect(path).toBeDefined();
    expect(b.written.get(path ?? "")).toBe(a.written.get(path ?? ""));
    expect(onlyReport(a).runner).toMatchObject({
      repeats: 2,
      deterministic: true,
    });
  });

  it("exits 2 when the adapter gives different results on two runs", async () => {
    const h = memoryHarness({ adapter: unstableAdapter });
    expect(await main([], h.deps)).toBe(2);
    expect(h.stderr.join("\n")).toContain("runs differed");
  });

  it("exits 2 when the comparator file is missing", async () => {
    const h = memoryHarness();
    expect(await main(["--compare", "nope.json"], h.deps)).toBe(2);
    expect(h.stderr.join("\n")).toContain("nope.json not found");
  });
});

describe("the report", () => {
  it("prints the five headings exactly and in order", async () => {
    const h = memoryHarness();
    await main([], h.deps);
    const [json] = reportsIn(h, DEFAULT_OUT_DIR);
    const md = h.written.get((json ?? "").replace(/\.json$/, ".md")) ?? "";
    const headings = md
      .split("\n")
      .filter((l) => l.startsWith("## "))
      .map((l) => l.slice(3));
    expect(headings).toEqual([...SECTION_HEADINGS]);
  });

  it("never prints note text to stdout", async () => {
    const h = memoryHarness();
    await main([], h.deps);
    const out = h.stdout.join("\n");
    expect(out).not.toContain("Kestrel");
    expect(out).not.toContain("boiler");
  });

  it("states support is Not evaluated while judgments are drafts", async () => {
    const h = memoryHarness();
    await main([], h.deps);
    const r = onlyReport(h);
    expect(r.metrics.find((m) => m.id === "supportedAnswers")?.value).toBe(
      "Not evaluated",
    );
    expect(r.judgments.adjudicated).toBe(0);
    expect(r.limitations.join("\n")).toContain(
      "Public dataset release: Blocked",
    );
  });
});

describe("baselines and the gate", () => {
  it("records a baseline under the dated name and refuses to overwrite it", async () => {
    const h = memoryHarness();
    expect(await main(["--record"], h.deps)).toBe(0);
    const name = `${BASELINE_DIR}/tfidf-abc1234-20261219-dev.json`;
    expect(h.written.has(name)).toBe(true);
    expect(h.written.has(name.replace(/\.json$/, ".md"))).toBe(true);
    const before = h.written.get(name);
    expect(await main(["--record"], h.deps)).toBe(2);
    expect(h.stderr.join("\n")).toContain("Refusing to overwrite");
    expect(h.written.get(name)).toBe(before);
  });

  it("compares with the newest matching baseline and holds no new false answers", async () => {
    const h = memoryHarness();
    await main(["--record"], h.deps);
    expect(await main(["--compare", "--gate"], h.deps)).toBe(2);
    const r = report(h, reportsIn(h, DEFAULT_OUT_DIR).at(-1) ?? "");
    expect(r.comparator?.revision).toBe("abc1234");
    const rows = Object.fromEntries(
      r.gate.rows.map((row) => [row.id, row.verdict]),
    );
    expect(rows["no-new-false-answers"]).toBe("Pass");
    // Draft judgments only, so this row cannot pass yet.
    expect(rows["supported-cases-retained"]).toBe("Not evaluated");
  });

  it("fails the gate with exit 1 for an adapter that never refuses", async () => {
    const good = memoryHarness();
    await main(["--record"], good.deps);
    const bad = memoryHarness({
      adapter: alwaysAnswerAdapter,
      existing: Object.fromEntries(good.written),
    });
    expect(await main(["--compare", "--gate"], bad.deps)).toBe(1);
    expect(bad.stdout.join("\n")).toContain("failed: no-new-false-answers");
  });

  it("reports without failing when --gate is absent", async () => {
    const h = memoryHarness({ adapter: alwaysAnswerAdapter });
    expect(await main([], h.deps)).toBe(0);
  });

  describe("a comparator that is not like-for-like", () => {
    const recorded = async () => {
      const h = memoryHarness();
      await main(["--record"], h.deps);
      const path = `${BASELINE_DIR}/tfidf-abc1234-20261219-dev.json`;
      const raw = h.written.get(path);
      if (raw === undefined) throw new Error("no baseline");
      return { path, data: JSON.parse(raw) as RetrievalReport };
    };
    const regressionRows = (r: RetrievalReport) =>
      r.gate.rows.filter(
        (row) =>
          row.id === "no-new-false-answers" ||
          row.id === "supported-cases-retained",
      );

    it("leaves the regression rows Not evaluated and prints both checksums when the corpus differs", async () => {
      const { path, data } = await recorded();
      const current = data.corpus.checksum;
      const other = `sha256:${"0".repeat(64)}`;
      const edited = { ...data, corpus: { ...data.corpus, checksum: other } };
      const h = memoryHarness({
        adapter: alwaysAnswerAdapter,
        existing: { [path]: JSON.stringify(edited) },
      });
      // Without the check, the never-refusing adapter would fail the gate.
      expect(await main(["--compare", path, "--gate"], h.deps)).toBe(2);
      const r = onlyReport(h);
      for (const row of regressionRows(r)) {
        expect(row.verdict).toBe("Not evaluated");
        expect(row.reason).toBe(
          `comparator corpus differs: comparator ${other}, this run ${current}`,
        );
      }
      expect(r.limitations.join("\n")).toContain("Not like-for-like");
    });

    it("leaves the regression rows Not evaluated when an explicit comparator used another adapter", async () => {
      const { path, data } = await recorded();
      const edited = { ...data, adapter: { ...data.adapter, name: "bm25" } };
      const h = memoryHarness({
        adapter: alwaysAnswerAdapter,
        existing: { [path]: JSON.stringify(edited) },
      });
      expect(await main(["--compare", path, "--gate"], h.deps)).toBe(2);
      for (const row of regressionRows(onlyReport(h))) {
        expect(row.verdict).toBe("Not evaluated");
        expect(row.reason).toBe(
          "comparator adapter differs: comparator bm25, this run tfidf",
        );
      }
    });

    it("exits 2 when the comparator has no corpus checksum", async () => {
      const { path, data } = await recorded();
      const { corpus: _dropped, ...edited } = data;
      const h = memoryHarness({ existing: { [path]: JSON.stringify(edited) } });
      expect(await main(["--compare", path], h.deps)).toBe(2);
      expect(h.stderr.join("\n")).toContain(
        "comparator report is missing fields",
      );
    });
  });
});
