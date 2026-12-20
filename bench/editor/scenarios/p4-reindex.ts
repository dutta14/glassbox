import { budgetById, notMeasured } from "../budgets.ts";
import { waitForEntry } from "../browser/page-scripts.ts";
import { BODY_SELECTOR, editPath, openAppPage } from "../browser/subject.ts";
import { summarise } from "../metrics.ts";
import type { BudgetResult } from "../types.ts";
import type { ScenarioContext } from "./context.ts";
import { INDEX_READY } from "./p3-index.ts";
import { measuredResult } from "./result.ts";

/** The measure the index records from a save resolving to its row readable. */
export const INDEX_UPDATE = "glassbox:index-update";
export const SAVES_PER_RUN = 3;

/**
 * P4 (Editor 03): one save, from the store's write resolving to the saved
 * note's row being readable in the index. The app records it as a
 * performance measure; the harness types, saves and reads it back. Saves
 * start once the first full build is complete, so each one is incremental.
 */
export const measureReindex = async (
  ctx: ScenarioContext,
): Promise<number[]> => {
  const { context, page } = await openAppPage(
    ctx.browser,
    ctx.origin,
    editPath(ctx.openNote),
    ctx.library,
  );
  try {
    const body = page.locator(BODY_SELECTOR);
    await body.waitFor({ state: "visible", timeout: 120_000 });
    await page.evaluate(waitForEntry, {
      name: INDEX_READY,
      count: 1,
      timeoutMs: 300_000,
    });
    const save = page.getByRole("button", { name: "Save", exact: true });
    const samples: number[] = [];
    for (let i = 1; i <= SAVES_PER_RUN; i += 1) {
      await body.focus();
      await page.keyboard.press("End");
      await page.keyboard.type(` saved ${i}`);
      await save.click();
      samples.push(
        await page.evaluate(waitForEntry, {
          name: INDEX_UPDATE,
          count: i,
          timeoutMs: 60_000,
        }),
      );
    }
    return samples;
  } finally {
    await context.close();
  }
};

export const runP4 = async (ctx: ScenarioContext): Promise<BudgetResult> => {
  const def = budgetById("P4");
  const samples: number[] = [];
  let runs = 0;
  for (let run = 1; run <= ctx.sizes.p3Runs; run += 1) {
    samples.push(...(await measureReindex(ctx)));
    runs += 1;
    if (run % 5 === 0) ctx.log(`P4: run ${run} of ${ctx.sizes.p3Runs} done`);
  }
  ctx.log(`P4: ${runs} runs done`);
  if (samples.length === 0) {
    return notMeasured(def, "failure", "No P4 save was measured");
  }
  return measuredResult(def, ctx.tier, {
    stats: summarise(samples),
    runs,
    samplesPerRun: SAVES_PER_RUN,
    notes: [
      `${SAVES_PER_RUN} saves per run of the ${ctx.openNote.body.length}-character note, each after the full build, in a fresh context with all ${ctx.notes.length} notes loaded. Timed by the app's own glassbox:index-update measure, from the save resolving to the row readable.`,
    ],
  });
};
