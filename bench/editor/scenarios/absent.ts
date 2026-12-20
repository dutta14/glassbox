import { absentResult, BUDGETS } from "../budgets.ts";
import type { BudgetResult } from "../types.ts";

/**
 * P3b, P4, P5, P6 and P7's lazy-chunk budget have no subject in the textarea
 * editor. Each prints Not measured with the milestone that will provide it.
 * P7's initial-route size is still recorded, from scripts/check-bundle.mjs.
 */
export const absentBudgets = (): BudgetResult[] =>
  BUDGETS.filter((def) => !def.applicability.available).map(absentResult);
