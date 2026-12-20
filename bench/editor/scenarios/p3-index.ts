import { budgetById, notMeasured } from "../budgets.ts";
import { waitForEntry } from "../browser/page-scripts.ts";
import { openAppPage } from "../browser/subject.ts";
import { summarise } from "../metrics.ts";
import type { BudgetResult } from "../types.ts";
import type { ScenarioContext } from "./context.ts";
import { measuredResult } from "./result.ts";

/** The mark the document index sets when its first full build completes. */
export const INDEX_READY = "glassbox:index-ready";

/**
 * P3b (Editor 03): from navigation start, minus the harness's corpus
 * hand-over as in P3a, to the index reporting complete. Each run is a fresh
 * browser context, so the index starts with no database and builds in full.
 */
export const measureIndex = async (ctx: ScenarioContext): Promise<number> => {
  const { context, page } = await openAppPage(
    ctx.browser,
    ctx.origin,
    "/",
    ctx.library,
  );
  try {
    const end = await page.evaluate(waitForEntry, {
      name: INDEX_READY,
      count: 1,
      timeoutMs: 300_000,
    });
    const handover = await page.evaluate(() => window.__bench.injectMs);
    return end - handover;
  } finally {
    await context.close();
  }
};

export const runP3b = async (ctx: ScenarioContext): Promise<BudgetResult> => {
  const def = budgetById("P3b");
  const samples: number[] = [];
  for (let run = 1; run <= ctx.sizes.p3Runs; run += 1) {
    samples.push(await measureIndex(ctx));
    if (run % 5 === 0) ctx.log(`P3b: run ${run} of ${ctx.sizes.p3Runs} done`);
  }
  ctx.log(`P3b: ${samples.length} runs done`);
  if (samples.length === 0) {
    return notMeasured(def, "failure", "No P3b run completed");
  }
  return measuredResult(def, ctx.tier, {
    stats: summarise(samples),
    runs: samples.length,
    samplesPerRun: 1,
    notes: [
      `${ctx.notes.length} Browser-only records indexed from an empty database in a fresh context; the corpus hand-over is subtracted as in P3a. Folder workspaces are not timed (contract R4).`,
    ],
  });
};
