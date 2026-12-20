import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser } from "@playwright/test";
import { breaches, budgetById } from "../budgets.ts";
import { launchBrowser } from "../browser/launch.ts";
import { toNotes } from "../browser/library.ts";
import { startServer, type BenchServer } from "../browser/server.ts";
import {
  generateLongDocument,
  LONG_DOCUMENT_PATH,
  LONG_DOCUMENT_WORDS,
} from "../corpus/generate.ts";
import {
  FIXTURES_DIR,
  stubSubject,
  type StubSpeed,
} from "../fixtures/stub-subject.ts";
import { summarise } from "../metrics.ts";
import { collectP1, type P1Options } from "../scenarios/p1-keystroke.ts";
import { EDITING_MODES } from "../scenarios/modes.ts";

const SOURCE_ONLY = EDITING_MODES.filter((mode) => mode.id === "source");

/**
 * Proves the P1 harness can tell a slow editor from a fast one (criterion 12).
 * It needs a real browser, so the jsdom unit run excludes it; it runs under
 * `npm run bench:editor:validate` (vitest.bench.config.ts).
 */

const OPTIONS: P1Options = {
  runsPerPosition: 2,
  keystrokes: 60,
  warmup: 5,
  keyDelayMs: 25,
};

describe("P1 harness against stub editors", () => {
  let browser: Browser;
  let server: BenchServer;
  const note = toNotes([
    generateLongDocument({
      seed: 20260301,
      words: LONG_DOCUMENT_WORDS,
      path: LONG_DOCUMENT_PATH,
    }),
  ])[0];

  beforeAll(async () => {
    server = await startServer({ "/": FIXTURES_DIR });
    browser = (await launchBrowser("auto")).browser;
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  const breachesFor = async (speed: StubSpeed): Promise<string[]> => {
    if (!note) throw new Error("No 20,000-word document generated");
    const runs = await collectP1(
      browser,
      stubSubject(server.origin, speed),
      note,
      OPTIONS,
      () => {},
      // The stubs are a bare textarea: they have no Preview tab to open.
      SOURCE_ONLY,
    );
    expect(runs).toHaveLength(OPTIONS.runsPerPosition * 3);
    return breaches(
      budgetById("P1"),
      summarise(runs.flatMap((r) => r.samples)),
    );
  };

  it("fails P1 on the slow stub, which blocks 80 ms per keystroke", async () => {
    expect(await breachesFor("slow")).not.toEqual([]);
  }, 120_000);

  it("passes P1 on the fast stub, a bare textarea", async () => {
    expect(await breachesFor("fast")).toEqual([]);
  }, 120_000);
});
