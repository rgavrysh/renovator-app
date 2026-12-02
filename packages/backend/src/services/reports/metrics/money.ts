/**
 * Pure money and budget-health metrics (T10).
 *
 * No TypeORM import and no database access: every function takes plain values,
 * so the metric definitions in docs/reporting-requirements.md §3 are executable
 * and testable anywhere.
 *
 * These functions deliberately DUPLICATE the budget-health thresholds of
 * `BudgetService.checkBudgetAlerts` rather than refactoring shared code, so no
 * existing budget behavior can regress. Reports must not compute a competing
 * TOTAL (§3); the health thresholds are only a classification of a total that
 * the report service reads from `budgets.total_actual` (T16).
 */

import type { BudgetHealth } from '../contracts';

/** Warning when actual exceeds estimate by MORE than this percent. */
const WARNING_THRESHOLD_PERCENT = 10;
/** Critical when actual exceeds estimate by MORE than this percent. */
const CRITICAL_THRESHOLD_PERCENT = 20;

/**
 * Money as it arrives from the entities: `decimal` columns come back from `pg`
 * as strings, and nullable columns as `null`/`undefined`.
 */
export type MoneyInput = number | string | null | undefined;

/** A date as a `YYYY-MM-DD` / ISO string or a `Date`; absent values are null. */
export type DateInput = string | Date | null | undefined;

/** The slice of a task the money metrics need. */
export interface TaskCostInput {
  /** `tasks.actual_price` (= price * amount). */
  actualPrice: MoneyInput;
  /** `tasks.completed_date`; the only date a task's cost is recognized on (DM-3). */
  completedDate?: DateInput;
}

/** The slice of a budget item the money metrics need. */
export interface BudgetItemCostInput {
  /** `budget_items.actual_cost`. */
  actualCost: MoneyInput;
  /** `budget_items.expense_date` (DM-2); null for rows created before it existed. */
  expenseDate?: DateInput;
  /** `budget_items.created_at`; the DM-2 read-time fallback for a null expense date. */
  createdAt?: DateInput;
}

export interface Variance {
  /** `totalActual - totalEstimated`; positive means overspend. */
  varianceAbsolute: number;
  /** Percent of the estimate; `null` when there is no positive estimate. */
  variancePercent: number | null;
}

export interface RealizedVsCommitted {
  /** Cost recognized to date (DM-3): completed tasks plus dated budget items. */
  realizedToDate: number;
  /** Total committed cost; equals `budgets.total_actual` (DM-3, §3). */
  committedTotal: number;
}

/**
 * Coerces a money value the way the existing services do
 * (`task.actualPrice ? Number(task.actualPrice) : 0`), and additionally maps a
 * non-finite result to 0 so `NaN` can never poison a sum.
 */
function toAmount(value: MoneyInput): number {
  if (value === null || value === undefined || value === '') {
    return 0;
  }
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

/** True when a date input is present and parses to a real date. */
function hasDate(value: DateInput): boolean {
  if (value === null || value === undefined || value === '') {
    return false;
  }
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return !Number.isNaN(time);
}

/**
 * Variance of actual cost against the estimate (§3, PR-3).
 *
 * `variancePercent` is `null` when `totalEstimated` is not positive, so
 * `Infinity`/`NaN` can never reach the UI. A zero estimate is the case that
 * matters; a negative estimate is treated the same way because it has no
 * meaningful baseline (and `checkBudgetAlerts` applies the same `> 0` guard).
 */
export function computeVariance(totalActual: number, totalEstimated: number): Variance {
  const varianceAbsolute = totalActual - totalEstimated;
  const variancePercent =
    totalEstimated > 0 ? (varianceAbsolute / totalEstimated) * 100 : null;
  return { varianceAbsolute, variancePercent };
}

/**
 * Budget health (§3), reproducing `BudgetService.checkBudgetAlerts` exactly:
 * strictly greater than 20 percent over estimate is `critical`, strictly
 * greater than 10 percent is `warning`, anything else is `ok`.
 *
 * Underspend is NOT flagged: a large negative variance is `ok`. With no
 * positive estimate there is nothing to compare against, so the result is `ok`
 * (the existing rule also raises no alert in that case).
 *
 * The percentage is computed with the same expression as the original
 * (`((actual - estimated) / estimated) * 100`) so floating-point results, and
 * therefore the boundary behavior, are identical.
 */
export function classifyBudgetHealth(totalActual: number, totalEstimated: number): BudgetHealth {
  if (!(totalEstimated > 0)) {
    return 'ok';
  }

  const variancePercentage = ((totalActual - totalEstimated) / totalEstimated) * 100;

  if (variancePercentage > CRITICAL_THRESHOLD_PERCENT) {
    return 'critical';
  }
  if (variancePercentage > WARNING_THRESHOLD_PERCENT) {
    return 'warning';
  }
  return 'ok';
}

/**
 * Splits project cost into the two numbers DM-3 requires be shown separately.
 *
 * - `committedTotal` is every task's `actual_price` regardless of status
 *   (matching `TaskService.calculateTotalTaskCosts`) plus every budget item's
 *   `actual_cost`, i.e. the same figure as `budgets.total_actual`. Incomplete
 *   tasks are included.
 * - `realizedToDate` counts only tasks with a non-null `completed_date`, plus
 *   budget items that have an effective date. A budget item's effective date is
 *   its `expense_date`, falling back to `created_at` (DM-2), so in practice
 *   every persisted item is dated; an item with neither date (which a real row
 *   cannot be) is not counted. This is the figure at which the actual burndown
 *   line (T13) ends.
 *
 * `realizedToDate <= committedTotal` for non-negative costs; the difference is
 * the cost of incomplete tasks.
 *
 * This is for presenting the split; the report headline total must still be
 * read from `budgets.total_actual`, not from `committedTotal` (§3).
 */
export function splitRealizedVsCommitted(
  tasks: readonly TaskCostInput[],
  budgetItems: readonly BudgetItemCostInput[]
): RealizedVsCommitted {
  let realizedToDate = 0;
  let committedTotal = 0;

  for (const task of tasks) {
    const amount = toAmount(task.actualPrice);
    committedTotal += amount;
    if (hasDate(task.completedDate)) {
      realizedToDate += amount;
    }
  }

  for (const item of budgetItems) {
    const amount = toAmount(item.actualCost);
    committedTotal += amount;
    if (hasDate(item.expenseDate) || hasDate(item.createdAt)) {
      realizedToDate += amount;
    }
  }

  return { realizedToDate, committedTotal };
}
