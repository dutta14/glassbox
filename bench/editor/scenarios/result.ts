import { emptyResult, judge, type BudgetDef } from "../budgets.ts";
import type { Summary } from "../metrics.ts";
import type { BudgetBreakdown, BudgetResult, Tier } from "../types.ts";

export interface Measured {
  stats: Summary;
  /** Runs counted towards the minimum (per position for P1). */
  runs: number;
  samplesPerRun: number;
  runP95?: Summary | null;
  breakdown?: BudgetBreakdown[];
  notes?: string[];
}

/** A measured budget row, judged for its tier. */
export const measuredResult = (
  def: BudgetDef,
  tier: Tier,
  m: Measured,
): BudgetResult => ({
  ...emptyResult(def),
  ...judge(def, m, tier),
  runs: m.runs,
  samplesPerRun: m.samplesPerRun,
  stats: m.stats,
  runP95: m.runP95 ?? null,
  breakdown: m.breakdown ?? [],
  notes: m.notes ?? [],
});
