import { budgetById, notMeasured } from "../budgets.ts";
import {
  NOT_EDITABLE,
  waitForEditable,
  waitForStill,
} from "../browser/page-scripts.ts";
import {
  BODY_SELECTOR,
  editLinkName,
  openAppPage,
  readPath,
} from "../browser/subject.ts";
import { summarise } from "../metrics.ts";
import type { BudgetResult, Tier } from "../types.ts";
import type { ScenarioContext } from "./context.ts";
import { measuredResult } from "./result.ts";

/** How long one open may take before it counts as never editable. */
export const OPEN_TIMEOUT_MS = 60_000;

export type OpenOutcome = { ms: number } | { failed: string };

/**
 * P2: from the click on a 5,000-word note's Edit link to the first painted
 * frame with the body field shown, enabled and holding the full text. The
 * click waits until the feed has stopped moving, as a reader's would; that
 * wait is not timed.
 */
export const measureOpen = async (
  ctx: ScenarioContext,
): Promise<OpenOutcome> => {
  const note = ctx.openNote;
  const { context, page } = await openAppPage(
    ctx.browser,
    ctx.origin,
    readPath(note),
    ctx.library,
  );
  try {
    const link = page.getByRole("link", { name: editLinkName(note) }).first();
    await link.waitFor({ state: "visible", timeout: 120_000 });
    await link.evaluate(waitForStill, { quietMs: 1000, timeoutMs: 60_000 });
    await page.evaluate(() => {
      window.__bench.clickAt = null;
    });
    await link.click();
    let end: number;
    try {
      end = await page.evaluate(waitForEditable, {
        selector: BODY_SELECTOR,
        length: note.body.length,
        timeoutMs: OPEN_TIMEOUT_MS,
        marker: NOT_EDITABLE,
      });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      if (!text.includes(NOT_EDITABLE)) throw error;
      return {
        failed: text.slice(text.indexOf("The editor")).split("\n")[0] ?? text,
      };
    }
    const start = await page.evaluate(() => window.__bench.clickAt);
    if (start === null) throw new Error("The Edit click was not recorded");
    return { ms: end - start };
  } finally {
    await context.close();
  }
};

export const runP2 = async (ctx: ScenarioContext): Promise<BudgetResult> => {
  const def = budgetById("P2");
  const samples: number[] = [];
  const failures: string[] = [];
  // Failed opens are retried so the timing still has its full sample, up to
  // twice the run count.
  const maxAttempts = ctx.sizes.p2Runs * 2;
  let attempts = 0;
  while (samples.length < ctx.sizes.p2Runs && attempts < maxAttempts) {
    attempts += 1;
    const outcome = await measureOpen(ctx);
    if ("ms" in outcome) samples.push(outcome.ms);
    else {
      failures.push(outcome.failed);
      ctx.log(`P2: attempt ${attempts} failed: ${outcome.failed}`);
    }
    if (attempts % 5 === 0) {
      ctx.log(`P2: ${samples.length} of ${ctx.sizes.p2Runs} opens measured`);
    }
  }
  ctx.log(`P2: ${samples.length} runs done, ${failures.length} failed opens`);
  const result =
    samples.length === 0
      ? notMeasured(
          def,
          "failure",
          `No open became editable in ${attempts} attempts: ${failures[0] ?? "no detail"}`,
        )
      : measuredResult(def, ctx.tier, {
          stats: summarise(samples),
          runs: samples.length,
          samplesPerRun: 1,
          notes: [
            `One open per run, each in a fresh browser context with all ${ctx.notes.length} notes loaded; the note is ${ctx.openNote.body.length} characters.`,
          ],
        });
  return withOpenFailures(result, failures, attempts, ctx.tier);
};

/**
 * An open that never becomes editable breaks P2 in the absolute tier, whatever
 * the timing of the others says and however many samples are left: it is the
 * app failing the budget, not the harness. The timing that was collected is
 * kept, and a short sample is named in the reason.
 */
export const withOpenFailures = (
  result: BudgetResult,
  failures: readonly string[],
  attempts: number,
  tier: Tier,
): BudgetResult => {
  if (failures.length === 0) return result;
  const note = `${failures.length} of ${attempts} opens never became editable within ${OPEN_TIMEOUT_MS / 1000} s. First: ${failures[0]}. Timing covers the ${result.runs} opens that did.`;
  const noted = { ...result, notes: [...result.notes, note] };
  if (tier !== "absolute") return noted;
  const reasons = [
    `${failures.length} of ${attempts} opens never became editable`,
    ...(result.runs < result.minRuns
      ? [`only ${result.runs} runs of ${result.minRuns} measured`]
      : []),
    ...(result.verdict === "Fail" && result.reason ? [result.reason] : []),
  ];
  return { ...noted, verdict: "Fail", cause: null, reason: reasons.join("; ") };
};
