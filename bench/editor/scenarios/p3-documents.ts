import { budgetById, notMeasured } from "../budgets.ts";
import { waitForRail } from "../browser/page-scripts.ts";
import { openAppPage } from "../browser/subject.ts";
import { summarise } from "../metrics.ts";
import type { BudgetResult } from "../types.ts";
import type { ScenarioContext } from "./context.ts";
import { measuredResult } from "./result.ts";

/**
 * P3a: from navigation start to the first painted frame after every note is
 * listed in the rail. The harness hands the corpus over with one synchronous
 * request inside an init script; that time is subtracted, because it is the
 * harness standing in for storage, not the app.
 */
export const measureDocuments = async (
  ctx: ScenarioContext,
): Promise<number> => {
  const { context, page } = await openAppPage(
    ctx.browser,
    ctx.origin,
    "/",
    ctx.library,
  );
  try {
    const end = await page.evaluate(waitForRail, {
      count: ctx.notes.length,
      timeoutMs: 300_000,
    });
    const handover = await page.evaluate(() => window.__bench.injectMs);
    return end - handover;
  } finally {
    await context.close();
  }
};

export const runP3a = async (ctx: ScenarioContext): Promise<BudgetResult> => {
  const def = budgetById("P3a");
  const samples: number[] = [];
  for (let run = 1; run <= ctx.sizes.p3Runs; run += 1) {
    samples.push(await measureDocuments(ctx));
    if (run % 5 === 0) ctx.log(`P3a: run ${run} of ${ctx.sizes.p3Runs} done`);
  }
  ctx.log(`P3a: ${samples.length} runs done`);
  if (samples.length === 0) {
    return notMeasured(def, "failure", "No P3 run completed");
  }
  return measuredResult(def, ctx.tier, {
    stats: summarise(samples),
    runs: samples.length,
    samplesPerRun: 1,
    notes: [
      `${ctx.notes.length} notes served to the Browser-only workspace from memory, the path the full 5,000-note corpus needs because it is far past the localStorage quota. The app reads it through its own store (localStorage.getItem), unchanged.`,
    ],
  });
};
